import { CHARGE_MS, DRONES, type Drone, type DroneGame, type DroneKind } from './droneGame.js';
import { direction, project, type Pose } from './pose.js';

const ACCENT: Readonly<Record<DroneKind, string>> = {
  scout: '#19e3ff',
  hunter: '#ffd60a',
  heavy: '#ff9330',
  boss: '#d8ff3e',
};
const DANGER = '#ff3347';
const BLAST_MS = 600;
const BOLT_MS = 260;

export interface DroneEffects {
  blasts: Array<{ azimuth: number; elevation: number; distance: number; radius: number; at: number }>;
  bolts: Array<{ azimuth: number; elevation: number; distance: number; at: number }>;
}

export function renderDrones(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  game: DroneGame,
  pose: Pose,
  effects: DroneEffects,
  hasCamera: boolean,
  lockedId: number | null,
): void {
  ctx.clearRect(0, 0, width, height);
  if (!hasCamera) drawRoom(ctx, width, height, pose);

  const placed = [...game.drones]
    .sort((a, b) => b.distance - a.distance)
    .map((drone) => ({ drone, at: locate(drone, pose, width, height, bob(drone, game.time)) }));
  for (const { drone, at } of placed) {
    const radius = DRONES[drone.kind].radius * at.scale;
    if (at.scale > 0 && at.x > -radius * 2 && at.x < width + radius * 2 && at.y > -radius * 2 && at.y < height + radius * 2) {
      drawDrone(ctx, drone, at.x, at.y, radius, game, drone.id === lockedId);
    }
  }

  effects.blasts = effects.blasts.filter((b) => game.time - b.at < BLAST_MS);
  for (const b of effects.blasts) {
    const at = locate(b, pose, width, height);
    if (at.scale > 0) drawBlast(ctx, at.x, at.y, b.radius * at.scale, (game.time - b.at) / BLAST_MS);
  }
  effects.bolts = effects.bolts.filter((b) => game.time - b.at < BOLT_MS);
  for (const b of effects.bolts) {
    const at = locate(b, pose, width, height);
    if (at.scale > 0) drawBolt(ctx, at.x, at.y, width, height, (game.time - b.at) / BOLT_MS);
  }
  for (const { drone, at } of placed) drawPointer(ctx, drone, at, width, height);
}

function locate(
  o: { azimuth: number; elevation: number; distance: number },
  pose: Pose,
  width: number,
  height: number,
  lift = 0,
): ReturnType<typeof project> {
  const d = direction(o.azimuth, o.elevation);
  return project({ x: d.x * o.distance, y: d.y * o.distance, z: d.z * o.distance + lift }, pose, width, height);
}

const bob = (drone: Drone, time: number): number => Math.sin(time / 420 + drone.id * 1.7) * 0.04;

function drawDrone(
  ctx: CanvasRenderingContext2D,
  drone: Drone,
  x: number,
  y: number,
  r: number,
  game: DroneGame,
  locked: boolean,
): void {
  const charging = drone.chargeEndsAt > 0;
  const charge = charging ? 1 - (drone.chargeEndsAt - game.time) / CHARGE_MS : 0;
  const color = charging ? DANGER : ACCENT[drone.kind];
  const flash = game.time - drone.lastHitAt < 90;

  ctx.save();
  ctx.translate(x, y);
  ctx.save();
  // In Flugrichtung neigen; unter EMP trudelt die Drohne.
  const lean = Math.max(-1, Math.min(1, (drone.goal.azimuth - drone.azimuth) * 3));
  ctx.rotate(game.frozen ? Math.sin(game.time / 60 + drone.id) * 0.35 : lean * 0.2);

  // Arme und Rotoren
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (const back of [0, 1]) {
      const rx = side * r * (back ? 0.62 : 0.86);
      const ry = -r * (back ? 0.42 : 0.24);
      ctx.strokeStyle = back ? '#1b211d' : '#2c352f';
      ctx.lineWidth = r * 0.1;
      ctx.beginPath();
      ctx.moveTo(side * r * 0.25, 0);
      ctx.lineTo(rx, ry);
      ctx.stroke();
      ctx.fillStyle = 'rgba(210,225,215,0.28)';
      ctx.beginPath();
      ctx.ellipse(rx, ry - r * 0.07, r * 0.4, r * 0.075, 0, 0, Math.PI * 2);
      ctx.fill();
      const blade = Math.cos(game.time / 23 + drone.id + side + back) * r * 0.38;
      ctx.strokeStyle = 'rgba(240,245,240,0.8)';
      ctx.lineWidth = Math.max(1, r * 0.035);
      ctx.beginPath();
      ctx.moveTo(rx - blade, ry - r * 0.07);
      ctx.lineTo(rx + blade, ry - r * 0.07);
      ctx.stroke();
    }
  }

  // Rumpf mit Licht von oben
  const hull = ctx.createLinearGradient(0, -r * 0.4, 0, r * 0.45);
  hull.addColorStop(0, flash ? '#ffffff' : '#7d8a80');
  hull.addColorStop(0.45, flash ? '#ffffff' : '#38423b');
  hull.addColorStop(1, flash ? '#dfe5df' : '#141916');
  ctx.fillStyle = hull;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = Math.max(1, r * 0.04);
  ctx.beginPath();
  ctx.moveTo(-r * 0.56, -r * 0.04);
  ctx.lineTo(-r * 0.3, -r * 0.33);
  ctx.lineTo(r * 0.3, -r * 0.33);
  ctx.lineTo(r * 0.56, -r * 0.04);
  ctx.lineTo(r * 0.27, r * 0.4);
  ctx.lineTo(-r * 0.27, r * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Auge
  ctx.fillStyle = '#050706';
  ctx.beginPath();
  ctx.arc(0, r * 0.02, r * 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = color;
  ctx.shadowBlur = r * (0.35 + charge * 0.9);
  ctx.fillStyle = game.frozen ? '#4a564c' : color;
  ctx.beginPath();
  ctx.arc(0, r * 0.02, r * (0.13 + charge * 0.13), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (charging) {
    // Schließender Warnring: ist er zu, feuert die Drohne.
    ctx.strokeStyle = DANGER;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.25, -Math.PI / 2, -Math.PI / 2 + charge * Math.PI * 2);
    ctx.stroke();
  }
  if (locked) {
    const s = r * 1.15;
    for (const [stroke, lineWidth] of [['rgba(0,0,0,0.65)', 7], ['#ffffff', 3]] as const) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        ctx.moveTo(sx * s, sy * s * 0.6);
        ctx.lineTo(sx * s, sy * s);
        ctx.lineTo(sx * s * 0.6, sy * s);
      }
      ctx.stroke();
    }
  }
  const { hp } = DRONES[drone.kind];
  if (drone.hp < hp) {
    const w = Math.max(34, r * 1.4);
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(-w / 2 - 1, -r * 1.02 - 1, w + 2, 7);
    ctx.fillStyle = ACCENT[drone.kind];
    ctx.fillRect(-w / 2, -r * 1.02, (w * drone.hp) / hp, 5);
  }
  ctx.restore();
}

function drawBlast(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number): void {
  ctx.save();
  ctx.globalAlpha = 1 - t;
  const size = r * (0.8 + t * 1.8);
  const fire = ctx.createRadialGradient(x, y, 0, x, y, size);
  fire.addColorStop(0, '#ffffff');
  fire.addColorStop(0.3, '#ffd27a');
  fire.addColorStop(0.65, 'rgba(255,90,40,0.75)');
  fire.addColorStop(1, 'rgba(255,60,30,0)');
  ctx.fillStyle = fire;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1a1f1b';
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.4;
    const reach = r * t * (1.4 + (i % 3) * 0.7);
    const chip = r * 0.13 * (1 - t * 0.5);
    ctx.fillRect(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach + r * t * t * 1.5, chip, chip);
  }
  ctx.restore();
}

function drawBolt(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: number): void {
  const end = { x: w / 2, y: h * 0.96 };
  ctx.save();
  ctx.globalAlpha = 1 - t;
  ctx.lineCap = 'round';
  ctx.strokeStyle = DANGER;
  ctx.shadowColor = DANGER;
  ctx.shadowBlur = 22;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}

/** Pfeil am Rand zeigt, wohin man sich drehen muss. */
function drawPointer(
  ctx: CanvasRenderingContext2D,
  drone: Drone,
  at: { x: number; y: number; scale: number },
  w: number,
  h: number,
): void {
  const margin = 34;
  if (at.scale > 0 && at.x > 0 && at.x < w && at.y > 0 && at.y < h) return;
  const dx = at.x - w / 2;
  // Hinter dem Rücken zählt nur links oder rechts.
  const dy = at.scale > 0 ? at.y - h / 2 : 0;
  const factor = Math.min((w / 2 - margin) / Math.max(1, Math.abs(dx)), (h * 0.25) / Math.max(1, Math.abs(dy)));
  ctx.save();
  ctx.translate(w / 2 + dx * factor, h / 2 + dy * factor);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillStyle = drone.chargeEndsAt > 0 ? DANGER : ACCENT[drone.kind];
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 3;
  const s = drone.chargeEndsAt > 0 ? 1.5 : 1;
  ctx.beginPath();
  ctx.moveTo(16 * s, 0);
  ctx.lineTo(-8 * s, -12 * s);
  ctx.lineTo(-3 * s, 0);
  ctx.lineTo(-8 * s, 12 * s);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

/** Ersatzraum ohne Kamera: Bodenraster und Pfeiler rundherum zur Orientierung. */
function drawRoom(ctx: CanvasRenderingContext2D, w: number, h: number, pose: Pose): void {
  ctx.fillStyle = '#090d0a';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(190,214,170,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const segment = (a: [number, number, number], b: [number, number, number]): void => {
    const p = project({ x: a[0], y: a[1], z: a[2] }, pose, w, h);
    const q = project({ x: b[0], y: b[1], z: b[2] }, pose, w, h);
    if (p.scale <= 0 || q.scale <= 0) return;
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
  };
  for (let i = -8; i <= 8; i++) {
    for (let j = -8; j < 8; j++) {
      segment([i, j, -1.5], [i, j + 1, -1.5]);
      segment([j, i, -1.5], [j + 1, i, -1.5]);
    }
  }
  for (let i = -8; i <= 8; i += 2) {
    for (const wall of [-8, 8]) {
      segment([i, wall, -1.5], [i, wall, 4]);
      segment([wall, i, -1.5], [wall, i, 4]);
    }
  }
  ctx.stroke();
}
