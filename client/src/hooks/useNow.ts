import { useEffect, useState } from 'react';

/** Aktuelle Zeit in Server-Millisekunden, regelmäßig aktualisiert (für Countdowns). */
export function useNow(clockOffset: number, intervalMs = 100): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now + clockOffset;
}
