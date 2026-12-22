import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHARGE_MS, DroneGame, waveKinds, type SoloEvent } from '../src/services/droneGame.js';
import { direction, dot, headingOf, poseFromAngles, poseFromOrientation, project, recenter, smoothPose, type Pose, type Vec3 } from '../src/services/pose.js';
import type { WeaponId } from '../src/types/index.js';

const near = (a: Vec3, b: Vec3): void =>
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-6, `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const orthonormal = (p: Pose): void => {
  for (const [a, b] of [[p.right, p.up], [p.up, p.forward], [p.right, p.forward]] as const) assert.ok(Math.abs(dot(a, b)) < 1e-6);
};

test('Sensor: aufrecht gehaltenes Handy schaut geradeaus, oben bleibt oben', () => {
  const p = poseFromOrientation(0, 90, 0, 0);
  near(p.forward, { x: 0, y: 1, z: 0 });
  near(p.up, { x: 0, y: 0, z: 1 });
  near(p.right, { x: 1, y: 0, z: 0 });
});

test('Sensor: Querformat hält den Horizont waagerecht', () => {
  // Gerät um 90° gegen den Uhrzeigersinn gedreht: rechte Kante zeigt nach oben.
  const p = poseFromOrientation(0, 0, -90, 90);
  near(p.up, { x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(p.forward.z) < 1e-6);
  orthonormal(p);
});

test('Drehen nach rechts (alpha sinkt) schiebt Drohnen im Bild nach links', () => {
  const start = poseFromOrientation(70, 90, 0, 0);
  const turned = recenter(poseFromOrientation(50, 90, 0, 0), headingOf(start));
  near(recenter(start, headingOf(start)).forward, { x: 0, y: 1, z: 0 });
  assert.ok(headingOf(turned) > 0);
  assert.ok(project({ x: 0, y: 4, z: 0 }, turned, 400, 800).x < 200);
});

test('Projektion: Mitte, rechts, oben und hinter der Kamera', () => {
  const p = poseFromAngles(0, 0);
  assert.deepEqual([project({ x: 0, y: 3, z: 0 }, p, 400, 800).x, project({ x: 0, y: 3, z: 0 }, p, 400, 800).y], [200, 400]);
  assert.ok(project({ x: 1, y: 3, z: 0 }, p, 400, 800).x > 200);
  assert.ok(project({ x: 0, y: 3, z: 1 }, p, 400, 800).y < 400);
  assert.equal(project({ x: 0, y: -3, z: 0 }, p, 400, 800).scale, 0);
  orthonormal(smoothPose(p, poseFromAngles(0.4, 0.3), 0.6));
});

function begin(weapon: WeaponId): { g: DroneGame; events: SoloEvent[] } {
  const events: SoloEvent[] = [];
  const g = new DroneGame(weapon, (e) => events.push(e), () => 0.5);
  g.update(3_000);
  assert.deepEqual([g.phase, g.wave, g.drones.length], ['playing', 1, 3]);
  return { g, events };
}
const aim = (g: DroneGame): Vec3 => direction(g.drones[0]!.azimuth, g.drones[0]!.elevation);

test('Treffer in die Mitte ist kritisch und zerstört einen Scout, daneben kostet nur Munition', () => {
  const { g } = begin('pulse');
  g.drones = [g.drones[0]!, { ...g.drones[1]!, azimuth: 1 }];
  assert.equal(g.fire(direction(-1.5, 0)), true);
  assert.deepEqual([g.kills, g.ammo], [0, 11]);
  assert.equal(g.fire(aim(g)), false, 'Cooldown');
  g.update(260);
  g.fire(aim(g));
  assert.deepEqual([g.kills, g.score], [1, 100]);
});

test('Rail durchschlägt mehrere Drohnen; Welle geschafft heilt und startet die nächste', () => {
  const { g, events } = begin('rail');
  g.hp = 50;
  g.fire(aim(g));
  assert.deepEqual([g.kills, g.phase, g.hp], [3, 'break', 80]);
  assert.ok(events.some((e) => e.type === 'cleared'));
  g.update(3_000);
  assert.deepEqual([g.phase, g.wave], ['playing', 2]);
});

test('Angriff kommt nach der Ladezeit, ein Treffer bricht ihn ab', () => {
  const { g } = begin('pulse');
  const d = { ...g.drones[0]!, kind: 'heavy' as const, hp: 150, nextAttackAt: 0 };
  g.drones = [d];
  g.update(16);
  assert.ok(d.chargeEndsAt > 0);
  g.fire(aim(g));
  assert.equal(d.chargeEndsAt, 0);
  g.update(CHARGE_MS);
  assert.equal(g.shield, 50);
  d.nextAttackAt = 0;
  g.update(16);
  g.update(CHARGE_MS);
  assert.equal(g.shield, 25);
});

test('EMP friert Drohnen ein und hat 25 s Cooldown', () => {
  const { g } = begin('pulse');
  g.drones[0]!.nextAttackAt = 0;
  g.update(16);
  assert.equal(g.emp(), true);
  const before = g.drones.map((d) => d.distance);
  for (let i = 0; i < 24; i++) g.update(100);
  assert.deepEqual(g.drones.map((d) => d.distance), before);
  assert.equal(g.shield, 50);
  assert.equal(g.emp(), false);
});

test('Wer nichts tut, verliert irgendwann; danach passiert nichts mehr', () => {
  const { g, events } = begin('pulse');
  for (let i = 0; i < 6_000 && g.phase !== 'over'; i++) g.update(100);
  assert.equal(g.phase, 'over');
  assert.equal(events.filter((e) => e.type === 'over').length, 1);
  assert.equal(g.fire({ x: 0, y: 1, z: 0 }), false);
});

test('Jede fünfte Welle hat genau einen Boss', () => {
  for (let w = 1; w <= 30; w++) {
    assert.equal(waveKinds(w).filter((k) => k === 'boss').length, w % 5 === 0 ? 1 : 0);
    assert.ok(waveKinds(w).length <= 10);
  }
});
