import type { GameMode, MatchDuration, MatchPhase, Player, PlayerColor, Room, TeamId, WeaponId } from './game.js';

export type Ack<T> = (result: Result<T>) => void;
export type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; message: string };

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'RATE_LIMITED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'MATCH_RUNNING'
  | 'NOT_HOST'
  | 'NOT_IN_ROOM'
  | 'NOT_ENOUGH_PLAYERS'
  | 'COLOR_TAKEN'
  | 'SERVER_FULL'
  | 'NOT_ALLOWED';

export interface CreateRoomPayload {
  name: string;
  mode: GameMode;
  durationSec: MatchDuration;
  weapon: WeaponId;
  training?: boolean;
}

export interface JoinRoomPayload {
  code: string;
  name: string;
  weapon: WeaponId;
  /** Nur beim Wiederverbinden gesetzt. */
  token?: string;
}

export interface SessionInfo {
  playerId: string;
  token: string;
  room: Room;
}

export interface PlayerUpdatePayload {
  name?: string;
  weapon?: WeaponId;
  color?: PlayerColor;
  team?: TeamId;
}

export interface ShootPayload {
  targetId: string | null;
  headshot: boolean;
}

export type ShotOutcome =
  | 'hit'
  | 'miss'
  | 'friendly'
  | 'protected'
  | 'cooldown'
  | 'reloading'
  | 'empty'
  | 'dead'
  | 'not_playing';

export interface ShotReply {
  outcome: ShotOutcome;
  ammo: number;
  reloadUntil: number;
}

export interface EmpPayload {
  targetId: string;
}

export type EmpOutcome = 'hit' | 'cooldown' | 'invalid_target' | 'protected' | 'dead' | 'not_playing';

export interface EmpReply {
  outcome: EmpOutcome;
  empReadyAt: number;
}

export interface HitEvent {
  id: number;
  shooterId: string;
  targetId: string;
  weapon: WeaponId;
  damage: number;
  headshot: boolean;
  shieldBroken: boolean;
  eliminated: boolean;
}

export interface EmpReceivedEvent {
  fromId: string;
  until: number;
  durationMs: number;
}

export interface MatchTick {
  serverTime: number;
  phase: MatchPhase;
  phaseEndsAt: number;
  teamScores: Record<TeamId, number>;
  players: Player[];
}

export interface ClientToServerEvents {
  'room:create': (payload: CreateRoomPayload, ack: Ack<SessionInfo>) => void;
  'room:join': (payload: JoinRoomPayload, ack: Ack<SessionInfo>) => void;
  'room:leave': () => void;
  'room:rematch': (payload: { toLobby: boolean }) => void;
  'player:update': (payload: PlayerUpdatePayload) => void;
  'match:start': () => void;
  'combat:shoot': (payload: ShootPayload, ack: Ack<ShotReply>) => void;
  'combat:reload': () => void;
  'combat:emp': (payload: EmpPayload, ack: Ack<EmpReply>) => void;
}

export interface ServerToClientEvents {
  'room:state': (room: Room) => void;
  'match:tick': (tick: MatchTick) => void;
  'combat:hit': (event: HitEvent) => void;
  'combat:emp_received': (event: EmpReceivedEvent) => void;
  'player:respawned': (event: { playerId: string }) => void;
  'error:message': (error: { code: ErrorCode; message: string }) => void;
}
