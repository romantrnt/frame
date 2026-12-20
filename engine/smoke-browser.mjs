import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright'
);
const server = spawn(process.env.FRAME_ENGINE_TEST_PYTHON || 'python3.12', [
  fileURLToPath(new URL('./browser_fixture.py', import.meta.url)),
], { stdio: ['pipe', 'pipe', 'inherit'] });
const timeout = setTimeout(() => server.kill(), 50_000);

try {
  const lines = createInterface({ input: server.stdout });
  const firstLine = await Promise.race([
    once(lines, 'line').then(([line]) => line),
    once(server, 'exit').then(([code]) => { throw new Error(`Fixture exited with status ${code}`); }),
  ]);
  const { origin, size } = JSON.parse(firstLine);
  const browser = await chromium.launch(
    process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN } : {},
  );
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const ranges = [];
    page.on('request', (request) => {
      if (request.url().includes('/video?')) ranges.push(request.headers().range);
    });
    await page.goto(origin);
    const startedAt = performance.now();
    const media = await page.evaluate(async () => {
      const { api, magnet, token } = window.fixture;
      const response = await fetch(api + '/sessions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ magnet, season: 2, episode: 3 }),
      });
      if (!response.ok) throw new Error(await response.text());
      const opened = await response.json();
      const statusUrl = api + '/sessions/' + opened.id + '?key=' + opened.key;
      window.statusUrl = statusUrl;
      let status;
      while (true) {
        status = await (await fetch(statusUrl)).json();
        if (status.state !== 'metadata') break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (status.state !== 'ready') throw new Error(JSON.stringify(status));
      const video = document.querySelector('video');
      video.src = api + opened.stream;
      const frame = new Promise((resolve) => video.requestVideoFrameCallback(resolve));
      await video.play();
      await frame;
      return { width: video.videoWidth, duration: video.duration };
    });
    const startupMs = Math.round(performance.now() - startedAt);
    assert.deepEqual(media, { width: 640, duration: 35 });
    const before = await page.evaluate(async () => {
      const video = document.querySelector('video');
      const status = await (await fetch(window.statusUrl)).json();
      return {
        buffered: video.buffered.length ? video.buffered.end(0) : 0,
        payload: status.downloadedBytes,
      };
    });
    assert(before.buffered < 30);
    const seekingAt = performance.now();
    await page.locator('video').evaluate((video) => { video.currentTime = 30; });
    await page.waitForFunction(() => {
      const video = document.querySelector('video');
      return !video.seeking && video.currentTime > 30.2 && video.readyState >= 2;
    }, null, { timeout: 20_000 });
    const seekMs = Math.round(performance.now() - seekingAt);
    const after = await page.evaluate(async () => {
      const video = document.querySelector('video');
      const status = await (await fetch(window.statusUrl)).json();
      const closed = await fetch(window.statusUrl, { method: 'DELETE' });
      return { position: video.currentTime, payload: status.downloadedBytes, deleted: closed.status };
    });
    assert(after.payload > before.payload);
    assert.equal(after.deleted, 204);
    assert(ranges.some((range) => Number(range?.match(/^bytes=(\d+)/)?.[1]) > size / 2));
    console.log(JSON.stringify({ browser: browser.version(), media, startupMs, before, seekMs, after, ranges }, null, 2));
  } finally {
    await browser.close();
  }
} finally {
  clearTimeout(timeout);
  if (server.exitCode === null && server.signalCode === null) {
    server.stdin.end('\n');
    await once(server, 'exit');
  }
}
