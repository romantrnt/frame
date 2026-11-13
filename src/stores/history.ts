import { z } from 'zod';
import { emitStoreEvent, readRaw, writePersisted } from './persistence';

export type HistoryEntry = {
  showId: string;
  season: number;
  episode: number;
  progress: number;
  updatedAt: number;
  currentTime?: number;
  duration?: number;
  completed?: boolean;
};
const identitySchema = z.object({
  showId: z.string().min(1).max(128),
  season: z.number().int().min(1),
  episode: z.number().int().min(0),
});
const rowSchema = identitySchema
  .extend({
    progress: z.number().finite().min(0).max(100),
    updatedAt: z.number().finite().min(0),
    currentTime: z.number().finite().min(0).optional(),
    duration: z.number().finite().positive().optional(),
    completed: z.boolean().optional(),
  })
  .refine(
    (row) => (row.currentTime === undefined) === (row.duration === undefined),
    'Seconds fields must be supplied together',
  );
const historySchema = z.array(rowSchema).max(1000);
const progressSchema = identitySchema.extend({
  currentTime: z.number().finite().min(0),
  duration: z.number().finite().positive(),
});
let volatileHistory: HistoryEntry[] | null = null;

/** Invalid rows are dropped individually so one damaged item does not erase history. */
export function getHistory(): HistoryEntry[] {
  const raw = volatileHistory ?? readRaw('frame:history');
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw
    .flatMap((value) => {
      const result = rowSchema.safeParse(value);
      if (!result.success) return [];
      const row = result.data;
      if (row.currentTime !== undefined && row.duration !== undefined) {
        const currentTime = Math.min(row.currentTime, row.duration);
        return [
          {
            ...row,
            currentTime,
            progress: (currentTime / row.duration) * 100,
            completed: currentTime >= row.duration,
          },
        ];
      }
      return [row];
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((row) => {
      if (seen.has(row.showId)) return false;
      seen.add(row.showId);
      return true;
    })
    .slice(0, 1000);
}
export function getResumePosition(
  showId: string,
  season: number,
  episode: number,
  duration: number,
): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const row = getHistory().find(
    (item) => item.showId === showId && item.season === season && item.episode === episode,
  );
  if (!row || row.completed || row.progress >= 100) return 0;
  const seconds = row.currentTime !== undefined ? row.currentTime : (duration * row.progress) / 100;
  return seconds >= duration ? 0 : Math.max(0, seconds);
}
export function saveHistoryProgress(value: {
  showId: string;
  season: number;
  episode: number;
  currentTime: number;
  duration: number;
}): void {
  const parsed = progressSchema.safeParse(value);
  if (!parsed.success) return;
  const item = parsed.data;
  const currentTime = Math.min(item.currentTime, item.duration);
  const next: HistoryEntry = {
    ...item,
    currentTime,
    progress: (currentTime / item.duration) * 100,
    completed: currentTime >= item.duration,
    updatedAt: Date.now(),
  };
  const rows = [next, ...getHistory().filter((row) => row.showId !== item.showId)].slice(0, 1000);
  try {
    writePersisted('frame:history', historySchema, rows, 'frame:history-updated');
    volatileHistory = null;
  } catch (error) {
    volatileHistory = rows;
    emitStoreEvent('frame:storage-error', error);
    emitStoreEvent('frame:history-updated', rows);
  }
}
export function clearHistory(): void {
  writePersisted('frame:history', historySchema, [], 'frame:history-updated');
  volatileHistory = null;
}
export function removeHistory(showId: string): void {
  writePersisted(
    'frame:history',
    historySchema,
    getHistory().filter((row) => row.showId !== showId),
    'frame:history-updated',
  );
  volatileHistory = null;
}
