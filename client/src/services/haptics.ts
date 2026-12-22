/** iOS Safari kennt navigator.vibrate nicht; dort passiert einfach nichts. */
function vibrate(pattern: number | number[]): void {
  if (typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
}

export const haptics = {
  shot: () => vibrate(40),
  hitTaken: () => vibrate([60, 40, 60]),
  elimination: () => vibrate([150]),
};
