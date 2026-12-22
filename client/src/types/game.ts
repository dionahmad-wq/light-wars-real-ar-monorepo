/** Domänentypen und Spielkonstanten. Client UND Server importieren diese Datei. */

export const PLAYER_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'cyan'] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];

export const TEAMS = ['RED', 'BLUE'] as const;
export type TeamId = (typeof TEAMS)[number];

export const GAME_MODES = ['FFA', 'TEAM'] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const MATCH_DURATIONS = [120, 180, 300] as const;
export type MatchDuration = (typeof MATCH_DURATIONS)[number];

export type MatchPhase = 'LOBBY' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';

export const WEAPON_IDS = ['pulse', 'scatter', 'rail'] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

/**
 * Im Team-Modus trägt jedes Teammitglied eine eigene Shirtfarbe aus der Teampalette
 * (Rot = warm, Blau = kalt). Nur so ist eindeutig, WELCHER Gegner getroffen wurde.
 */
export const TEAM_COLORS: Readonly<Record<TeamId, readonly PlayerColor[]>> = {
  RED: ['red', 'yellow', 'purple'],
  BLUE: ['blue', 'cyan', 'green'],
};

export const RULES = {
  maxPlayers: 6,
  maxPerTeam: 3,
  maxHp: 100,
  maxShield: 50,
  shieldRegenPerSec: 10,
  shieldRegenDelayMs: 5_000,
  respawnMs: 3_000,
  spawnProtectionMs: 2_000,
  countdownMs: 3_000,
  headshotMultiplier: 1.5,
  empCooldownMs: 25_000,
  empDurationMs: 2_500,
  reconnectGraceMs: 30_000,
  maxNameLength: 14,
} as const;

export interface Weapon {
  readonly id: WeaponId;
  readonly name: string;
  readonly tagline: string;
  readonly damage: number;
  readonly cooldownMs: number;
  readonly magazine: number;
  readonly reloadMs: number;
  /** Vergrößerung der Ziel-Box, in der ein Schuss noch als Treffer zählt. */
  readonly hitboxScale: number;
  readonly beamColor: string;
  readonly beamWidth: number;
}

export const WEAPONS: Readonly<Record<WeaponId, Weapon>> = {
  pulse: {
    id: 'pulse',
    name: 'Pulse Pistol',
    tagline: 'Schnell und präzise',
    damage: 20,
    cooldownMs: 260,
    magazine: 12,
    reloadMs: 1_200,
    hitboxScale: 1,
    beamColor: '#4d8dff',
    beamWidth: 4,
  },
  scatter: {
    id: 'scatter',
    name: 'Scatter Blaster',
    tagline: 'Breite Streuung, verzeiht viel',
    damage: 45,
    cooldownMs: 850,
    magazine: 5,
    reloadMs: 2_000,
    hitboxScale: 1.6,
    beamColor: '#ff9330',
    beamWidth: 3,
  },
  rail: {
    id: 'rail',
    name: 'Rail Beam',
    tagline: 'Drei Schuss, maximale Wucht',
    damage: 75,
    cooldownMs: 1_400,
    magazine: 3,
    reloadMs: 2_400,
    hitboxScale: 1,
    beamColor: '#b266ff',
    beamWidth: 14,
  },
};

/** Alle Zeitstempel sind Server-Epoch-Millisekunden; 0 bedeutet „nicht aktiv“. */
export interface Player {
  id: string;
  name: string;
  color: PlayerColor;
  team: TeamId | null;
  weapon: WeaponId;
  isBot: boolean;
  connected: boolean;
  alive: boolean;
  hp: number;
  shield: number;
  ammo: number;
  kills: number;
  deaths: number;
  headshots: number;
  damageDealt: number;
  shotsFired: number;
  shotsHit: number;
  reloadUntil: number;
  respawnAt: number;
  protectedUntil: number;
  empUntil: number;
  empReadyAt: number;
}

export interface MatchResult {
  winnerId: string | null;
  winnerTeam: TeamId | null;
  draw: boolean;
}

export interface Room {
  code: string;
  mode: GameMode;
  phase: MatchPhase;
  durationSec: MatchDuration;
  /** Solo-Training gegen Server-Bots, läuft immer in der Simulation. */
  training: boolean;
  hostId: string;
  players: Player[];
  phaseEndsAt: number;
  teamScores: Record<TeamId, number>;
  result: MatchResult | null;
  serverTime: number;
}
