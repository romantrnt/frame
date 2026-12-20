import { z } from 'zod';
import type { Torrent } from 'webtorrent/dist/webtorrent.min.js';
import type { MediaSource } from '../../services/contracts';

export type Transport = 'direct' | 'browser' | 'local' | 'server';
export type TransferStats = {
  peers?: number;
  downloadRate?: number;
  uploadRate?: number;
  downloadedBytes?: number;
  file?: string;
};

export type TransportFile = {
  index: number;
  name: string;
  size: number;
  type: string;
};

type TorrentRequest = {
  source: MediaSource;
  season: number;
  episode: number;
  file?: number;
  signal: AbortSignal;
  canPlay: (type: string) => boolean;
  onStats: (stats: TransferStats) => void;
  onFiles: (files: TransportFile[], message: string) => void;
  onError: (message: string) => void;
};

const localBase = 'http://127.0.0.1:7859';
const serverBase = '/api/v1/engine';
const supportedExtensions: Record<string, string> = { mp4: 'video/mp4', webm: 'video/webm' };
const browserStoreLimit = 1_500 * 1024 ** 2;
const memoryStoreLimit = 192 * 1024 ** 2;

const transportFileSchema = z.object({
  index: z.number().int().nonnegative(),
  name: z.string().max(2000),
  size: z.number().int().nonnegative(),
  type: z.string().max(200),
});
const engineStatusSchema = z.object({
  state: z.enum(['metadata', 'ready', 'error']),
  files: z.array(transportFileSchema).max(2000),
  selected: z.number().int().nonnegative().nullish(),
  error: z.string().max(500).nullish(),
  streamError: z.string().max(500).nullish(),
  peers: z.number().nonnegative().optional(),
  downloadRate: z.number().nonnegative().optional(),
  uploadRate: z.number().nonnegative().optional(),
  downloadedBytes: z.number().nonnegative().optional(),
});
const engineSessionSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,256}$/)
    .optional(),
  stream: z.string(),
});

export function mediaFileType(name: string) {
  const extension = name.split('.').at(-1)?.toLowerCase() ?? '';
  return supportedExtensions[extension] ?? 'application/octet-stream';
}

export function suggestedFile(
  files: TransportFile[],
  file: number | undefined,
  season: number,
  oneBasedEpisode: number,
) {
  if (file !== undefined) return files.find((item) => item.index === file);
  if (files.length === 1) return files[0];
  const matches = files.filter((item) => {
    const match =
      item.name.match(/(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})(?!\d)/i) ??
      item.name.match(/(?:^|[^a-z0-9])(\d{1,3})x(\d{1,4})(?!\d)/i);
    return match && Number(match[1]) === season && Number(match[2]) === oneBasedEpisode;
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function browserMagnet(value: string, allowLoopback = false) {
  const url = new URL(value);
  const hash = url.searchParams.get('xt');
  if (url.protocol !== 'magnet:' || !hash || !/^urn:btih:([a-f0-9]{40}|[a-z2-7]{32})$/i.test(hash))
    throw new Error('Эта magnet-ссылка не содержит хеш BitTorrent v1.');

  const trackers: string[] = [];
  for (const entry of url.searchParams.getAll('tr').slice(0, 16)) {
    try {
      const tracker = new URL(entry);
      const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(tracker.hostname);
      if (tracker.username || tracker.password || tracker.hash || tracker.href.length > 512)
        continue;
      if (
        (!loopback && tracker.protocol === 'wss:') ||
        (allowLoopback && loopback && tracker.protocol === 'ws:')
      )
        trackers.push(tracker.href);
    } catch {
      // Individual malformed tracker addresses do not invalidate a torrent.
    }
  }
  if (!trackers.length)
    throw new Error('Для просмотра в браузере нужен WebRTC-трекер. Выберите локальный движок.');
  const query = [...new Set(trackers)].map((tracker) => `tr=${encodeURIComponent(tracker)}`);
  return { magnet: `magnet:?xt=${hash.toLowerCase()}&${query.join('&')}`, trackers };
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

function withAbort<T>(value: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    value.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export async function hasServerEngine(signal: AbortSignal) {
  try {
    const response = await fetch('/api/v1/session', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      cache: 'no-store',
    });
    if (!response.ok) return false;
    const data: unknown = await response.json();
    return z
      .object({ engine: z.literal(true), user: z.object({ username: z.string() }) })
      .safeParse(data).success;
  } catch {
    return false;
  }
}

export async function connectEngine(
  request: TorrentRequest,
  mode: 'server' | 'local',
  token?: string,
) {
  const { signal, source } = request;
  const base = mode === 'local' ? localBase : serverBase;
  let response: Response;
  try {
    // Once POST reaches the engine, read the reply even if playback was abandoned,
    // so the newly allocated session can still be released.
    response = await fetch(`${base}/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(mode === 'local' ? { Authorization: `Bearer ${token ?? ''}` } : {}),
      },
      body: JSON.stringify({
        magnet: source.src,
        file: request.file ?? source.file,
        season: request.season,
        episode: request.episode + 1,
      }),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new Error(
      mode === 'local'
        ? 'Локальный движок не отвечает. Проверьте запуск и разрешение доступа браузера к устройству.'
        : 'Не удалось подключиться к движку на сервере.',
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      mode === 'local'
        ? 'Проверьте код подключения локального движка.'
        : 'Для просмотра через сервер войдите в аккаунт.',
    );
  }
  if (response.status === 409 || response.status === 429 || response.status === 503)
    throw new Error('Движок занят. Попробуйте позже или выберите другой источник.');
  if (!response.ok) throw new Error('Движок отклонил источник.');
  const session = engineSessionSchema.parse(await response.json());
  const endpoint = `${base}/sessions/${session.id}`;
  const access = mode === 'local' && session.key ? `?key=${encodeURIComponent(session.key)}` : '';
  const videoPath =
    mode === 'local' ? `/sessions/${session.id}/video${access}` : `${endpoint}/video`;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    void fetch(endpoint + access, {
      method: 'DELETE',
      keepalive: true,
      referrerPolicy: 'no-referrer',
    }).catch(() => {});
  };
  signal.addEventListener('abort', release, { once: true });
  if (signal.aborted) {
    release();
    signal.throwIfAborted();
  }
  if (session.stream !== videoPath || (mode === 'local' && !session.key)) {
    release();
    throw new Error('Движок вернул некорректный адрес потока.');
  }

  const readStatus = async () => {
    const response = await fetch(endpoint + access, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error('Соединение с движком потеряно. Подключитесь снова.');
    const status = engineStatusSchema.parse(await response.json());
    const selected = status.files.find((file) => file.index === status.selected);
    request.onStats({
      peers: status.peers,
      downloadRate: status.downloadRate,
      uploadRate: status.uploadRate,
      downloadedBytes: status.downloadedBytes,
      file: selected?.name,
    });
    if (status.state === 'error')
      throw new Error(status.error || 'Движок не смог открыть раздачу.');
    return { status, selected };
  };

  const start = Date.now();
  while (Date.now() - start < 49_000) {
    const { status, selected } = await readStatus();
    if (status.state === 'ready') {
      const playable = status.files.filter((item) => request.canPlay(item.type));
      if (!selected || !request.canPlay(selected.type)) {
        if (mode === 'server' && source.file !== undefined)
          throw new Error('Файл, закреплённый за этой серией, несовместим с браузером.');
        request.onFiles(
          playable,
          playable.length
            ? 'Выберите совместимый видеофайл из раздачи.'
            : 'В раздаче нет видеофайла, совместимого с браузером.',
        );
        release();
        return undefined;
      }
      const monitor = async () => {
        try {
          while (!signal.aborted) {
            await delay(3000, signal);
            await readStatus();
          }
        } catch (error) {
          if (!signal.aborted)
            request.onError(error instanceof Error ? error.message : 'Связь с движком прервалась.');
        }
      };
      void monitor();
      return { url: mode === 'local' ? localBase + videoPath : videoPath };
    }
    await delay(750, signal);
  }
  throw new Error('Движок не получил метаданные раздачи. Проверьте, что есть раздающие.');
}

export function canUseWebTorrent() {
  return (
    globalThis.isSecureContext &&
    Boolean(navigator.serviceWorker) &&
    typeof RTCPeerConnection === 'function'
  );
}

export async function connectWebTorrent(request: TorrentRequest) {
  const { signal, source } = request;
  if (!canUseWebTorrent())
    throw new Error('Для P2P в этом браузере нужны HTTPS, WebRTC и Service Worker.');

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const { magnet, trackers } = browserMagnet(source.src, loopback);
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const registration = await withAbort(
    navigator.serviceWorker.register('/sw-frame-torrent.js', { scope: '/' }),
    timeout,
  );
  const active = await withAbort(navigator.serviceWorker.ready, timeout);
  if (active !== registration && active.active?.scriptURL !== registration.active?.scriptURL)
    throw new Error('Другой Service Worker обслуживает эту страницу.');
  const { default: WebTorrent } = await withAbort(
    import('webtorrent/dist/webtorrent.min.js'),
    timeout,
  );
  signal.throwIfAborted();
  const client = new WebTorrent({
    dht: false,
    lsd: false,
    webSeeds: false,
    maxConns: 12,
    uploadLimit: 128 * 1024,
    ...(trackers.every((tracker) => tracker.startsWith('ws:'))
      ? { tracker: { rtcConfig: { iceServers: [] } } }
      : {}),
  });
  let destroyed = false;
  let statsTimer: ReturnType<typeof setInterval> | undefined;
  const release = () => {
    if (destroyed) return;
    destroyed = true;
    clearInterval(statsTimer);
    client.destroy();
  };
  signal.addEventListener('abort', release, { once: true });

  try {
    client.createServer({ controller: registration, origin: false });
    const metadataSignal = AbortSignal.any([signal, AbortSignal.timeout(27_000)]);
    const torrent = await withAbort(
      new Promise<Torrent>((resolve, reject) => {
        client.on('error', () => reject(new Error('Не удалось получить данные раздачи.')));
        client.add(
          magnet,
          {
            deselect: true,
            destroyStoreOnDestroy: true,
            storeCacheSlots: 4,
            uploads: 2,
          },
          resolve,
        );
      }),
      metadataSignal,
    );
    const storage = navigator.storage;
    const supportsDiskStore =
      typeof storage?.getDirectory === 'function' &&
      typeof globalThis.FileSystemFileHandle?.prototype?.createWritable === 'function';
    if (torrent.length > (supportsDiskStore ? browserStoreLimit : memoryStoreLimit)) {
      throw new Error('Раздача превышает лимит браузерного хранилища. Выберите локальный движок.');
    }
    if (torrent.files.length > 1000 || torrent.pieceLength > 8 * 1024 ** 2)
      throw new Error('Эта раздача слишком велика для браузерного режима.');
    const playable: TransportFile[] = torrent.files.flatMap((file, index) => {
      const type = mediaFileType(file.name);
      return file.length && request.canPlay(type)
        ? [{ index, name: file.name, size: file.length, type }]
        : [];
    });
    const selected = suggestedFile(
      playable,
      request.file ?? source.file,
      request.season,
      request.episode + 1,
    );
    if (!selected) {
      request.onFiles(
        playable,
        playable.length
          ? 'Выберите совместимый видеофайл из раздачи.'
          : 'В раздаче нет видеофайла, совместимого с браузером.',
      );
      release();
      return undefined;
    }
    torrent.on('error', () => request.onError('Соединение с раздающими прервалось.'));
    const updateStats = () =>
      request.onStats({
        peers: torrent.numPeers,
        downloadRate: torrent.downloadSpeed,
        uploadRate: torrent.uploadSpeed,
        downloadedBytes: torrent.received,
        file: selected.name,
      });
    updateStats();
    statsTimer = setInterval(updateStats, 2000);
    return { url: torrent.files[selected.index].streamURL };
  } catch (error) {
    release();
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error(
        'Не удалось найти совместимых раздающих через WebRTC. Проверьте источник или выберите движок.',
      );
    }
    throw error;
  }
}
