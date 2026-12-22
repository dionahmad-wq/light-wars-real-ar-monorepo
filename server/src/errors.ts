import type { ErrorCode } from '../../client/src/types/index.js';

/** Erwartbarer Fehler, dessen Text direkt beim Spieler angezeigt werden darf. */
export class GameError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'GameError';
  }
}
