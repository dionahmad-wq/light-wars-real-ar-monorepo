import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  damageFor,
  hueToColor,
  isHeadshot,
  matchTorsoColor,
  resolveTarget,
  rgbToHsv,
  torsoRegion,
  type Candidate,
} from '../src/services/colorMatcher.js';
import { COLOR_HEX } from '../src/services/palette.js';
import { PLAYER_COLORS, type PlayerColor } from '../src/types/index.js';

type Rgb = [number, number, number];
const ALL = new Set<PlayerColor>(PLAYER_COLORS);

function pixels(...parts: Array<[Rgb, number]>): Uint8ClampedArray {
  return new Uint8ClampedArray(parts.flatMap(([rgb, n]) => Array.from({ length: n }, () => [...rgb, 255]).flat()));
}
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

test('RGB zu HSV', () => {
  assert.deepEqual(rgbToHsv(255, 0, 0), { h: 0, s: 1, v: 1 });
  assert.equal(rgbToHsv(0, 0, 255).h, 240);
  assert.equal(rgbToHsv(255, 0, 255).h, 300);
  assert.deepEqual(rgbToHsv(0, 0, 0), { h: 0, s: 0, v: 0 });
});

test('Farbton-Grenzen ohne Rundungslücken', () => {
  assert.equal(hueToColor(359.8), 'red');
  assert.equal(hueToColor(72.5), 'green');
  assert.equal(hueToColor(25), null);
});

test('Jede Palettenfarbe wird erkannt, auch auf 45 % abgedunkelt', () => {
  for (const color of PLAYER_COLORS) {
    const rgb = hex(COLOR_HEX[color]);
    assert.equal(matchTorsoColor(pixels([rgb, 100]), ALL).color, color);
    const dark = rgb.map((c) => c * 0.45) as Rgb;
    assert.equal(matchTorsoColor(pixels([dark, 60], [[20, 20, 20], 40]), ALL).color, color);
  }
});

test('Schwarz, Weiß und Grau sind unklar', () => {
  for (const rgb of [[10, 10, 12], [250, 250, 250], [128, 125, 130]] as Rgb[]) {
    assert.equal(matchTorsoColor(pixels([rgb, 100]), ALL).status, 'unclear');
  }
});

test('Zwei gleich starke Spielerfarben sind mehrdeutig, fremde Farben gehören Passanten', () => {
  const split = pixels([hex(COLOR_HEX.red), 50], [hex(COLOR_HEX.blue), 50]);
  assert.equal(matchTorsoColor(split, ALL).status, 'ambiguous');
  assert.equal(matchTorsoColor(split, new Set<PlayerColor>(['red'])).color, 'red');
  assert.equal(matchTorsoColor(pixels([hex(COLOR_HEX.green), 100]), new Set<PlayerColor>(['red', 'blue'])).status, 'foreign');
});

test('1v1-Fallback nur bei unklarer Farbe und genau einem Gegner', () => {
  const enemy: Candidate = { id: 'e', color: 'red', isEnemy: true };
  const other: Candidate = { id: 'f', color: 'blue', isEnemy: true };
  const unclear = { status: 'unclear', color: null, confidence: 0 } as const;
  assert.deepEqual(resolveTarget(unclear, [enemy]), { kind: 'player', playerId: 'e', viaFallback: true });
  assert.deepEqual(resolveTarget(unclear, [enemy, other]), { kind: 'unclear' });
  assert.deepEqual(resolveTarget({ ...unclear, status: 'foreign' }, [enemy]), { kind: 'foreign' });
  assert.deepEqual(resolveTarget({ status: 'match', color: 'blue', confidence: 1 }, [enemy, other]), {
    kind: 'player',
    playerId: 'f',
    viaFallback: false,
  });
});

test('Torso-Ausschnitt, Kopfzone und Headshot-Schaden', () => {
  const box = { x: 100, y: 0, width: 100, height: 200 };
  assert.deepEqual(torsoRegion(box), { x: 125, y: 40, width: 50, height: 80 });
  assert.equal(isHeadshot(box, 150, 36), true);
  assert.equal(isHeadshot(box, 150, 37), false);
  assert.equal(isHeadshot(box, 90, 10), false);
  assert.deepEqual([damageFor(20, true), damageFor(75, false)], [30, 75]);
});
