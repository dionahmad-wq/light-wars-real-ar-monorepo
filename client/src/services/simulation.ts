import type { Player } from '../types/index.js';
import type { Box } from './colorMatcher.js';
import type { FrameSource } from './cvEngine.js';
import { COLOR_HEX } from './palette.js';

interface Dummy {
  player: Player;
  speed: number;
  phase: number;
  range: number;
  centerX: number;
  depth: number;
  box: Box;
}

const YAW_RANGE = 1.5;
const PITCH_RANGE = 0.45;

/**
 * Desktop-Ersatz für die Kamera: zeichnet eine Sci-Fi-Halle mit laufenden Dummies in den
 * Spielerfarben. Die Farberkennung liest danach echte Pixel aus diesem Canvas, durchläuft
 * also denselben Code wie beim Kamerabild.
 */
export class SimulationScene implements FrameSource {
  private readonly ctx: CanvasRenderingContext2D;
  private dummies = new Map<string, Dummy>();
  private yaw = 0;
  private pitch = 0;

  constructor(readonly element: HTMLCanvasElement) {
    const ctx = element.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D ist nicht verfügbar.');
    this.ctx = ctx;
  }

  size(): { width: number; height: number } {
    return { width: this.element.width, height: this.element.height };
  }

  isReady(): boolean {
    return this.element.width > 0 && this.element.height > 0;
  }

  detect(): Promise<Box[]> {
    return Promise.resolve([...this.dummies.values()].filter((d) => d.player.alive && d.box.width > 0).map((d) => ({ ...d.box })));
  }

  resize(width: number, height: number): void {
    if (this.element.width !== width) this.element.width = width;
    if (this.element.height !== height) this.element.height = height;
  }

  setPlayers(players: readonly Player[]): void {
    const next = new Map<string, Dummy>();
    players.forEach((player, i) => {
      const existing = this.dummies.get(player.id);
      if (existing) {
        existing.player = player;
        next.set(player.id, existing);
        return;
      }
      const slot = players.length === 1 ? 0 : (i / (players.length - 1)) * 2 - 1;
      next.set(player.id, {
        player,
        speed: 0.35 + (i % 3) * 0.14,
        phase: i * 2.1,
        range: 0.28 + (i % 2) * 0.12,
        centerX: slot * 0.85,
        depth: 1 + (i % 3) * 0.45,
        box: { x: 0, y: 0, width: 0, height: 0 },
      });
    });
    this.dummies = next;
  }

  /** Mausposition, jeweils −1 bis 1 relativ zur Bildmitte. */
  aimAt(x: number, y: number): void {
    this.yaw = clamp(x, -1, 1) * YAW_RANGE;
    this.pitch = clamp(y, -1, 1) * PITCH_RANGE;
  }

  /** Wischbewegung relativ zur Bildgröße. */
  pan(dx: number, dy: number): void {
    this.yaw = clamp(this.yaw - dx * 1.6, -YAW_RANGE, YAW_RANGE);
    this.pitch = clamp(this.pitch - dy * 0.8, -PITCH_RANGE, PITCH_RANGE);
  }

  render(now: number): void {
    const { ctx } = this;
    const { width: w, height: h } = this.size();
    if (!w || !h) return;
    const horizon = h * (0.44 - this.pitch);
    this.drawArena(w, h, horizon);

    const sorted = [...this.dummies.values()].sort((a, b) => b.depth - a.depth);
    for (const d of sorted) {
      const x = d.centerX + Math.sin((now / 1000) * d.speed + d.phase) * d.range;
      const height = (h * 0.62) / d.depth;
      const width = height * 0.42;
      const cx = w / 2 + (x - this.yaw) * Math.min(w, h * 1.4) * (1.15 / Math.sqrt(d.depth));
      const feet = horizon + (h * 0.46) / d.depth;
      d.box = { x: cx - width / 2, y: feet - height, width, height };
      if (cx + width < 0 || cx - width > w) d.box.width = 0;
      else this.drawDummy(d, now, cx, feet, width, height);
    }
    ctx.globalAlpha = 1;
  }

  private drawArena(w: number, h: number, horizon: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#070a08';
    ctx.fillRect(0, 0, w, h);
    const glow = ctx.createLinearGradient(0, horizon - h * 0.25, 0, horizon + h * 0.1);
    glow.addColorStop(0, 'rgba(216,255,62,0)');
    glow.addColorStop(0.7, 'rgba(216,255,62,0.10)');
    glow.addColorStop(1, 'rgba(216,255,62,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, horizon - h * 0.25, w, h * 0.35);

    ctx.strokeStyle = 'rgba(190,214,170,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const vanishX = w / 2 - this.yaw * w * 0.35;
    for (let i = -16; i <= 16; i++) {
      ctx.moveTo(vanishX + i * w * 0.02, horizon);
      ctx.lineTo(vanishX + i * w * 0.32, horizon + h);
    }
    for (let i = 1; i <= 12; i++) {
      const y = horizon + h * 0.9 * Math.pow(i / 12, 2.4);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    // Pfeiler im Hintergrund geben beim Schwenken Orientierung.
    for (let i = -7; i <= 7; i++) {
      const x = w / 2 + (i * 0.4 - this.yaw) * w * 0.6;
      ctx.rect(x - w * 0.012, horizon - h * 0.3, w * 0.024, h * 0.3);
    }
    ctx.stroke();
  }

  private drawDummy(d: Dummy, now: number, cx: number, feet: number, width: number, height: number): void {
    const { ctx } = this;
    const top = feet - height;
    const color = COLOR_HEX[d.player.color];
    const stride = Math.sin((now / 1000) * d.speed * 9 + d.phase) * width * 0.16;
    ctx.globalAlpha = d.player.alive ? 1 : 0.18;

    ctx.strokeStyle = '#2b332d';
    ctx.lineCap = 'round';
    ctx.lineWidth = width * 0.24;
    line(ctx, cx - width * 0.12, top + height * 0.6, cx - width * 0.14 + stride, feet - width * 0.12);
    line(ctx, cx + width * 0.12, top + height * 0.6, cx + width * 0.14 - stride, feet - width * 0.12);
    ctx.lineWidth = width * 0.17;
    ctx.strokeStyle = '#3a443c';
    line(ctx, cx - width * 0.38, top + height * 0.25, cx - width * 0.4 - stride * 0.4, top + height * 0.52);
    line(ctx, cx + width * 0.38, top + height * 0.25, cx + width * 0.4 + stride * 0.4, top + height * 0.52);

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(cx - width * 0.33, top + height * 0.19, width * 0.66, height * 0.43, width * 0.12);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(cx - width * 0.04, top + height * 0.21, width * 0.08, height * 0.39);

    ctx.fillStyle = '#4a564c';
    ctx.beginPath();
    ctx.arc(cx, top + height * 0.095, height * 0.085, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(cx - height * 0.06, top + height * 0.075, height * 0.12, height * 0.025);
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
