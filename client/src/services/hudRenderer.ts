import type { AnalysedFrame, Target } from '../hooks/usePersonDetector.js';
import { WEAPONS, type WeaponId } from '../types/index.js';
import { torsoRegion, type Box } from './colorMatcher.js';
import { COLOR_HEX } from './palette.js';

export interface ShotEffect {
  weapon: WeaponId;
  at: number;
}

export interface HitEffect {
  damage: number;
  headshot: boolean;
  eliminated: boolean;
  at: number;
}

export interface HudEffects {
  shots: ShotEffect[];
  hits: HitEffect[];
}

const SHOT_MS: Readonly<Record<WeaponId, number>> = { pulse: 120, scatter: 170, rail: 340 };
const HIT_MS = 650;
const FRAME_STALE_MS = 600;

/** Rechnet Kamerakoordinaten in Bildschirmkoordinaten um (entspricht CSS object-fit: cover). */
function coverTransform(frame: AnalysedFrame, width: number, height: number): (box: Box) => Box {
  const scale = Math.max(width / frame.width, height / frame.height);
  const dx = (width - frame.width * scale) / 2;
  const dy = (height - frame.height * scale) / 2;
  return (b) => ({ x: b.x * scale + dx, y: b.y * scale + dy, width: b.width * scale, height: b.height * scale });
}

export function renderHud(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: AnalysedFrame | null,
  effects: HudEffects,
  now: number,
): void {
  ctx.clearRect(0, 0, width, height);
  const fresh = frame !== null && now - frame.at < FRAME_STALE_MS ? frame : null;
  if (fresh) {
    const toScreen = coverTransform(fresh, width, height);
    fresh.targets.forEach((t, i) => drawTarget(ctx, t, toScreen(t.box), i === fresh.lockIndex));
  }
  const locked = fresh?.targets[fresh.lockIndex];
  const lockColor = locked?.status === 'enemy' ? targetColor(locked) : null;
  drawCombatEffects(ctx, width, height, effects, now, lockColor, fresh?.lock?.headshot ?? false);
}

/** Strahlen, Fadenkreuz und Hitmarker; auch vom Solo-Modus benutzt. */
export function drawCombatEffects(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  effects: HudEffects,
  now: number,
  lockColor: string | null,
  critical: boolean,
): void {
  effects.shots = effects.shots.filter((s) => now - s.at < SHOT_MS[s.weapon]);
  effects.hits = effects.hits.filter((h) => now - h.at < HIT_MS);
  for (const s of effects.shots) drawShot(ctx, s, width, height, (now - s.at) / SHOT_MS[s.weapon]);
  drawCrosshair(ctx, width / 2, height / 2, lockColor, critical);
  effects.hits.forEach((h) => drawHit(ctx, h, width / 2, height / 2, (now - h.at) / HIT_MS));
}

function targetColor(target: Target): string {
  if (target.status === 'foreign' || target.status === 'unclear' || target.status === 'ambiguous') return '#c9d1c6';
  return target.match.color ? COLOR_HEX[target.match.color] : '#ffffff';
}

function drawTarget(ctx: CanvasRenderingContext2D, target: Target, box: Box, locked: boolean): void {
  const color = targetColor(target);
  const active = target.status === 'enemy';
  const arm = Math.min(box.width, box.height) * (locked ? 0.28 : 0.18);
  ctx.save();
  ctx.globalAlpha = locked ? 1 : active ? 0.75 : 0.4;
  // Dunkle Kontur, damit die Klammern auch vor hellem Himmel lesbar bleiben.
  for (const [stroke, lineWidth] of [
    ['rgba(0,0,0,0.65)', locked ? 8 : 5],
    [color, locked ? 4 : 2],
  ] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [
      [box.x, box.y, 1, 1],
      [box.x + box.width, box.y, -1, 1],
      [box.x + box.width, box.y + box.height, -1, -1],
      [box.x, box.y + box.height, 1, -1],
    ] as const) {
      ctx.moveTo(cx + arm * sx, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + arm * sy);
    }
    ctx.stroke();
  }
  if (locked) {
    const torso = torsoRegion(box);
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(torso.x, torso.y, torso.width, torso.height);
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(box.x + box.width * 0.2, box.y + box.height * 0.18);
    ctx.lineTo(box.x + box.width * 0.8, box.y + box.height * 0.18);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number, lockColor: string | null, headshot: boolean): void {
  const locked = lockColor !== null;
  const gap = locked ? 9 : 15;
  const color = locked && headshot ? '#d8ff3e' : (lockColor ?? '#ffffff');
  ctx.save();
  for (const [stroke, lineWidth] of [
    ['rgba(0,0,0,0.7)', 5],
    [color, 2.5],
  ] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      ctx.moveTo(x + dx * gap, y + dy * gap);
      ctx.lineTo(x + dx * (gap + 13), y + dy * (gap + 13));
    }
    if (locked) {
      ctx.moveTo(x + 30, y);
      ctx.arc(x, y, 30, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  ctx.restore();
}

function drawShot(ctx: CanvasRenderingContext2D, shot: ShotEffect, w: number, h: number, t: number): void {
  const { beamColor, beamWidth } = WEAPONS[shot.weapon];
  const fade = 1 - t;
  const from = { x: w / 2, y: h * 1.02 };
  const to = { x: w / 2, y: h / 2 };
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.shadowColor = beamColor;
  ctx.shadowBlur = shot.weapon === 'rail' ? 40 : 18;
  ctx.globalAlpha = fade;
  ctx.strokeStyle = beamColor;

  if (shot.weapon === 'scatter') {
    const flash = ctx.createRadialGradient(to.x, to.y, 0, to.x, to.y, Math.min(w, h) * 0.38);
    flash.addColorStop(0, 'rgba(255,190,110,0.85)');
    flash.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = flash;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = beamWidth;
    ctx.beginPath();
    for (let i = -4; i <= 4; i++) {
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x + i * Math.min(w, h) * 0.055, to.y + (Math.abs(i) % 2) * h * 0.04 - h * 0.02);
    }
    ctx.stroke();
  } else {
    ctx.lineWidth = beamWidth * (shot.weapon === 'rail' ? 0.4 + fade * 0.9 : 1);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.2, ctx.lineWidth * 0.3);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHit(ctx: CanvasRenderingContext2D, hit: HitEffect, x: number, y: number, t: number): void {
  const color = hit.eliminated ? '#ff3347' : hit.headshot ? '#d8ff3e' : '#ffffff';
  const inner = 11 + t * 8;
  const outer = inner + (hit.headshot || hit.eliminated ? 20 : 14);
  ctx.save();
  ctx.globalAlpha = 1 - t;
  ctx.strokeStyle = color;
  ctx.lineWidth = hit.eliminated ? 5 : 3.5;
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  for (const [dx, dy] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ] as const) {
    ctx.moveTo(x + dx * inner, y + dy * inner);
    ctx.lineTo(x + dx * outer, y + dy * outer);
  }
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = `700 ${hit.headshot ? 30 : 24}px 'Chakra Petch', sans-serif`;
  ctx.fillText(`${hit.damage}`, x + 40, y - 26 - t * 26);
  ctx.restore();
}
