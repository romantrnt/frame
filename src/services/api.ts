import { demoMode } from './session';
import { pagesAdapter } from './pagesAdapter';
import { createLocalAdapter } from './localAdapter';
import { createHttpAdapter } from './httpAdapter';
import type { CatalogAdapter } from './types';
import type { CatalogPatch } from './contracts';
import { setCatalogSnapshot, setTitleSnapshot } from '../data';
import { emitStoreEvent } from '../stores/persistence';
export type {
  Show,
  Episode,
  PlaybackManifest,
  MediaSource,
  MediaTrack,
  CatalogPatch,
} from './contracts';
export type { CatalogAdapter } from './types';
export { ApiError, isAbortError } from './errors';
export { createHttpAdapter } from './httpAdapter';
export { createLocalAdapter } from './localAdapter';
let adapter: CatalogAdapter | undefined;
function configuredBase(): string {
  return import.meta.env?.VITE_API_BASE_URL?.trim() ?? '';
}
function service(): CatalogAdapter {
  if (demoMode) return pagesAdapter;
  return (adapter ??= configuredBase()
    ? createHttpAdapter({ baseUrl: configuredBase() })
    : createLocalAdapter());
}
export const apiMode = (): 'local' | 'http' => (configuredBase() ? 'http' : 'local');
export async function listCatalog(signal?: AbortSignal) {
  const items = await service().listCatalog(signal);
  if (service().mode === 'http' || demoMode) setCatalogSnapshot(items);
  return items;
}
export async function getTitle(id: string, signal?: AbortSignal) {
  const show = await service().getTitle(id, signal);
  if (service().mode === 'http' || demoMode) setTitleSnapshot(show);
  return show;
}
export const getPlayback = (
  showId: string,
  season: number,
  episode: number,
  signal?: AbortSignal,
) => service().getPlayback(showId, season, episode, signal);
export const getAdminCatalog = (signal?: AbortSignal) => service().getAdminCatalog(signal);
export async function updateCatalogEntry(id: string, patch: CatalogPatch, signal?: AbortSignal) {
  const show = await service().updateCatalogEntry(id, patch, signal);
  if (service().mode === 'http' || demoMode) {
    setTitleSnapshot(show);
    emitStoreEvent('frame:catalog-updated', { id });
  }
  return show;
}
