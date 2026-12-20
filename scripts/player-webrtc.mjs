// Local WebRTC acceptance test. The seeder alone reads the licensed Sintel trailer from disk.
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { stat } from 'node:fs/promises';
import { chromium } from 'playwright';
import Tracker from 'bittorrent-tracker/server';
import { createServer } from 'vite';

const tracker = new Tracker({ udp: false, http: false, ws: true });
let vite;
let browser;
let magnet = '';
try {
  tracker.listen(0, '127.0.0.1');
  await once(tracker, 'listening');
  const trackerUrl = `ws://127.0.0.1:${tracker.http.address().port}`;
  vite = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-player-test',
    plugins: [
      {
        name: 'frame-player-fixture',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url?.startsWith('/webtorrent/')) {
              res.statusCode = 410;
              return res.end('No HTTP origin for torrent media');
            }
            if (req.url === '/api/v1/session') {
              res.setHeader('Content-Type', 'application/json');
              return res.end(JSON.stringify({ engine: false, user: null }));
            }
            if (req.url?.startsWith('/api/v1/titles/sintel-fixture/playback?')) {
              res.setHeader('Content-Type', 'application/json');
              return res.end(
                JSON.stringify({
                  showId: 'sintel-fixture',
                  season: 1,
                  episode: 0,
                  title: 'Sintel',
                  isDemo: false,
                  durationSeconds: null,
                  tracks: [],
                  sources: [{ src: magnet, type: 'application/x-bittorrent' }],
                }),
              );
            }
            next();
          });
        },
      },
    ],
    server: { host: '127.0.0.1', port: 5600, hmr: false },
  });
  await vite.listen();
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const pageUrl = `${base}/scripts/player-fixture/`;
  const browserPath = process.env.FRAME_BROWSER_PATH;
  browser = await chromium.launch({
    ...(browserPath ? { executablePath: browserPath } : {}),
    args: ['--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  const seeder = await browser.newPage();
  seeder.on('pageerror', (error) => console.error('Seeder page error', error));
  seeder.on('console', (message) => {
    if (message.type() === 'error') console.error(message.text(), new URL(message.location().url || base).pathname);
  });
  await seeder.goto(pageUrl);
  await seeder.locator('input[type=file]').setInputFiles('public/films/sintel-trailer.mp4');
  magnet = await seeder.evaluate(async (trackerUrl) => {
    const { default: WebTorrent } = await import('/node_modules/webtorrent/dist/webtorrent.min.js');
    const client = new WebTorrent({
      dht: false,
      lsd: false,
      webSeeds: false,
      tracker: { rtcConfig: { iceServers: [] } },
      uploadLimit: 260 * 1024,
    });
    window.frameSeed = client;
    window.peerClosed = false;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Seeder did not become ready')), 15000);
      client.on('error', reject);
      client.seed(
        document.querySelector('input[type=file]').files[0],
        {
          announce: [trackerUrl],
          private: true,
          destroyStoreOnDestroy: true,
        },
        (torrent) => {
          clearTimeout(timer);
          torrent.on('wire', (wire) =>
            wire.once('close', () => {
              window.peerClosed = true;
            }),
          );
          resolve(torrent.magnetURI);
        },
      );
    });
  }, trackerUrl);
  assert(magnet.includes('tr=ws'));
  const viewer = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const ranges = [];
  viewer.on('pageerror', (error) => console.error('Viewer page error', error));
  viewer.on('console', (message) => {
    if (message.type() === 'error') console.error(message.text(), new URL(message.location().url || base).pathname);
  });
  const leaked = [];
  await viewer.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base || url.pathname.endsWith('.mp4')) {
      leaked.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  viewer.on('response', (response) => {
    if (response.url().includes('/webtorrent/') && response.status() === 206) {
      ranges.push({
        range: response.request().headers().range,
        worker: response.fromServiceWorker(),
      });
    }
  });
  await viewer.goto(pageUrl);
  await viewer.getByRole('radio', { name: /В браузере/ }).check();
  await viewer.getByRole('button', { name: 'Подключиться к раздаче' }).click();
  try {
    await viewer.waitForFunction(() => document.querySelector('video').currentTime > 0.3, null, {
      timeout: 35_000,
    });
  } catch (error) {
    console.error(await viewer.locator('main').innerText(), { ranges, leaked });
    throw error;
  }
  const bytesAtFirstFrame = await seeder.evaluate(() => window.frameSeed.torrents[0].uploaded);
  const fileSize = (await stat('public/films/sintel-trailer.mp4')).size;
  assert(
    bytesAtFirstFrame > 0 && bytesAtFirstFrame < fileSize,
    'Playback starts before complete download',
  );
  await viewer.evaluate(() => {
    document.querySelector('video').currentTime = 39;
  });
  await viewer.waitForFunction(
    () => {
      const video = document.querySelector('video');
      return video.currentTime > 39.2 && !video.seeking;
    },
    null,
    { timeout: 30_000 },
  );
  assert(ranges.length > 1, 'Browser made multiple HTTP Range requests including seek');
  assert(
    ranges.every((range) => range.worker),
    'Video Range responses came from the worker',
  );
  assert.deepEqual(leaked, [], 'Viewer did not request HTTP video or contact external origins');
  assert((await seeder.evaluate(() => window.frameSeed.torrents[0].numPeers)) >= 1);
  await viewer.close();
  await seeder.waitForFunction(() => window.peerClosed, null, { timeout: 12_000 });
  console.log(
    JSON.stringify(
      { fileSize, bytesAtFirstFrame, ranges, seekSeconds: 39, peerClosed: true },
      null,
      2,
    ),
  );
  await seeder.evaluate(() => window.frameSeed.destroy());

  if (process.env.FRAME_CHECK_NO_PEERS === '1') {
    const viewer = await browser.newPage();
    await viewer.goto(pageUrl);
    await viewer.getByRole('button', { name: 'Подключиться к раздаче' }).click();
    await viewer
      .getByRole('alert')
      .filter({ hasText: 'Не удалось найти совместимых раздающих' })
      .waitFor({ timeout: 40_000 });
    console.log('No peers: bounded error after 27 seconds');
  }
} finally {
  await browser?.close();
  await vite?.close();
  await new Promise((resolve) => tracker.close(resolve));
}
