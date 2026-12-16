/**
 * The current moment, refreshed twice a minute, so a form that stays open
 * keeps its idea of "the times that have already passed today" up to date.
 */

import { useEffect, useState } from 'react';

export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}
