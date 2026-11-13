import type { Show, CatalogPatch, PlaybackManifest } from './contracts';
export interface CatalogAdapter {
  readonly mode: 'local' | 'http';
  listCatalog(signal?: AbortSignal): Promise<Show[]>;
  getTitle(id: string, signal?: AbortSignal): Promise<Show>;
  getPlayback(
    showId: string,
    season: number,
    episode: number,
    signal?: AbortSignal,
  ): Promise<PlaybackManifest>;
  getAdminCatalog(signal?: AbortSignal): Promise<Show[]>;
  updateCatalogEntry(id: string, patch: CatalogPatch, signal?: AbortSignal): Promise<Show>;
}
