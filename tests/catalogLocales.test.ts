import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { describe, expect, test } from 'vitest';
import { createFrameServer } from '../server/index.mjs';
import seed from '../server/seed.json';
import { localizeShow } from '../src/i18n/catalog';
import { createLocalAdapter } from '../src/services/localAdapter';
import { catalogResponseSchema, showSchema, type Show } from '../src/services/contracts';

function humanText(show: Show): string[] {
  return [
    show.title,
    show.description,
    show.tagline,
    ...show.genres,
    ...show.cast,
    ...(show.directors ?? []),
    ...show.episodeNames,
    ...show.episodes.flatMap((episode) => [episode.title, episode.description ?? '']),
  ].filter(Boolean);
}

function identifiersAndMedia(show: Show) {
  return {
    id: show.id,
    originalTitle: show.originalTitle,
    poster: show.poster,
    backdrop: show.backdrop,
    trailer: show.trailer,
    year: show.year,
    age: show.age,
    color: show.color,
    type: show.type,
    duration: show.duration,
    rating: show.rating,
    visible: show.visible,
    seasons: show.seasons,
    availableSeasons: show.availableSeasons,
    tvmazeId: show.tvmazeId,
    episodes: show.episodes.map(
      ({ id, showId, season, episode, thumbnail, durationSeconds, availability }) => ({
        id,
        showId,
        season,
        episode,
        thumbnail,
        durationSeconds,
        availability,
      }),
    ),
  };
}

function verifyLocales(shows: Show[]) {
  for (const show of shows) {
    const original = structuredClone(show);
    expect(localizeShow(show, 'ru')).toBe(show);
    for (const lang of ['en', 'zh'] as const) {
      const translated = localizeShow(show, lang);
      expect(showSchema.safeParse(translated).success, `${lang} ${show.id}`).toBe(true);
      expect(identifiersAndMedia(translated)).toEqual(identifiersAndMedia(original));
      for (const text of humanText(translated)) {
        expect(text, `${lang} ${show.id}`).not.toMatch(/\p{Script=Cyrillic}/u);
        if (lang === 'zh') expect(text, show.id).toMatch(/\p{Script=Han}/u);
      }
    }
    expect(show).toEqual(original);
  }
}

describe('starter catalog localization', () => {
  test('localizes all ten cards and their episodes from the local adapter', async () => {
    const shows = await createLocalAdapter().listCatalog();
    expect(shows).toHaveLength(10);
    verifyLocales(shows);
  });

  test('localizes all eighteen cards and seventy episodes from the SQLite HTTP catalog', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'frame-catalog-locale-'));
    try {
      const app = await createFrameServer({
        dataDir,
        seed,
        password: 'catalog-localization-fixture-password',
        log: () => {},
      });
      try {
        app.server.listen(0, '127.0.0.1');
        await once(app.server, 'listening');
        const port = (app.server.address() as AddressInfo).port;
        const response = await fetch(`http://127.0.0.1:${port}/api/v1/catalog`);
        expect(response.status).toBe(200);
        const { items } = catalogResponseSchema.parse(await response.json());
        expect(items).toHaveLength(18);
        expect(items.flatMap((show) => show.episodes)).toHaveLength(70);
        verifyLocales(items);
        const series = items.find((show) => show.id === 'caminandes')!;
        expect(localizeShow(series, 'en').episodes.map((episode) => episode.title)).toEqual([
          'Llama Drama',
          'Gran Dillama',
          'Llamigos',
        ]);
        const zh = localizeShow(series, 'zh');
        expect(zh.title).toBe('卡米南德斯');
        expect(zh.episodes[0].description).toContain('巴塔哥尼亚');
      } finally {
        await app.close();
      }
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  test('preserves changed fields and episodes without affecting unchanged text', async () => {
    const source = await createLocalAdapter().getTitle('rick');
    const firstEpisode = source.episodes[0];
    const customEpisode = { ...firstEpisode, id: 'new-episode', episode: 999, title: 'Пилот' };
    const edited: Show = {
      ...source,
      title: 'Дюна',
      tagline: source.tagline + ' ',
      description: source.description + ' Авторская версия.',
      genres: ['Анимация', 'Авторский жанр'],
      cast: [...source.cast, 'Авторский актёр'],
      directors: ['Авторский режиссёр'],
      episodeNames: ['Авторская серия', ...source.episodeNames.slice(1), 'Пилот'],
      episodes: [
        { ...firstEpisode, title: 'Свой пилот', description: 'Авторское описание' },
        ...source.episodes.slice(1),
        customEpisode,
      ],
    };
    for (const lang of ['en', 'zh'] as const) {
      const translated = localizeShow(edited, lang);
      expect(translated.title).toBe(edited.title);
      expect(translated.description).toBe(edited.description);
      expect(translated.tagline).toBe(edited.tagline);
      expect(translated.genres[0]).toBe(lang === 'en' ? 'Animation' : '动画');
      expect(translated.genres[1]).toBe('Авторский жанр');
      expect(translated.cast.at(-1)).toBe('Авторский актёр');
      expect(translated.directors).toEqual(['Авторский режиссёр']);
      expect(translated.episodeNames[0]).toBe('Авторская серия');
      expect(translated.episodeNames.at(-1)).toBe('Пилот');
      expect(translated.episodes[0]).toEqual(edited.episodes[0]);
      expect(translated.episodes[1].title).not.toBe(edited.episodes[1].title);
      expect(translated.episodes.at(-1)).toBe(customEpisode);
    }
    const custom = { ...source, id: 'constructor' };
    expect(localizeShow(custom, 'en')).toBe(custom);
    expect(localizeShow(custom, 'zh')).toBe(custom);
  });
});
