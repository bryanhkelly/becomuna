import { useEffect, useState } from 'react';

/** The search text once typing pauses, so each keystroke does not become a
 * request (and, for account searches, an audit record). */
export function useSettled(value: string, delay = 400) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
