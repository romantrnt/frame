import { useState, useEffect } from 'react';
import { z } from 'zod';
import { readPersisted, writePersisted } from './persistence';
import { idSchema } from '../services/contracts';
const schema = z.array(idSchema).max(10000);
const load = () => readPersisted('frame:watchlist', schema, []);
export function useWatchlist() {
  const [list, set] = useState(load);
  useEffect(() => {
    const sync = () => set(load());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  function toggle(id: string) {
    const ids = load();
    const next = ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
    set(writePersisted('frame:watchlist', schema, next));
  }
  return { list, toggle };
}
