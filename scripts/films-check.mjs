import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';
import { films, filmPlayback } from '../src/films.ts';
import { catalogResponseSchema, playbackSchema } from '../src/services/contracts.ts';

const base = process.env.FRAME_URL ?? 'http://127.0.0.1:3000';
const selected = process.argv.slice(2);
const manifests = filmPlayback.filter(
  (manifest) => !selected.length || selected.includes(manifest.showId),
);
assert(manifests.length > 0, 'Укажите идентификатор из каталога');
catalogResponseSchema.parse({ items: films });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
let failures = 0;

try {
  for (const manifest of manifests) {
    playbackSchema.parse(manifest);
    for (const source of manifest.sources) {
      const src = new URL(source.src, base).href;
      const context = await browser.newContext();
      const page = await context.newPage();
      const rangedResponses = [];
      page.on('response', (response) => {
        if (response.url() === src && response.status() === 206) {
          rangedResponses.push(response.headers()['content-range']);
        }
      });
      try {
        const harness = new URL('/__frame_film_check', base).href;
        await page.route(harness, (route) =>
          route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta charset="utf-8"><video muted playsinline></video>',
          }),
        );
        await page.goto(harness);
        const result = await page.evaluate(
          async ({ src, tracks }) => {
            const video = document.querySelector('video');
            const bounded = (promise, what) =>
              Promise.race([
                promise,
                new Promise((_, reject) => setTimeout(() => reject(new Error(what)), 40000)),
              ]);
            const mediaEvent = (name) =>
              new Promise((resolve, reject) => {
                video.addEventListener(name, resolve, { once: true });
                video.addEventListener('error', () => reject(new Error(video.error?.message)), {
                  once: true,
                });
              });
            const firstFrame = (what) =>
              bounded(
                new Promise((resolve) =>
                  video.requestVideoFrameCallback((_, frame) => resolve(frame.mediaTime)),
                ),
                what,
              );
            video.src = src;
            const start = performance.now();
            const [initialFrame] = await Promise.all([
              firstFrame('Не появился первый кадр'),
              bounded(video.play(), 'Воспроизведение не запустилось'),
            ]);
            const firstFrameMs = Math.round(performance.now() - start);
            video.pause();
            const target = video.duration * 0.67;
            const alreadyBuffered = [...Array(video.buffered.length).keys()].some(
              (i) => video.buffered.start(i) <= target && target <= video.buffered.end(i),
            );
            const seekStarted = performance.now();
            const seeked = mediaEvent('seeked');
            const afterSeek = firstFrame('Не появился кадр после перемотки');
            video.currentTime = target;
            const [seekFrame] = await Promise.all([
              afterSeek,
              bounded(seeked, 'Перемотка не завершилась').then(() =>
                bounded(video.play(), 'Воспроизведение после перемотки не запустилось'),
              ),
            ]);
            const seekMs = Math.round(performance.now() - seekStarted);
            video.pause();
            const captions = await Promise.all(
              tracks.map(async (entry) => {
                const track = document.createElement('track');
                track.kind = entry.kind;
                track.srclang = entry.srcLang;
                track.src = entry.src;
                const load = new Promise((resolve, reject) => {
                  track.addEventListener('load', resolve, { once: true });
                  track.addEventListener(
                    'error',
                    () => reject(new Error('Ошибка дорожки субтитров')),
                    { once: true },
                  );
                });
                video.append(track);
                track.track.mode = 'hidden';
                await bounded(load, 'Не загрузилась дорожка субтитров');
                return { language: entry.srcLang, cues: track.track.cues?.length ?? 0 };
              }),
            );
            return {
              captions,
              duration: video.duration,
              height: video.videoHeight,
              width: video.videoWidth,
              initialFrame,
              target,
              alreadyBuffered,
              seekFrame,
              firstFrameMs,
              seekMs,
            };
          },
          { src, tracks: manifest.tracks },
        );
        assert(
          Math.abs(result.duration - manifest.durationSeconds) < 2,
          'Длительность отличается от каталога',
        );
        assert(result.width > 0 && result.height > 0, 'Поток не содержит изображения');
        assert(
          Math.abs(result.seekFrame - result.target) < 2,
          'Кадр после перемотки отличается от цели',
        );
        assert(rangedResponses.some((range) => /^bytes \d+-\d+\/\d+$/.test(range)));
        if (!result.alreadyBuffered) {
          assert(rangedResponses.some((range) => /^bytes [1-9]\d*-/.test(range)));
        }
        assert(
          result.captions.every((caption) => caption.cues > 0),
          'Дорожка субтитров пуста',
        );
        console.log(JSON.stringify({ id: manifest.showId, src, ...result, rangedResponses }));
      } catch (error) {
        failures++;
        console.error(`${manifest.showId} | ${src} | ${error.message}`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
process.exitCode = failures ? 1 : 0;
