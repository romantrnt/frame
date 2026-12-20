import { films, filmPlayback } from '../films';
import type { CatalogAdapter } from './types';
import { ApiError, throwIfAborted } from './errors';

/** Immutable public catalogue. No account, admin or playback requests to an API. */
export const pagesAdapter: CatalogAdapter = {
  mode: 'local',
  async listCatalog(signal) {
    throwIfAborted(signal);
    return films;
  },
  async getTitle(id, signal) {
    throwIfAborted(signal);
    const title = films.find((f) => f.id === id);
    if (!title) throw new ApiError('NOT_FOUND', 'Тайтл не найден.', 404);
    return title;
  },
  async getPlayback(id, season, episode, signal) {
    throwIfAborted(signal);
    const media = filmPlayback.find(
      (p) => p.showId === id && p.season === season && p.episode === episode,
    );
    if (!media) throw new ApiError('NOT_FOUND', 'Эта серия отсутствует в каталоге.', 404);
    return media;
  },
  async getAdminCatalog() {
    throw new ApiError('FORBIDDEN', 'Недостаточно прав.', 403);
  },
  async updateCatalogEntry() {
    throw new ApiError('FORBIDDEN', 'Недостаточно прав.', 403);
  },
};
