import type { WeaponId } from '../types/index.js';

const MUTE_KEY = 'lightwars.muted';

interface ToneOptions {
  type?: OscillatorType;
  from: number;
  to?: number;
  duration: number;
  gain?: number;
  delay?: number;
  attack?: number;
}

interface NoiseOptions {
  duration: number;
  gain?: number;
  delay?: number;
  filter?: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
}

/** Alle Sounds entstehen zur Laufzeit aus Oszillatoren und Rauschen, ohne Audiodateien. */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = readMuted();
  private listeners = new Set<() => void>();

  /** Muss synchron in einer Nutzergeste laufen, sonst bleibt iOS Safari stumm. */
  unlock = (): void => {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(limiter).connect(this.ctx.destination);
      this.noiseBuffer = createNoise(this.ctx);

      const silent = this.ctx.createBufferSource();
      silent.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      silent.connect(this.ctx.destination);
      silent.start();
    }
    // iOS setzt den Kontext nach Anrufen oder App-Wechsel auf „interrupted“.
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  };

  /** Jede Berührung entsperrt bei Bedarf erneut. */
  installUnlock(): () => void {
    const events = ['pointerdown', 'touchend', 'keydown'] as const;
    for (const e of events) window.addEventListener(e, this.unlock, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, this.unlock);
    };
  }

  isMuted = (): boolean => this.muted;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  toggleMute = (): void => {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // Privater Modus: Einstellung gilt nur für diese Sitzung.
    }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.01);
    this.listeners.forEach((l) => l());
  };

  shot(weapon: WeaponId): void {
    if (weapon === 'pulse') {
      this.tone({ type: 'sawtooth', from: 1700, to: 240, duration: 0.14, gain: 0.3 });
      this.tone({ type: 'square', from: 2500, to: 600, duration: 0.06, gain: 0.12 });
    } else if (weapon === 'scatter') {
      this.noise({ duration: 0.28, from: 3200, to: 260, gain: 0.7 });
      this.tone({ type: 'square', from: 210, to: 48, duration: 0.24, gain: 0.35 });
    } else {
      // Kurzes Aufladen, dann die Entladung. Der Treffer selbst zählt sofort.
      this.tone({ type: 'sawtooth', from: 180, to: 2600, duration: 0.13, gain: 0.16, attack: 0.08 });
      this.tone({ type: 'sawtooth', from: 900, to: 42, duration: 0.6, gain: 0.45, delay: 0.12 });
      this.noise({ duration: 0.45, from: 5000, to: 180, gain: 0.4, delay: 0.12 });
    }
  }

  empty(): void {
    this.tone({ type: 'square', from: 190, to: 130, duration: 0.05, gain: 0.2 });
  }

  reload(durationMs: number): void {
    const total = durationMs / 1000;
    this.noise({ duration: 0.05, from: 2200, gain: 0.4, filter: 'bandpass', q: 5 });
    this.tone({ type: 'triangle', from: 220, to: 720, duration: total * 0.7, gain: 0.1, delay: 0.1, attack: 0.08 });
    this.noise({ duration: 0.06, from: 3400, gain: 0.5, filter: 'bandpass', q: 6, delay: total - 0.08 });
  }

  lockOn(): void {
    this.tone({ type: 'square', from: 1350, duration: 0.035, gain: 0.08 });
    this.tone({ type: 'square', from: 1800, duration: 0.05, gain: 0.08, delay: 0.055 });
  }

  hitmarker(): void {
    this.tone({ type: 'triangle', from: 2100, to: 1500, duration: 0.06, gain: 0.4 });
  }

  headshot(): void {
    this.tone({ type: 'sine', from: 2700, duration: 0.3, gain: 0.35 });
    this.tone({ type: 'sine', from: 4050, duration: 0.22, gain: 0.18 });
    this.tone({ type: 'triangle', from: 1500, to: 900, duration: 0.07, gain: 0.35 });
  }

  hitTaken(): void {
    this.tone({ type: 'sine', from: 170, to: 48, duration: 0.2, gain: 0.7 });
    this.noise({ duration: 0.1, from: 900, to: 200, gain: 0.35 });
  }

  shieldBreak(): void {
    this.noise({ duration: 0.4, from: 7000, to: 900, gain: 0.45, filter: 'bandpass', q: 1.5 });
    [2400, 1900, 1300].forEach((f, i) => this.tone({ type: 'triangle', from: f, to: f * 0.5, duration: 0.2, gain: 0.2, delay: i * 0.05 }));
  }

  elimination(): void {
    [392, 523, 784].forEach((f, i) => this.tone({ type: 'square', from: f, duration: 0.13, gain: 0.18, delay: i * 0.08 }));
  }

  eliminated(): void {
    this.tone({ type: 'sawtooth', from: 440, to: 36, duration: 0.9, gain: 0.4 });
    this.noise({ duration: 0.7, from: 1500, to: 90, gain: 0.35 });
  }

  respawn(): void {
    this.tone({ type: 'triangle', from: 220, to: 880, duration: 0.35, gain: 0.3, attack: 0.05 });
  }

  empFired(): void {
    this.tone({ type: 'sine', from: 90, to: 1500, duration: 0.3, gain: 0.3 });
    this.noise({ duration: 0.3, from: 400, to: 6000, gain: 0.3 });
  }

  /** Störton für das getroffene Ziel. */
  empReceived(durationMs: number): void {
    const { ctx, master } = this;
    if (!ctx || !master || ctx.state !== 'running') return;
    const start = ctx.currentTime;
    const end = start + durationMs / 1000;
    const carrier = ctx.createOscillator();
    const wobble = ctx.createOscillator();
    const wobbleDepth = ctx.createGain();
    const gain = ctx.createGain();
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(1150, start);
    carrier.frequency.linearRampToValueAtTime(330, end);
    wobble.type = 'square';
    wobble.frequency.value = 23;
    wobbleDepth.gain.value = 260;
    wobble.connect(wobbleDepth).connect(carrier.frequency);
    gain.gain.setValueAtTime(0.22, start);
    gain.gain.exponentialRampToValueAtTime(0.001, end);
    carrier.connect(gain).connect(master);
    carrier.start(start);
    wobble.start(start);
    carrier.stop(end);
    wobble.stop(end);
    this.noise({ duration: durationMs / 1000, from: 5000, to: 700, gain: 0.25, filter: 'bandpass', q: 0.8 });
  }

  /** Warnton: eine Drohne lädt ihren Schuss. */
  droneCharge(): void {
    this.tone({ type: 'square', from: 320, to: 1250, duration: 1.1, gain: 0.09, attack: 0.05 });
  }

  droneShot(): void {
    this.tone({ type: 'sawtooth', from: 900, to: 110, duration: 0.2, gain: 0.3 });
  }

  explosion(): void {
    this.noise({ duration: 0.55, from: 2600, to: 90, gain: 0.8 });
    this.tone({ type: 'sine', from: 130, to: 34, duration: 0.45, gain: 0.7 });
  }

  countdown(step: number): void {
    if (step > 0) {
      this.tone({ type: 'square', from: 440, duration: 0.14, gain: 0.22 });
      return;
    }
    this.tone({ type: 'square', from: 880, duration: 0.5, gain: 0.22 });
    this.tone({ type: 'square', from: 1320, duration: 0.5, gain: 0.12 });
  }

  private tone({ type = 'sine', from, to = from, duration, gain = 0.3, delay = 0, attack = 0.003 }: ToneOptions): void {
    const { ctx, master } = this;
    if (!ctx || !master || ctx.state !== 'running') return;
    const start = ctx.currentTime + delay;
    const end = start + duration;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, end);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(env).connect(master);
    osc.start(start);
    osc.stop(end + 0.02);
  }

  private noise({ duration, gain = 0.3, delay = 0, filter = 'lowpass', from, to = from, q = 0.7 }: NoiseOptions): void {
    const { ctx, master, noiseBuffer } = this;
    if (!ctx || !master || !noiseBuffer || ctx.state !== 'running') return;
    const start = ctx.currentTime + delay;
    const end = start + duration;
    const source = ctx.createBufferSource();
    const biquad = ctx.createBiquadFilter();
    const env = ctx.createGain();
    source.buffer = noiseBuffer;
    source.loop = true;
    biquad.type = filter;
    biquad.Q.value = q;
    biquad.frequency.setValueAtTime(from, start);
    if (to !== from) biquad.frequency.exponentialRampToValueAtTime(to, end);
    env.gain.setValueAtTime(gain, start);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    source.connect(biquad).connect(env).connect(master);
    source.start(start);
    source.stop(end + 0.02);
  }
}

function createNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export const audio = new AudioEngine();
