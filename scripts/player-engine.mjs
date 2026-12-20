import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright';
import { createFrameServer } from '../server/index.mjs';

const scratch = await mkdtemp(resolve(tmpdir(), 'frame-engine-browser-'));
const frontPort = createServer();
frontPort.listen(0, '127.0.0.1');
await once(frontPort, 'listening');
const port = frontPort.address().port;
await new Promise((done) => frontPort.close(done));
const origin = `http://127.0.0.1:${port}`;
const fixture = spawn(
  process.env.FRAME_ENGINE_TEST_PYTHON || 'python3.12',
  ['scripts/player-engine-fixture.py', origin],
  { stdio: ['pipe', 'pipe', 'inherit'] },
);
const fixtureDeadline = setTimeout(() => fixture.kill(), 100_000);

let frame;
let browser;
try {
  const lines = createInterface({ input: fixture.stdout });
  const firstLine = await Promise.race([
    once(lines, 'line').then(([line]) => line),
    once(fixture, 'exit').then(([code]) => {
      throw new Error(`Engine fixture exited (${code})`);
    }),
    once(fixture, 'error').then(([error]) => {
      throw error;
    }),
  ]);
  const details = JSON.parse(firstLine);
  const inspect = () =>
    new Promise((resolve, reject) => {
      const onLine = (line) => {
        clearTimeout(timer);
        try {
          resolve(JSON.parse(line));
        } catch (error) {
          reject(error);
        }
      };
      const timer = setTimeout(() => {
        lines.off('line', onLine);
        reject(new Error('Fixture diagnostics timed out'));
      }, 3000);
      lines.once('line', onLine);
      fixture.stdin.write('inspect\n');
    });
  const seed = JSON.parse(await readFile('server/seed.json', 'utf8'));
  const item = seed.items.find(({ id }) => id === 'sintel');
  const [episode] = item.episodes;
  episode.availability = 'available';
  const password = 'ephemeral-fixture-password';
  frame = await createFrameServer({
    dataDir: scratch,
    staticDir: resolve(process.env.FRAME_TEST_DIST || 'dist'),
    engineUrl: details.origin,
    engineToken: details.token,
    password,
    log: () => {},
    seed: {
      items: [item],
      playback: [
        {
          showId: item.id,
          season: episode.season,
          episode: episode.episode,
          title: 'Video fixture',
          durationSeconds: 35,
          isDemo: false,
          sources: [{ src: details.magnet, type: 'application/x-bittorrent', file: details.file }],
          tracks: [],
        },
      ],
    },
  });
  frame.server.listen(port, '127.0.0.1');
  await once(frame.server, 'listening');
  browser = await chromium.launch(
    process.env.FRAME_BROWSER_PATH ? { executablePath: process.env.FRAME_BROWSER_PATH } : {},
  );
  const address = `${origin}/#/watch/${item.id}?season=${episode.season}&episode=${episode.episode}`;
  for (const mode of ['local', 'server']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    page.on('pageerror', (error) => console.error('Frame page error', error));
    const segments = [];
    const failedRequests = [];
    page.on('requestfailed', (request) =>
      failedRequests.push({
        path: new URL(request.url()).pathname,
        error: request.failure()?.errorText,
      }),
    );
    page.on('response', (response) => {
      if (response.status() >= 400)
        failedRequests.push({ path: new URL(response.url()).pathname, status: response.status() });
    });
    page.on('response', (response) => {
      if (response.status() === 206 && new URL(response.url()).pathname.endsWith('/video')) {
        segments.push({
          path: new URL(response.url()).origin,
          range: response.request().headers().range,
        });
      }
    });
    await page.goto(address);
    if (mode === 'local') {
      await page.getByRole('radio', { name: /На этом устройстве/ }).check();
      await page.getByLabel('Код подключения').fill(details.token);
    } else {
      const status = await page.evaluate(async (password) => {
        const response = await fetch('/api/v1/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password }),
        });
        return response.status;
      }, password);
      assert.equal(status, 200);
      await page.reload();
      await page.getByRole('radio', { name: /На сервере/ }).check();
    }
    const started = performance.now();
    await page.getByRole('button', { name: 'Подключиться к раздаче' }).click();
    try {
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3, null, {
        timeout: 20_000,
      });
    } catch (error) {
      console.error(
        mode,
        await page.locator('main').innerText(),
        { failedRequests, segments },
        JSON.stringify(
          await inspect().catch((error) => ({ diagnosticError: error.message })),
          null,
          2,
        ),
      );
      throw error;
    }
    const startMs = Math.round(performance.now() - started);
    const beforeSeek = await page.locator('video').evaluate((video) => ({
      buffered: Array.from({ length: video.buffered.length }, (_, i) => [
        video.buffered.start(i),
        video.buffered.end(i),
      ]),
      frames: video.getVideoPlaybackQuality().totalVideoFrames,
    }));
    assert(
      !beforeSeek.buffered.some(([start, end]) => start <= 30 && end >= 30),
      'Seek target must be outside the downloaded browser buffer',
    );
    const connected = await inspect();
    assert(connected.seed.uploaded > 0, 'A real BitTorrent seed must upload the video');
    const initialDownload = connected.engines.find((engine) => engine.mode === mode).playbacks[0];
    assert(
      initialDownload.downloadedBytes > 0,
      'The engine must receive video bytes over BitTorrent',
    );
    const seek = performance.now();
    await page.locator('video').evaluate((video) => {
      video.currentTime = 30;
    });
    await page
      .waitForFunction((frames) => {
        const video = document.querySelector('video');
        return (
          video.currentTime > 30.2 &&
          !video.seeking &&
          video.readyState >= 2 &&
          video.getVideoPlaybackQuality().totalVideoFrames > frames
        );
      }, beforeSeek.frames)
      .catch(async (error) => {
        console.error(
          'seek failed',
          mode,
          await page.locator('video').evaluate((v) => ({
            time: v.currentTime,
            paused: v.paused,
            ready: v.readyState,
            seeking: v.seeking,
            error: v.error?.message,
          })),
          await page.locator('main').innerText(),
          { failedRequests, segments },
          JSON.stringify(
            await inspect().catch((error) => ({ diagnosticError: error.message })),
            null,
            2,
          ),
        );
        throw error;
      });
    const seekMs = Math.round(performance.now() - seek);
    assert(
      segments.some(({ range }) => Number(range?.match(/^bytes=(\d+)/)?.[1]) > details.size / 2),
    );
    const seekRange = segments.find(
      ({ range }) => Number(range?.match(/^bytes=(\d+)/)?.[1]) > details.size / 2,
    );
    const seekByte = Number(seekRange.range.match(/^bytes=(\d+)/)[1]);
    assert(
      !initialDownload.cachedPieces.includes(
        Math.floor((initialDownload.selectedOffset + seekByte) / initialDownload.pieceLength),
      ),
      'Seek must request a piece absent from the BitTorrent cache before seeking',
    );
    assert(
      segments.every(({ path }) => path === (mode === 'local' ? 'http://127.0.0.1:7859' : origin)),
    );
    const release = page.waitForResponse(
      (response) => response.request().method() === 'DELETE' && response.status() === 204,
    );
    await page.evaluate(() => {
      location.hash = '/';
    });
    await release;
    const cleanupDeadline = performance.now() + 5000;
    let cleared, finalSnapshot;
    do {
      finalSnapshot = await inspect();
      cleared = finalSnapshot.engines.find((engine) => engine.mode === mode);
      if (!cleared.playbacks.length && !cleared.deleting && !cleared.cacheFolders) break;
      await new Promise((done) => setTimeout(done, 100));
    } while (performance.now() < cleanupDeadline);
    assert.deepEqual(cleared, {
      mode,
      playbacks: [],
      deleting: 0,
      cacheFolders: 0,
      brokenCache: false,
    });
    await page.close();
    console.log(
      JSON.stringify(
        {
          mode,
          startMs,
          seekMs,
          beforeSeek,
          segments,
          seed: finalSnapshot.seed,
          released: true,
          cacheCleared: true,
        },
        null,
        2,
      ),
    );
  }
} finally {
  clearTimeout(fixtureDeadline);
  await browser?.close();
  await frame?.close();
  if (fixture.exitCode === null && fixture.signalCode === null) {
    const exited = once(fixture, 'exit');
    const shutdownDeadline = setTimeout(() => fixture.kill('SIGKILL'), 5000);
    fixture.stdin.end('\n');
    try {
      await exited;
    } finally {
      clearTimeout(shutdownDeadline);
    }
  }
  await rm(scratch, { recursive: true, force: true });
}
