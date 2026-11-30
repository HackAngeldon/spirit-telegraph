import { useEffect, useState } from 'react';

/** performance.now(), refreshed every `intervalMs` while non-null. */
export function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (intervalMs === null) return;
    const id = window.setInterval(() => setNow(performance.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
