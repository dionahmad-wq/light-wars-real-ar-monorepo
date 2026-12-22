import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  isHeadshot,
  matchTorsoColor,
  resolveTarget,
  sampleTorso,
  type Box,
  type Candidate,
  type ColorMatch,
} from '../services/colorMatcher.js';
import { DETECTION_INTERVAL_MS, startThrottledLoop, type FrameSource } from '../services/cvEngine.js';
import { WEAPONS, type Player, type Room } from '../types/index.js';

export type TargetStatus = 'enemy' | 'friendly' | 'dead' | 'protected' | 'ambiguous' | 'unclear' | 'foreign';

export interface Target {
  box: Box;
  match: ColorMatch;
  status: TargetStatus;
  playerId: string | null;
  viaFallback: boolean;
}

export interface Lock {
  status: TargetStatus;
  playerId: string | null;
  headshot: boolean;
  viaFallback: boolean;
}

export interface AnalysedFrame {
  width: number;
  height: number;
  at: number;
  targets: Target[];
  lockIndex: number;
  lock: Lock | null;
}

export interface GameContext {
  room: Room;
  me: Player;
  /** Aktuelle Serverzeit. */
  now: number;
}

/** Älter als das zählt eine Erkennung nicht mehr als Ziel. */
export const LOCK_MAX_AGE_MS = 450;
/** So lange bleibt ein Ziel gemerkt, wenn die Farbe kurz unklar wird. */
const STICKY_MS = 350;

export function usePersonDetector(source: FrameSource | null, getContext: () => GameContext | null) {
  const frameRef = useRef<AnalysedFrame | null>(null);
  const [lock, setLock] = useState<Lock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const contextRef = useRef(getContext);
  contextRef.current = getContext;

  useEffect(() => {
    frameRef.current = null;
    setLock(null);
    setError(null);
    setRunning(false);
    if (!source) return;
    let stopped = false;
    let sticky: { target: Target; at: number } | null = null;

    const stop = startThrottledLoop(
      async () => {
        if (!source.isReady()) return;
        const boxes = await source.detect();
        const context = contextRef.current();
        if (stopped || !context) return;
        const { width, height } = source.size();
        const targets = boxes.map((box) => analyse(source, box, width, height, context));
        const lockIndex = pickTarget(targets, width / 2, height / 2, WEAPONS[context.me.weapon].hitboxScale);

        let target = targets[lockIndex];
        if (target?.status === 'enemy' && !target.viaFallback) sticky = { target, at: performance.now() };
        else if (
          target &&
          sticky &&
          (target.status === 'unclear' || target.status === 'ambiguous') &&
          performance.now() - sticky.at < STICKY_MS &&
          overlap(target.box, sticky.target.box) > 0.3
        ) {
          target = { ...target, status: 'enemy', playerId: sticky.target.playerId };
          targets[lockIndex] = target;
        }

        const nextLock: Lock | null = target
          ? {
              status: target.status,
              playerId: target.playerId,
              viaFallback: target.viaFallback,
              headshot: isHeadshot(target.box, width / 2, height / 2),
            }
          : null;
        frameRef.current = { width, height, at: performance.now(), targets, lockIndex, lock: nextLock };
        setLock((previous) => (sameLock(previous, nextLock) ? previous : nextLock));
        setRunning(true);
        setError(null);
      },
      DETECTION_INTERVAL_MS,
      (cause) => {
        console.error('[cv]', cause);
        if (!stopped) setError('Personenerkennung nicht verfügbar. Prüfe deine Internetverbindung.');
      },
    );
    return () => {
      stopped = true;
      stop();
    };
  }, [source]);

  return { frameRef: frameRef as RefObject<AnalysedFrame | null>, lock, error, running };
}

function analyse(source: FrameSource, box: Box, width: number, height: number, { room, me, now }: GameContext): Target {
  // Die eigene Farbe zählt nicht mit: niemand kann sich selbst anvisieren.
  const others = room.players.filter((p) => p.id !== me.id);
  const candidates: Candidate[] = others.map((p) => ({
    id: p.id,
    color: p.color,
    isEnemy: room.mode === 'FFA' || p.team !== me.team,
  }));
  const pixels = sampleTorso(source.element, box, width, height);
  const match: ColorMatch = pixels
    ? matchTorsoColor(pixels, new Set(candidates.map((c) => c.color)))
    : { status: 'unclear', color: null, confidence: 0 };
  const resolution = resolveTarget(match, candidates);
  if (resolution.kind !== 'player') {
    return { box, match, status: resolution.kind, playerId: null, viaFallback: false };
  }
  const player = others.find((p) => p.id === resolution.playerId);
  const isEnemy = room.mode === 'FFA' || player?.team !== me.team;
  let status: TargetStatus = 'enemy';
  if (!isEnemy) status = 'friendly';
  else if (!player?.alive) status = 'dead';
  else if (player.protectedUntil > now) status = 'protected';
  return { box, match, status, playerId: resolution.playerId, viaFallback: resolution.viaFallback };
}

/** Wählt die Person unter dem Fadenkreuz. Bei Überdeckung gewinnt die größere, also nähere Box. */
function pickTarget(targets: readonly Target[], aimX: number, aimY: number, scale: number): number {
  let best = -1;
  let bestScore = -Infinity;
  targets.forEach(({ box }, i) => {
    const padX = (box.width * (scale - 1)) / 2;
    const padY = (box.height * (scale - 1)) / 4;
    const inside =
      aimX >= box.x - padX &&
      aimX <= box.x + box.width + padX &&
      aimY >= box.y - padY &&
      aimY <= box.y + box.height + padY;
    if (!inside) return;
    const direct = aimX >= box.x && aimX <= box.x + box.width && aimY >= box.y && aimY <= box.y + box.height;
    const score = box.width * box.height * (direct ? 1000 : 1);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/** Intersection over Union. */
function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.width * a.height + b.width * b.height - w * h);
}

function sameLock(a: Lock | null, b: Lock | null): boolean {
  if (!a || !b) return a === b;
  return a.status === b.status && a.playerId === b.playerId && a.headshot === b.headshot && a.viaFallback === b.viaFallback;
}
