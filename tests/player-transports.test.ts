import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserMagnet, connectEngine, suggestedFile } from '../src/components/player/transports';

const hash = '0123456789abcdef0123456789abcdef01234567';
const source = { src: `magnet:?xt=urn:btih:${hash}`, type: 'application/x-bittorrent' as const };
const mp4 = (index: number, name: string) => ({ index, name, type: 'video/mp4', size: 5000 });

afterEach(() => vi.unstubAllGlobals());

describe('browser torrent selection', () => {
  it('keeps compatible trackers and drops alternate metadata, web seeds and peer addresses', () => {
    const magnet = browserMagnet(
      source.src +
        '&tr=udp://example.com&tr=wss://rtc.example.com&ws=https://seed.example.com&xs=http://metadata.example.com&x.pe=2.3.4.5',
    );
    const query = new URL(magnet.magnet).searchParams;
    expect([...query.keys()]).toEqual(['xt', 'tr']);
    expect(query.getAll('tr')).toEqual(['wss://rtc.example.com/']);
  });

  it('requires explicit production WSS signalling', () => {
    expect(() => browserMagnet(source.src + '&tr=ws://127.0.0.1:34567')).toThrow(/WebRTC/);
    expect(() => browserMagnet(source.src + '&tr=wss://user:pass@rtc.example.com')).toThrow(
      /WebRTC/,
    );
    expect(browserMagnet(source.src + '&tr=ws://127.0.0.1:34567', true).trackers).toHaveLength(1);
  });

  it('resolves a configured index or an unambiguous episode match', () => {
    const files = [mp4(1, 'Title.S01E07.mp4'), mp4(2, 'Title.1x08.mp4')];
    expect(suggestedFile(files, undefined, 1, 7)?.index).toBe(1);
    expect(suggestedFile(files, undefined, 1, 8)?.index).toBe(2);
    expect(suggestedFile(files, undefined, 1, 9)).toBeUndefined();
    expect(suggestedFile(files, 2, 1, 7)?.index).toBe(2);
    expect(suggestedFile([...files, mp4(3, 'Alt S01E07.mp4')], undefined, 1, 7)).toBeUndefined();
  });
});

function request(controller: AbortController) {
  return {
    source,
    season: 1,
    episode: 6,
    signal: controller.signal,
    onStats: vi.fn(),
    onFiles: vi.fn(),
    onError: vi.fn(),
    canPlay: (type: string) => type === 'video/mp4',
  };
}

describe('local and remote engine sessions', () => {
  it('opens the authenticated local session and releases it exactly once on abort', async () => {
    const controller = new AbortController();
    const current = request(controller);
    const stream = '/sessions/ABC/video?key=KEY';
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: 'ABC', key: 'KEY', stream }))
      .mockResolvedValueOnce(
        Response.json({ state: 'ready', selected: 0, files: [mp4(0, 'Trailer.mp4')], peers: 1 }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const result = await connectEngine(current, 'local', 'private-code');
    expect(result?.url).toBe('http://127.0.0.1:7859' + stream);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer private-code');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ episode: 7, season: 1 });
    expect(current.onStats).toHaveBeenCalledWith(
      expect.objectContaining({ peers: 1, file: 'Trailer.mp4' }),
    );
    controller.abort();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[2]).toEqual([
      'http://127.0.0.1:7859/sessions/ABC?key=KEY',
      expect.objectContaining({ method: 'DELETE', keepalive: true }),
    ]);
  });

  it('releases a remote session opened immediately before episode navigation', async () => {
    const controller = new AbortController();
    let opened: (response: Response) => void = () => {};
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            opened = resolve;
          }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const result = connectEngine(request(controller), 'server');
    controller.abort();
    opened(Response.json({ id: 'ABC', stream: '/api/v1/engine/sessions/ABC/video' }));
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch.mock.calls[1]).toEqual([
      '/api/v1/engine/sessions/ABC',
      expect.objectContaining({ method: 'DELETE' }),
    ]);
  });

  it('never accepts a playback URL redirected to another service', async () => {
    const controller = new AbortController();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: 'ABC', stream: 'http://other.example.com/video' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    await expect(connectEngine(request(controller), 'server')).rejects.toThrow(
      /некорректный адрес/,
    );
    expect(fetch.mock.calls[1][0]).toBe('/api/v1/engine/sessions/ABC');
  });
});
