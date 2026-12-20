import { describe, expect, it, vi } from 'vitest';
import type { Show } from '../src/services/contracts';

const payload = {
  id: 19,
  name: 'A Story!',
  genres: ['Drama', 'Crime', 'Drama'],
  premiered: '2019-02-10',
  averageRuntime: 40,
  rating: { average: 7.2 },
  summary: '<p>Первая &amp; вторая</p><p>История</p><script>ignored</script>',
  image: { original: 'https://static.tvmaze.com/poster.jpg' },
  _embedded: {
    episodes: [
      { id: 101, name: 'Pilot', season: 1, number: 1, runtime: 43, summary: '<p>Серия</p>' },
      { id: 102, name: 'Return', season: 2, number: 3 },
      { id: 103, name: 'Duplicate', season: 2, number: 3 },
      { id: 104, name: 'Special', season: 0, number: null },
    ],
    cast: [{ person: { name: 'Anna' } }, { person: { name: 'Anna' } }],
    akas: [{ name: 'История', country: { code: 'RU' } }],
  },
};
const local: Show = {
  id: 'local-id',
  type: 'series',
  title: 'Отредактированное название',
  originalTitle: 'A STORY',
  description: 'Отредактированное описание',
  age: '16+',
  year: 2019,
  rating: 8,
  genres: ['Драма'],
  seasons: 1,
  availableSeasons: [1],
  episodeNames: ['Первая серия'],
  duration: 40,
  cast: [],
  tagline: '',
  color: '#665544',
  poster: '/assets/local-poster.jpg',
  backdrop: '/assets/local-backdrop.jpg',
  visible: false,
  episodes: [
    {
      id: 'local-episode',
      showId: 'local-id',
      season: 1,
      episode: 0,
      title: 'Первая серия',
      thumbnail: '/assets/local-backdrop.jpg',
      durationSeconds: 2580,
      description: 'Своё описание',
      availability: 'available',
    },
  ],
};

async function api(f: ReturnType<typeof vi.fn<typeof fetch>>) {
  vi.resetModules();
  vi.stubGlobal('fetch', f);
  return import('../src/services/tvmaze');
}

describe('Импорт TVmaze', () => {
  it('кеширует поиск по нормализованному запросу и не отправляет cookies', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json([{ score: 0.9, show: payload }]));
    const { searchTvmazeShows } = await api(fetch);
    expect(await searchTvmazeShows(' ')).toEqual([]);
    const results = await searchTvmazeShows('  Моя   история  ');
    expect(results).toEqual([{ id: 19, name: 'A Story!', year: 2019, poster: undefined }]);
    await searchTvmazeShows('Моя история');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.tvmaze.com/search/shows?q=' + encodeURIComponent('Моя история'),
      expect.objectContaining({ credentials: 'omit' }),
    );
  });

  it('импортирует локализованное название, сезоны, актёров и очищенное описание', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url) => {
      if (String(url).endsWith('/images')) {
        return Response.json([
          {
            type: 'background',
            resolutions: { original: { url: 'https://static.tvmaze.com/background.jpg' } },
          },
        ]);
      }
      return Response.json(payload);
    });
    const { loadTvmazeShow } = await api(fetch);
    const show = await loadTvmazeShow(19, []);
    expect(show).toMatchObject({
      id: 'tvmaze-19',
      tvmazeId: 19,
      title: 'История',
      originalTitle: 'A Story!',
      genres: ['Драма', 'Криминал'],
      cast: ['Anna'],
      seasons: 2,
      availableSeasons: [1, 2],
      description: 'Первая & вторая История',
      backdrop: 'https://static.tvmaze.com/background.jpg',
      episodes: [
        { season: 1, episode: 0, durationSeconds: 2580, availability: 'unavailable' },
        { season: 2, episode: 2, durationSeconds: null, availability: 'unavailable' },
      ],
    });
    await loadTvmazeShow(19, []);
    expect(fetch).toHaveBeenCalledTimes(2);
    await loadTvmazeShow(19, [], { refresh: true });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(fetch.mock.calls[2][1]?.cache).toBe('reload');
  });

  it('сохраняет локальную редактуру, номера и доступность при повторном импорте', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async (url) =>
        Response.json(String(url).endsWith('/images') ? [] : payload),
      );
    const { loadTvmazeShow } = await api(fetch);
    const first = await loadTvmazeShow(19, [local]);
    expect(first).toMatchObject({
      id: local.id,
      tvmazeId: 19,
      title: local.title,
      description: local.description,
      visible: false,
      poster: local.poster,
      episodes: [local.episodes[0], { id: 'tvmaze-episode-102', episode: 2 }],
    });
    const renumbered = {
      ...payload,
      _embedded: {
        ...payload._embedded,
        episodes: payload._embedded.episodes
          .filter((episode) => episode.id !== 103)
          .map((episode) => (episode.id === 102 ? { ...episode, number: 4 } : episode)),
      },
    };
    fetch.mockImplementation(async (url) =>
      Response.json(String(url).endsWith('/images') ? [] : renumbered),
    );
    const second = await loadTvmazeShow(19, [first], { refresh: true });
    expect(second.episodes).toEqual(first.episodes);
  });

  it('обрабатывает неоднозначное совпадение, неизвестный год и отсутствие обложки', async () => {
    const metadata = { ...payload, image: { original: 'https://untrusted.example/art.jpg' } };
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url) => {
      if (String(url).endsWith('/images')) return new Response(null, { status: 503 });
      return Response.json(metadata);
    });
    const { loadTvmazeShow } = await api(fetch);
    await expect(loadTvmazeShow(19, [local, { ...local, id: 'local-id2' }])).rejects.toThrow(
      'несколько сериалов',
    );
    const show = await loadTvmazeShow(19, []);
    expect(show.poster).toBe('/assets/fallback.svg');
    metadata.premiered = '';
    await expect(loadTvmazeShow(19, [], { refresh: true })).rejects.toThrow('года премьеры');
  });

  it('останавливает медленный запрос через 12 секунд', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockImplementation(
          async (_url, config) =>
            new Promise((_resolve, reject) =>
              config?.signal?.addEventListener('abort', () => reject(config.signal?.reason)),
            ),
        );
      const { searchTvmazeShows } = await api(fetch);
      const result = expect(searchTvmazeShows('история')).rejects.toThrow('не ответил вовремя');
      await vi.advanceTimersByTimeAsync(12000);
      await result;
      expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('учитывает 429 и передаёт отмену в fetch', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(
        async () => new Response(null, { status: 429, headers: { 'retry-after': '2' } }),
      );
    const { searchTvmazeShows } = await api(fetch);
    await expect(searchTvmazeShows('история')).rejects.toThrow('ограничил запросы');
    await expect(searchTvmazeShows('триллер')).rejects.toThrow('ограничил запросы');
    expect(fetch).toHaveBeenCalledTimes(1);
    const waitingFetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(
        async (_url, config) =>
          new Promise((_resolve, reject) =>
            config?.signal?.addEventListener('abort', () => reject(config.signal?.reason)),
          ),
      );
    const fresh = await api(waitingFetch);
    const controller = new AbortController();
    const waiting = fresh.searchTvmazeShows('история', { signal: controller.signal });
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(waitingFetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});
