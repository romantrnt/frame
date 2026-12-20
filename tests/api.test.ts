import { describe, it, expect, vi } from 'vitest';
import { createHttpAdapter } from '../src/services/httpAdapter';

import { shows } from '../src/data';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'x-request-id': 'request-42' },
  });

describe('HTTP service boundary', () => {
  it('uses real configured endpoints, cookie credentials, and no client token', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ items: shows }));
    const api = createHttpAdapter({ baseUrl: 'https://api.example.test/v1/', fetchImpl: fetcher });
    expect(await api.listCatalog()).toHaveLength(shows.length);
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.example.test/v1/catalog',
      expect.objectContaining({
        credentials: 'include',
        signal: expect.any(AbortSignal),
        headers: { Accept: 'application/json' },
      }),
    );
  });
  it.each([
    [401, 'AUTH_REQUIRED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'UNAVAILABLE'],
    [503, 'SERVER'],
  ] as const)('preserves HTTP %i as %s without falling back to demo', async (status, code) => {
    const api = createHttpAdapter({
      baseUrl: '/api',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(json({}, status)),
    });
    await expect(api.getTitle('rick')).rejects.toMatchObject({
      code,
      status,
      requestId: 'request-42',
    });
  });
  it('rejects invalid JSON, unsafe media URLs, and wrong playback identity', async () => {
    const manifest = {
      showId: 'rick',
      title: 'Пилот',
      season: 1,
      episode: 0,
      durationSeconds: null,
      isDemo: false,
      sources: [{ type: 'video/mp4', src: '/media/test.mp4' }],
      tracks: [],
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('<html>fallback</html>'))
      .mockResolvedValueOnce(
        json({ ...manifest, sources: [{ src: 'javascript:alert(1)', type: 'video/mp4' }] }),
      )
      .mockResolvedValueOnce(json({ ...manifest, episode: 9 }));
    const api = createHttpAdapter({ baseUrl: '/api', fetchImpl: fetcher });
    for (let i = 0; i < 3; i++)
      await expect(api.getPlayback('rick', 1, 0)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
  });
  it('supports explicit HLS manifests and does not invent quality levels', async () => {
    const manifest = {
      showId: 'rick',
      title: 'Пилот',
      season: 1,
      episode: 0,
      durationSeconds: null,
      isDemo: false,
      sources: [{ type: 'video/mp4', src: '/media/test.mp4' }],
      tracks: [],
    };
    const api = createHttpAdapter({
      baseUrl: '/api',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        json({
          ...manifest,
          isDemo: false,
          title: 'Пилот',
          sources: [
            {
              src: 'https://cdn.example.test/stream.m3u8?signature=short-lived',
              type: 'application/vnd.apple.mpegurl',
            },
          ],
        }),
      ),
    });
    const result = await api.getPlayback('rick', 1, 0);
    expect(result.isDemo).toBe(false);
    expect(result.sources[0].height).toBeUndefined();
    expect(result.sources[0].type).toBe('application/vnd.apple.mpegurl');
  });
  it('rejects mismatched episode identity and duplicate titles at the boundary', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ items: [shows[0], shows[0]] }))
      .mockResolvedValueOnce(
        json({ item: { ...shows[0], episodes: [{ ...shows[0].episodes[0], showId: 'star' }] } }),
      );
    const api = createHttpAdapter({ baseUrl: '/api', fetchImpl: fetcher });
    await expect(api.listCatalog()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(api.getTitle('rick')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
  it('sends validated admin PATCH and rejects unexpected fields before fetch', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json({ item: { ...shows[0], visible: false } }));
    const api = createHttpAdapter({ baseUrl: '/api/v1', fetchImpl: fetcher });
    const updated = await api.updateCatalogEntry('rick', { visible: false });
    expect(updated.visible).toBe(false);
    expect(fetcher).toHaveBeenCalledWith(
      '/api/v1/admin/catalog/rick',
      expect.objectContaining({ method: 'PATCH', body: '{"visible":false}' }),
    );
    await expect(api.updateCatalogEntry('rick', { rating: 20 })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('cancels the underlying request instead of returning stale data', async () => {
    const fetcher = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
            once: true,
          });
        }),
    );
    const api = createHttpAdapter({ baseUrl: '/api', fetchImpl: fetcher });
    const controller = new AbortController();
    const request = api.getTitle('rick', controller.signal);
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
  it('times out unresponsive transports and distinguishes network failures', async () => {
    vi.useFakeTimers();
    try {
      const hanging = vi.fn<typeof fetch>(
        (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
              once: true,
            });
          }),
      );
      const api = createHttpAdapter({ baseUrl: '/api', fetchImpl: hanging, timeoutMs: 100 });
      const assertion = expect(api.listCatalog()).rejects.toMatchObject({ code: 'TIMEOUT' });
      await vi.advanceTimersByTimeAsync(101);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
    const api = createHttpAdapter({
      baseUrl: '/api',
      fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Offline')),
    });
    await expect(api.listCatalog()).rejects.toMatchObject({ code: 'NETWORK' });
  });
  it('rejects credential-bearing or executable API base URLs', () => {
    for (const baseUrl of [
      'javascript:alert(1)',
      'https://user:password@example.test',
      '//unknown.test/api',
    ])
      expect(() => createHttpAdapter({ baseUrl })).toThrow();
  });
});
