import { session } from './session';
import { z } from 'zod';
import {
  catalogResponseSchema,
  titleResponseSchema,
  playbackSchema,
  catalogPatchSchema,
  idSchema,
} from './contracts';
import type { CatalogAdapter } from './types';
import { ApiError, throwIfAborted } from './errors';
export type HttpAdapterOptions = { baseUrl: string; fetchImpl?: typeof fetch; timeoutMs?: number };
function normalizeBase(value: string): string {
  const base = value.trim().replace(/\/+$/, '');
  if (
    base.startsWith('/') &&
    !base.startsWith('//') &&
    !base.includes('\\') &&
    !base.includes('?') &&
    !base.includes('#')
  )
    return base;
  try {
    const url = new URL(base);
    if (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
      return base;
  } catch {
    /* Validated below. */
  }
  throw new ApiError(
    'INVALID_REQUEST',
    'VITE_API_BASE_URL должен быть HTTP(S) адресом или путём /api.',
  );
}
function checkId(id: string): void {
  if (!idSchema.safeParse(id).success)
    throw new ApiError('INVALID_REQUEST', 'Некорректный идентификатор.');
}
export function createHttpAdapter({
  baseUrl,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
}: HttpAdapterOptions): CatalogAdapter {
  const base = normalizeBase(baseUrl);
  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
    init: RequestInit = {},
  ): Promise<T> {
    throwIfAborted(signal);
    const controller = new AbortController();
    let timedOut = false;
    const abort = () =>
      controller.abort(signal?.reason ?? new DOMException('Request aborted', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(
      () => {
        timedOut = true;
        controller.abort();
      },
      Math.max(1, timeoutMs),
    );
    const ensureActive = () => {
      throwIfAborted(signal);
      if (timedOut) throw new ApiError('TIMEOUT', 'Сервис не ответил вовремя. Попробуй снова.');
    };
    try {
      const response = await fetchImpl(`${base}${path}`, {
        ...init,
        credentials: 'include',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(session.user && base.startsWith('/') && path.startsWith('/admin/')
            ? { 'X-Frame-Account': session.user.id }
            : {}),
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
        },
      });
      ensureActive();
      const requestId = response.headers.get('x-request-id')?.slice(0, 128);
      if (!response.ok) {
        const code =
          response.status === 401
            ? 'AUTH_REQUIRED'
            : response.status === 403
              ? 'FORBIDDEN'
              : response.status === 404
                ? 'NOT_FOUND'
                : response.status === 409 || response.status === 410
                  ? 'UNAVAILABLE'
                  : response.status >= 500
                    ? 'SERVER'
                    : 'INVALID_REQUEST';
        const messages = {
          AUTH_REQUIRED: 'Нужно войти в аккаунт.',
          FORBIDDEN: 'Недостаточно прав для этого действия.',
          NOT_FOUND: 'Запись не найдена.',
          UNAVAILABLE: 'Видео недоступно.',
          SERVER: 'Сервис временно недоступен.',
          INVALID_REQUEST: 'Сервис отклонил запрос.',
        };
        throw new ApiError(code, messages[code], response.status, requestId);
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        if (timedOut || signal?.aborted) throw new DOMException('Request aborted', 'AbortError');
        throw new ApiError(
          'INVALID_RESPONSE',
          'Сервис вернул некорректный JSON.',
          response.status,
          requestId,
        );
      }
      ensureActive();
      const parsed = schema.safeParse(payload);
      if (!parsed.success)
        throw new ApiError(
          'INVALID_RESPONSE',
          'Ответ сервиса не соответствует контракту.',
          response.status,
          requestId,
        );
      return parsed.data;
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Request aborted', 'AbortError');
      if (timedOut) throw new ApiError('TIMEOUT', 'Сервис не ответил вовремя. Попробуй снова.');
      if (error instanceof ApiError) throw error;
      throw new ApiError('NETWORK', 'Не удалось связаться с сервисом. Проверь подключение.');
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }
  return {
    mode: 'http',
    async listCatalog(signal) {
      return (await request('/catalog', catalogResponseSchema, signal)).items.filter(
        (show) => show.visible,
      );
    },
    async getTitle(id, signal) {
      checkId(id);
      const { item } = await request(
        `/titles/${encodeURIComponent(id)}`,
        titleResponseSchema,
        signal,
      );
      if (item.id !== id) throw new ApiError('INVALID_RESPONSE', 'Сервис вернул другой тайтл.');
      return item;
    },
    async getAdminCatalog(signal) {
      return (await request('/admin/catalog', catalogResponseSchema, signal)).items;
    },
    async updateCatalogEntry(id, patch, signal) {
      checkId(id);
      const parsed = catalogPatchSchema.safeParse(patch);
      if (!parsed.success)
        throw new ApiError('INVALID_REQUEST', 'Проверь название, рейтинг и видимость.');
      const { item } = await request(
        `/admin/catalog/${encodeURIComponent(id)}`,
        titleResponseSchema,
        signal,
        { method: 'PATCH', body: JSON.stringify(parsed.data) },
      );
      if (item.id !== id) throw new ApiError('INVALID_RESPONSE', 'Сервис вернул другой тайтл.');
      return item;
    },
    async getPlayback(showId, season, episode, signal) {
      checkId(showId);
      if (!Number.isInteger(season) || season < 1 || !Number.isInteger(episode) || episode < 0)
        throw new ApiError('INVALID_REQUEST', 'Некорректный номер серии.');
      const manifest = await request(
        `/titles/${encodeURIComponent(showId)}/playback?season=${season}&episode=${episode}`,
        playbackSchema,
        signal,
      );
      if (manifest.showId !== showId || manifest.season !== season || manifest.episode !== episode)
        throw new ApiError('INVALID_RESPONSE', 'Сервис вернул видео для другой серии.');
      return manifest;
    },
  };
}
