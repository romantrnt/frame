import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { createFrameServer } from '../server/index.mjs';

const administrator = { username: 'admin', password: 'A-local-test-password' };
const viewer = { username: 'viewer', password: 'Another-local-test-password' };
const magnet = 'magnet:?xt=urn:btih:' + 'a'.repeat(40);
const item = {
  id: 'test-film',
  title: 'Тестовый фильм',
  originalTitle: 'Test film',
  year: 2025,
  rating: 0,
  genres: ['Драма'],
  seasons: 1,
  age: '12+',
  poster: '/assets/test.webp',
  backdrop: '/assets/test.webp',
  color: '#433a2d',
  description: 'Данные теста.',
  type: 'movie',
  duration: 2,
  episodeNames: [],
  cast: [],
  visible: true,
  availableSeasons: [1],
  episodes: [
    {
      id: 'test-episode',
      showId: 'test-film',
      season: 1,
      episode: 0,
      title: 'Фильм',
      durationSeconds: 120,
      thumbnail: '/assets/test.webp',
      availability: 'unavailable',
    },
  ],
};
const manifest = {
  showId: item.id,
  season: 1,
  episode: 0,
  title: item.title,
  durationSeconds: 120,
  isDemo: false,
  sources: [{ src: '/media/clip.mp4', type: 'video/mp4' }],
  tracks: [],
};
const seed = { items: [item], playback: [manifest] };

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

async function environment(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'frame-server-'));
  const apps = [];
  t.after(async () => {
    await Promise.all(apps.map((app) => app.close()));
    await rm(root, { recursive: true, force: true });
  });
  const dataDir = join(root, 'data');
  const staticDir = join(root, 'static');
  const mediaDir = join(root, 'media');
  await Promise.all([mkdir(staticDir), mkdir(mediaDir)]);
  const log = [];
  const start = async (overrides = {}) => {
    const app = await createFrameServer({
      dataDir,
      staticDir,
      mediaDir,
      password: administrator.password,
      seed,
      configuredOrigin: undefined,
      secureCookie: false,
      log: (value) => log.push(value),
      ...options,
      ...overrides,
    });
    apps.push(app);
    const base = await listen(app.server);
    return {
      base,
      async close() {
        apps.splice(apps.indexOf(app), 1);
        await app.close();
      },
      call(path, options = {}) {
        const {
          method = options.body === undefined ? 'GET' : 'POST',
          body,
          cookie,
          origin,
          headers,
        } = options;
        return fetch(base + (path.startsWith('/api') ? path : '/api/v1' + path), {
          method,
          headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(origin ? { Origin: origin } : {}),
            ...headers,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      },
    };
  };
  return { start, dataDir, staticDir, mediaDir, root, log };
}

async function login(client, body = administrator) {
  const response = await client.call('/login', { body, origin: client.base });
  assert.equal(response.status, 200);
  const setCookie = response.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly; SameSite=Strict/);
  return { cookie: setCookie.split(';')[0], payload: await response.json() };
}

const playbackPath = '/titles/test-film/playback?season=1&episode=0';

test('catalog, roles, origin, validation and per-episode availability', async (t) => {
  const env = await environment(t);
  const client = await env.start();
  const health = await fetch(client.base + '/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');
  const unauthenticated = await client.call('/session');
  assert.deepEqual(await unauthenticated.json(), { user: null, state: {}, engine: false });
  assert.equal((await client.call('/admin/export')).status, 401);
  assert.equal(
    (await client.call('/login', { body: administrator, origin: 'https://other.invalid' })).status,
    403,
  );
  assert.equal(
    (await client.call('/login', { body: { ...administrator, password: 'wrong-password' } }))
      .status,
    401,
  );
  const admin = await login(client);
  assert.deepEqual(admin.payload.user, { username: 'admin', admin: true });
  assert.equal(
    (await client.call('/admin/users', { body: viewer, cookie: admin.cookie })).status,
    201,
  );
  const user = await login(client, viewer);
  assert.equal(user.payload.user.admin, false);
  assert.equal((await client.call('/admin/export', { cookie: user.cookie })).status, 403);
  assert.equal((await client.call(playbackPath)).status, 200);
  assert.equal((await client.call('/titles/test-film/playback?season=x&episode=0')).status, 400);
  const mediaIssue = {
    items: [item],
    playback: [{ ...manifest, sources: [{ src: '/api/v1/session', type: 'video/mp4' }] }],
  };
  assert.equal(
    (await client.call('/admin/import', { cookie: admin.cookie, body: mediaIssue })).status,
    400,
  );
  assert.equal(
    (
      await client.call('/admin/import', {
        cookie: admin.cookie,
        body: { items: [], playback: [manifest] },
      })
    ).status,
    400,
  );
  const original = await (await client.call('/admin/export', { cookie: admin.cookie })).json();
  assert.equal(original.items[0].episodes[0].availability, 'available');
  assert.equal(
    (
      await client.call('/admin/import', {
        cookie: admin.cookie,
        body: { items: [item], playback: [] },
      })
    ).status,
    200,
  );
  assert.equal((await client.call(playbackPath)).status, 409);
  const updated = await client.call('/admin/catalog/test-film', {
    method: 'PATCH',
    cookie: admin.cookie,
    body: { visible: false },
  });
  assert.equal(updated.status, 200);
  assert.deepEqual((await (await client.call('/catalog')).json()).items, []);
  assert.equal((await client.call('/titles/test-film')).status, 404);
  assert.equal((await client.call(playbackPath)).status, 404);
  assert.equal(
    (await client.call('/admin/users/viewer', { method: 'DELETE', cookie: admin.cookie })).status,
    204,
  );
  assert.equal((await (await client.call('/session', { cookie: user.cookie })).json()).user, null);
  assert.equal(
    (await client.call('/admin/users/admin', { method: 'DELETE', cookie: admin.cookie })).status,
    403,
  );
  assert.ok(env.log.some((entry) => entry.event === 'catalog_patch'));
});

test('SQLite persists account, profile, history and catalog across restart and online backup', async (t) => {
  const env = await environment(t);
  const first = await env.start();
  const { cookie } = await login(first);
  const history = [
    {
      showId: item.id,
      season: 1,
      episode: 0,
      currentTime: 37,
      duration: 120,
      updatedAt: Date.now(),
      progress: (37 / 120) * 100,
      completed: false,
    },
  ];
  const update = { profile: { name: 'Зритель', avatar: 'orbit', bio: '' }, history };
  const stale = await first.call('/state', {
    method: 'PUT',
    cookie,
    headers: { 'X-Frame-User': 'viewer' },
    body: update,
  });
  assert.equal(stale.status, 409);
  const saved = await first.call('/state', { method: 'PUT', cookie, body: update });
  assert.equal(saved.status, 200);
  const changed = await first.call('/state', {
    method: 'PUT',
    cookie,
    body: { library: [item.id, item.id] },
  });
  const { state } = await changed.json();
  assert.deepEqual(state, { ...update, library: [item.id] });
  await first.call('/admin/catalog/test-film', {
    method: 'PATCH',
    cookie,
    body: { title: 'Изменено' },
  });

  const backup = join(env.root, 'backup.sqlite');
  await promisify(execFile)(process.execPath, ['server/backup.mjs', backup], {
    env: { ...process.env, DATA_DIR: env.dataDir },
  });
  const snapshot = new DatabaseSync(backup, { readOnly: true });
  try {
    assert.deepEqual(JSON.parse(snapshot.prepare('SELECT state FROM users').get().state), state);
    assert.equal(
      JSON.parse(snapshot.prepare('SELECT document FROM titles').get().document).title,
      'Изменено',
    );
  } finally {
    snapshot.close();
  }

  await first.close();
  const second = await env.start({ password: undefined });
  const resumed = await (await second.call('/session', { cookie })).json();
  assert.deepEqual(resumed, { user: { username: 'admin', admin: true }, state, engine: false });
  const title = await (await second.call('/titles/test-film')).json();
  assert.equal(title.item.title, 'Изменено');
  assert.equal((await second.call('/logout', { method: 'POST', cookie })).status, 204);
  assert.equal((await (await second.call('/session', { cookie })).json()).user, null);
});

test('static HTTP delivers seekable bytes, serves required MIME types, and confines media paths', async (t) => {
  const env = await environment(t);
  await writeFile(join(env.staticDir, 'index.html'), '<title>Frame</title>');
  await writeFile(join(env.staticDir, 'font.ttf'), 'font');
  await writeFile(join(env.staticDir, 'captions.vtt'), 'WEBVTT');
  await writeFile(join(env.mediaDir, 'clip.mp4'), '0123456789');
  const secret = join(env.root, 'private.mp4');
  await writeFile(secret, 'private bytes');
  await symlink(secret, join(env.mediaDir, 'escape.mp4'));
  const { base } = await env.start();
  const index = await fetch(base);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-security-policy'), /worker-src 'self' blob:/);
  assert.match(index.headers.get('content-security-policy'), /'wasm-unsafe-eval'/);
  assert.equal((await fetch(base + '/font.ttf')).headers.get('content-type'), 'font/ttf');
  assert.match((await fetch(base + '/captions.vtt')).headers.get('content-type'), /^text\/vtt\b/);
  const section = await fetch(base + '/media/clip.mp4', { headers: { Range: 'bytes=4-7' } });
  assert.equal(section.status, 206);
  assert.equal(section.headers.get('content-range'), 'bytes 4-7/10');
  assert.equal(await section.text(), '4567');
  const suffix = await fetch(base + '/media/clip.mp4', { headers: { Range: 'bytes=-2' } });
  assert.equal(await suffix.text(), '89');
  const invalid = await fetch(base + '/media/clip.mp4', { headers: { Range: 'bytes=12-' } });
  assert.equal(invalid.status, 416);
  const head = await fetch(base + '/media/clip.mp4', { method: 'HEAD' });
  assert.equal(head.headers.get('content-length'), '10');
  const cached = await fetch(base + '/media/clip.mp4', {
    headers: { 'If-None-Match': head.headers.get('etag') },
  });
  assert.equal(cached.status, 304);
  assert.equal((await fetch(base + '/media/escape.mp4')).status, 404);
});

test('server engine proxy verifies catalog and ownership and streams ranged bytes', async (t) => {
  const remoteId = 'I'.repeat(24);
  const remoteKey = 'K'.repeat(43);
  let deletes = 0;
  const upstreamRequests = [];
  const upstream = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://engine');
    if (req.method === 'POST' && url.pathname === '/sessions') {
      const chunks = [];
      for await (const part of req) chunks.push(part);
      upstreamRequests.push({
        auth: req.headers.authorization,
        body: JSON.parse(Buffer.concat(chunks)),
      });
      res
        .writeHead(202, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ id: remoteId, key: remoteKey }));
    } else if (url.searchParams.get('key') !== remoteKey) {
      res.writeHead(404).end();
    } else if (url.pathname.endsWith('/video')) {
      assert.equal(req.headers.range, 'bytes=4-7');
      res
        .writeHead(206, {
          'Content-Type': 'video/mp4',
          'Content-Length': 4,
          'Content-Range': 'bytes 4-7/10',
          'Accept-Ranges': 'bytes',
        })
        .end('4567');
    } else if (req.method === 'DELETE') {
      deletes++;
      res.writeHead(204).end();
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          id: remoteId,
          key: remoteKey,
          state: 'ready',
          selected: 3,
          peers: 1,
          files: [{ index: 3, name: 'film.mp4', size: 10, type: 'video/mp4' }],
        }),
      );
    }
  });
  const engineUrl = await listen(upstream);
  t.after(() => new Promise((resolve) => upstream.close(resolve)));
  const env = await environment(t, {
    engineUrl,
    engineToken: 'integration-test-only',
    seed: {
      items: [item],
      playback: [
        {
          ...manifest,
          sources: [{ src: magnet, type: 'application/x-bittorrent' }],
        },
      ],
    },
  });
  const client = await env.start();
  const admin = await login(client);
  assert.equal(admin.payload.engine, true);
  assert.equal(
    (await client.call('/admin/users', { body: viewer, cookie: admin.cookie })).status,
    201,
  );
  const user = await login(client, viewer);
  const body = { magnet, season: 1, episode: 1, file: 3 };
  assert.equal((await client.call('/engine/sessions', { body })).status, 401);
  assert.equal(
    (await client.call('/engine/sessions', { cookie: user.cookie, body: { ...body, episode: 2 } }))
      .status,
    403,
  );
  assert.equal(upstreamRequests.length, 0);
  const started = await client.call('/engine/sessions', { cookie: user.cookie, body });
  assert.equal(started.status, 202);
  const active = await started.json();
  assert.deepEqual(upstreamRequests, [{ auth: 'Bearer integration-test-only', body }]);
  assert.equal(active.key, undefined);
  assert.notEqual(active.id, remoteId);
  const path = '/engine/sessions/' + active.id;
  assert.equal((await client.call(path, { cookie: admin.cookie })).status, 404);
  const status = await (await client.call(path, { cookie: user.cookie })).json();
  assert.equal(status.key, undefined);
  assert.equal(status.selected, 3);
  assert.equal(status.files[0].name, 'film.mp4');
  const range = await client.call(active.stream, {
    cookie: user.cookie,
    headers: { Range: 'bytes=4-7' },
  });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), 'bytes 4-7/10');
  assert.equal(await range.text(), '4567');
  assert.equal((await client.call(path, { method: 'DELETE', cookie: user.cookie })).status, 204);
  assert.equal(deletes, 1);
  assert.equal((await client.call(path, { cookie: user.cookie })).status, 404);
});

test('independent device deltas, removals, and stale progress are merged per title', async (t) => {
  const env = await environment(t);
  const instance = await env.start();
  const a = await login(instance),
    b = await login(instance);
  const write = async ({ cookie }, changes) => {
    const r = await instance.call('/state', { method: 'PUT', cookie, body: { changes } });
    assert.equal(r.status, 200);
    return (await r.json()).state;
  };
  const entry = { showId: 'film-a', season: 1, episode: 1, updatedAt: 5, progress: 52 };
  await write(a, {
    library: { add: ['film-a'], remove: [] },
    history: { upsert: [entry], remove: [] },
  });
  const state = await write(b, {
    library: { add: ['film-b'], remove: [] },
    history: {
      upsert: [
        { ...entry, progress: 1, updatedAt: 1 },
        { ...entry, showId: 'film-b' },
      ],
      remove: [],
    },
  });
  assert.deepEqual(state.library, ['film-b', 'film-a']);
  assert.deepEqual(state.history[0], entry);
  const final = await write(a, {
    library: { add: [], remove: ['film-a'] },
    history: { remove: ['film-a'], upsert: [] },
  });
  assert.deepEqual(final.library, ['film-b']);
  assert.deepEqual(
    final.history.map((x) => x.showId),
    ['film-b'],
  );
  assert.equal('changes' in final, false);
});
