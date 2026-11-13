import { z } from 'zod';
import { readPersisted, writePersisted } from './persistence';
export const preferencesSchema = z.object({
  autoplay: z.boolean().default(true),
  subtitles: z.boolean().default(false),
  reduceMotion: z.boolean().default(false),
  spoilerSafe: z.boolean().default(true),
  volume: z.number().finite().min(0).max(100).default(75),
});
export type Preferences = z.infer<typeof preferencesSchema>;
export const defaultPreferences: Preferences = {
  autoplay: true,
  subtitles: false,
  reduceMotion: false,
  spoilerSafe: true,
  volume: 75,
};
export const loadPreferences = (): Preferences =>
  readPersisted('frame:settings', preferencesSchema, { ...defaultPreferences });
export async function savePreferences(value: Preferences): Promise<Preferences> {
  return writePersisted('frame:settings', preferencesSchema, value, 'frame:settings-updated');
}
export const resetPreferences = (): Promise<Preferences> =>
  savePreferences({ ...defaultPreferences });
