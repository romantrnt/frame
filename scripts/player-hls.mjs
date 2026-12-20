// Builds a small two-quality HLS fixture from the bundled CC BY Sintel trailer.
// Uses the production frontend and database-backed API with a disposable data directory.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createFrameServer } from '../server/index.mjs';

const scratch = await mkdtemp(resolve(tmpdir(), 'frame-player-'));
let app;
let browser;
try {
  const dataDir = resolve(scratch, 'data');
  const mediaDir = resolve(scratch, 'media');
  const staticDir = resolve(process.env.FRAME_TEST_DIST || 'dist');
  const encode = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      'public/films/sintel-trailer.mp4',
      '-t',
      '24',
      '-filter_complex',
      '[0:v]split=2[v0][v1];[v0]scale=-2:144[low];[v1]scale=-2:288[high]',
      '-map',
      '[low]',
      '-map',
      '0:a:0',
      '-map',
      '[high]',
      '-map',
      '0:a:0',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '48',
      '-sc_threshold',
      '0',
      '-b:v:0',
      '240k',
      '-b:v:1',
      '650k',
      '-c:a',
      'aac',
      '-hls_time',
      '2',
      '-hls_playlist_type',
      'vod',
      '-master_pl_name',
      'master.m3u8',
      '-hls_segment_filename',
      resolve(mediaDir, 'v%v', 'segment-%03d.ts'),
      '-var_stream_map',
      'v:0,a:0 v:1,a:1',
      resolve(mediaDir, 'v%v', 'index.m3u8'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(encode.status, 0, encode.stderr || String(encode.error));
  const seed = JSON.parse(await readFile('server/seed.json', 'utf8'));
  const sintel = seed.items.find(({ id }) => id === 'sintel');
  assert(sintel.episodes.length);
  const episode = sintel.episodes[0];
  episode.availability = 'available';
  episode.durationSeconds = 24;
  app = await createFrameServer({
    dataDir,
    mediaDir,
    staticDir,
    password: 'local-test-only-password',
    log: () => {},
    seed: {
      items: [sintel],
      playback: [
        {
          showId: sintel.id,
          season: episode.season,
          episode: episode.episode,
          title: 'Sintel',
          durationSeconds: 24,
          isDemo: false,
          sources: [{ src: '/media/master.m3u8', type: 'application/vnd.apple.mpegurl' }],
          tracks: [],
        },
      ],
    },
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = `http://127.0.0.1:${app.server.address().port}`;
  browser = await chromium.launch(
    process.env.FRAME_BROWSER_PATH ? { executablePath: process.env.FRAME_BROWSER_PATH } : {},
  );
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true });
  page.on('pageerror', (error) => console.error('Frame page error', error));
  const segments = new Set();
  page.on('response', (response) => {
    if (response.ok() && /\.ts$/.test(response.url()))
      segments.add(new URL(response.url()).pathname);
  });
  const address = `${base}/#/watch/${sintel.id}?season=${episode.season}&episode=${episode.episode}&autoplay=0`;
  await page.goto(address);
  await page.getByRole('button', { name: 'Воспроизвести видео' }).click();
  await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3);
  const settings = page.getByRole('button', { name: 'Настройки плеера' });
  await settings.click();
  const dialog = page.getByRole('dialog', { name: 'Настройки воспроизведения' });
  await dialog.getByRole('button', { name: 'Качество', exact: true }).click();
  await dialog.getByRole('button', { name: '144p', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('video').videoHeight === 144);
  await dialog
    .getByRole('button', { name: 'Автоматически · 144p', exact: true })
    .waitFor({ state: 'attached' });
  await dialog.getByRole('button', { name: '288p', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('video').videoHeight === 288);
  await dialog
    .getByRole('button', { name: 'Автоматически · 288p', exact: true })
    .waitFor({ state: 'attached' });
  const confirm = dialog.getByRole('button', { name: 'Закрыть настройки' });
  assert(
    await confirm.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    }),
    'Settings close control is visible in the 360 px mobile viewport',
  );
  await confirm.click();
  assert(
    await settings.evaluate((button) => button === document.activeElement),
    'Focus returns after closing settings',
  );
  await page.evaluate(() => {
    document.querySelector('video').currentTime = 16;
  });
  await page.waitForFunction(
    () => {
      const video = document.querySelector('video');
      return video.currentTime > 16.2 && !video.seeking;
    },
    null,
    { timeout: 15_000 },
  );
  assert([...segments].some((path) => path.includes('/v0/')));
  assert([...segments].some((path) => path.includes('/v1/')));
  console.log(
    JSON.stringify(
      { viewport: '360×800', qualities: [144, 288], seekSeconds: 16, segments: [...segments] },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  await app?.close();
  await rm(scratch, { recursive: true, force: true });
}
