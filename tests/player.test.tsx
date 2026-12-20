import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoPlayer } from '../src/components/player/VideoPlayer';
import { formatPlaybackTime } from '../src/components/player/useMediaPlayback';
import { getPlayback, type PlaybackManifest } from '../src/services/api';
import { getResumePosition, saveHistoryProgress } from '../src/stores/history';

vi.mock('../src/services/api', () => ({ getPlayback: vi.fn() }));
vi.mock('../src/stores/history', () => ({
  getResumePosition: vi.fn(),
  saveHistoryProgress: vi.fn(),
}));

const hlsHarness = vi.hoisted(() => ({ supported: true, instances: [] as any[] }));
vi.mock('hls.js', () => ({
  default: class HlsMock {
    static Events = {
      MANIFEST_PARSED: 'manifest',
      AUDIO_TRACKS_UPDATED: 'audio',
      SUBTITLE_TRACKS_UPDATED: 'subtitles',
      ERROR: 'error',
    };
    static ErrorTypes = { NETWORK_ERROR: 'network', MEDIA_ERROR: 'media' };
    static isSupported() {
      return hlsHarness.supported;
    }
    listeners = new Map<string, (event: string, data: any) => void>();
    levels = [
      { height: 720, bitrate: 1000000 },
      { height: 1080, bitrate: 2000000 },
    ];
    audioTracks = [
      { name: 'English', lang: 'en' },
      { name: 'Русский', lang: 'ru' },
    ];
    subtitleTracks: unknown[] = [];
    currentLevel = -1;
    audioTrack = 0;
    subtitleTrack = -1;
    subtitleDisplay = false;
    attachMedia = vi.fn();
    loadSource = vi.fn();
    startLoad = vi.fn();
    recoverMediaError = vi.fn();
    destroy = vi.fn();
    constructor() {
      hlsHarness.instances.push(this);
    }
    on(event: string, callback: (event: string, data: any) => void) {
      this.listeners.set(event, callback);
    }
    emit(event: string, data?: unknown) {
      this.listeners.get(event)?.(event, data);
    }
  },
}));

const manifest: PlaybackManifest = {
  showId: 'rick',
  season: 1,
  episode: 0,
  title: 'Sintel',
  isDemo: true,
  durationSeconds: 999,
  sources: [{ src: '/films/sintel-trailer.mp4', type: 'video/mp4' }],
  tracks: [],
};
const props = {
  showId: 'rick',
  season: 1,
  episode: 0,
  title: 'Пилот',
  poster: '/assets/rick-backdrop.jpg',
  autoNext: false,
  theater: false,
  onTheaterChange: vi.fn(),
};
let tracks: TextTrack[] & Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

beforeEach(() => {
  hlsHarness.instances.length = 0;
  hlsHarness.supported = true;
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type) =>
    type === 'video/mp4' ? 'probably' : '',
  );
  const events = new EventTarget();
  tracks = Object.assign([], {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  });
  vi.spyOn(HTMLMediaElement.prototype, 'textTracks', 'get').mockImplementation(
    () => tracks as unknown as TextTrackList,
  );
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { configurable: true, value: false });
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { configurable: true, value: true });
    this.dispatchEvent(new Event('pause'));
  });
  vi.mocked(getPlayback).mockResolvedValue(manifest);
  vi.mocked(getResumePosition).mockReturnValue(0);
});
afterEach(() => vi.useRealTimers());

async function ready() {
  const video = document.querySelector('video')!;
  await waitFor(() => expect(video).toHaveAttribute('src', '/films/sintel-trailer.mp4'));
  Object.defineProperties(video, {
    duration: { configurable: true, value: 52.208 },
    readyState: { configurable: true, value: 4 },
    currentSrc: { configurable: true, value: 'http://localhost/films/sintel-trailer.mp4' },
  });
  fireEvent.loadedMetadata(video);
  fireEvent.canPlay(video);
  return video;
}

describe('native playback lifecycle', () => {
  it('uses actual media duration for resume, seeking and history, and saves on unmount', async () => {
    vi.mocked(getResumePosition).mockReturnValue(20);
    const { unmount } = render(<VideoPlayer {...props} />);
    const video = await ready();
    expect(getResumePosition).toHaveBeenCalledWith('rick', 1, 0, 52.208);
    expect(video.currentTime).toBe(20);
    const seek = screen.getByRole('slider', { name: 'Позиция воспроизведения' });
    expect(seek).toHaveAttribute('max', '52.208');
    expect(seek).toHaveAttribute('aria-valuetext', '0:20 из 0:52');
    fireEvent.click(screen.getByRole('button', { name: 'Воспроизвести видео' }));
    fireEvent.change(seek, { target: { value: '30' } });
    fireEvent.pause(video);
    expect(saveHistoryProgress).toHaveBeenLastCalledWith({
      showId: 'rick',
      season: 1,
      episode: 0,
      currentTime: 30,
      duration: 52.208,
    });
    unmount();
    expect(video).not.toHaveAttribute('src');
    expect(saveHistoryProgress).toHaveBeenLastCalledWith({
      showId: 'rick',
      season: 1,
      episode: 0,
      currentTime: 30,
      duration: 52.208,
    });
  });

  it('does not create watch history from metadata-only preload', async () => {
    const { unmount } = render(<VideoPlayer {...props} />);
    await ready();
    unmount();
    expect(saveHistoryProgress).not.toHaveBeenCalled();
  });

  it('aborts old route requests and ignores a late response from the previous episode', async () => {
    let resolveFirst!: (value: PlaybackManifest) => void;
    vi.mocked(getPlayback).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const view = render(<VideoPlayer {...props} />);
    const signal = vi.mocked(getPlayback).mock.calls[0][3];
    view.rerender(<VideoPlayer {...props} episode={1} />);
    await ready();
    expect(signal?.aborted).toBe(true);
    await act(async () =>
      resolveFirst({ ...manifest, sources: [{ src: '/stale.mp4', type: 'video/mp4' }] }),
    );
    expect(document.querySelector('video')).toHaveAttribute('src', '/films/sintel-trailer.mp4');
  });

  it('retries failed manifest requests without fabricating a source', async () => {
    vi.mocked(getPlayback).mockRejectedValueOnce(new Error('Соединение прервано'));
    render(<VideoPlayer {...props} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Соединение прервано');
    expect(document.querySelector('video')).not.toHaveAttribute('src');
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await ready();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(getPlayback).toHaveBeenCalledTimes(2);
  });
});

describe('real and accessible controls', () => {
  it('lets a viewer return to normal speed with one click', async () => {
    render(<VideoPlayer {...props} />);
    const video = await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Настройки плеера' }));
    const panel = screen.getByRole('dialog');
    fireEvent.click(within(panel).getByRole('button', { name: 'Скорость' }));
    fireEvent.click(within(panel).getByRole('button', { name: '2×' }));
    expect(video.playbackRate).toBe(2);
    fireEvent.click(within(panel).getByRole('button', { name: '1×' }));
    expect(video.playbackRate).toBe(1);
    expect(panel.querySelector('details')).toBeNull();
  });

  it('moves focus and playback speed together without seeking', async () => {
    render(<VideoPlayer {...props} />);
    const video = await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Настройки плеера' }));
    const panel = within(screen.getByRole('dialog'));
    fireEvent.click(panel.getByRole('button', { name: 'Скорость' }));
    const initial = video.currentTime;
    for (const [key, rate] of [
      ['ArrowRight', 1.25],
      ['End', 2],
      ['Home', 0.5],
    ] as const) {
      fireEvent.keyDown(document.activeElement!, { key });
      fireEvent.rateChange(video);
      const active = panel.getByRole('button', { name: rate + '×' });
      expect(active).toHaveFocus();
      expect(active).toHaveAttribute('aria-pressed', 'true');
      expect(video.playbackRate).toBe(rate);
      expect(video.currentTime).toBe(initial);
    }
  });

  it('only exposes supported media settings and changes native playback rate', async () => {
    render(<VideoPlayer {...props} />);
    const video = await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Настройки плеера' }));
    const dialog = screen.getByRole('dialog', { name: 'Настройки воспроизведения' });
    expect(within(dialog).getByRole('button', { name: 'Скорость' })).toHaveFocus();
    expect(within(dialog).queryByText('Качество')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Аудиодорожка')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Субтитры')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Скорость' }));
    expect(within(dialog).getByRole('button', { name: '1×' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: '1.5×' }));
    expect(video.playbackRate).toBe(1.5);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(within(dialog).getByRole('button', { name: 'Скорость' })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Настройки плеера' })).toHaveFocus();
  });

  it('honors available captions and the saved subtitles preference', async () => {
    localStorage.setItem('frame:settings', JSON.stringify({ subtitles: true, volume: 30 }));
    tracks.push({
      kind: 'captions',
      label: 'Русские',
      language: 'ru',
      mode: 'disabled',
    } as TextTrack);
    render(<VideoPlayer {...props} />);
    const video = await ready();
    expect(video.volume).toBe(0.3);
    expect(tracks[0].mode).toBe('showing');
    fireEvent.click(screen.getByRole('button', { name: 'Выключить субтитры' }));
    expect(tracks[0].mode).toBe('disabled');
  });

  it('does not consume playback shortcuts from editable fields', async () => {
    render(
      <>
        <input aria-label="Поиск" />
        <VideoPlayer {...props} />
      </>,
    );
    const video = await ready();
    const input = screen.getByRole('textbox', { name: 'Поиск' });
    input.focus();
    fireEvent.keyDown(input, { key: ' ' });
    expect(video.play).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    expect(video.currentTime).toBe(0);
    screen.getByRole('region', { name: /Видеоплеер/ }).focus();
    fireEvent.keyDown(document, { key: ' ' });
    expect(video.play).toHaveBeenCalledOnce();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(video.currentTime).toBe(10);
  });

  it('previews a drag without changing playback and only commits it when released', async () => {
    render(<VideoPlayer {...props} />);
    const video = await ready();
    const slider = screen.getByRole('slider', { name: 'Позиция воспроизведения' });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 50, 100, 28));
    const at = (clientX: number) => ({
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX,
    });
    fireEvent.pointerDown(slider, at(30));
    fireEvent.pointerMove(slider, at(85));
    expect(video.currentTime).toBe(0);
    expect(slider).toHaveAttribute('aria-valuetext', '0:39 из 0:52');
    fireEvent.pointerCancel(slider, at(85));
    expect(video.currentTime).toBe(0);
    expect(slider).toHaveAttribute('aria-valuetext', '0:00 из 0:52');
    fireEvent.pointerDown(slider, at(30));
    fireEvent.pointerMove(slider, at(85));
    fireEvent.pointerUp(slider, at(85));
    expect(video.currentTime).toBeCloseTo(52.208 * 0.75);
  });

  it('handles physical player shortcuts when the active keyboard layout is Russian', async () => {
    const onTheaterChange = vi.fn();
    const savedFullscreen = Object.getOwnPropertyDescriptor(document, 'fullscreenEnabled');
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    try {
      const view = render(<VideoPlayer {...props} onTheaterChange={onTheaterChange} />);
      const video = await ready();
      const region = screen.getByRole('region', { name: /Видеоплеер/ });
      const fullscreen = vi.fn().mockResolvedValue(undefined);
      region.requestFullscreen = fullscreen;
      fireEvent.keyDown(region, { key: 'а', code: 'KeyF' });
      fireEvent.keyDown(region, { key: 'л', code: 'KeyK' });
      fireEvent.keyDown(region, { key: 'ь', code: 'KeyM' });
      fireEvent.keyDown(region, { key: 'е', code: 'KeyT' });
      expect(fullscreen).toHaveBeenCalledOnce();
      expect(video.play).toHaveBeenCalledOnce();
      expect(video.muted).toBe(true);
      expect(onTheaterChange).toHaveBeenCalledOnce();
      view.rerender(
        <VideoPlayer {...props} theaterAvailable={false} onTheaterChange={onTheaterChange} />,
      );
      fireEvent.keyDown(region, { key: 'е', code: 'KeyT' });
      expect(onTheaterChange).toHaveBeenCalledOnce();
    } finally {
      if (savedFullscreen) Object.defineProperty(document, 'fullscreenEnabled', savedFullscreen);
      else Reflect.deleteProperty(document, 'fullscreenEnabled');
    }
  });

  it('lets Escape close its dialog before leaving the theater', async () => {
    const onTheaterChange = vi.fn();
    render(<VideoPlayer {...props} theater onTheaterChange={onTheaterChange} />);
    await ready();
    const dialog = document.createElement('dialog');
    const close = document.createElement('button');
    dialog.append(close);
    dialog.open = true;
    document.body.append(dialog);
    try {
      close.addEventListener('keydown', () => {
        dialog.open = false;
      });
      fireEvent.keyDown(close, { key: 'Escape' });
      expect(onTheaterChange).not.toHaveBeenCalled();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onTheaterChange).toHaveBeenCalledOnce();
    } finally {
      dialog.remove();
    }
  });

  it('cancels automatic next episode and only advances when countdown completes', async () => {
    const next = vi.fn();
    const view = render(
      <VideoPlayer {...props} autoNext nextTitle="Следующая история" onNext={next} />,
    );
    const video = await ready();
    vi.useFakeTimers();
    fireEvent.ended(video);
    expect(screen.getByText('Следующая серия через 8 с')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Отменить переход к следующей серии' }));
    act(() => vi.advanceTimersByTime(9000));
    expect(next).not.toHaveBeenCalled();
    fireEvent.playing(video);
    fireEvent.ended(video);
    act(() => vi.advanceTimersByTime(8000));
    expect(next).toHaveBeenCalledOnce();
    view.unmount();
  });

  it('starts audio from a saved zero volume with one unmute click', async () => {
    localStorage.setItem('frame:settings', JSON.stringify({ volume: 0 }));
    render(<VideoPlayer {...props} />);
    const video = await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Включить звук' }));
    expect(video.muted).toBe(false);
    expect(video.volume).toBeGreaterThan(0);
  });
});

it('formats finite duration safely including hours', () => {
  expect(formatPlaybackTime(3661)).toBe('1:01:01');
  expect(formatPlaybackTime(Number.NaN)).toBe('0:00');
  expect(formatPlaybackTime(-20)).toBe('0:00');
});

describe('HLS transport', () => {
  const hlsManifest: PlaybackManifest = {
    ...manifest,
    sources: [{ src: '/stream.m3u8', type: 'application/vnd.apple.mpegurl' }],
  };
  it('uses native HLS when available without constructing hls.js', async () => {
    vi.mocked(getPlayback).mockResolvedValue(hlsManifest);
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('probably');
    render(<VideoPlayer {...props} />);
    await waitFor(() =>
      expect(document.querySelector('video')).toHaveAttribute('src', '/stream.m3u8'),
    );
    expect(hlsHarness.instances).toHaveLength(0);
  });

  it('exposes manifest quality and audio choices, bounds recovery, and destroys the stream on cleanup', async () => {
    vi.mocked(getPlayback).mockResolvedValue(hlsManifest);
    const view = render(<VideoPlayer {...props} />);
    await waitFor(() => expect(hlsHarness.instances).toHaveLength(1));
    const hls = hlsHarness.instances[0];
    expect(hls.attachMedia).toHaveBeenCalledWith(document.querySelector('video'));
    expect(hls.loadSource).toHaveBeenCalledWith('/stream.m3u8');
    await act(async () => {
      hls.emit('manifest');
      hls.emit('audio');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Настройки плеера' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Качество' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '1080p' }));
    expect(hls.currentLevel).toBe(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Назад' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Аудиодорожка' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Русский' }));
    expect(hls.audioTrack).toBe(1);
    vi.useFakeTimers();
    act(() => hls.emit('error', { fatal: true, type: 'network' }));
    act(() => vi.advanceTimersByTime(1000));
    expect(hls.startLoad).toHaveBeenCalledTimes(1);
    act(() => hls.emit('error', { fatal: true, type: 'network' }));
    act(() => vi.advanceTimersByTime(2000));
    expect(hls.startLoad).toHaveBeenCalledTimes(2);
    act(() => hls.emit('error', { fatal: true, type: 'network' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Поток видео прервался');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Повторить' })).toHaveFocus();
    view.unmount();
    expect(hls.destroy).toHaveBeenCalledOnce();
  });

  it('uses an explicit MP4 alternative when HLS is unsupported', async () => {
    hlsHarness.supported = false;
    vi.mocked(getPlayback).mockResolvedValue({
      ...hlsManifest,
      sources: [...hlsManifest.sources, ...manifest.sources],
    });
    render(<VideoPlayer {...props} />);
    await ready();
    expect(hlsHarness.instances).toHaveLength(0);
  });
});

it('chooses native tracks by interface language and preserves an explicit choice at the same position', async () => {
  localStorage.setItem('frame:settings', JSON.stringify({ subtitles: true }));
  tracks.push(
    { kind: 'subtitles', label: 'English CC', language: 'en', mode: 'disabled' } as TextTrack,
    { kind: 'subtitles', label: 'Русский текст', language: 'rus', mode: 'disabled' } as TextTrack,
  );
  render(<VideoPlayer {...props} />);
  const video = await ready();
  const audio = [
    { enabled: true, label: 'English', language: 'eng' },
    { enabled: false, label: 'Russian', language: 'ru-RU' },
  ];
  Object.defineProperty(video, 'audioTracks', { configurable: true, value: audio });
  fireEvent.canPlay(video);
  expect(audio.map((item) => item.enabled)).toEqual([false, true]);
  expect(tracks.map((item) => item.mode)).toEqual(['disabled', 'showing']);
  video.currentTime = 18;
  fireEvent.click(screen.getByRole('button', { name: 'Настройки плеера' }));
  fireEvent.click(screen.getByRole('button', { name: 'Аудиодорожка' }));
  fireEvent.click(screen.getByRole('button', { name: 'English' }));
  fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  fireEvent.click(screen.getByRole('button', { name: 'Субтитры' }));
  fireEvent.click(screen.getByRole('button', { name: 'English CC' }));
  expect(audio.map((item) => item.enabled)).toEqual([true, false]);
  expect(tracks.map((item) => item.mode)).toEqual(['showing', 'disabled']);
  expect(video.currentTime).toBe(18);
  const { data } = JSON.parse(localStorage.getItem('frame:settings') ?? '{}');
  expect(data.trackPreferences).toEqual({
    audio: { language: 'en', label: 'English' },
    captions: { language: 'en', label: 'English CC' },
  });
});
