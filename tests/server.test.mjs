import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { createFrameServer } from '../server/index.mjs';
import { databasePath, openDatabase } from '../server/db.mjs';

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
      registrationEnabled: false,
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
  assert.deepEqual(await unauthenticated.json(), {
    user: null,
    state: {},
    engine: false,
    registrationEnabled: false,
  });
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
  assert.match(admin.payload.user.id, /^[a-f0-9]{32}$/);
  assert.deepEqual(admin.payload.user, {
    id: admin.payload.user.id,
    username: 'admin',
    admin: true,
  });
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
  const { cookie, payload } = await login(first);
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
  assert.deepEqual(resumed, {
    user: payload.user,
    state,
    engine: false,
    registrationEnabled: false,
  });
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
  const recoveryResult = await client.call('/recovery-code', {
    cookie: user.cookie,
    body: { password: viewer.password },
  });
  assert.equal(recoveryResult.status, 200);
  const { recoveryCode } = await recoveryResult.json();
  const reopened = await client.call('/engine/sessions', { cookie: user.cookie, body });
  assert.equal(reopened.status, 202);
  const reopenedPath = '/engine/sessions/' + (await reopened.json()).id;
  const recovered = await client.call('/recover', {
    body: { recoveryCode, password: newPassword },
  });
  assert.equal(recovered.status, 200);
  const freshCookie = recovered.headers.get('set-cookie').split(';')[0];
  assert.equal((await client.call(reopenedPath, { cookie: user.cookie })).status, 401);
  assert.equal((await client.call(reopenedPath, { cookie: freshCookie })).status, 404);
  for (let attempt = 0; attempt < 30 && deletes < 2; attempt++) await delay(20);
  assert.equal(deletes, 2);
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

async function createdRegistration(client, body = viewer) {
  const response = await client.call('/register', { body, origin: client.base });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const payload = await response.json();
  assert.match(payload.user.id, /^[a-f0-9]{32}$/);
  assert.match(payload.recoveryCode, /^frame-[A-Za-z0-9_-]{43}$/);
  return { cookie, payload };
}

const newPassword = 'a-different-password-2027';
const accountIdHeader = (id) => ({ 'X-Frame-Account': id });

test('registration defaults to off and authentication failures do not disclose whether a login exists', async (t) => {
  const { start } = await environment(t, { registrationEnabled: false });
  const client = await start();
  const disabled = await client.call('/register', { body: viewer });
  assert.equal(disabled.status, 403);
  assert.equal(disabled.headers.get('set-cookie'), null);
  const existing = await client.call('/login', {
    body: { username: 'admin', password: 'wrong-password' },
  });
  const absent = await client.call('/login', {
    body: { username: 'unregistered', password: 'wrong-password' },
  });
  assert.equal(existing.status, 401);
  assert.equal(absent.status, 401);
  assert.equal((await existing.json()).error, (await absent.json()).error);
});

test('registration and one-time recovery survive restart, revoke prior sessions and rotate atomically', async (t) => {
  const env = await environment(t, { registrationEnabled: true });
  const first = await env.start();
  const csrf = await first.call('/register', {
    body: viewer,
    origin: 'https://unrelated.invalid',
  });
  assert.equal(csrf.status, 403);
  const registered = await createdRegistration(first);
  assert.equal(registered.payload.registrationEnabled, true);
  assert.equal(registered.payload.user.admin, false);
  const identity = registered.payload.user.id;
  const recoveryCode = registered.payload.recoveryCode;
  const session = await (await first.call('/session', { cookie: registered.cookie })).json();
  assert.equal(session.user.id, identity);
  assert.equal(session.recoveryCode, undefined);
  const duplicate = await first.call('/register', { body: viewer });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.headers.get('set-cookie'), null);
  assert.equal((await duplicate.json()).recoveryCode, undefined);

  const prefs = {
    autoplay: true,
    subtitles: true,
    reduceMotion: false,
    spoilerSafe: true,
    volume: 60,
    trackPreferences: { audio: { language: 'en-US', label: 'Original' }, captions: 'off' },
  };
  const stored = await first.call('/state', {
    method: 'PUT',
    cookie: registered.cookie,
    headers: accountIdHeader(identity),
    body: { library: [item.id], preferences: prefs },
  });
  assert.equal(stored.status, 200);
  for (const audio of [{}, { language: 'en_US' }, { label: ' '.repeat(10) }]) {
    const invalid = await first.call('/state', {
      method: 'PUT',
      cookie: registered.cookie,
      body: { preferences: { ...prefs, trackPreferences: { audio } } },
    });
    assert.equal(invalid.status, 400);
  }

  const db = new DatabaseSync(join(env.dataDir, 'frame.sqlite'), { readOnly: true });
  try {
    const { recovery_hash: hash } = db
      .prepare('SELECT recovery_hash FROM users WHERE account_id=?')
      .get(identity);
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.notEqual(hash, recoveryCode);
  } finally {
    db.close();
  }
  const oldLogin = await login(first, viewer);
  assert.equal(oldLogin.payload.user.id, identity);
  assert.equal(oldLogin.payload.recoveryCode, undefined);

  await first.close();
  const second = await env.start({ password: undefined });
  assert.equal(
    (await (await second.call('/session', { cookie: registered.cookie })).json()).user.id,
    identity,
  );
  const simultaneous = await Promise.all([
    second.call('/recover', { body: { recoveryCode, password: newPassword } }),
    second.call('/recover', { body: { recoveryCode, password: newPassword } }),
  ]);
  assert.deepEqual(simultaneous.map((response) => response.status).sort(), [200, 401]);
  const response = simultaneous.find((row) => row.ok);
  const replacementCookie = response.headers.get('set-cookie').split(';')[0];
  const replacement = await response.json();
  assert.equal(replacement.user.id, identity);
  assert.match(replacement.recoveryCode, /^frame-[A-Za-z0-9_-]{43}$/);
  assert.notEqual(replacement.recoveryCode, recoveryCode);
  assert.deepEqual(replacement.state, { library: [item.id], preferences: prefs });
  for (const cookie of [registered.cookie, oldLogin.cookie]) {
    assert.equal((await (await second.call('/session', { cookie })).json()).user, null);
  }
  assert.equal(
    (await second.call('/recover', { body: { recoveryCode, password: newPassword } })).status,
    401,
  );
  assert.equal((await second.call('/login', { body: viewer })).status, 401);
  assert.equal(
    (await login(second, { ...viewer, password: newPassword })).payload.user.id,
    identity,
  );
  const logout = await second.call('/logout', {
    method: 'POST',
    cookie: replacementCookie,
    headers: accountIdHeader(identity),
  });
  assert.equal(logout.status, 204);
  assert.equal(
    (await (await second.call('/session', { cookie: replacementCookie })).json()).user,
    null,
  );
  assert.ok(!JSON.stringify(env.log).includes(recoveryCode));
  assert.ok(!JSON.stringify(env.log).includes(newPassword));
});

test('existing users can generate a recovery code after password verification; secret attempts are throttled', async (t) => {
  const env = await environment(t, { registrationEnabled: false });
  const client = await env.start();
  const loginResult = await login(client);
  const currentId = loginResult.payload.user.id;
  const issue = (password, cookie = loginResult.cookie) =>
    client.call('/recovery-code', {
      cookie,
      headers: accountIdHeader(currentId),
      body: { password },
    });
  assert.equal(
    (await client.call('/recovery-code', { body: { password: administrator.password } })).status,
    401,
  );
  assert.equal((await issue('incorrect-password')).status, 401);
  const first = await (await issue(administrator.password)).json();
  const second = await (await issue(administrator.password)).json();
  assert.match(first.recoveryCode, /^frame-[A-Za-z0-9_-]{43}$/);
  assert.match(second.recoveryCode, /^frame-[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.recoveryCode, second.recoveryCode);

  const unknown = `frame-${'z'.repeat(43)}`;
  const badCodes = [first.recoveryCode, unknown, unknown, unknown, unknown];
  for (const recoveryCode of badCodes) {
    const denied = await client.call('/recover', { body: { recoveryCode, password: newPassword } });
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).error, 'Не удалось восстановить доступ.');
  }
  const limited = await client.call('/recover', {
    body: { recoveryCode: second.recoveryCode, password: newPassword },
  });
  assert.equal(limited.status, 429);
  await client.close();
  const restarted = await env.start({ password: undefined });
  const recovered = await restarted.call('/recover', {
    body: { recoveryCode: `  ${second.recoveryCode}\n`, password: newPassword },
  });
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).user.id, currentId);
});

test('restoring a backup preserves account IDs but cannot revive recovery codes, cookies or a recreated user', async (t) => {
  const env = await environment(t, { registrationEnabled: true });
  const client = await env.start();
  const admin = await login(client);
  const registered = await createdRegistration(client);
  const originalId = registered.payload.user.id;
  const state = { watchlist: [item.id] };
  const reply = await client.call('/state', {
    method: 'PUT',
    cookie: registered.cookie,
    headers: accountIdHeader(originalId),
    body: state,
  });
  assert.equal(reply.status, 200);
  const backupPath = join(env.root, 'accounts.sqlite');
  const run = (...args) =>
    promisify(execFile)(process.execPath, args, {
      env: { ...process.env, DATA_DIR: env.dataDir },
    });
  await run('server/backup.mjs', backupPath);

  assert.equal(
    (await client.call('/admin/users/viewer', { method: 'DELETE', cookie: admin.cookie })).status,
    204,
  );
  const other = await createdRegistration(client, { ...viewer, password: newPassword });
  const otherId = other.payload.user.id;
  assert.notEqual(originalId, otherId);
  assert.deepEqual(other.payload.state, {});
  for (const [path, options] of [
    ['/logout', { method: 'POST' }],
    ['/state', { method: 'PUT', body: state }],
    ['/admin/users', { method: 'GET' }],
  ]) {
    const stale = await client.call(path, {
      ...options,
      cookie: other.cookie,
      headers: accountIdHeader(originalId),
    });
    assert.equal(stale.status, 409);
  }
  const staleAdmin = await client.call('/admin/users', {
    body: { username: 'not-created', password: newPassword },
    cookie: admin.cookie,
    headers: accountIdHeader(otherId),
  });
  assert.equal(staleAdmin.status, 409);
  const staleCode = await client.call('/recover', {
    body: { recoveryCode: registered.payload.recoveryCode, password: newPassword },
  });
  assert.equal(staleCode.status, 401);

  await client.close();
  await run('server/restore.mjs', backupPath, '--offline');
  const restored = await env.start({ password: undefined });
  for (const cookie of [registered.cookie, other.cookie, admin.cookie]) {
    const guest = await (await restored.call('/session', { cookie })).json();
    assert.equal(guest.user, null);
  }
  for (const recoveryCode of [registered.payload.recoveryCode, other.payload.recoveryCode]) {
    const attempt = await restored.call('/recover', {
      body: { recoveryCode, password: newPassword },
    });
    assert.equal(attempt.status, 401);
  }
  const viewerRestored = await login(restored, viewer);
  assert.equal(viewerRestored.payload.user.id, originalId);
  assert.deepEqual(viewerRestored.payload.state, state);
  const staleWrite = await restored.call('/state', {
    method: 'PUT',
    cookie: viewerRestored.cookie,
    headers: accountIdHeader(otherId),
    body: { watchlist: [] },
  });
  assert.equal(staleWrite.status, 409);
  assert.deepEqual(
    (await (await restored.call('/session', { cookie: viewerRestored.cookie })).json()).state,
    state,
  );
});

test('version one data and sessions migrate to durable, immutable account identities', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'frame-account-migration-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const before = new DatabaseSync(databasePath(folder));
  try {
    before.exec(`
      CREATE TABLE users (
        username TEXT PRIMARY KEY, password_hash TEXT NOT NULL,
        admin INTEGER NOT NULL DEFAULT 0 CHECK(admin IN (0, 1)), state TEXT NOT NULL DEFAULT '{}'
      ) STRICT;
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      INSERT INTO users VALUES ('admin','hash',1,'{}'),('viewer','viewer-hash',0,'{"library":["spring"]}');
      INSERT INTO sessions VALUES ('active-session','viewer',9999999999999);
      PRAGMA user_version = 1;
    `);
  } finally {
    before.close();
  }
  const migrated = openDatabase(folder);
  let users;
  try {
    assert.equal(migrated.prepare('PRAGMA user_version').get().user_version, 2);
    users = migrated.prepare('SELECT * FROM users ORDER BY username').all();
    assert.equal(users.length, 2);
    assert.equal(new Set(users.map(({ account_id }) => account_id)).size, 2);
    assert.ok(users.every(({ account_id }) => /^[a-f0-9]{32}$/.test(account_id)));
    assert.ok(users.every(({ recovery_hash }) => recovery_hash === null));
    assert.equal(users[1].password_hash, 'viewer-hash');
    assert.deepEqual(JSON.parse(users[1].state), { library: ['spring'] });
    assert.equal(migrated.prepare('SELECT username FROM sessions').get().username, 'viewer');
    assert.throws(
      () => migrated.exec('UPDATE users SET account_id=lower(hex(randomblob(16)))'),
      /Immutable account identity/,
    );
    assert.throws(
      () => migrated.exec("INSERT INTO users(username,password_hash) VALUES ('invalid','hash')"),
      /Invalid account identity/,
    );
  } finally {
    migrated.close();
  }
  const restarted = openDatabase(folder);
  try {
    assert.deepEqual(restarted.prepare('SELECT * FROM users ORDER BY username').all(), users);
    restarted.exec("DELETE FROM users WHERE username='viewer'");
    assert.equal(restarted.prepare('SELECT count(*) count FROM sessions').get().count, 0);
  } finally {
    restarted.close();
  }
});
