import type { MediaSource } from '../../services/contracts';

type Connection = { downlink?: number; saveData?: boolean };
type Device = {
  supports: (contentType: string) => boolean;
  mse: boolean;
  height: number;
  language: string;
  connection?: Connection;
};
const observed = new Map<string, { success: boolean; time: number }>();
export function rememberSource(url: string, success: boolean) {
  if (observed.size >= 100) observed.delete(observed.keys().next().value!);
  observed.set(url, { success, time: Date.now() });
}

export function preferredSource(sources: MediaSource[], device: Device) {
  // Respect an explicit torrent-first manifest. Never escalate to P2P on HTTP failure.
  if (sources[0]?.type === 'application/x-bittorrent') return 0;
  let winner = 0,
    score = -Infinity;
  sources.forEach((source, index) => {
    if (source.type === 'application/x-bittorrent') return;
    const hls = source.type === 'application/vnd.apple.mpegurl';
    const supported =
      device.supports(
        source.codecs ? source.type + '; codecs="' + source.codecs + '"' : source.type,
      ) ||
      (hls && device.mse);
    let points = supported ? 0 : -100;
    const last = observed.get(source.src);
    if (last && Date.now() - last.time < 5 * 60_000) points += last.success ? 2 : -50;
    if (source.language && source.language.split('-')[0] === device.language.split('-')[0])
      points += 4;
    if (source.height && source.height > device.height * 1.5) points -= 2;
    if (device.connection?.saveData && source.height && source.height > 480) points -= 7;
    if (
      source.bitrate &&
      device.connection?.downlink &&
      source.bitrate > device.connection.downlink * 750_000
    )
      points -= 12;
    if (points > score) {
      score = points;
      winner = index;
    }
  });
  return winner;
}
export function chooseDirect(sources: MediaSource[], video: HTMLVideoElement) {
  return preferredSource(sources, {
    supports: (type) => Boolean(video.canPlayType(type)),
    mse: typeof MediaSource !== 'undefined',
    height: window.innerHeight * window.devicePixelRatio,
    language: navigator.language,
    connection: (navigator as Navigator & { connection?: Connection }).connection,
  });
}
