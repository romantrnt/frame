import { z } from 'zod';
import { getLocalAllCatalog, getLocalShow, readStorage, type CatalogOverride } from '../data';
import { writePersisted } from '../stores/persistence';
import { catalogPatchSchema, showSchema, idSchema } from './contracts';
import type { CatalogAdapter } from './types';
import { ApiError, throwIfAborted } from './errors';
const overridesSchema = z.record(
  z.string(),
  z.object({
    title: z.string().optional(),
    rating: z.number().finite().optional(),
    visible: z.boolean().optional(),
  }),
);
async function checkpoint(signal?: AbortSignal) {
  throwIfAborted(signal);
  await Promise.resolve();
  throwIfAborted(signal);
}
function findTitle(id: string) {
  if (!idSchema.safeParse(id).success)
    throw new ApiError('INVALID_REQUEST', 'Некорректный идентификатор.');
  const show = getLocalShow(id);
  if (!show) throw new ApiError('NOT_FOUND', 'Тайтл не найден.', 404);
  return showSchema.parse(show);
}
export function createLocalAdapter(): CatalogAdapter {
  return {
    mode: 'local',
    async listCatalog(signal) {
      await checkpoint(signal);
      return getLocalAllCatalog()
        .filter((show) => show.visible)
        .map((show) => showSchema.parse(show));
    },
    async getTitle(id, signal) {
      await checkpoint(signal);
      return findTitle(id);
    },
    async getAdminCatalog(signal) {
      await checkpoint(signal);
      return getLocalAllCatalog().map((show) => showSchema.parse(show));
    },
    async getPlayback(showId, season, episode, signal) {
      await checkpoint(signal);
      if (!Number.isInteger(season) || season < 1 || !Number.isInteger(episode) || episode < 0)
        throw new ApiError('INVALID_REQUEST', 'Некорректный номер серии.');
      const show = findTitle(showId);
      const selected = show.episodes.find(
        (item) => item.season === season && item.episode === episode,
      );
      if (!selected) throw new ApiError('NOT_FOUND', 'Эта серия отсутствует в каталоге.', 404);
      throw new ApiError('UNAVAILABLE', 'Видео пока недоступно.', 409);
    },
    async updateCatalogEntry(id, patch, signal) {
      await checkpoint(signal);
      findTitle(id);
      const parsed = catalogPatchSchema.safeParse(patch);
      if (!parsed.success)
        throw new ApiError('INVALID_REQUEST', 'Проверь название, рейтинг и видимость.');
      const stored = overridesSchema.safeParse(
        readStorage<Record<string, CatalogOverride>>('frame:admin:catalog', {}),
      );
      const overrides = stored.success ? stored.data : {};
      writePersisted(
        'frame:admin:catalog',
        overridesSchema,
        { ...overrides, [id]: { ...overrides[id], ...parsed.data } },
        'frame:catalog-updated',
      );
      return findTitle(id);
    },
  };
}
