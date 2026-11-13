import { z } from 'zod';
import { readPersisted, writePersisted } from './persistence';
const librarySchema = z
  .array(z.string().min(1).max(128))
  .max(10000)
  .transform((ids) => [...new Set(ids)]);
export const getLibrary = (): string[] => readPersisted('frame:library', librarySchema, []);
export const saveLibrary = (ids: string[]): string[] =>
  writePersisted('frame:library', librarySchema, ids, 'frame:library-updated');
export function toggleLibrary(id: string): string[] {
  const current = getLibrary();
  return saveLibrary(
    current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
  );
}
