import { expect, it } from 'vitest';
import { buildPatch } from '../src/services/session';
it('sends a single changed film even with a long history', () => {
  const history = Array.from({ length: 900 }, (_, i) => ({
    showId: 'movie-' + i,
    updatedAt: 1,
    progress: 12,
    season: 1,
    episode: 1,
  }));
  const edited = { ...history[80], updatedAt: 2, progress: 25 };
  const patch = buildPatch(
    { history, watchlist: ['a', 'b'] },
    { history: [edited, ...history.slice(1, 80), ...history.slice(81)], watchlist: ['c', 'b'] },
  );
  expect(JSON.stringify(history).length).toBeGreaterThan(65536);
  expect(patch).toEqual({
    changes: {
      history: { remove: ['movie-0'], upsert: [edited] },
      watchlist: { add: ['c'], remove: ['a'] },
    },
  });
});
