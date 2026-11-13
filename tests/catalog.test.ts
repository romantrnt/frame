import { describe, it, expect } from 'vitest';
import { shows, getCatalog, getShow, readStorage } from '../src/data';
import { createLocalAdapter } from '../src/services/localAdapter';

describe('catalog compatibility and local API', () => {
  it('applies local visibility and edits without mutating seed metadata', async () => {
    localStorage.setItem(
      'frame:admin:catalog',
      JSON.stringify({
        rick: { title: 'Рик: личная версия', rating: 7.3, visible: false },
        star: { rating: 9.8 },
      }),
    );
    expect(getCatalog()).toHaveLength(shows.length - 1);
    expect(getCatalog().some((show) => show.id === 'rick')).toBe(false);
    expect(getShow('rick')?.title).toBe('Рик: личная версия');
    expect(shows.find((show) => show.id === 'rick')?.title).toBe('Рик и Морти');
    const adapter = createLocalAdapter();
    expect(await adapter.listCatalog()).toHaveLength(shows.length - 1);
    expect(await adapter.getAdminCatalog()).toHaveLength(shows.length);
    await adapter.updateCatalogEntry('rick', { title: 'Рик и Морти', visible: true });
    expect(getCatalog()).toHaveLength(shows.length);
    expect(
      readStorage<Record<string, { visible: boolean }>>('frame:admin:catalog', {}).rick.visible,
    ).toBe(true);
  });
  it('handles corrupt stored overrides and preserves legacy rating clamps', () => {
    localStorage.setItem('frame:admin:catalog', '{broken');
    expect(getCatalog()).toHaveLength(shows.length);
    localStorage.setItem('frame:admin:catalog', 'null');
    expect(getCatalog()).toHaveLength(shows.length);
    localStorage.setItem(
      'frame:admin:catalog',
      JSON.stringify({ rick: { title: ' ', rating: 200 } }),
    );
    expect(getShow('rick')?.rating).toBe(10);
    expect(getShow('rick')?.title).toBe('Рик и Морти');
    expect(getShow('missing')).toBeUndefined();
  });
  it('only exposes prepared episodes, with explicit demo media and attribution', async () => {
    const api = createLocalAdapter();
    const title = await api.getTitle('rick');
    expect(title.availableSeasons).toEqual([1]);
    expect(title.episodes.every((episode) => episode.season === 1)).toBe(true);
    const playback = await api.getPlayback('rick', 1, 0);
    expect(playback).toMatchObject({
      isDemo: true,
      title: 'Sintel',
      durationSeconds: 52.208333,
      sources: [{ src: '/assets/demo.mp4', type: 'video/mp4' }],
    });
    expect(playback.attribution).toContain('Blender Foundation');
    await expect(api.getPlayback('rick', 2, 0)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(api.getPlayback('rick', 1, 999)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('honors cancellation before and during an async local read', async () => {
    const api = createLocalAdapter();
    const controller = new AbortController();
    const request = api.getTitle('rick', controller.signal);
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await expect(api.listCatalog(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
