import { z } from 'zod';
import { idSchema, playbackSchema, showSchema } from '../src/services/contracts.ts';

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/);

const password = z.string().min(12).max(200);
export const credentialsSchema = z.strictObject({
  username: usernameSchema,
  password,
});
export const recoveryIssueSchema = z.strictObject({ password });
export const recoverSchema = z.strictObject({
  recoveryCode: z
    .string()
    .trim()
    .regex(/^frame-[A-Za-z0-9_-]{43}$/),
  password,
});

const profile = z.strictObject({
  name: z.string().trim().min(1).max(40),
  avatar: z.enum(['orbit', 'portal', 'ladybug', 'star', 'chemistry', 'moon']),
  bio: z.string().trim().max(160),
});
const trackLanguage = z
  .string()
  .min(2)
  .max(35)
  .refine((value) => {
    try {
      return Intl.getCanonicalLocales(value).length === 1;
    } catch {
      return false;
    }
  }, 'Некорректный языковой тег.');
const trackPreference = z
  .strictObject({
    language: trackLanguage.optional(),
    label: z.string().trim().min(1).max(160).optional(),
  })
  .refine(
    ({ language, label }) => language !== undefined || label !== undefined,
    'Укажите язык или название.',
  );

const preferences = z.strictObject({
  autoplay: z.boolean(),
  subtitles: z.boolean(),
  reduceMotion: z.boolean(),
  spoilerSafe: z.boolean(),
  volume: z.number().min(0).max(100),
  trackPreferences: z
    .strictObject({
      audio: trackPreference.optional(),
      captions: z.union([z.literal('off'), trackPreference]).optional(),
    })
    .optional(),
});
const historyEntry = z
  .strictObject({
    showId: idSchema,
    season: z.number().int().min(1).max(200),
    episode: z.number().int().min(0).max(9999),
    progress: z.number().min(0).max(100),
    updatedAt: z.number().min(0),
    currentTime: z.number().min(0).optional(),
    duration: z.number().positive().optional(),
    completed: z.boolean().optional(),
  })
  .refine(
    ({ currentTime, duration }) =>
      (currentTime === undefined && duration === undefined) ||
      (currentTime !== undefined && duration !== undefined && currentTime <= duration),
  );

const uniqueIds = z
  .array(idSchema)
  .max(10000)
  .transform((ids) => [...new Set(ids)]);
export const savedStateSchema = z.strictObject({
  profile: profile.optional(),
  preferences: preferences.optional(),
  history: z.array(historyEntry).max(1000).optional(),
  library: uniqueIds.optional(),
  watchlist: uniqueIds.optional(),
});

const listDelta = z.strictObject({ add: uniqueIds, remove: uniqueIds });
export const stateSchema = savedStateSchema.extend({
  changes: z
    .strictObject({
      library: listDelta.optional(),
      watchlist: listDelta.optional(),
      history: z
        .strictObject({ upsert: z.array(historyEntry).max(1000), remove: uniqueIds })
        .optional(),
    })
    .optional(),
});

export const playbackIdentity = z.object({
  season: z.number().int().min(1).max(200),
  episode: z.number().int().min(0).max(9999),
});

export function playbackKey({ showId, season, episode }) {
  return [showId, season, episode].join(':');
}

function allowedMediaUrl(value) {
  if (/[\s\\]/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (!value.startsWith('/')) return true;
  try {
    const decoded = decodeURIComponent(new URL(value, 'https://frame.invalid').pathname);
    if (decoded.includes('\\') || decoded.split('/').some((part) => part.startsWith('.')))
      return false;
    return (
      decoded === '/captions.vtt' ||
      ['/assets/', '/films/', '/media/'].some((prefix) => decoded.startsWith(prefix))
    );
  } catch {
    return false;
  }
}

export const importSchema = z
  .strictObject({
    items: z.array(showSchema).max(10000),
    playback: z.array(playbackSchema).max(10000),
  })
  .superRefine(({ items, playback }, ctx) => {
    const titles = new Set(items.map((item) => item.id));
    if (titles.size !== items.length)
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Тайтл указан повторно.' });
    const episodes = new Set();
    const manifests = new Set();
    for (const item of items) {
      const artwork = [
        item.poster,
        item.backdrop,
        item.trailer,
        ...item.episodes.map((episode) => episode.thumbnail),
      ];
      if (artwork.some((value) => value !== undefined && !allowedMediaUrl(value))) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', item.id],
          message: 'Некорректный локальный путь к материалу.',
        });
      }
      for (const episode of item.episodes) episodes.add(playbackKey(episode));
    }
    for (const item of playback) {
      const key = playbackKey(item);
      if (!episodes.has(key) || manifests.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['playback'],
          message: 'Повторный манифест или отсутствующий эпизод.',
        });
        return;
      }
      const paths = [
        item.poster,
        ...item.sources.map((source) => source.src),
        ...item.tracks.map((track) => track.src),
      ];
      if (paths.some((value) => value !== undefined && !allowedMediaUrl(value))) {
        ctx.addIssue({
          code: 'custom',
          path: ['playback', key],
          message: 'Некорректный локальный путь к видео.',
        });
      }
      manifests.add(key);
    }
  });

export const engineStartSchema = z.strictObject({
  magnet: z.string().min(20).max(4096).startsWith('magnet:?'),
  file: z.number().int().min(0).max(99999).optional(),
  season: playbackIdentity.shape.season.optional(),
  episode: z.number().int().min(1).max(10000).optional(),
});
