import { useCallback, useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { getPlayback, type PlaybackManifest } from '../../services/api';
import { getResumePosition, saveHistoryProgress } from '../../stores/history';
import { loadPreferences } from '../../stores/preferences';

export type MediaStatus =
  'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';
type Choice = { id: string; label: string };
type MediaState = {
  status: MediaStatus;
  manifest: PlaybackManifest | null;
  currentTime: number;
  duration: number;
  buffered: number;
  started: boolean;
  volume: number;
  muted: boolean;
  speed: number;
  error: string | null;
  qualities: Choice[];
  quality: string;
  audioTracks: Choice[];
  audioTrack: string;
  captions: Choice[];
  caption: string;
};

const finite = (value: number, fallback = 0) => (Number.isFinite(value) ? value : fallback);
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, finite(value)));

export function formatPlaybackTime(value: number): string {
  const seconds = Math.max(0, Math.floor(finite(value)));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

function initialState(): MediaState {
  const preferences = loadPreferences();
  const volume = clamp((preferences?.volume ?? 75) / 100, 0, 1);
  return {
    status: 'loading',
    manifest: null,
    currentTime: 0,
    duration: 0,
    buffered: 0,
    started: false,
    volume,
    muted: false,
    speed: 1,
    error: null,
    qualities: [],
    quality: '-1',
    audioTracks: [],
    audioTrack: '0',
    captions: [],
    caption: 'off',
  };
}

export function useMediaPlayback(
  showId: string,
  season: number,
  episode: number,
  autoplay = false,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const shouldPlay = useRef(autoplay);
  const [state, setState] = useState<MediaState>(initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const controller = new AbortController();
    let disposed = false;
    let restored = false;
    let hasPlayed = false;
    let lastSave = 0;
    let recoveryCount = 0;
    let mediaRecoveryCount = 0;
    let captionsInitialized = false;
    const preferences = loadPreferences();
    let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
    shouldPlay.current = autoplay;
    const update = (patch: Partial<MediaState>) => {
      if (!disposed) setState((previous) => ({ ...previous, ...patch }));
    };
    update({
      status: 'loading',
      manifest: null,
      error: null,
      duration: 0,
      currentTime: 0,
      buffered: 0,
      started: false,
      qualities: [],
      quality: '-1',
      audioTracks: [],
      captions: [],
      caption: 'off',
    });
    video.volume = stateRef.current.volume;
    video.muted = stateRef.current.muted;
    video.playbackRate = stateRef.current.speed;

    const persist = () => {
      if (!hasPlayed || !Number.isFinite(video.duration) || video.duration <= 0) return;
      saveHistoryProgress({
        showId,
        season,
        episode,
        currentTime: video.currentTime,
        duration: video.duration,
      });
      lastSave = Date.now();
    };
    const requestPlay = () => {
      if (disposed || !shouldPlay.current) return;
      void video.play().catch((error: unknown) => {
        if (disposed) return;
        if (
          error instanceof DOMException &&
          (error.name === 'NotAllowedError' || error.name === 'AbortError')
        ) {
          shouldPlay.current = false;
          update({ status: hasPlayed ? 'paused' : 'ready' });
          return;
        }
        update({ status: 'error', error: 'Не удалось начать воспроизведение.' });
      });
    };
    const metadata = () => {
      const duration = finite(video.duration);
      update({
        duration,
        ...(!hasPlayed && !shouldPlay.current && video.readyState >= 1
          ? { status: 'ready' as const }
          : {}),
      });
      if (!restored && duration > 0) {
        restored = true;
        const position = getResumePosition(showId, season, episode, duration);
        if (position > 0 && position < duration - 1) video.currentTime = position;
        update({ currentTime: video.currentTime });
      }
    };
    const syncCaptions = () => {
      const hls = hlsRef.current;
      if (hls?.subtitleTracks.length) {
        update({
          captions: hls.subtitleTracks.map((track, index) => ({
            id: `hls:${index}`,
            label: track.name || track.lang || `Субтитры ${index + 1}`,
          })),
        });
        if (!captionsInitialized) {
          captionsInitialized = true;
          hls.subtitleTrack = preferences.subtitles ? 0 : -1;
          hls.subtitleDisplay = preferences.subtitles;
          update({ caption: preferences.subtitles ? 'hls:0' : 'off' });
        }
        return;
      }
      const captions = Array.from(video.textTracks).flatMap((track, index) =>
        track.kind === 'captions' || track.kind === 'subtitles'
          ? [
              {
                id: `text:${index}`,
                label: track.label || track.language || `Субтитры ${index + 1}`,
              },
            ]
          : [],
      );
      update({ captions });
      if (!captionsInitialized && captions.length > 0) {
        captionsInitialized = true;
        Array.from(video.textTracks).forEach((track) => {
          track.mode = 'disabled';
        });
        if (preferences.subtitles) {
          const index = Number(captions[0].id.split(':')[1]);
          video.textTracks[index].mode = 'showing';
          update({ caption: captions[0].id });
        }
      }
    };
    const canPlay = () => {
      metadata();
      syncCaptions();
      if (video.paused) update({ status: hasPlayed ? 'paused' : 'ready' });
      requestPlay();
    };
    const timeUpdate = () => {
      let buffered = 0;
      for (let index = 0; index < video.buffered.length; index += 1) {
        if (video.buffered.start(index) <= video.currentTime) buffered = video.buffered.end(index);
      }
      update({ currentTime: finite(video.currentTime), buffered });
      if (Date.now() - lastSave >= 5000) persist();
    };
    const playing = () => {
      hasPlayed = true;
      shouldPlay.current = true;
      update({ started: true, status: 'playing', error: null });
    };
    const paused = () => {
      shouldPlay.current = false;
      persist();
      if (!video.ended) update({ status: hasPlayed ? 'paused' : 'ready' });
    };
    const waiting = () => {
      if (hasPlayed || shouldPlay.current) update({ status: 'buffering' });
    };
    const ended = () => {
      shouldPlay.current = false;
      persist();
      update({ status: 'ended', currentTime: finite(video.duration) });
    };
    const failed = () => {
      if (controller.signal.aborted || video.error?.code === MediaError.MEDIA_ERR_ABORTED) return;
      update({
        status: 'error',
        error:
          video.error?.code === MediaError.MEDIA_ERR_NETWORK
            ? 'Соединение с видео прервалось.'
            : 'Не удалось загрузить это видео.',
      });
    };
    const volumeChanged = () => update({ volume: video.volume, muted: video.muted });
    const rateChanged = () => update({ speed: video.playbackRate });
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') persist();
    };
    const listeners: [string, EventListener][] = [
      ['loadedmetadata', metadata],
      ['durationchange', metadata],
      ['canplay', canPlay],
      ['timeupdate', timeUpdate],
      ['progress', timeUpdate],
      ['playing', playing],
      ['pause', paused],
      ['waiting', waiting],
      ['stalled', waiting],
      ['ended', ended],
      ['error', failed],
      ['volumechange', volumeChanged],
      ['ratechange', rateChanged],
    ];
    listeners.forEach(([name, listener]) => video.addEventListener(name, listener));
    video.textTracks.addEventListener('addtrack', syncCaptions);
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', visibilityChanged);

    const load = async () => {
      try {
        const manifest = await getPlayback(showId, season, episode, controller.signal);
        if (disposed) return;
        update({ manifest });
        const source = manifest.sources[0];
        if (!source) throw new Error('Источник видео недоступен.');
        const isHls = source.type === 'application/vnd.apple.mpegurl';
        if (!isHls || video.canPlayType(source.type)) {
          video.src = source.src;
          video.load();
          return;
        }
        const { default: HlsConstructor } = await import('hls.js');
        if (disposed) return;
        if (!HlsConstructor.isSupported()) {
          const fallback = manifest.sources.find((item) => Boolean(video.canPlayType(item.type)));
          if (!fallback) throw new Error('Браузер не поддерживает этот формат видео.');
          video.src = fallback.src;
          video.load();
          return;
        }
        const hls = new HlsConstructor({ maxBufferLength: 30, backBufferLength: 30 });
        hlsRef.current = hls;
        hls.on(HlsConstructor.Events.MANIFEST_PARSED, () => {
          update({
            qualities: hls.levels.map((level, index) => ({
              id: String(index),
              label: level.height
                ? `${level.height}p`
                : `${Math.round(level.bitrate / 1000)} кбит/с`,
            })),
          });
          syncCaptions();
          requestPlay();
        });
        hls.on(HlsConstructor.Events.AUDIO_TRACKS_UPDATED, () => {
          update({
            audioTracks: hls.audioTracks.map((track, index) => ({
              id: String(index),
              label: track.name || track.lang || `Дорожка ${index + 1}`,
            })),
            audioTrack: String(hls.audioTrack),
          });
        });
        hls.on(HlsConstructor.Events.SUBTITLE_TRACKS_UPDATED, syncCaptions);
        hls.on(HlsConstructor.Events.ERROR, (_event, data) => {
          if (!data.fatal || disposed) return;
          if (data.type === HlsConstructor.ErrorTypes.NETWORK_ERROR && recoveryCount < 2) {
            recoveryCount += 1;
            update({ status: 'buffering' });
            clearTimeout(recoveryTimer);
            recoveryTimer = setTimeout(() => {
              if (!disposed) hls.startLoad();
            }, recoveryCount * 1000);
          } else if (
            data.type === HlsConstructor.ErrorTypes.MEDIA_ERROR &&
            mediaRecoveryCount < 1
          ) {
            mediaRecoveryCount += 1;
            hls.recoverMediaError();
          } else {
            update({
              status: 'error',
              error: 'Поток видео прервался. Попробуйте подключиться снова.',
            });
          }
        });
        hls.attachMedia(video);
        hls.loadSource(source.src);
      } catch (error: unknown) {
        if (disposed || controller.signal.aborted) return;
        update({
          status: 'error',
          error: error instanceof Error ? error.message : 'Видео сейчас недоступно.',
        });
      }
    };
    void load();
    return () => {
      persist();
      disposed = true;
      controller.abort();
      clearTimeout(recoveryTimer);
      listeners.forEach(([name, listener]) => video.removeEventListener(name, listener));
      video.textTracks.removeEventListener('addtrack', syncCaptions);
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', visibilityChanged);
      video.pause();
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute('src');
      video.load();
    };
  }, [showId, season, episode, attempt, autoplay]);

  const play = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    shouldPlay.current = true;
    if (video.ended) video.currentTime = 0;
    if (!video.currentSrc && video.readyState === 0) return;
    void video.play().catch(() => {
      shouldPlay.current = false;
      setState((previous) => ({ ...previous, status: previous.started ? 'paused' : 'ready' }));
    });
  }, []);
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) play();
    else {
      shouldPlay.current = false;
      video.pause();
    }
  }, [play]);
  const seek = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = clamp(seconds, 0, video.duration);
    setState((previous) => ({ ...previous, currentTime: video.currentTime }));
  }, []);
  const skip = useCallback(
    (seconds: number) => {
      seek((videoRef.current?.currentTime ?? 0) + seconds);
    },
    [seek],
  );
  const setVolume = useCallback((volume: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = clamp(volume, 0, 1);
    video.muted = volume === 0;
  }, []);
  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted || video.volume === 0) {
      if (video.volume === 0) video.volume = 0.5;
      video.muted = false;
    } else {
      video.muted = true;
    }
  }, []);
  const setSpeed = useCallback((speed: number) => {
    if (videoRef.current) videoRef.current.playbackRate = clamp(speed, 0.25, 2);
  }, []);
  const setQuality = useCallback((quality: string) => {
    if (hlsRef.current) hlsRef.current.currentLevel = Number(quality);
    setState((previous) => ({ ...previous, quality }));
  }, []);
  const setAudioTrack = useCallback((audioTrack: string) => {
    if (hlsRef.current) hlsRef.current.audioTrack = Number(audioTrack);
    setState((previous) => ({ ...previous, audioTrack }));
  }, []);
  const setCaption = useCallback((caption: string) => {
    const video = videoRef.current;
    if (!video) return;
    Array.from(video.textTracks).forEach((track) => {
      track.mode = 'disabled';
    });
    const hls = hlsRef.current;
    if (hls) {
      hls.subtitleTrack = caption.startsWith('hls:') ? Number(caption.split(':')[1]) : -1;
      hls.subtitleDisplay = caption !== 'off';
    }
    if (caption.startsWith('text:')) {
      const track = video.textTracks[Number(caption.split(':')[1])];
      if (track) track.mode = 'showing';
    }
    setState((previous) => ({ ...previous, caption }));
  }, []);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return {
    videoRef,
    state,
    play,
    togglePlay,
    seek,
    skip,
    setVolume,
    toggleMute,
    setSpeed,
    setQuality,
    setAudioTrack,
    setCaption,
    retry,
  };
}
