import { randomInt, randomUUID } from 'node:crypto';
import {
  PLAYER_COLORS,
  RULES,
  TEAM_COLORS,
  TEAMS,
  WEAPONS,
  type CreateRoomPayload,
  type JoinRoomPayload,
  type Player,
  type PlayerColor,
  type PlayerUpdatePayload,
  type Room,
  type TeamId,
  type WeaponId,
} from '../../client/src/types/index.js';
import { GameError } from './errors.js';

/** 32 Zeichen, ohne die verwechselbaren 0/O/1/I. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;
const MAX_ROOMS = 2_000;
const TRAINING_BOTS = ['Vektor', 'Nova', 'Glitch'] as const;

export interface ServerPlayer extends Player {
  token: string;
  socketId: string | null;
  disconnectedAt: number;
  lastDamageAt: number;
  nextShotAt: number;
  botNextShotAt: number;
}

export interface ServerRoom extends Omit<Room, 'players' | 'serverTime'> {
  players: Map<string, ServerPlayer>;
  lastTickAt: number;
  lastBroadcastAt: number;
}

/** Kopiert bewusst Feld für Feld, damit Token und Socket-IDs nie nach außen gelangen. */
export function toPublicPlayer(p: ServerPlayer): Player {
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    team: p.team,
    weapon: p.weapon,
    isBot: p.isBot,
    connected: p.connected,
    alive: p.alive,
    hp: Math.ceil(p.hp),
    shield: Math.floor(p.shield),
    ammo: p.ammo,
    kills: p.kills,
    deaths: p.deaths,
    headshots: p.headshots,
    damageDealt: Math.round(p.damageDealt),
    shotsFired: p.shotsFired,
    shotsHit: p.shotsHit,
    reloadUntil: p.reloadUntil,
    respawnAt: p.respawnAt,
    protectedUntil: p.protectedUntil,
    empUntil: p.empUntil,
    empReadyAt: p.empReadyAt,
  };
}

export function toPublicRoom(room: ServerRoom, now = Date.now()): Room {
  return {
    code: room.code,
    mode: room.mode,
    phase: room.phase,
    durationSec: room.durationSec,
    training: room.training,
    hostId: room.hostId,
    players: [...room.players.values()].map(toPublicPlayer),
    phaseEndsAt: room.phaseEndsAt,
    teamScores: { ...room.teamScores },
    result: room.result,
    serverTime: now,
  };
}

/** Volle Vitalwerte und leere Statistik für einen frischen Match-Start. */
export function resetForMatch(p: ServerPlayer): void {
  Object.assign(p, {
    alive: true,
    hp: RULES.maxHp,
    shield: RULES.maxShield,
    ammo: WEAPONS[p.weapon].magazine,
    kills: 0,
    deaths: 0,
    headshots: 0,
    damageDealt: 0,
    shotsFired: 0,
    shotsHit: 0,
    reloadUntil: 0,
    respawnAt: 0,
    protectedUntil: 0,
    empUntil: 0,
    empReadyAt: 0,
    lastDamageAt: 0,
    nextShotAt: 0,
    botNextShotAt: 0,
  } satisfies Partial<ServerPlayer>);
}

export class RoomManager {
  readonly rooms = new Map<string, ServerRoom>();

  create(payload: CreateRoomPayload, socketId: string): { room: ServerRoom; player: ServerPlayer } {
    if (this.rooms.size >= MAX_ROOMS) {
      throw new GameError('SERVER_FULL', 'Der Server ist gerade voll. Versuch es gleich noch einmal.');
    }
    const training = payload.training === true;
    const room: ServerRoom = {
      code: this.generateCode(),
      mode: training ? 'FFA' : payload.mode,
      phase: 'LOBBY',
      durationSec: payload.durationSec,
      training,
      hostId: '',
      players: new Map(),
      phaseEndsAt: 0,
      teamScores: { RED: 0, BLUE: 0 },
      result: null,
      lastTickAt: 0,
      lastBroadcastAt: 0,
    };
    const player = this.addPlayer(room, payload.name, payload.weapon, socketId);
    room.hostId = player.id;
    if (training) for (const name of TRAINING_BOTS) this.addPlayer(room, name, 'pulse', null);
    this.rooms.set(room.code, room);
    return { room, player };
  }

  join(payload: JoinRoomPayload, socketId: string): { room: ServerRoom; player: ServerPlayer; previousSocketId: string | null } {
    const room = this.rooms.get(payload.code.toUpperCase());
    if (!room) throw new GameError('ROOM_NOT_FOUND', `Raum ${payload.code.toUpperCase()} gibt es nicht (mehr).`);

    if (payload.token) {
      const existing = [...room.players.values()].find((p) => !p.isBot && p.token === payload.token);
      if (existing) {
        const previousSocketId = existing.socketId;
        existing.socketId = socketId;
        existing.connected = true;
        existing.disconnectedAt = 0;
        this.ensureHost(room);
        return { room, player: existing, previousSocketId };
      }
    }
    if (room.phase === 'COUNTDOWN' || room.phase === 'PLAYING') {
      throw new GameError('MATCH_RUNNING', 'Hier läuft gerade ein Match. Warte auf die nächste Runde.');
    }
    if (room.players.size >= RULES.maxPlayers) {
      throw new GameError('ROOM_FULL', 'Der Raum ist voll (max. 6 Spieler).');
    }
    const player = this.addPlayer(room, payload.name, payload.weapon, socketId);
    this.ensureHost(room);
    return { room, player, previousSocketId: null };
  }

  update(room: ServerRoom, player: ServerPlayer, patch: PlayerUpdatePayload): void {
    const inMatch = room.phase === 'COUNTDOWN' || room.phase === 'PLAYING';

    if (patch.weapon && patch.weapon !== player.weapon) {
      if (room.phase === 'PLAYING' && player.alive) {
        throw new GameError('NOT_ALLOWED', 'Waffenwechsel geht nur in der Lobby oder beim Respawn.');
      }
      player.weapon = patch.weapon;
      player.ammo = WEAPONS[patch.weapon].magazine;
      player.reloadUntil = 0;
    }
    if (!patch.name && !patch.team && !patch.color) return;
    if (inMatch) throw new GameError('NOT_ALLOWED', 'Name, Team und Farbe sind während des Matches gesperrt.');

    if (patch.name) player.name = patch.name;
    if (patch.team && room.mode === 'TEAM' && patch.team !== player.team) {
      const color = this.freeColor(room, patch.team);
      if (!color) throw new GameError('ROOM_FULL', 'Dieses Team ist schon voll.');
      player.team = patch.team;
      player.color = color;
    }
    if (patch.color && patch.color !== player.color) {
      if (player.team && !TEAM_COLORS[player.team].includes(patch.color)) {
        throw new GameError('NOT_ALLOWED', 'Diese Farbe gehört zum anderen Team.');
      }
      if ([...room.players.values()].some((p) => p.color === patch.color)) {
        throw new GameError('COLOR_TAKEN', 'Diese Farbe ist schon vergeben.');
      }
      player.color = patch.color;
    }
  }

  remove(room: ServerRoom, playerId: string): void {
    room.players.delete(playerId);
    if (![...room.players.values()].some((p) => !p.isBot)) {
      this.rooms.delete(room.code);
      return;
    }
    this.ensureHost(room);
  }

  markDisconnected(room: ServerRoom, player: ServerPlayer, now: number): void {
    player.connected = false;
    player.socketId = null;
    player.disconnectedAt = now;
    this.ensureHost(room);
  }

  /** Reicht die Host-Rolle weiter, sobald der Host weg oder offline ist. */
  private ensureHost(room: ServerRoom): void {
    if (room.players.get(room.hostId)?.connected) return;
    const next = [...room.players.values()].find((p) => !p.isBot && p.connected);
    if (next) room.hostId = next.id;
  }

  private addPlayer(room: ServerRoom, name: string, weapon: WeaponId, socketId: string | null): ServerPlayer {
    const team = room.mode === 'TEAM' ? this.smallerTeam(room) : null;
    const color = this.freeColor(room, team);
    if (!color) throw new GameError('ROOM_FULL', 'Der Raum ist voll.');
    const player: ServerPlayer = {
      id: randomUUID(),
      token: randomUUID(),
      name,
      color,
      team,
      weapon,
      isBot: socketId === null,
      connected: true,
      socketId,
      disconnectedAt: 0,
      alive: true,
      hp: RULES.maxHp,
      shield: RULES.maxShield,
      ammo: WEAPONS[weapon].magazine,
      kills: 0,
      deaths: 0,
      headshots: 0,
      damageDealt: 0,
      shotsFired: 0,
      shotsHit: 0,
      reloadUntil: 0,
      respawnAt: 0,
      protectedUntil: 0,
      empUntil: 0,
      empReadyAt: 0,
      lastDamageAt: 0,
      nextShotAt: 0,
      botNextShotAt: 0,
    };
    room.players.set(player.id, player);
    return player;
  }

  private smallerTeam(room: ServerRoom): TeamId {
    const count = (team: TeamId): number => [...room.players.values()].filter((p) => p.team === team).length;
    const [a, b] = TEAMS;
    return count(b) < count(a) ? b : a;
  }

  private freeColor(room: ServerRoom, team: TeamId | null): PlayerColor | null {
    const taken = new Set([...room.players.values()].map((p) => p.color));
    const palette: readonly PlayerColor[] = team ? TEAM_COLORS[team] : PLAYER_COLORS;
    return palette.find((c) => !taken.has(c)) ?? null;
  }

  private generateCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }
}
