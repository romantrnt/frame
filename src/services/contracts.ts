import { z } from 'zod';
export const idSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
export const mediaUrlSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => {
    if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return true;
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Expected an absolute HTTP(S) URL or a same-origin root-relative path');
export const episodeSchema = z.object({
  id: idSchema,
  showId: idSchema,
  season: z.number().int().min(1).max(200),
  episode: z.number().int().min(0).max(9999),
  title: z.string().min(1).max(300),
  durationSeconds: z.number().finite().positive().nullable(),
  thumbnail: mediaUrlSchema,
  availability: z.enum(['demo', 'available', 'unavailable']),
  description: z.string().max(10000).optional(),
});
export type Episode = z.infer<typeof episodeSchema>;
export const showSchema = z
  .object({
    id: idSchema,
    title: z.string().min(1).max(300),
    originalTitle: z.string().max(300),
    year: z.number().int().min(1880).max(2200),
    rating: z.number().finite().min(0).max(10),
    genres: z.array(z.string().min(1).max(80)).max(30),
    seasons: z.number().int().min(1).max(200),
    age: z.string().max(20),
    poster: mediaUrlSchema,
    backdrop: mediaUrlSchema,
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    description: z.string().max(20000),
    type: z.enum(['series', 'movie']),
    tagline: z.string().max(1000).default(''),
    duration: z.number().finite().positive(),
    episodeNames: z.array(z.string().min(1).max(300)).max(10000),
    tvmazeId: z.number().int().positive().optional(),
    directors: z.array(z.string().min(1).max(150)).max(100).optional(),
    trailer: mediaUrlSchema.optional(),
    cast: z.array(z.string().max(150)).max(100),
    visible: z.boolean().default(true),
    availableSeasons: z.array(z.number().int().min(1).max(200)).max(200),
    episodes: z.array(episodeSchema).max(10000),
  })
  .superRefine((show, ctx) => {
    const keys = new Set<string>();
    const ids = new Set<string>();
    for (const episode of show.episodes) {
      const key = `${episode.season}:${episode.episode}`;
      if (
        episode.showId !== show.id ||
        episode.season > show.seasons ||
        keys.has(key) ||
        ids.has(episode.id)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Invalid or duplicate episode identity',
          path: ['episodes'],
        });
      }
      keys.add(key);
      ids.add(episode.id);
    }
    const seasons = [...new Set(show.episodes.map((episode) => episode.season))].sort(
      (a, b) => a - b,
    );
    if (
      new Set(show.availableSeasons).size !== show.availableSeasons.length ||
      JSON.stringify([...new Set(show.availableSeasons)].sort((a, b) => a - b)) !==
        JSON.stringify(seasons)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'availableSeasons must describe provided episodes',
        path: ['availableSeasons'],
      });
    }
  });
export type Show = z.infer<typeof showSchema>;
export const sourceSchema = z
  .object({
    src: z.union([
      mediaUrlSchema,
      z
        .string()
        .max(4096)
        .regex(/^magnet:\?xt=urn:btih:(?:[0-9a-f]{40}|[a-z2-7]{32})(?:&[^\s]*)?$/i),
    ]),
    type: z.enum([
      'video/mp4',
      'video/webm',
      'application/vnd.apple.mpegurl',
      'application/x-bittorrent',
    ]),
    file: z.number().int().min(0).max(99999).optional(),
    height: z.number().int().positive().max(16384).optional(),
    bitrate: z.number().int().positive().max(1_000_000_000).optional(),
    language: z
      .string()
      .regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i)
      .max(32)
      .optional(),
    codecs: z
      .string()
      .regex(/^[a-z0-9., _-]+$/i)
      .max(160)
      .optional(),
    label: z.string().max(80).optional(),
  })
  .refine(
    (source) =>
      source.type === 'application/x-bittorrent'
        ? source.src.toLowerCase().startsWith('magnet:?')
        : source.file === undefined && !source.src.toLowerCase().startsWith('magnet:?'),
    'Проверьте тип источника',
  );
export const trackSchema = z.object({
  src: mediaUrlSchema,
  kind: z.enum(['captions', 'subtitles']),
  srcLang: z.string().min(2).max(20),
  label: z.string().min(1).max(80),
  default: z.boolean().optional(),
});
export const playbackSchema = z.object({
  showId: idSchema,
  season: z.number().int().min(1),
  episode: z.number().int().min(0),
  title: z.string().min(1).max(300),
  durationSeconds: z.number().finite().positive().nullable(),
  isDemo: z.boolean(),
  demoNotice: z.string().max(2000).optional(),
  attribution: z.string().max(2000).optional(),
  poster: mediaUrlSchema.optional(),
  sources: z.array(sourceSchema).min(1).max(30),
  tracks: z.array(trackSchema).max(50),
  expiresAt: z.iso.datetime().optional(),
});
export type PlaybackManifest = z.infer<typeof playbackSchema>;
export type MediaSource = z.infer<typeof sourceSchema>;
export type MediaTrack = z.infer<typeof trackSchema>;
export const catalogResponseSchema = z
  .object({ items: z.array(showSchema).max(10000) })
  .superRefine(({ items }, ctx) => {
    if (new Set(items.map((item) => item.id)).size !== items.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate catalog identity', path: ['items'] });
  });
export const titleResponseSchema = z.object({ item: showSchema });
export const catalogPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    rating: z.number().finite().min(0).max(10).optional(),
    visible: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'No changes provided');
export type CatalogPatch = z.infer<typeof catalogPatchSchema>;
