import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const mp4 = 'video/mp4';
const webm = 'video/webm';
const mkv = 'video/x-matroska';
const avc = 'avc1.42c00a';
const cases = [
  ['h264-aac', 'mp4', mp4, avc + ',mp4a.40.2', 'libx264', 'aac'],
  ['vp9-opus', 'webm', webm, 'vp9,opus', 'libvpx-vp9', 'libopus', '-deadline', 'realtime'],
  ['av1-opus', 'webm', webm, 'av01.0.00M.08,opus', 'libaom-av1', 'libopus', '-cpu-used', '8'],
  [
    'hevc-aac',
    'mp4',
    mp4,
    'hvc1.1.6.L30.B0,mp4a.40.2',
    'libx265',
    'aac',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'pools=none:frame-threads=1:log-level=error',
  ],
  ['h264-ac3', 'mp4', mp4, avc + ',ac-3', 'libx264', 'ac3'],
  ['h264-eac3', 'mp4', mp4, avc + ',ec-3', 'libx264', 'eac3'],
  ['h264-dts', 'mkv', mkv, avc + ',dtsc', 'libx264', 'dca', '-strict', '-2'],
  ['h264-aac-mkv', 'mkv', mkv, avc + ',mp4a.40.2', 'libx264', 'aac'],
];
const scratch = await mkdtemp(join(tmpdir(), 'frame-codecs-'));
const assets = new Map();
const command = (bin, args) => execFileSync(bin, args, { encoding: 'utf8', timeout: 20_000 });
const options = (path) => (path ? { executablePath: resolve(path) } : {});
let server;

try {
  for (const [id, ext, mime, codecList, video, audio, ...flags] of cases) {
    const path = join(scratch, id + '.' + ext);
    command('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=160x90:rate=12',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=523:sample_rate=48000',
      '-t',
      '2',
      '-c:v',
      video,
      '-pix_fmt',
      'yuv420p',
      '-g',
      '12',
      '-threads:v',
      '1',
      ...(video === 'libx264' ? ['-profile:v', 'baseline', '-level', '1.0'] : []),
      '-c:a',
      audio,
      ...flags,
      ...(ext === 'mp4' ? ['-movflags', '+faststart'] : []),
      path,
    ]);
    const streams = JSON.parse(
      command('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,codec_tag_string,profile',
        '-of',
        'json',
        path,
      ]),
    ).streams;
    assets.set(id, { mime, codecList, streams, bytes: await readFile(path) });
  }

  server = createServer((request, response) => {
    if (request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return response.end('<!doctype html><title>Frame codec test</title><button>Start</button>');
    }
    const asset = assets.get(request.url.slice(1));
    if (!asset) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': asset.mime, 'Content-Length': asset.bytes.length });
    return response.end(asset.bytes);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browsers = await Promise.all(
    [
      ['chromium', chromium, options(process.env.FRAME_CHROMIUM_PATH)],
      ['firefox', firefox, options(process.env.FRAME_FIREFOX_PATH)],
      ['webkit', webkit, options(process.env.FRAME_WEBKIT_PATH)],
    ].map(async ([name, engine, launchOptions]) => {
      let browser;
      try {
        browser = await engine.launch(launchOptions);
        const result = { name, version: browser.version(), probes: [] };
        const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
        for (const [id, { mime, codecList }] of assets) {
          await page.goto(origin);
          await page.evaluate(installProbe, { id, mime, codecList });
          await page.getByRole('button', { name: 'Start' }).click();
          await page.waitForFunction(() => window.frameCodecResult, undefined, { timeout: 16_000 });
          result.probes.push({ id, ...(await page.evaluate(() => window.frameCodecResult)) });
        }
        return result;
      } catch (error) {
        process.exitCode = 1;
        return { name, harnessError: error.message.split('\n')[0] };
      } finally {
        await browser?.close();
      }
    }),
  );

  console.log(
    JSON.stringify(
      {
        ffmpeg: command('ffmpeg', ['-version']).split('\n')[0],
        fixtures: Object.fromEntries([...assets].map(([id, { streams }]) => [id, streams])),
        browsers,
      },
      null,
      2,
    ),
  );
} finally {
  if (server) await new Promise((done) => server.close(done));
  await rm(scratch, { recursive: true, force: true });
}

async function installProbe({ id, mime, codecList }) {
  const video = document.createElement('video');
  video.playsInline = true;
  video.width = 160;
  video.height = 90;
  document.body.append(video);
  const asset = await fetch('/' + id);
  const url = URL.createObjectURL(await asset.blob());
  const result = {
    hint: video.canPlayType(`${mime}; codecs="${codecList}"`),
    first: false,
    seek: false,
    audioPeak: null,
  };
  document.querySelector('button').addEventListener(
    'click',
    async () => {
      let context;
      let analyser;
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        context = new Audio();
        analyser = context.createAnalyser();
        const silence = context.createGain();
        silence.gain.value = 0;
        context
          .createMediaElementSource(video)
          .connect(analyser)
          .connect(silence)
          .connect(context.destination);
        void context.resume().catch(() => {});
      } catch {
        video.muted = true;
      }

      const canvas = document.createElement('canvas');
      canvas.width = video.width;
      canvas.height = video.height;
      const pixels = canvas.getContext('2d', { willReadFrequently: true });
      const frameHash = () => {
        pixels.drawImage(video, 0, 0, canvas.width, canvas.height);
        const data = pixels.getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let index = 0; index < data.length; index += 12)
          hash = Math.imul(hash ^ data[index], 16777619);
        return hash;
      };
      const wait = async (predicate, label) => {
        const deadline = performance.now() + 3800;
        while (performance.now() < deadline) {
          if (video.error) throw Error(`${label}: MediaError ${video.error.code}`);
          if (predicate()) return;
          await new Promise((done) => setTimeout(done, 20));
        }
        throw Error(`${label}: timeout`);
      };
      try {
        video.src = url;
        let playError;
        void video.play().catch((error) => {
          playError = error;
        });
        await wait(() => {
          if (playError) throw Error(`play: ${playError.name}`);
          return video.currentTime >= 0.12 && video.readyState >= 2 && video.videoWidth > 0;
        }, 'frame');
        const initial = frameHash();
        result.first = true;
        if (analyser) {
          const samples = new Float32Array(analyser.fftSize);
          let peak = 0;
          for (let sample = 0; sample < 8; sample += 1) {
            analyser.getFloatTimeDomainData(samples);
            peak = Math.max(peak, ...samples.map(Math.abs));
            await new Promise((done) => setTimeout(done, 25));
          }
          result.audioPeak = Math.round(peak * 100000) / 100000;
          result.audioState = context.state;
        }
        video.pause();
        let seeked = false;
        video.addEventListener(
          'seeked',
          () => {
            seeked = true;
          },
          { once: true },
        );
        video.currentTime = 1.25;
        await wait(
          () =>
            seeked &&
            !video.seeking &&
            Math.abs(video.currentTime - 1.25) < 0.05 &&
            video.readyState >= 2 &&
            frameHash() !== initial,
          'seek',
        );
        result.seek = true;
      } catch (error) {
        result.error = error.message;
        result.mediaError = video.error?.message?.slice(0, 180);
        result.mediaState = {
          readyState: video.readyState,
          currentTime: video.currentTime,
          width: video.videoWidth,
        };
      } finally {
        video.pause();
        URL.revokeObjectURL(url);
        void context?.close().catch(() => {});
        window.frameCodecResult = result;
      }
    },
    { once: true },
  );
}
