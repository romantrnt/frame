import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HttpError, sendJson } from './http.mjs';

const expiryMs = 30 * 60 * 1000;
const noStoreHeaders = { 'Cache-Control': 'private, no-store', 'Accept-Encoding': 'identity' };

export function createEngineProxy({ url, token }) {
  if (!url && !token) return null;
  if (!url || !token) throw new Error('Для серверного движка нужны ENGINE_URL и ENGINE_TOKEN.');
  const base = new URL(url);
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== '/'
  ) {
    throw new Error('ENGINE_URL должен быть HTTP(S) origin.');
  }
  const sessions = new Map();
  const starting = new Map();

  function engineRequest(path, options = {}, res) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 24000);
    const abort = () => controller.abort();
    res?.once('close', abort);
    return fetch(new URL(path, base), {
      ...options,
      redirect: 'error',
      signal: controller.signal,
      headers: { ...noStoreHeaders, ...options.headers },
    })
      .catch(() => {
        throw new HttpError(502, 'Серверный движок недоступен.');
      })
      .finally(() => {
        clearTimeout(timeout);
      });
  }

  function remotePath(session, suffix = '') {
    return `/sessions/${session.id}${suffix}?key=${session.key}`;
  }

  async function release(id, session) {
    sessions.delete(id);
    try {
      const response = await engineRequest(remotePath(session), { method: 'DELETE' });
      await response.body?.cancel();
    } catch {
      // The engine expires unclaimed sessions independently.
    }
  }

  const sweep = setInterval(() => {
    for (const [id, row] of sessions) {
      if (!row.videoRequests && row.lastUsed < Date.now() - expiryMs) void release(id, row);
    }
  }, 60_000);
  sweep.unref();

  async function begin(owner, body, res) {
    const count = [...sessions.values()].filter((row) => row.owner === owner.tokenHash).length;
    if (starting.has(owner.tokenHash) || count >= 2 || sessions.size + starting.size >= 64) {
      throw new HttpError(429, 'Слишком много открытых сеансов воспроизведения.');
    }
    const pending = { username: owner.user.username, cancelled: false };
    starting.set(owner.tokenHash, pending);
    try {
      // Retain the short upstream request through a disconnect so a created session can be released.
      const response = await engineRequest('/sessions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new HttpError(
          response.status === 429 || response.status === 409 ? response.status : 502,
          'Движок не смог открыть источник. Попробуйте другой источник или повторите попытку.',
        );
      }
      const raw = await response.json();
      if (!/^[A-Za-z0-9_-]{24}$/.test(raw.id ?? '') || !/^[A-Za-z0-9_-]{43}$/.test(raw.key ?? '')) {
        throw new HttpError(502, 'Серверный движок вернул неверный сеанс.');
      }
      const id = randomBytes(18).toString('base64url');
      const row = {
        id: raw.id,
        key: raw.key,
        owner: owner.tokenHash,
        username: owner.user.username,
        lastUsed: Date.now(),
        videoRequests: 0,
      };
      if (res.destroyed || pending.cancelled) {
        await release(id, row);
        if (!res.destroyed) throw new HttpError(401, 'Войдите в аккаунт.');
        return;
      }
      sessions.set(id, row);
      sendJson(res, 202, {
        id,
        stream: `/api/v1/engine/sessions/${id}/video`,
      });
    } finally {
      starting.delete(owner.tokenHash);
    }
  }

  async function session(req, res, owner, id, video) {
    const row = sessions.get(id);
    if (!row || row.owner !== owner.tokenHash)
      throw new HttpError(404, 'Сеанс воспроизведения завершён.');
    if (req.method === 'DELETE' && !video) {
      await release(id, row);
      res.writeHead(204).end();
      return;
    }
    if (req.method !== 'GET' && !(req.method === 'HEAD' && video)) {
      throw new HttpError(405, 'Метод не поддерживается.');
    }
    row.lastUsed = Date.now();
    if (video) {
      if (row.videoRequests >= 4) throw new HttpError(429, 'Открыто слишком много запросов видео.');
      row.videoRequests += 1;
      try {
        await forwardVideo(req, res, row);
      } finally {
        row.videoRequests -= 1;
      }
      return;
    }
    const response = await engineRequest(remotePath(row), {}, res);
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404 || response.status === 410) sessions.delete(id);
      throw new HttpError(response.status === 404 ? 404 : 502, 'Сеанс воспроизведения недоступен.');
    }
    const status = await response.json();
    sendJson(res, 200, {
      id,
      state: status.state,
      files: status.files,
      selected: status.selected,
      peers: status.peers,
      downloadRate: status.downloadRate,
      downloadedBytes: status.downloadedBytes,
      uploadRate: status.uploadRate,
      progress: status.progress,
      error: status.error,
      streamError: status.streamError,
    });
  }

  async function forwardVideo(req, res, row) {
    const response = await engineRequest(
      remotePath(row, '/video'),
      {
        method: req.method,
        headers: req.headers.range ? { Range: req.headers.range } : {},
      },
      res,
    );
    const headers = { 'Cache-Control': 'private, no-store' };
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const value = response.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    res.writeHead(response.status, headers);
    if (!response.body || req.method === 'HEAD') {
      res.end();
      return;
    }
    await pipeline(Readable.fromWeb(response.body), res);
  }

  return {
    begin,
    session,
    revoke(owner) {
      const pending = starting.get(owner);
      if (pending) pending.cancelled = true;
      for (const [id, row] of sessions) if (row.owner === owner) void release(id, row);
    },
    revokeUser(username) {
      for (const pending of starting.values())
        if (pending.username === username) pending.cancelled = true;
      for (const [id, row] of sessions) if (row.username === username) void release(id, row);
    },
    async close() {
      clearInterval(sweep);
      for (const pending of starting.values()) pending.cancelled = true;
      await Promise.all([...sessions].map(([id, row]) => release(id, row)));
    },
  };
}
