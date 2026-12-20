import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createFrameServer } from '../server/index.mjs';

const fixture = spawn(process.env.FRAME_ENGINE_TEST_PYTHON || 'python3.12', [
  fileURLToPath(new URL('./browser_fixture.py', import.meta.url)),
], { stdio: ['pipe', 'pipe', 'inherit'] });
const timeout = setTimeout(() => fixture.kill(), 45_000);
const directory = await mkdtemp(join(tmpdir(), 'frame-proxy-test-'));
let app;
try {
  const lines = createInterface({ input: fixture.stdout });
  const firstLine = await Promise.race([
    once(lines, 'line').then(([line]) => line),
    once(fixture, 'exit').then(([code]) => { throw new Error(`Fixture exited with status ${code}`); }),
  ]);
  const { origin, size } = JSON.parse(firstLine);
  const html = await (await fetch(origin)).text();
  const { api, magnet, token } = JSON.parse(html.match(/window.fixture = (.*)<\/script>/)[1]);
  const bundled = JSON.parse(await readFile(new URL('../server/seed.json', import.meta.url), 'utf8'));
  const template = bundled.playback[0];
  const seed = {
    items: [bundled.items.find((item) => item.id === template.showId)],
    playback: [{ ...template, sources: [{ src: magnet, type: 'application/x-bittorrent', file: 0 }] }],
  };
  const credentials = { username: 'admin', password: 'local-test-password-for-proxy' };
  app = await createFrameServer({
    ...credentials, dataDir: directory, engineUrl: api, engineToken: token, seed, log() {},
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const frame = `http://127.0.0.1:${app.server.address().port}`;
  const apiPath = frame + '/api/v1';
  const post = (path, body, headers = {}) => fetch(apiPath + path, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers },
  });

  const login = await post('/login', credentials);
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await login.json()).engine, true);
  const opened = await post('/engine/sessions', { magnet, file: 0, season: 1, episode: 1 }, { Cookie: cookie });
  assert.equal(opened.status, 202, await opened.clone().text());
  const session = await opened.json();
  assert.deepEqual(Object.keys(session), ['id', 'stream']);
  const statusUrl = apiPath + '/engine/sessions/' + session.id;
  const anonymous = await fetch(statusUrl);
  assert.equal(anonymous.status, 401);
  const secondLogin = await post('/login', credentials);
  const secondCookie = secondLogin.headers.get('set-cookie').split(';')[0];
  const foreignSession = await fetch(statusUrl, { headers: { Cookie: secondCookie } });
  assert.equal(foreignSession.status, 404);

  const auth = { headers: { Cookie: cookie } };
  let status;
  for (let i = 0; i < 30; i++) {
    status = await (await fetch(statusUrl, auth)).json();
    if (status.state !== 'metadata') break;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  assert.equal(status.state, 'ready', JSON.stringify(status));
  assert.equal(status.selected, 0);
  const range = await fetch(frame + session.stream, { headers: { Cookie: cookie, Range: 'bytes=-16384' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), `bytes ${size - 16384}-${size - 1}/${size}`);
  assert.equal((await range.arrayBuffer()).byteLength, 16384);
  const ready = await (await fetch(statusUrl, auth)).json();
  assert(ready.downloadedBytes > 0);
  const closed = await fetch(statusUrl, { method: 'DELETE', ...auth });
  assert.equal(closed.status, 204);
  assert.equal((await fetch(statusUrl, auth)).status, 404);

  console.log(JSON.stringify({
    open: opened.status, unauthorized: anonymous.status, foreignSession: foreignSession.status,
    range: range.status, contentRange: range.headers.get('content-range'),
    torrentPayload: ready.downloadedBytes, close: closed.status,
  }, null, 2));
} finally {
  clearTimeout(timeout);
  await app?.close();
  await rm(directory, { recursive: true, force: true });
  if (fixture.exitCode === null && fixture.signalCode === null) {
    fixture.stdin.end('\n');
    await once(fixture, 'exit');
  }
}
