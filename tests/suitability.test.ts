import { expect, it } from 'vitest';
import { preferredSource, rememberSource } from '../src/components/player/suitability';
const device = {
  height: 720,
  language: 'ru-RU',
  supports: (x: string) => !x.includes('hvc1'),
  mse: true,
  connection: { downlink: 3 },
};
const a = { src: '/a', type: 'video/mp4' as const },
  b = { ...a, src: '/b' };
it('accounts for codecs, connection, resolution and audio language', () => {
  for (const candidate of [{ codecs: 'hvc1' }, { bitrate: 6e6 }, { height: 2160 }])
    expect(preferredSource([{ ...a, ...candidate }, b], device)).toBe(1);
  expect(preferredSource([a, { ...b, language: 'ru' }], device)).toBe(1);
});
it('remembers media failure without silently switching to torrents', () => {
  const torrent = { src: 'magnet:', type: 'application/x-bittorrent' as const };
  rememberSource('/a', false);
  expect(preferredSource([a, b], device)).toBe(1);
  expect(preferredSource([a, torrent], device)).toBe(0);
  expect(preferredSource([torrent, b], device)).toBe(0);
});
