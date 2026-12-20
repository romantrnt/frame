// Verifies decoded audio and visible HLS cues in the production Frame player.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createFrameServer } from '../server/index.mjs';

const scratch = await mkdtemp(resolve(tmpdir(), 'frame-track-test-'));
const mediaDir = resolve(scratch, 'media');
const length = 32;
const fixtureSettings = { autoplay: false, subtitles: true };
const fixturePassword = 'fixture-admin-only-password';
let app;
let browser;

try {
  await mkdir(mediaDir);
  const encode = (source, codec, name) =>
    execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        source,
        '-t',
        String(length),
        ...codec,
        '-hls_time',
        '2',
        '-hls_playlist_type',
        'vod',
        '-hls_flags',
        'independent_segments',
        '-hls_segment_filename',
        resolve(mediaDir, `${name}-%03d.ts`),
        resolve(mediaDir, `${name}.m3u8`),
      ],
      { timeout: 30_000 },
    );
  encode(
    'testsrc2=size=320x180:rate=24',
    [
      '-c:v',
      'libx264',
      '-g',
      '48',
      '-sc_threshold',
      '0',
      '-threads',
      '2',
      '-preset',
      'ultrafast',
      '-an',
    ],
    'video',
  );
  for (const [tag, hz, caption] of [
    ['en', 440, 'English cue'],
    ['ru', 880, 'Русская реплика'],
  ]) {
    encode(
      `sine=frequency=${hz}:sample_rate=48000`,
      ['-c:a', 'aac', '-b:a', '96k', '-vn'],
      `audio-${tag}`,
    );
    await writeFile(
      resolve(mediaDir, `caption-${tag}.m3u8`),
      [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        `#EXT-X-TARGETDURATION:${length}`,
        '#EXT-X-PLAYLIST-TYPE:VOD',
        `#EXTINF:${length}.000,`,
        `caption-${tag}.vtt`,
        '#EXT-X-ENDLIST',
        '',
      ].join('\n'),
    );
    await writeFile(
      resolve(mediaDir, `caption-${tag}.vtt`),
      `WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:126000\n\n00:00:00.000 --> 00:00:${length}.000\n${caption}\n\n`,
    );
  }
  await writeFile(
    resolve(mediaDir, 'master.m3u8'),
    [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="voices",NAME="English tone",LANGUAGE="en-US",DEFAULT=NO,AUTOSELECT=YES,URI="audio-en.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="voices",NAME="Russian tone",LANGUAGE="ru",DEFAULT=YES,AUTOSELECT=YES,URI="audio-ru.m3u8"',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="words",NAME="English cues",LANGUAGE="en",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,URI="caption-en.m3u8"',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="words",NAME="Russian cues",LANGUAGE="ru",DEFAULT=YES,AUTOSELECT=YES,FORCED=NO,URI="caption-ru.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=675000,RESOLUTION=320x180,CODECS="avc1.42c00d,mp4a.40.2",AUDIO="voices",SUBTITLES="words"',
      'video.m3u8',
      '',
    ].join('\n'),
  );
  const seed = JSON.parse(await readFile('server/seed.json', 'utf8'));
  const show = seed.items.find((item) => item.id === 'sintel');
  assert(show?.episodes.length);
  const episode = show.episodes[0];
  episode.availability = 'available';
  app = await createFrameServer({
    dataDir: resolve(scratch, 'data'),
    mediaDir,
    staticDir: resolve(process.env.FRAME_TEST_DIST || 'dist'),
    password: fixturePassword,
    log: () => {},
    seed: {
      items: [show],
      playback: [
        {
          showId: show.id,
          season: episode.season,
          episode: episode.episode,
          title: 'Track fixture',
          durationSeconds: length,
          isDemo: false,
          sources: [{ src: '/media/master.m3u8', type: 'application/vnd.apple.mpegurl' }],
          tracks: [
            {
              src: '/media/caption-en.vtt',
              kind: 'subtitles',
              srcLang: 'en-AU',
              label: 'External English',
            },
          ],
        },
      ],
    },
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const route = `${origin}/#/watch/${show.id}?season=${episode.season}&episode=${episode.episode}&autoplay=0&t=6`;
  browser = await chromium.launch(
    process.env.FRAME_BROWSER_PATH ? { executablePath: process.env.FRAME_BROWSER_PATH } : {},
  );
  for (const width of [1440, 360]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 360 ? 800 : 900 },
      hasTouch: width === 360,
    });
    const accountHeaders =
      width === 1440
        ? await (async () => {
            const response = await context.request.post(`${origin}/api/v1/login`, {
              headers: { Origin: origin },
              data: { username: 'admin', password: fixturePassword },
            });
            assert.equal(response.status(), 200);
            const { user } = await response.json();
            const headers = { Origin: origin, 'X-Frame-Account': user.id };
            const seededSettings = await context.request.put(`${origin}/api/v1/state`, {
              headers,
              data: {
                preferences: {
                  ...fixtureSettings,
                  reduceMotion: false,
                  spoilerSafe: true,
                  volume: 75,
                },
              },
            });
            assert.equal(seededSettings.status(), 200);
            return headers;
          })()
        : undefined;
    const page = await context.newPage();
    const subtitleRequests = [];
    page.on('response', (response) => {
      if (response.url().includes('caption-'))
        subtitleRequests.push([new URL(response.url()).pathname, response.status()]);
    });
    page.on('pageerror', (error) => console.error(error));
    await page.addInitScript((settings) => {
      if (!localStorage.getItem('frame:lang')) localStorage.setItem('frame:lang', 'en');
      if (!localStorage.getItem('frame:settings'))
        localStorage.setItem('frame:settings', JSON.stringify(settings));
    }, fixtureSettings);

    const start = async () => {
      if (page.url() === route) await page.reload();
      else await page.goto(route);
      await page.getByRole('button', { name: 'Play video', exact: true }).click();
      await page.evaluate(async () => {
        const video = document.querySelector('.fp-player video');
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 4096;
        const silence = context.createGain();
        silence.gain.value = 0;
        context
          .createMediaElementSource(video)
          .connect(analyser)
          .connect(silence)
          .connect(context.destination);
        await context.resume();
        window.readFrequency = () => {
          const bins = new Float32Array(analyser.frequencyBinCount);
          analyser.getFloatFrequencyData(bins);
          let peak = 0;
          for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
          return bins[peak] > -55 ? (peak * context.sampleRate) / analyser.fftSize : 0;
        };
      });
    };
    const measure = async (expectedFrequency, cue) => {
      await page.waitForFunction(
        (frequency) => Math.abs(window.readFrequency() - frequency) < 25,
        expectedFrequency,
        { timeout: 12_000 },
      );
      await page
        .waitForFunction(
          (text) =>
            Array.from(document.querySelector('.fp-player video').textTracks).some(
              (track) =>
                track.mode === 'showing' &&
                Array.from(track.activeCues ?? []).some((cue) => cue.text.trim() === text),
            ),
          cue,
          { timeout: 10_000 },
        )
        .catch(async (error) => {
          const tracks = await page
            .locator('.fp-player video')
            .first()
            .evaluate((video) => ({
              time: video.currentTime,
              tracks: Array.from(video.textTracks, (t) => ({
                label: t.label,
                mode: t.mode,
                language: t.language,
                cues: Array.from(t.cues ?? [])
                  .slice(0, 3)
                  .map((c) => [c.startTime, c.endTime, c.text]),
              })),
            }));
          console.error(
            'Expected subtitle cue',
            cue,
            JSON.stringify({ subtitleRequests, ...tracks }),
          );
          throw error;
        });
      return page.evaluate(() => window.readFrequency());
    };
    await start();
    const english = await measure(440, 'English cue');
    const settings = page.getByRole('button', { name: 'Player settings' });
    const panel = page.getByRole('dialog', { name: 'Playback settings' });
    const option = (name) => panel.getByRole('button', { name, exact: true });
    const selected = (name) => panel.getByRole('button', { name, exact: true, pressed: true });
    await settings.click();
    await option('Audio track').click();
    await selected('English tone').waitFor();
    const video = page.locator('.fp-player video').first();
    const before = await video.evaluate((v) => v.currentTime);
    await option('Russian tone').click();
    await option('Back').click();
    await option('Subtitles').click();
    await selected('English cues').waitFor();
    assert.equal(await option('External English').count(), 1);
    await option('Russian cues').click();
    await option('Back').click();
    const russian = await measure(880, 'Русская реплика');
    const after = await video.evaluate((v) => v.currentTime);
    assert(
      after >= before - 0.3 && after < before + 9,
      'Changing tracks preserves the playback position',
    );
    const editor = panel.getByRole('group', { name: 'Subtitle style' });
    await option('Subtitle style').click();
    const size = editor.getByRole('slider', { name: 'Text size' });
    const opacity = editor.getByRole('slider', { name: 'Background opacity' });
    await size.press('End');
    await opacity.press('Home');
    await editor.getByRole('button', { name: 'Top', exact: true }).click();
    assert.equal(
      await editor
        .locator('.fp-subtitle-sample')
        .evaluate((sample) => getComputedStyle(sample).getPropertyValue('--frame-cue-size').trim()),
      '160%',
    );
    await page.waitForFunction(() => {
      const video = document.querySelector('.fp-player video');
      return Array.from(video.textTracks).some(
        (track) =>
          track.mode === 'showing' &&
          Array.from(track.activeCues ?? []).some(
            (cue) =>
              cue.line === 14 &&
              getComputedStyle(video.closest('.fp-player'))
                .getPropertyValue('--frame-cue-bg')
                .includes('0%'),
          ),
      );
    });
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await editor.getByRole('status').filter({ hasText: 'Subtitle style saved' }).waitFor();

    await start();
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
    const reopened = await measure(880, 'Русская реплика');
    await settings.click();
    await option('Subtitle style').click();
    assert.equal(await size.inputValue(), '160');
    assert.equal(await opacity.inputValue(), '0');
    await selected('Top').waitFor();
    await editor.getByRole('button', { name: 'Reset subtitle style' }).click();
    assert.equal(await size.inputValue(), '100');
    assert.equal(await opacity.inputValue(), '80');
    await option('Back').click();
    await option('Subtitles').click();
    await option('Off').click();
    await page.waitForFunction(() =>
      Array.from(document.querySelector('.fp-player video').textTracks).every(
        (track) => track.mode !== 'showing',
      ),
    );
    await start();
    assert(
      Math.abs((await page.evaluate(() => window.readFrequency())) - 880) < 25 ||
        (await page.waitForFunction(() => Math.abs(window.readFrequency() - 880) < 25)),
    );
    await settings.click();
    await option('Subtitles').click();
    await selected('Off').waitFor();
    await option('Back').click();
    assert(
      await page.evaluate(() =>
        Array.from(document.querySelector('.fp-player video').textTracks).every(
          (track) => track.mode !== 'showing',
        ),
      ),
    );
    if (accountHeaders) {
      const { state } = await (await context.request.get(`${origin}/api/v1/session`)).json();
      assert.equal(state.preferences.trackPreferences.audio.language, 'ru');
      assert.equal(state.preferences.trackPreferences.captions, 'off');
      const changed = await context.request.put(`${origin}/api/v1/state`, {
        headers: accountHeaders,
        data: {
          preferences: {
            ...state.preferences,
            trackPreferences: { ...state.preferences.trackPreferences, audio: { language: 'ja' } },
          },
        },
      });
      assert.equal(changed.status(), 200);
      await start();
      await settings.click();
    } else {
      await page.evaluate(() => {
        const stored = JSON.parse(localStorage.getItem('frame:settings'));
        stored.data.trackPreferences.audio = { language: 'ja' };
        localStorage.setItem('frame:settings', JSON.stringify(stored));
        window.dispatchEvent(new StorageEvent('storage', { key: 'frame:settings' }));
      });
    }
    await panel
      .getByRole('status')
      .filter({ hasText: 'Your preferred audio track is unavailable' })
      .waitFor();
    await page.waitForFunction(() => Math.abs(window.readFrequency() - 440) < 25);
    console.log(
      JSON.stringify({
        width,
        english,
        russian,
        reopened,
        before,
        after,
        captionsOffAfterReload: true,
        subtitleStyleSavedAndReset: true,
        fallbackDecodedAndExplained: true,
        preferenceScope: accountHeaders ? 'account' : 'guest',
      }),
    );
    await context.close();
  }
} finally {
  await browser?.close();
  await app?.close();
  await rm(scratch, { recursive: true, force: true });
}
