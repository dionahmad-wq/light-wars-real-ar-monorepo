import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { GameMode, HitEvent } from '../../client/src/types/index.js';
import { GameLoop, type Broadcaster } from '../src/gameLoop.js';
import { CODE_ALPHABET, RoomManager, toPublicPlayer, type ServerPlayer, type ServerRoom } from '../src/rooms.js';

let manager: RoomManager;
let loop: GameLoop;
let hits: HitEvent[];
let emps: string[];
const T0 = 1_000_000;

beforeEach(() => {
  manager = new RoomManager();
  hits = [];
  emps = [];
  const out: Broadcaster = {
    roomState: () => {},
    tick: () => {},
    hit: (_r, e) => void hits.push(e),
    empReceived: (t) => void emps.push(t.id),
    respawned: () => {},
  };
  loop = new GameLoop(manager, out);
});

function setup(mode: GameMode, count: number, weapon: 'pulse' | 'rail' | 'scatter' = 'pulse'): { room: ServerRoom; p: ServerPlayer[]; now: number } {
  const { room, player } = manager.create({ name: 'A', mode, durationSec: 120, weapon }, 's0');
  const p = [player];
  for (let i = 1; i < count; i++) p.push(manager.join({ code: room.code, name: `P${i}`, weapon }, `s${i}`).player);
  loop.start(room, T0);
  assert.equal(room.phase, 'COUNTDOWN');
  loop.tick(room, T0 + 2_999);
  assert.equal(room.phase, 'COUNTDOWN');
  loop.tick(room, T0 + 3_000);
  assert.equal(room.phase, 'PLAYING');
  return { room, p, now: T0 + 3_000 };
}

test('Raumcodes: 4 Zeichen ohne 0/O/1/I', () => {
  assert.equal(CODE_ALPHABET.length, 32);
  for (let i = 0; i < 200; i++) {
    const { room } = manager.create({ name: 'A', mode: 'FFA', durationSec: 120, weapon: 'pulse' }, 's');
    assert.match(room.code, /^[A-HJ-NP-Z2-9]{4}$/);
  }
});

test('TEAM: 3v3 mit eindeutigen Farben, der siebte Spieler wird abgewiesen', () => {
  const { room, player } = manager.create({ name: 'A', mode: 'TEAM', durationSec: 180, weapon: 'pulse' }, 's0');
  const all = [player];
  for (let i = 1; i < 6; i++) all.push(manager.join({ code: room.code, name: 'x', weapon: 'pulse' }, `s${i}`).player);
  assert.equal(all.filter((x) => x.team === 'RED').length, 3);
  assert.equal(new Set(all.map((x) => x.color)).size, 6);
  assert.throws(() => manager.join({ code: room.code, name: 'x', weapon: 'pulse' }, 's9'), { code: 'ROOM_FULL' });
});

test('Cooldown, Magazin und Nachladen werden serverseitig erzwungen', () => {
  const { room, p, now } = setup('FFA', 2);
  const miss = { targetId: null, headshot: false };
  assert.equal(loop.shoot(room, p[0]!, miss, now).outcome, 'miss');
  assert.equal(loop.shoot(room, p[0]!, miss, now + 50).outcome, 'cooldown');
  let t = now;
  for (let i = 1; i < 12; i++) assert.equal(loop.shoot(room, p[0]!, miss, (t += 260)).outcome, 'miss');
  assert.equal(p[0]!.ammo, 0);
  assert.equal(loop.shoot(room, p[0]!, miss, t + 1_199).outcome, 'reloading');
  const after = loop.shoot(room, p[0]!, miss, t + 1_200);
  assert.deepEqual([after.outcome, after.ammo], ['miss', 11]);
});

test('Jitter-Toleranz erhöht die Feuerrate nicht dauerhaft', () => {
  const { room, p, now } = setup('FFA', 2);
  let fired = 0;
  for (let t = now; t < now + 2_600; t += 10) {
    if (loop.shoot(room, p[0]!, { targetId: null, headshot: false }, t).outcome === 'miss') fired++;
  }
  assert.ok(fired <= 11, `${fired} Schüsse in 2,6 s`);
});

test('Schild vor HP, Headshot 1,5x, Elimination, Respawn und Spawn-Schutz', () => {
  const { room, p, now } = setup('FFA', 2, 'rail');
  const [a, b] = [p[0]!, p[1]!];
  loop.shoot(room, a, { targetId: b.id, headshot: true }, now);
  assert.equal(hits[0]!.damage, 113);
  assert.equal(hits[0]!.shieldBroken, true);
  assert.deepEqual([b.shield, b.hp], [0, 37]);
  loop.shoot(room, a, { targetId: b.id, headshot: false }, now + 1_400);
  assert.equal(b.alive, false);
  assert.deepEqual([a.kills, b.deaths, hits[1]!.eliminated], [1, 1, true]);
  assert.equal(loop.shoot(room, b, { targetId: a.id, headshot: false }, now + 1_500).outcome, 'dead');
  loop.tick(room, now + 4_399);
  assert.equal(b.alive, false);
  loop.tick(room, now + 4_400);
  assert.deepEqual([b.alive, b.hp, b.shield], [true, 100, 50]);
  assert.equal(loop.shoot(room, a, { targetId: b.id, headshot: false }, now + 6_399).outcome, 'protected');
});

test('Schild regeneriert erst nach 5 s mit 10/s, HP nicht', () => {
  const { room, p, now } = setup('FFA', 2, 'rail');
  const b = p[1]!;
  loop.shoot(room, p[0]!, { targetId: b.id, headshot: false }, now);
  assert.deepEqual([b.shield, b.hp], [0, 75]);
  loop.tick(room, now + 4_900);
  assert.equal(b.shield, 0);
  for (let t = 5_000; t <= 6_900; t += 100) loop.tick(room, now + t);
  assert.ok(Math.abs(b.shield - 20) < 0.01, String(b.shield));
  assert.equal(b.hp, 75);
});

test('Friendly Fire verursacht keinen Schaden', () => {
  const { room, p, now } = setup('TEAM', 3);
  const mate = p.find((x) => x !== p[0] && x.team === p[0]!.team)!;
  assert.equal(loop.shoot(room, p[0]!, { targetId: mate.id, headshot: false }, now).outcome, 'friendly');
  assert.equal(mate.shield, 50);
  assert.equal(loop.emp(room, p[0]!, mate.id, now).outcome, 'invalid_target');
});

test('EMP: 25 s Cooldown, ungültige Ziele verbrauchen ihn nicht', () => {
  const { room, p, now } = setup('FFA', 2);
  assert.equal(loop.emp(room, p[0]!, 'nope', now).outcome, 'invalid_target');
  assert.equal(loop.emp(room, p[0]!, p[1]!.id, now).outcome, 'hit');
  assert.deepEqual(emps, [p[1]!.id]);
  assert.equal(p[1]!.empUntil, now + 2_500);
  assert.equal(loop.emp(room, p[0]!, p[1]!.id, now + 24_999).outcome, 'cooldown');
  assert.equal(loop.emp(room, p[0]!, p[1]!.id, now + 25_000).outcome, 'hit');
});

test('Matchende mit Sieger, danach Rematch', () => {
  const { room, p, now } = setup('FFA', 2);
  p[0]!.kills = 2;
  loop.tick(room, now + 120_000);
  assert.equal(room.phase, 'FINISHED');
  assert.equal(room.result?.winnerId, p[0]!.id);
  loop.start(room, now + 121_000);
  assert.deepEqual([room.phase, p[0]!.kills], ['COUNTDOWN', 0]);
});

test('Reconnect per Token behält Spielstand; nach 30 s fliegt der Spieler raus', () => {
  const { room, p, now } = setup('FFA', 3);
  p[0]!.kills = 4;
  manager.markDisconnected(room, p[0]!, now);
  assert.equal(room.hostId, p[1]!.id);
  const back = manager.join({ code: room.code, name: 'A', weapon: 'pulse', token: p[0]!.token }, 'neu');
  assert.equal(back.player.kills, 4);
  manager.markDisconnected(room, p[0]!, now);
  loop.tick(room, now + 30_000);
  assert.equal(room.players.size, 2);
});

test('Token und Socket-ID werden nie veröffentlicht', () => {
  const { p } = setup('FFA', 2);
  const pub = JSON.stringify(toPublicPlayer(p[0]!));
  assert.ok(!pub.includes(p[0]!.token) && !pub.includes('socketId'));
});

test('Training: Bots schießen und lassen sich treffen', () => {
  const { room, player } = manager.create({ name: 'A', mode: 'FFA', durationSec: 120, weapon: 'pulse', training: true }, 's');
  assert.equal(room.players.size, 4);
  loop.start(room, T0);
  for (let t = 0; t < 60_000; t += 100) loop.tick(room, T0 + t);
  assert.ok(hits.some((h) => h.shooterId !== player.id));
});
