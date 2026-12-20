import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { catalogPatchSchema, idSchema } from '../src/services/contracts.ts';
import { createAuth, createRateLimit } from './auth.mjs';
import { createCatalogStore, openDatabase } from './db.mjs';
import { createEngineProxy } from './engine.mjs';
import { HttpError, readJson, sendJson, staticFile, validate } from './http.mjs';
import {
  credentialsSchema,
  engineStartSchema,
  importSchema,
  playbackIdentity,
  recoverSchema,
  recoveryIssueSchema,
  stateSchema,
  usernameSchema,
} from './validation.mjs';

const api = '/api/v1';
const mutating = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const contentPolicy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'none'",
  "worker-src 'self' blob:",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: blob: http://127.0.0.1:7859",
  "connect-src 'self' https: wss: http://127.0.0.1:7859",
].join('; ');

function parseOrigin(value) {
  if (!value) return null;
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new Error('FRAME_ORIGIN должен быть HTTP(S) origin.');
  }
  return url.origin;
}

function requestOrigin(req, configuredOrigin, secure) {
  if (configuredOrigin) return configuredOrigin;
  try {
    return new URL(`${secure ? 'https' : 'http'}://${req.headers.host}`).origin;
  } catch {
    throw new HttpError(400, 'Некорректный Host.');
  }
}

function checkMutationOrigin(req, origin) {
  if (
    (req.headers.origin !== undefined && req.headers.origin !== origin) ||
    req.headers['sec-fetch-site'] === 'cross-site'
  ) {
    throw new HttpError(403, 'Запрос должен быть отправлен со страницы Frame.');
  }
}

function requireAuth(session, admin = false) {
  if (!session) throw new HttpError(401, 'Войдите в аккаунт.');
  if (admin && !session.user.admin) throw new HttpError(403, 'Требуются права администратора.');
  return session;
}

function checkAccountBinding(req, session) {
  const expected = req.headers['x-frame-account'];
  if (expected !== undefined && expected !== session?.user.id) {
    throw new HttpError(409, 'Аккаунт изменился. Войдите заново.');
  }
}

function decodeSegment(input) {
  try {
    return decodeURIComponent(input);
  } catch {
    throw new HttpError(400, 'Некорректный путь.');
  }
}

function parsePlayback(params) {
  const season = params.get('season');
  const episode = params.get('episode');
  return validate(playbackIdentity, {
    season: /^\d+$/.test(season ?? '') ? Number(season) : undefined,
    episode: /^\d+$/.test(episode ?? '') ? Number(episode) : undefined,
  });
}

function clientKey(req, trustProxy) {
  if (trustProxy) {
    // Caddy overwrites the forwarded chain from untrusted clients. Use the nearest address.
    const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
    if (forwarded && forwarded.length < 64) return forwarded;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

async function readBundledSeed() {
  return JSON.parse(await readFile(new URL('./seed.json', import.meta.url), 'utf8'));
}

export async function createFrameServer({
  dataDir = process.env.DATA_DIR || 'var',
  staticDir = process.env.STATIC_DIR || 'dist',
  mediaDir = process.env.MEDIA_DIR || resolve(dataDir, 'media'),
  configuredOrigin = process.env.FRAME_ORIGIN,
  secureCookie = process.env.COOKIE_SECURE === '1',
  username = process.env.ADMIN_USERNAME || 'admin',
  password = process.env.ADMIN_PASSWORD,
  engineUrl = process.env.ENGINE_URL,
  engineToken = process.env.ENGINE_TOKEN,
  trustProxy = process.env.TRUST_PROXY === '1',
  registrationEnabled = process.env.FRAME_ALLOW_REGISTRATION === '1',
  seed,
  log = (entry) => process.stdout.write(JSON.stringify(entry) + '\n'),
} = {}) {
  const origin = parseOrigin(configuredOrigin);
  const secure = secureCookie || Boolean(origin?.startsWith('https:'));
  const db = openDatabase(dataDir);
  let auth;
  let engine;
  const catalog = createCatalogStore(db);
  try {
    auth = await createAuth(db, { username, password, secure });
    catalog.seed(validate(importSchema, seed ?? (await readBundledSeed())));
    engine = createEngineProxy({ url: engineUrl, token: engineToken });
  } catch (error) {
    db.close();
    throw error;
  }
  const rate = createRateLimit();
  const sessionView = (session) => ({
    user: session?.user ?? null,
    state: session?.state ?? {},
    engine: Boolean(engine),
    registrationEnabled,
  });

  async function route(req, res, url, path) {
    const { method } = req;
    const client = clientKey(req, trustProxy);
    const session = auth.session(req);
    checkAccountBinding(req, session);
    const checkBinding = () => checkAccountBinding(req, auth.session(req));
    const requireCurrent = (admin = false) => {
      const active = auth.session(req);
      checkAccountBinding(req, active);
      if (!active || active.tokenHash !== session?.tokenHash)
        throw new HttpError(401, 'Войдите в аккаунт.');
      return requireAuth(active, admin);
    };
    if (path === '/session' && method === 'GET') return sendJson(res, 200, sessionView(session));
    if (path === '/login' && method === 'POST') {
      rate(`login:ip:${client}`, 15, 60_000);
      const body = validate(credentialsSchema, await readJson(req, 4096));
      const loggedIn = await auth.login(req, res, body, checkBinding);
      if (session) engine?.revoke(session.tokenHash);
      return sendJson(res, 200, sessionView(loggedIn));
    }
    if (path === '/register' && method === 'POST') {
      if (!registrationEnabled) throw new HttpError(403, 'Открытая регистрация отключена.');
      rate(`register:ip:${client}`, 5, 60_000);
      const body = validate(credentialsSchema, await readJson(req, 4096));
      const created = await auth.register(req, res, body, checkBinding);
      if (session) engine?.revoke(session.tokenHash);
      return sendJson(res, 201, { ...sessionView(created), recoveryCode: created.recoveryCode });
    }
    if (path === '/recover' && method === 'POST') {
      rate(`recover:ip:${client}`, 5, 15 * 60_000);
      const body = validate(recoverSchema, await readJson(req, 4096));
      const recovered = await auth.recover(req, res, body, checkBinding);
      engine?.revokeAccount(recovered.user.id);
      if (session) engine?.revoke(session.tokenHash);
      return sendJson(res, 200, {
        ...sessionView(recovered),
        recoveryCode: recovered.recoveryCode,
      });
    }
    if (path === '/recovery-code' && method === 'POST') {
      const { user } = requireAuth(session);
      rate(`recovery-code:account:${user.id}`, 5, 60_000);
      rate(`recovery-code:ip:${client}`, 12, 60_000);
      const body = validate(recoveryIssueSchema, await readJson(req, 4096));
      const recoveryCode = await auth.issueRecovery(requireCurrent(), body.password);
      return sendJson(res, 200, { recoveryCode });
    }
    if (path === '/logout' && method === 'POST') {
      auth.logout(req, res);
      if (session) engine?.revoke(session.tokenHash);
      return res.writeHead(204).end();
    }
    if (path === '/state' && method === 'PUT') {
      const { user } = requireAuth(session);
      if (
        req.headers['x-frame-user'] !== undefined &&
        req.headers['x-frame-user'] !== user.username
      ) {
        throw new HttpError(409, 'Аккаунт изменился. Войдите заново.');
      }
      const patch = validate(stateSchema, await readJson(req, 4 * 1024 * 1024));
      return sendJson(res, 200, { state: auth.patchState(requireCurrent().user, patch) });
    }

    if (path === '/catalog' && method === 'GET')
      return sendJson(res, 200, { items: catalog.list() });
    const titleRoute = /^\/titles\/([^/]+)(\/playback)?$/.exec(path);
    if (titleRoute && method === 'GET') {
      const id = validate(idSchema, decodeSegment(titleRoute[1]));
      const item = catalog.title(id);
      if (!item) throw new HttpError(404, 'Произведение не найдено.');
      if (!titleRoute[2]) return sendJson(res, 200, { item });
      const { season, episode } = parsePlayback(url.searchParams);
      if (!item.episodes.some((row) => row.season === season && row.episode === episode)) {
        throw new HttpError(404, 'Эпизод отсутствует в каталоге.');
      }
      const manifest = catalog.manifest(id, season, episode);
      if (!manifest) throw new HttpError(409, 'Источник видео пока не добавлен.');
      if (manifest.expiresAt && Date.parse(manifest.expiresAt) <= Date.now()) {
        throw new HttpError(410, 'Действие ссылки на видео закончилось.');
      }
      return sendJson(res, 200, manifest);
    }

    if (path.startsWith('/admin/')) {
      const { user } = requireAuth(session, true);
      if (path === '/admin/catalog' && method === 'GET')
        return sendJson(res, 200, { items: catalog.list(true) });
      if (path === '/admin/export' && method === 'GET') return sendJson(res, 200, catalog.export());
      if (path === '/admin/import' && method === 'POST') {
        const payload = validate(importSchema, await readJson(req, 8 * 1024 * 1024));
        requireCurrent(true);
        catalog.import(payload);
        log({ event: 'catalog_import', username: user.username, titles: payload.items.length });
        return sendJson(res, 200, catalog.export());
      }
      const patchRoute = /^\/admin\/catalog\/([^/]+)$/.exec(path);
      if (patchRoute && method === 'PATCH') {
        const id = validate(idSchema, decodeSegment(patchRoute[1]));
        const patch = validate(catalogPatchSchema, await readJson(req, 16384));
        requireCurrent(true);
        const current = catalog.title(id, true);
        if (!current) throw new HttpError(404, 'Произведение не найдено.');
        const item = { ...current, ...patch };
        catalog.patch(item);
        log({ event: 'catalog_patch', username: user.username, id });
        return sendJson(res, 200, { item });
      }
      if (path === '/admin/users' && method === 'GET')
        return sendJson(res, 200, { users: auth.users() });
      if (path === '/admin/users' && method === 'POST') {
        const body = validate(credentialsSchema, await readJson(req, 4096));
        const created = await auth.createUser(body, () => requireCurrent(true));
        log({ event: 'user_created', username: user.username, target: created.username });
        return sendJson(res, 201, { user: created });
      }
      const userRoute = /^\/admin\/users\/([^/]+)$/.exec(path);
      if (userRoute && method === 'DELETE') {
        const target = validate(usernameSchema, decodeSegment(userRoute[1]));
        const targetId = auth.deleteUser(target);
        engine?.revokeAccount(targetId);
        log({ event: 'user_deleted', username: user.username, target });
        return res.writeHead(204).end();
      }
    }

    if (path.startsWith('/engine/')) {
      const owner = requireAuth(session);
      if (!engine) throw new HttpError(409, 'Серверный режим выключен.');
      if (path === '/engine/sessions' && method === 'POST') {
        rate(`engine:${owner.user.id}`, 8, 60_000);
        const input = validate(engineStartSchema, await readJson(req, 8192));
        if (!catalog.containsMagnet(input))
          throw new HttpError(403, 'Источник не разрешён в каталоге.');
        return engine.begin(requireCurrent(), input, res);
      }
      const match = /^\/engine\/sessions\/([A-Za-z0-9_-]{24})(\/video)?$/.exec(path);
      if (match) return engine.session(req, res, owner, match[1], Boolean(match[2]));
    }
    throw new HttpError(404, 'Маршрут API не найден.');
  }

  const server = createServer(
    {
      headersTimeout: 10000,
      requestTimeout: 30000,
      maxHeaderSize: 16384,
    },
    async (req, res) => {
      const requestId = randomUUID();
      res.setHeader('X-Request-Id', requestId);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Security-Policy', contentPolicy);
      try {
        const expectedOrigin = requestOrigin(req, origin, secure);
        if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
          throw new HttpError(400, 'Некорректный адрес.');
        }
        const url = new URL(req.url, expectedOrigin);
        if (url.pathname === '/health' && req.method === 'GET') {
          db.prepare('SELECT 1').get();
          await sendJson(res, 200, { status: 'ok' });
        } else if (url.pathname.startsWith(`${api}/`)) {
          if (mutating.has(req.method)) checkMutationOrigin(req, expectedOrigin);
          await route(req, res, url, url.pathname.slice(api.length));
        } else {
          await staticFile(req, res, url.pathname, { staticDir, mediaDir });
        }
      } catch (error) {
        if (res.destroyed) return;
        if (res.headersSent) {
          res.destroy();
          return;
        }
        const status = error instanceof HttpError ? error.status : 500;
        if (status >= 500)
          log({ event: 'request_error', requestId, status, error: error.code ?? error.name });
        sendJson(res, status, {
          error: status === 500 ? 'Внутренняя ошибка Frame.' : error.message,
          requestId,
        });
      }
    },
  );

  return {
    server,
    async close() {
      const listener = new Promise((done, reject) =>
        server.close((error) => {
          if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
          else done();
        }),
      );
      await Promise.all([listener, engine?.close()]);
      db.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Некорректный PORT.');
  const app = await createFrameServer();
  app.server.listen(port, host, () => {
    console.log(JSON.stringify({ event: 'listening', host, port }));
  });
  const shutdown = async () => {
    const deadline = setTimeout(() => process.exit(1), 12000);
    deadline.unref();
    await app.close();
    clearTimeout(deadline);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
