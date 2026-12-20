import { z } from 'zod';
import { showSchema, type Episode, type Show } from './contracts';

const API = 'https://api.tvmaze.com';
const IMAGE_HOST = 'static.tvmaze.com';
const FALLBACK = '/assets/fallback.svg';
const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const text = z.string().nullish();
const minutes = z.number().finite().positive().nullish();
const image = z.object({ medium: text, original: text }).nullish();
const tvShow = z.object({
  id,
  name: z.string().trim().min(1).max(300),
  premiered: text,
  summary: text,
  genres: z.array(z.string()).default([]),
  runtime: minutes,
  averageRuntime: minutes,
  image,
  rating: z.object({ average: z.number().finite().min(0).max(10).nullish() }).nullish(),
});
const tvEpisode = z.object({
  id,
  name: text,
  season: z.number().int().nullish(),
  number: z.number().int().nullish(),
  runtime: minutes,
  airdate: text,
  summary: text,
  image,
});
const details = tvShow.extend({
  _embedded: z.object({
    episodes: z.array(tvEpisode),
    cast: z.array(z.object({ person: z.object({ name: z.string() }) })),
    akas: z.array(
      z.object({ name: z.string(), country: z.object({ code: z.string() }).nullish() }),
    ),
  }),
});
const images = z.array(
  z.object({
    type: text,
    main: z.boolean().optional(),
    resolutions: z.object({ original: z.object({ url: z.string() }).optional() }),
  }),
);
const genres: Record<string, string> = {
  Action: 'Боевик',
  Adventure: 'Приключения',
  Anime: 'Аниме',
  Children: 'Семейный',
  Comedy: 'Комедия',
  Crime: 'Криминал',
  Drama: 'Драма',
  Espionage: 'Шпионаж',
  Family: 'Семейный',
  Fantasy: 'Фэнтези',
  Food: 'Кулинария',
  History: 'История',
  Horror: 'Ужасы',
  Legal: 'Юридический',
  Medical: 'Медицина',
  Music: 'Музыка',
  Mystery: 'Детектив',
  Nature: 'Природа',
  Romance: 'Мелодрама',
  'Science-Fiction': 'Фантастика',
  Sports: 'Спорт',
  Supernatural: 'Мистика',
  Thriller: 'Триллер',
  Travel: 'Путешествия',
  War: 'Военный',
  Western: 'Вестерн',
};

type FetchOptions = { signal?: AbortSignal; refresh?: boolean };
type CacheEntry = { data: unknown; expires: number };
const cache = new Map<string, CacheEntry>();
let rateLimitedUntil = 0;

export type TvmazeHit = {
  id: number;
  name: string;
  year?: number;
  poster?: string;
};

export function tvmazeShowUrl(id: number): string {
  return `https://www.tvmaze.com/shows/${id}`;
}

async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  { signal, refresh }: FetchOptions,
  ttl: number,
): Promise<T> {
  signal?.throwIfAborted();
  const stored = cache.get(path);
  if (!refresh && stored && stored.expires > Date.now()) return stored.data as T;
  if (Date.now() < rateLimitedUntil) {
    throw new Error('TVmaze ограничил запросы. Повторите через несколько секунд.');
  }
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(
    () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
    12000,
  );
  try {
    let response: Response;
    let payload: unknown;
    try {
      response = await fetch(API + path, {
        cache: refresh ? 'reload' : 'default',
        credentials: 'omit',
        signal: controller.signal,
      });
      if (response.ok) payload = await response.json();
    } catch (error) {
      signal?.throwIfAborted();
      if (controller.signal.aborted)
        throw new Error('TVmaze не ответил вовремя. Попробуйте ещё раз.');
      if (error instanceof SyntaxError) throw new Error('TVmaze вернул некорректные данные.');
      throw new Error('Не удалось связаться с TVmaze. Проверьте подключение.');
    }
    signal?.throwIfAborted();
    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      const parsed = retryAfter ? Number(retryAfter) : NaN;
      const delay = Number.isFinite(parsed) ? parsed * 1000 : 10000;
      rateLimitedUntil = Date.now() + Math.max(2000, Math.min(60000, delay));
      throw new Error('TVmaze ограничил запросы. Повторите через несколько секунд.');
    }
    if (!response.ok) throw new Error('TVmaze не смог загрузить данные. Попробуйте ещё раз.');
    const result = schema.safeParse(payload);
    if (!result.success) throw new Error('TVmaze вернул некорректные данные.');
    if (cache.size >= 30) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(path, { data: result.data, expires: Date.now() + ttl });
    return result.data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

function year(value: string | null | undefined): number | undefined {
  const year = Number(value?.match(/^(\d{4})(?:-|$)/)?.[1]);
  return year >= 1880 && year <= 2200 ? year : undefined;
}

function artwork(value: string | null | undefined): string | undefined {
  if (!value || value.length > 4096) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.host === IMAGE_HOST && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    /* A missing or invalid image uses the fallback. */
  }
}

function plainText(value: string | null | undefined, limit: number): string {
  if (!value) return '';
  const template = document.createElement('template');
  template.innerHTML = value;
  template.content.querySelectorAll('script, style, noscript').forEach((node) => node.remove());
  template.content.querySelectorAll('p, li, br').forEach((node) => node.after('\n'));
  return (template.content.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function normalize(name: string): string {
  return name
    .normalize('NFKC')
    .toLocaleLowerCase('ru')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function findTvmazeMatch(
  items: readonly Show[],
  tvmazeId: number,
  originalTitle: string,
  premiered: number | undefined,
): Show | undefined {
  const byId = items.filter((show) => show.tvmazeId === tvmazeId);
  if (byId.length === 1) return byId[0];
  if (byId.length > 1) throw new Error('Несколько записей уже связаны с этим сериалом TVmaze.');
  if (premiered === undefined) return;
  const byTitle = items.filter(
    (show) =>
      show.type === 'series' &&
      show.tvmazeId === undefined &&
      show.year === premiered &&
      normalize(show.originalTitle) === normalize(originalTitle),
  );
  if (byTitle.length > 1)
    throw new Error('В каталоге несколько сериалов с таким названием и годом.');
  return byTitle[0];
}

export async function searchTvmazeShows(
  input: string,
  options: FetchOptions = {},
): Promise<TvmazeHit[]> {
  const query = input.trim().replace(/\s+/g, ' ').slice(0, 200);
  if (query.length < 2) return [];
  const matches = await request(
    '/search/shows?q=' + encodeURIComponent(query),
    z.array(z.object({ show: tvShow })),
    options,
    120000,
  );
  return matches.slice(0, 12).map(({ show }) => ({
    id: show.id,
    name: show.name,
    year: year(show.premiered),
    poster: artwork(show.image?.medium),
  }));
}

function mappedEpisodes(
  records: z.infer<typeof tvEpisode>[],
  showId: string,
  backdrop: string,
  kept: Episode[],
): Episode[] {
  const episodes = [...kept];
  const byId = new Set(episodes.map((episode) => episode.id));
  const slotKey = ({ season, episode }: Pick<Episode, 'season' | 'episode'>) =>
    `${season}:${episode}`;
  const slots = new Set(episodes.map(slotKey));
  for (const record of records) {
    const { season, number } = record;
    if (!season || season < 1 || season > 200 || !number || number < 1 || number > 10000) continue;
    const episodeId = 'tvmaze-episode-' + record.id;
    const episode: Episode = {
      id: episodeId,
      showId,
      season,
      episode: number - 1,
      title: record.name?.trim().slice(0, 300) || `Серия ${number}`,
      durationSeconds: record.runtime ? record.runtime * 60 : null,
      thumbnail: artwork(record.image?.original) ?? artwork(record.image?.medium) ?? backdrop,
      availability: 'unavailable',
      description: plainText(record.summary, 10000) || undefined,
    };
    const key = slotKey(episode);
    if (byId.has(episodeId) || slots.has(key)) continue;
    if (episodes.length >= 10000)
      throw new Error('В сериале более 10 000 серий. Импортируйте нужные сезоны вручную.');
    episodes.push(episode);
    byId.add(episodeId);
    slots.add(key);
  }
  return episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
}

function mergeArtwork(existing: string | undefined, next: string | undefined): string {
  if (existing && existing !== FALLBACK && !artwork(existing)) return existing;
  return next ?? existing ?? FALLBACK;
}

export async function loadTvmazeShow(
  tvmazeId: number,
  items: readonly Show[],
  options: FetchOptions = {},
): Promise<Show> {
  if (!id.safeParse(tvmazeId).success) throw new Error('Некорректный идентификатор TVmaze.');
  const path = '/shows/' + tvmazeId;
  const ttl = 20 * 60000;
  const [remote, gallery] = await Promise.all([
    request(path + '?embed[]=episodes&embed[]=cast&embed[]=akas', details, options, ttl),
    request(path + '/images', images, options, ttl).catch(() => {
      options.signal?.throwIfAborted();
      return [];
    }),
  ]);
  if (remote.id !== tvmazeId) throw new Error('TVmaze вернул другой сериал.');
  const record = remote._embedded;
  const dates = record.episodes.flatMap((episode) => year(episode.airdate) ?? []);
  const premiered = year(remote.premiered) ?? (dates.length ? Math.min(...dates) : undefined);
  const existing = findTvmazeMatch(items, tvmazeId, remote.name, premiered);
  const showId = existing?.id ?? 'tvmaze-' + tvmazeId;
  if (!existing && items.some((item) => item.id === showId)) {
    throw new Error('Этот идентификатор уже занят в каталоге.');
  }
  const knownYear = existing?.year ?? premiered;
  const duration =
    remote.averageRuntime ??
    remote.runtime ??
    record.episodes.find((episode) => episode.runtime)?.runtime ??
    existing?.duration;
  if (!knownYear || !duration) {
    throw new Error('У TVmaze пока нет года премьеры или длительности. Добавьте сериал вручную.');
  }
  const russianTitle = record.akas
    .find((entry) => entry.country?.code === 'RU' && /[А-ЯЁ]/iu.test(entry.name))
    ?.name.trim();
  const poster = mergeArtwork(
    existing?.poster,
    artwork(remote.image?.original) ?? artwork(remote.image?.medium),
  );
  const backgrounds = gallery.filter((entry) => entry.type === 'background');
  const cover = backgrounds.find((entry) => entry.main) ?? backgrounds[0];
  const backdrop = mergeArtwork(
    existing?.backdrop,
    artwork(cover?.resolutions.original?.url) ?? (existing?.backdrop || poster),
  );
  const episodes = mappedEpisodes(record.episodes, showId, backdrop, existing?.episodes ?? []);
  const availableSeasons = [...new Set(episodes.map((episode) => episode.season))];
  const translatedGenres = [
    ...new Set(remote.genres.map((genre) => genres[genre] ?? genre).filter((name) => name.trim())),
  ];
  const actors = [
    ...new Set(record.cast.map(({ person }) => person.name.trim().slice(0, 150)).filter(Boolean)),
  ];
  return showSchema.parse({
    ...existing,
    id: showId,
    tvmazeId,
    title: existing?.title ?? (russianTitle?.slice(0, 300) || remote.name),
    originalTitle: remote.name,
    year: knownYear,
    rating: remote.rating?.average ?? existing?.rating ?? 0,
    age: existing?.age ?? '',
    genres: translatedGenres.length ? translatedGenres.slice(0, 30) : (existing?.genres ?? []),
    seasons: Math.max(existing?.seasons ?? 1, ...availableSeasons),
    poster,
    backdrop,
    color: existing?.color ?? '#afbeca',
    description: existing?.description ?? plainText(remote.summary, 20000),
    duration,
    type: 'series',
    cast: actors.length ? actors.slice(0, 100) : (existing?.cast ?? []),
    episodeNames: episodes.map((episode) => episode.title),
    availableSeasons,
    episodes,
    visible: existing?.visible ?? true,
    tagline: existing?.tagline ?? '',
  });
}
