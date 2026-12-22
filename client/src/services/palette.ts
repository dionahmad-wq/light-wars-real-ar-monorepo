import type { PlayerColor, TeamId } from '../types/index.js';

export const COLOR_HEX: Readonly<Record<PlayerColor, string>> = {
  red: '#ff3347',
  blue: '#2f6bff',
  green: '#2ee66b',
  yellow: '#ffd60a',
  purple: '#a64dff',
  cyan: '#19e3ff',
};

export const COLOR_LABEL: Readonly<Record<PlayerColor, string>> = {
  red: 'Rot',
  blue: 'Blau',
  green: 'Grün',
  yellow: 'Gelb',
  purple: 'Lila',
  cyan: 'Cyan',
};

export const TEAM_LABEL: Readonly<Record<TeamId, string>> = { RED: 'Team Rot', BLUE: 'Team Blau' };
export const TEAM_HEX: Readonly<Record<TeamId, string>> = { RED: '#ff3347', BLUE: '#4d8dff' };
