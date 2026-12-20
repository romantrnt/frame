import { z } from 'zod';
import { readPersisted, writePersisted } from './persistence';
export const profileSchema = z.object({
  name: z.string().trim().min(1, 'Введи имя').max(40, 'Не больше 40 символов').default('Киноман'),
  avatar: z.enum(['orbit', 'portal', 'ladybug', 'star', 'chemistry', 'moon']).default('orbit'),
  bio: z.string().trim().max(160, 'Не больше 160 символов').default(''),
});
export type Profile = z.infer<typeof profileSchema>;
export const defaultProfile: Profile = { name: 'Киноман', avatar: 'orbit', bio: '' };
export const loadProfile = (): Profile =>
  readPersisted('frame:profile', profileSchema, { ...defaultProfile });
export async function saveProfile(value: Profile): Promise<Profile> {
  return writePersisted('frame:profile', profileSchema, value, 'frame:profile-updated');
}
