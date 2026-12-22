import {
  RULES,
  TEAMS,
  WEAPONS,
  type EmpReceivedEvent,
  type EmpReply,
  type HitEvent,
  type MatchResult,
  type ShootPayload,
  type ShotOutcome,
  type ShotReply,
} from '../../client/src/types/index.js';
import { GameError } from './errors.js';
import { resetForMatch, type RoomManager, type ServerPlayer, type ServerRoom } from './rooms.js';

export interface Broadcaster {
  roomState(room: ServerRoom): void;
  tick(room: ServerRoom, now: number): void;
  hit(room: ServerRoom, event: HitEvent): void;
  empReceived(target: ServerPlayer, event: EmpReceivedEvent): void;
  respawned(room: ServerRoom, playerId: string): void;
}

const TICK_MS = 100;
const BROADCAST_MS = 250;
/**
 * Netzwerk-Jitter darf legitime Schüsse nicht verwerfen. Weil nextShotAt im Raster
 * weiterläuft, lässt sich damit die durchschnittliche Feuerrate nicht überschreiten.
 */
const COOLDOWN_TOLERANCE_MS = 80;
const BOT_HIT_CHANCE = 0.4;

export class GameLoop {
  private timer: NodeJS.Timeout | null = null;
  private hitCounter = 0;

  constructor(
    private readonly manager: RoomManager,
    private readonly out: Broadcaster,
    private readonly random: () => number = Math.random,
  ) {}

  run(): void {
    this.timer ??= setInterval(() => {
      const now = Date.now();
      for (const room of [...this.manager.rooms.values()]) {
        try {
          this.tick(room, now);
        } catch (error) {
          console.error(`[loop] Raum ${room.code}:`, error);
        }
      }
    }, TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ---------------------------------------------------------------- Phasen

  start(room: ServerRoom, now: number): void {
    if (room.phase === 'COUNTDOWN' || room.phase === 'PLAYING') {
      throw new GameError('MATCH_RUNNING', 'Das Match läuft bereits.');
    }
    if (!this.hasOpponents(room)) {
      throw new GameError(
        'NOT_ENOUGH_PLAYERS',
        room.mode === 'TEAM' ? 'Beide Teams brauchen mindestens einen Spieler.' : 'Es braucht mindestens zwei Spieler.',
      );
    }
    for (const p of room.players.values()) resetForMatch(p);
    room.teamScores = { RED: 0, BLUE: 0 };
    room.result = null;
    room.phase = 'COUNTDOWN';
    room.phaseEndsAt = now + RULES.countdownMs;
    room.lastTickAt = now;
    this.out.roomState(room);
  }

  toLobby(room: ServerRoom): void {
    if (room.phase !== 'FINISHED') throw new GameError('NOT_ALLOWED', 'Das Match ist noch nicht beendet.');
    for (const p of room.players.values()) resetForMatch(p);
    room.phase = 'LOBBY';
    room.phaseEndsAt = 0;
    room.result = null;
    room.teamScores = { RED: 0, BLUE: 0 };
    this.out.roomState(room);
  }

  tick(room: ServerRoom, now: number): void {
    this.dropStalePlayers(room, now);
    if (!this.manager.rooms.has(room.code)) return;

    if (room.phase === 'COUNTDOWN' && now >= room.phaseEndsAt) {
      room.phase = 'PLAYING';
      room.phaseEndsAt = now + room.durationSec * 1_000;
      for (const p of room.players.values()) p.botNextShotAt = now + 3_000 + this.random() * 2_000;
      this.out.roomState(room);
    }
    if (room.phase === 'PLAYING') {
      const dt = Math.max(0, now - room.lastTickAt) / 1_000;
      for (const p of room.players.values()) this.tickPlayer(room, p, now, dt);
      if (now >= room.phaseEndsAt || !this.hasOpponents(room)) this.finish(room);
    }
    room.lastTickAt = now;

    const live = room.phase === 'COUNTDOWN' || room.phase === 'PLAYING';
    if (live && now - room.lastBroadcastAt >= BROADCAST_MS) {
      room.lastBroadcastAt = now;
      this.out.tick(room, now);
    }
  }

  private tickPlayer(room: ServerRoom, p: ServerPlayer, now: number, dt: number): void {
    if (!p.alive) {
      if (now >= p.respawnAt) this.respawn(room, p, now);
      return;
    }
    this.settleReload(p, now);
    if (p.shield < RULES.maxShield && now - p.lastDamageAt >= RULES.shieldRegenDelayMs) {
      p.shield = Math.min(RULES.maxShield, p.shield + RULES.shieldRegenPerSec * dt);
    }
    if (p.isBot && now >= p.botNextShotAt) {
      p.botNextShotAt = now + 1_800 + this.random() * 1_800;
      const enemies = [...room.players.values()].filter((e) => e.alive && this.isEnemy(room, p, e));
      const target = this.random() < BOT_HIT_CHANCE ? enemies[Math.floor(this.random() * enemies.length)] : undefined;
      this.shoot(room, p, { targetId: target?.id ?? null, headshot: false }, now);
    }
  }

  private respawn(room: ServerRoom, p: ServerPlayer, now: number): void {
    p.alive = true;
    p.hp = RULES.maxHp;
    p.shield = RULES.maxShield;
    p.ammo = WEAPONS[p.weapon].magazine;
    p.reloadUntil = 0;
    p.respawnAt = 0;
    p.empUntil = 0;
    p.nextShotAt = 0;
    p.protectedUntil = now + RULES.spawnProtectionMs;
    this.out.respawned(room, p.id);
    this.out.tick(room, now);
  }

  private finish(room: ServerRoom): void {
    room.phase = 'FINISHED';
    room.phaseEndsAt = 0;
    room.result = this.computeResult(room);
    this.out.roomState(room);
  }

  private computeResult(room: ServerRoom): MatchResult {
    if (room.mode === 'TEAM') {
      const { RED, BLUE } = room.teamScores;
      return RED === BLUE
        ? { winnerId: null, winnerTeam: null, draw: true }
        : { winnerId: null, winnerTeam: RED > BLUE ? 'RED' : 'BLUE', draw: false };
    }
    const [first, second] = [...room.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const draw = !first || (second !== undefined && second.kills === first.kills && second.deaths === first.deaths);
    return { winnerId: draw ? null : first.id, winnerTeam: null, draw };
  }

  private dropStalePlayers(room: ServerRoom, now: number): void {
    for (const p of [...room.players.values()]) {
      if (p.connected || now - p.disconnectedAt < RULES.reconnectGraceMs) continue;
      this.manager.remove(room, p.id);
      if (this.manager.rooms.has(room.code)) this.out.roomState(room);
    }
  }

  // ----------------------------------------------------------------- Kampf

  shoot(room: ServerRoom, shooter: ServerPlayer, payload: ShootPayload, now: number): ShotReply {
    const weapon = WEAPONS[shooter.weapon];
    const reply = (outcome: ShotOutcome): ShotReply => ({
      outcome,
      ammo: shooter.ammo,
      reloadUntil: shooter.reloadUntil,
    });

    if (room.phase !== 'PLAYING' || now >= room.phaseEndsAt) return reply('not_playing');
    if (!shooter.alive) return reply('dead');
    this.settleReload(shooter, now);
    if (shooter.reloadUntil > 0) return reply('reloading');
    if (shooter.ammo <= 0) {
      this.reload(room, shooter, now);
      return reply('empty');
    }
    if (now < shooter.nextShotAt - COOLDOWN_TOLERANCE_MS) return reply('cooldown');

    shooter.nextShotAt = Math.max(now, shooter.nextShotAt) + weapon.cooldownMs;
    shooter.ammo -= 1;
    shooter.shotsFired += 1;
    if (shooter.ammo === 0) shooter.reloadUntil = now + weapon.reloadMs;

    const target = payload.targetId ? room.players.get(payload.targetId) : undefined;
    if (!target || target.id === shooter.id || !target.alive) return reply('miss');
    if (!this.isEnemy(room, shooter, target)) return reply('friendly');
    if (now < target.protectedUntil) return reply('protected');

    this.applyDamage(room, shooter, target, payload.headshot, now);
    return reply('hit');
  }

  reload(room: ServerRoom, p: ServerPlayer, now: number): void {
    this.settleReload(p, now);
    const weapon = WEAPONS[p.weapon];
    if (room.phase !== 'PLAYING' || !p.alive || p.reloadUntil > 0 || p.ammo >= weapon.magazine) return;
    p.reloadUntil = now + weapon.reloadMs;
    this.out.tick(room, now);
  }

  emp(room: ServerRoom, shooter: ServerPlayer, targetId: string, now: number): EmpReply {
    const reply = (outcome: EmpReply['outcome']): EmpReply => ({ outcome, empReadyAt: shooter.empReadyAt });
    if (room.phase !== 'PLAYING' || now >= room.phaseEndsAt) return reply('not_playing');
    if (!shooter.alive) return reply('dead');
    if (now < shooter.empReadyAt) return reply('cooldown');
    const target = room.players.get(targetId);
    if (!target || !target.alive || !this.isEnemy(room, shooter, target)) return reply('invalid_target');
    if (now < target.protectedUntil) return reply('protected');

    shooter.empReadyAt = now + RULES.empCooldownMs;
    target.empUntil = now + RULES.empDurationMs;
    this.out.empReceived(target, { fromId: shooter.id, until: target.empUntil, durationMs: RULES.empDurationMs });
    return reply('hit');
  }

  private applyDamage(room: ServerRoom, shooter: ServerPlayer, target: ServerPlayer, headshot: boolean, now: number): void {
    const weapon = WEAPONS[shooter.weapon];
    const damage = Math.round(weapon.damage * (headshot ? RULES.headshotMultiplier : 1));
    const absorbed = Math.min(target.shield, damage);
    const hpLoss = Math.min(target.hp, damage - absorbed);
    const shieldBroken = target.shield > 0 && absorbed === target.shield;

    target.shield -= absorbed;
    target.hp -= hpLoss;
    target.lastDamageAt = now;
    shooter.damageDealt += absorbed + hpLoss;
    shooter.shotsHit += 1;
    if (headshot) shooter.headshots += 1;

    const eliminated = target.hp <= 0;
    if (eliminated) {
      target.alive = false;
      target.hp = 0;
      target.deaths += 1;
      target.reloadUntil = 0;
      target.empUntil = 0;
      target.respawnAt = now + RULES.respawnMs;
      shooter.kills += 1;
      if (shooter.team) room.teamScores[shooter.team] += 1;
    }
    this.out.hit(room, {
      id: ++this.hitCounter,
      shooterId: shooter.id,
      targetId: target.id,
      weapon: weapon.id,
      damage,
      headshot,
      shieldBroken,
      eliminated,
    });
    this.out.tick(room, now);
  }

  private settleReload(p: ServerPlayer, now: number): void {
    if (p.reloadUntil > 0 && now >= p.reloadUntil) {
      p.ammo = WEAPONS[p.weapon].magazine;
      p.reloadUntil = 0;
    }
  }

  private isEnemy(room: ServerRoom, a: ServerPlayer, b: ServerPlayer): boolean {
    return a.id !== b.id && (room.mode === 'FFA' || a.team !== b.team);
  }

  private hasOpponents(room: ServerRoom): boolean {
    const players = [...room.players.values()];
    return room.mode === 'FFA' ? players.length >= 2 : TEAMS.every((t) => players.some((p) => p.team === t));
  }
}
