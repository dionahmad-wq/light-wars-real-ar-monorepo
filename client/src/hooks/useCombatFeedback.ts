import { useEffect, useRef, useState } from 'react';
import { audio } from '../services/audioEngine.js';
import { haptics } from '../services/haptics.js';
import type { HudEffects } from '../services/hudRenderer.js';
import { WEAPONS, type HitEvent, type MatchPhase, type Player } from '../types/index.js';
import type { GameConnection } from './useSocket.js';

const FEED_MS = 5_000;
const FEED_LENGTH = 4;

/** Übersetzt Server-Events in Sound, Vibration, Hitmarker, Vignette, EMP-Effekt und Kill-Feed. */
export function useCombatFeedback(subscribe: GameConnection['subscribe'], me: Player, phase: MatchPhase) {
  const effectsRef = useRef<HudEffects>({ shots: [], hits: [] });
  const [feed, setFeed] = useState<HitEvent[]>([]);
  const [damageKey, setDamageKey] = useState(0);
  const [emp, setEmp] = useState<{ key: number; durationMs: number } | null>(null);
  const [showGo, setShowGo] = useState(false);
  const meId = me.id;

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (action: () => void, ms: number): void => {
      const id = setTimeout(() => {
        timers.delete(id);
        action();
      }, ms);
      timers.add(id);
    };
    const unsubscribe = subscribe((message) => {
      if (message.type === 'emp') {
        const key = performance.now();
        setEmp({ key, durationMs: message.event.durationMs });
        audio.empReceived(message.event.durationMs);
        haptics.hitTaken();
        later(() => setEmp((current) => (current?.key === key ? null : current)), message.event.durationMs);
        return;
      }
      if (message.type === 'respawn') {
        if (message.playerId === meId) audio.respawn();
        return;
      }
      const hit = message.event;
      if (hit.shooterId === meId) {
        effectsRef.current.hits.push({ ...hit, at: performance.now() });
        if (hit.headshot) audio.headshot();
        else audio.hitmarker();
        if (hit.shieldBroken) audio.shieldBreak();
        if (hit.eliminated) {
          audio.elimination();
          haptics.elimination();
        }
      }
      if (hit.targetId === meId) {
        setDamageKey((k) => k + 1);
        if (hit.eliminated) {
          setEmp(null);
          audio.eliminated();
          haptics.elimination();
        } else {
          audio.hitTaken();
          haptics.hitTaken();
          if (hit.shieldBroken) audio.shieldBreak();
        }
      }
      if (hit.eliminated) {
        setFeed((f) => [...f, hit].slice(-FEED_LENGTH));
        later(() => setFeed((f) => f.filter((x) => x.id !== hit.id)), FEED_MS);
      }
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, [subscribe, meId]);

  const previousPhase = useRef(phase);
  useEffect(() => {
    const started = previousPhase.current === 'COUNTDOWN' && phase === 'PLAYING';
    previousPhase.current = phase;
    if (!started) return;
    audio.countdown(0);
    setShowGo(true);
    const id = setTimeout(() => setShowGo(false), 900);
    return () => clearTimeout(id);
  }, [phase]);

  const reloading = me.reloadUntil > 0;
  const reloadMs = WEAPONS[me.weapon].reloadMs;
  useEffect(() => {
    if (reloading) audio.reload(reloadMs);
  }, [reloading, reloadMs]);

  return { effectsRef, feed, damageKey, emp, showGo };
}
