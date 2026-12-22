import { RULES, type PlayerColor } from '../types/index.js';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Hsv {
  /** 0–360 */
  h: number;
  /** 0–1 */
  s: number;
  /** 0–1 */
  v: number;
}

export type ColorStatus =
  /** Eine Spielerfarbe dominiert klar. */
  | 'match'
  /** Zwei Spielerfarben liegen fast gleichauf. */
  | 'ambiguous'
  /** Zu dunkel oder zu farblos, zum Beispiel im Schatten. */
  | 'unclear'
  /** Klar farbig, aber in keiner Farbe, die im Raum mitspielt. */
  | 'foreign';

export interface ColorMatch {
  status: ColorStatus;
  color: PlayerColor | null;
  /** Anteil der Farbe an allen farbigen Pixeln, 0–1. */
  confidence: number;
}

export interface Candidate {
  id: string;
  color: PlayerColor;
  isEnemy: boolean;
}

export type TargetResolution =
  | { kind: 'player'; playerId: string; viaFallback: boolean }
  | { kind: 'ambiguous' | 'unclear' | 'foreign' };

const HEAD_ZONE = 0.18;
const MIN_SATURATION = 0.3;
const MIN_VALUE = 0.18;
/** Mindestanteil farbiger Pixel, sonst gilt der Torso als unklar. */
const MIN_CHROMATIC_SHARE = 0.15;
const MIN_COLOR_SHARE = 0.35;
const FOREIGN_SHARE = 0.55;
const AMBIGUITY_RATIO = 0.6;

/** Farbton-Bereiche in Grad. 15–37° (Orange/Haut) bleibt absichtlich unbelegt. */
const HUE_RANGES: ReadonlyArray<readonly [PlayerColor, number, number]> = [
  ['red', 340, 360],
  ['red', 0, 14],
  ['yellow', 38, 72],
  ['green', 73, 160],
  ['cyan', 161, 198],
  ['blue', 199, 252],
  ['purple', 253, 325],
];

export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max / 255 };
}

export function hueToColor(hue: number): PlayerColor | null {
  const h = Math.round(hue) % 360;
  return HUE_RANGES.find(([, from, to]) => h >= from && h <= to)?.[0] ?? null;
}

/** Torso: vertikal 20–60 %, horizontal 25–75 % der Personen-Box. */
export function torsoRegion(box: Box): Box {
  return {
    x: box.x + box.width * 0.25,
    y: box.y + box.height * 0.2,
    width: box.width * 0.5,
    height: box.height * 0.4,
  };
}

/** Kopfzone: die obersten 18 % der Personen-Box. */
export function isHeadshot(box: Box, aimX: number, aimY: number): boolean {
  return aimX >= box.x && aimX <= box.x + box.width && aimY >= box.y && aimY <= box.y + box.height * HEAD_ZONE;
}

export function damageFor(baseDamage: number, headshot: boolean): number {
  return Math.round(baseDamage * (headshot ? RULES.headshotMultiplier : 1));
}

/**
 * Bestimmt die dominante Farbe eines RGBA-Pixelblocks. Schwarz, Weiß und Grau werden
 * verworfen, der Rest zählt gewichtet nach Sättigung × Helligkeit.
 */
export function matchTorsoColor(rgba: Uint8ClampedArray, activeColors: ReadonlySet<PlayerColor>): ColorMatch {
  const scores = new Map<PlayerColor, number>();
  let chromaticPixels = 0;
  let totalWeight = 0;
  const pixelCount = rgba.length / 4;

  for (let i = 0; i < rgba.length; i += 4) {
    const { h, s, v } = rgbToHsv(rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0);
    if (s < MIN_SATURATION || v < MIN_VALUE) continue;
    const weight = s * v;
    chromaticPixels += 1;
    totalWeight += weight;
    const color = hueToColor(h);
    if (color) scores.set(color, (scores.get(color) ?? 0) + weight);
  }

  if (pixelCount === 0 || chromaticPixels / pixelCount < MIN_CHROMATIC_SHARE) {
    return { status: 'unclear', color: null, confidence: 0 };
  }
  const ranked = [...scores.entries()]
    .map(([color, weight]) => ({ color, share: weight / totalWeight }))
    .sort((a, b) => b.share - a.share);
  const active = ranked.filter((r) => activeColors.has(r.color));
  const best = active[0];
  const second = active[1];

  if (!best || best.share < MIN_COLOR_SHARE) {
    const foreign = ranked.find((r) => !activeColors.has(r.color));
    const isForeign = foreign !== undefined && foreign.share >= FOREIGN_SHARE;
    return { status: isForeign ? 'foreign' : 'unclear', color: null, confidence: best?.share ?? 0 };
  }
  if (second && second.share >= best.share * AMBIGUITY_RATIO) {
    return { status: 'ambiguous', color: null, confidence: best.share };
  }
  return { status: 'match', color: best.color, confidence: best.share };
}

/**
 * Ordnet eine Farberkennung einem Mitspieler zu. Ist im Raum nur ein einziger Gegner,
 * reicht im 1v1 auch eine unklare Farbe (Schatten, Gegenlicht). Eine eindeutig fremde
 * Farbe gilt dagegen immer als Passant.
 */
export function resolveTarget(match: ColorMatch, candidates: readonly Candidate[]): TargetResolution {
  if (match.status === 'match') {
    const owners = candidates.filter((c) => c.color === match.color);
    const [owner] = owners;
    if (owner && owners.length === 1) return { kind: 'player', playerId: owner.id, viaFallback: false };
    return { kind: owners.length > 1 ? 'ambiguous' : 'foreign' };
  }
  const [only] = candidates;
  if (match.status !== 'foreign' && candidates.length === 1 && only?.isEnemy) {
    return { kind: 'player', playerId: only.id, viaFallback: true };
  }
  return { kind: match.status };
}

const SAMPLE_SIZE = 24;
let sampler: CanvasRenderingContext2D | null = null;

/** Liest den Torso-Ausschnitt verkleinert aus Video oder Canvas. */
export function sampleTorso(
  source: HTMLVideoElement | HTMLCanvasElement,
  box: Box,
  frameWidth: number,
  frameHeight: number,
): Uint8ClampedArray | null {
  const torso = torsoRegion(box);
  const x = Math.max(0, torso.x);
  const y = Math.max(0, torso.y);
  const width = Math.min(frameWidth, torso.x + torso.width) - x;
  const height = Math.min(frameHeight, torso.y + torso.height) - y;
  if (width < 4 || height < 4) return null;

  if (!sampler) {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    sampler = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (!sampler) return null;
  sampler.drawImage(source, x, y, width, height, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  return sampler.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
}
