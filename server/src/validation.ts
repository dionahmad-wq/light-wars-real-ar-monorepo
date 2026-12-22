import {
  GAME_MODES,
  MATCH_DURATIONS,
  PLAYER_COLORS,
  RULES,
  TEAMS,
  WEAPON_IDS,
  type CreateRoomPayload,
  type EmpPayload,
  type JoinRoomPayload,
  type PlayerUpdatePayload,
  type ShootPayload,
} from '../../client/src/types/index.js';
import { GameError } from './errors.js';

/** Socket-Payloads kommen aus dem Netz: TypeScript-Typen gelten hier erst nach der Prüfung. */
type Raw = Record<string, unknown>;

function asObject(value: unknown): Raw {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw bad('Ungültige Anfrage.');
  return value as Raw;
}

const bad = (message: string): GameError => new GameError('BAD_REQUEST', message);

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[], label: string): T {
  const found = allowed.find((a) => a === value);
  if (found === undefined) throw bad(`Ungültiger Wert für ${label}.`);
  return found;
}

function name(value: unknown): string {
  if (typeof value !== 'string') throw bad('Name fehlt.');
  const clean = value
    .replace(/[\p{C}<>]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) throw bad('Bitte gib einen Namen ein.');
  return [...clean].slice(0, RULES.maxNameLength).join('');
}

function shortString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) throw bad(`Ungültiger Wert für ${label}.`);
  return value;
}

export function parseCreate(input: unknown): CreateRoomPayload {
  const raw = asObject(input);
  return {
    name: name(raw.name),
    mode: oneOf(raw.mode, GAME_MODES, 'Modus'),
    durationSec: oneOf(raw.durationSec, MATCH_DURATIONS, 'Dauer'),
    weapon: oneOf(raw.weapon, WEAPON_IDS, 'Waffe'),
    training: raw.training === true,
  };
}

export function parseJoin(input: unknown): JoinRoomPayload {
  const raw = asObject(input);
  const payload: JoinRoomPayload = {
    code: shortString(raw.code, 'Raumcode').toUpperCase(),
    name: name(raw.name),
    weapon: oneOf(raw.weapon, WEAPON_IDS, 'Waffe'),
  };
  if (raw.token !== undefined) payload.token = shortString(raw.token, 'Token');
  return payload;
}

export function parseUpdate(input: unknown): PlayerUpdatePayload {
  const raw = asObject(input);
  const patch: PlayerUpdatePayload = {};
  if (raw.name !== undefined) patch.name = name(raw.name);
  if (raw.weapon !== undefined) patch.weapon = oneOf(raw.weapon, WEAPON_IDS, 'Waffe');
  if (raw.color !== undefined) patch.color = oneOf(raw.color, PLAYER_COLORS, 'Farbe');
  if (raw.team !== undefined) patch.team = oneOf(raw.team, TEAMS, 'Team');
  return patch;
}

export function parseShoot(input: unknown): ShootPayload {
  const raw = asObject(input);
  return {
    targetId: raw.targetId === null ? null : shortString(raw.targetId, 'Ziel'),
    headshot: raw.headshot === true,
  };
}

export function parseEmp(input: unknown): EmpPayload {
  return { targetId: shortString(asObject(input).targetId, 'Ziel') };
}

export function parseRematch(input: unknown): { toLobby: boolean } {
  return { toLobby: asObject(input).toLobby === true };
}
