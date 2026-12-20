// Native MP4 equivalent of the HLS track test. Chromium exposes AudioTrackList
// behind AudioVideoTracks in the local Linux build used for this test.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createFrameServer } from '../server/index.mjs';

const directory = await mkdtemp(resolve(tmpdir(), 'frame-native-track-test-'));
let server;
let browser;
try {
  const mediaDir = resolve(directory, 'media');
  await mkdir(mediaDir);
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=24',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=880:sample_rate=48000',
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-map',
      '2:a:0',
      '-t',
      '24',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-metadata:s:a:0',
      'language=eng',
      '-metadata:s:a:1',
      'language=rus',
      '-metadata:s:a:0',
      'handler_name=English tone',
      '-metadata:s:a:1',
      'handler_name=Russian tone',
      '-disposition:a:0',
      '0',
      '-disposition:a:1',
      'default',
      '-movflags',
      '+faststart',
      resolve(mediaDir, 'native.mp4'),
    ],
    { timeout: 30_000 },
  );
  for (const [tag, text] of [
    ['en', 'English cue'],
    ['ru', 'Русская реплика'],
  ]) {
    await writeFile(
      resolve(mediaDir, `native-${tag}.vtt`),
      `WEBVTT\n\n00:00:00.000 --> 00:00:23.500\n${text}\n\n`,
    );
  }
  const bundled = JSON.parse(await readFile('server/seed.json', 'utf8'));
  const show = bundled.items.find((item) => item.id === 'sintel');
  assert(show?.episodes.length);
  const [episode] = show.episodes;
  episode.availability = 'available';
  server = await createFrameServer({
    dataDir: resolve(directory, 'data'),
    staticDir: resolve(process.env.FRAME_TEST_DIST || 'dist'),
    mediaDir,
    password: 'fixture-only-password',
    log: () => {},
    seed: {
      items: [show],
      playback: [
        {
          showId: show.id,
          season: episode.season,
          episode: episode.episode,
          title: 'Native tracks',
          durationSeconds: 24,
          isDemo: false,
          sources: [{ type: 'video/mp4', src: '/media/native.mp4' }],
          tracks: [
            {
              src: '/media/native-en.vtt',
              kind: 'subtitles',
              srcLang: 'en',
              label: 'English cues',
            },
            {
              src: '/media/native-ru.vtt',
              kind: 'subtitles',
              srcLang: 'ru',
              label: 'Russian cues',
            },
          ],
        },
      ],
    },
  });
  server.server.listen(0, '127.0.0.1');
  await once(server.server, 'listening');
  const base = `http://127.0.0.1:${server.server.address().port}`;
  browser = await chromium.launch({
    executablePath: process.env.FRAME_BROWSER_PATH,
    args: ['--enable-blink-features=AudioVideoTracks'],
  });
  for (const width of [1440, 360]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 360 ? 800 : 900 },
      hasTouch: width === 360,
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('frame:lang', 'en');
      localStorage.setItem('frame:settings', JSON.stringify({ subtitles: true }));
    });
    await page.goto(
      `${base}/#/watch/${show.id}?season=${episode.season}&episode=${episode.episode}&t=5&autoplay=0`,
    );
    if (!(await page.evaluate(() => 'audioTracks' in HTMLMediaElement.prototype))) {
      console.log(
        JSON.stringify({ width, skipped: 'This browser build does not expose AudioTrackList' }),
      );
      await context.close();
      continue;
    }
    await page.getByRole('button', { name: 'Play video', exact: true }).click();
    await page.evaluate(async () => {
      const video = document.querySelector('.fp-player video');
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      const mute = context.createGain();
      mute.gain.value = 0;
      context
        .createMediaElementSource(video)
        .connect(analyser)
        .connect(mute)
        .connect(context.destination);
      await context.resume();
      window.activeTone = () => {
        const bins = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatFrequencyData(bins);
        let peak = 0;
        for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
        return bins[peak] > -54 ? (peak * context.sampleRate) / analyser.fftSize : 0;
      };
    });
    const verify = async (frequency, text) => {
      await page.waitForFunction(
        ({ frequency, text }) => {
          const video = document.querySelector('.fp-player video');
          const cue = Array.from(video.textTracks).find((track) => track.mode === 'showing')
            ?.activeCues?.[0];
          return Math.abs(window.activeTone() - frequency) < 25 && cue?.text === text;
        },
        { frequency, text },
        { timeout: 8000 },
      );
      return page.evaluate(() => window.activeTone());
    };
    const initial = await verify(440, 'English cue');
    await page.getByRole('button', { name: 'Player settings' }).click();
    const panel = page.getByRole('dialog', { name: 'Playback settings' });
    const video = page.locator('.fp-player video').first();
    const before = await video.evaluate((v) => v.currentTime);
    const option = (name) => panel.getByRole('button', { name, exact: true });
    await option('Audio track').click();
    await option('Russian tone').click();
    await option('Back').click();
    await option('Subtitles').click();
    await option('Russian cues').click();
    const switched = await verify(880, 'Русская реплика');
    const after = await video.evaluate((v) => v.currentTime);
    assert(after >= before - 0.3 && after < before + 8);
    console.log(JSON.stringify({ width, initial, switched, before, after, native: true }));
    await context.close();
  }
} finally {
  await browser?.close();
  await server?.close();
  await rm(directory, { recursive: true, force: true });
}
