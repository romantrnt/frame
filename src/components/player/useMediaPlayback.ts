import { chooseDirect, rememberSource } from './suitability';
import { getLanguage, t, useLanguage } from '../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { getPlayback, type PlaybackManifest } from '../../services/api';
import { getResumePosition, saveHistoryProgress } from '../../stores/history';
import { loadPreferences, savePreferences, type Preferences } from '../../stores/preferences';
import { deviceKey } from '../../services/session';
import { selectTrack, trackIdentity, trackLanguage, type SelectableTrack } from './trackOptions';
import {
  connectEngine,
  connectWebTorrent,
  type TransferStats,
  type Transport,
  type TransportFile,
} from './transports';

export type MediaStatus =
  | 'loading'
  | 'choose'
  | 'connecting'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error';
type Selection = { index: number; mode: Transport; token?: string; file?: number };
type Choice = SelectableTrack & { labelKey?: string; labelNumber?: number };
type TrackController = {
  audio: (id: string) => void;
  caption: (id: string) => void;
  toggleCaptions: () => void;
  synchronize: () => void;
};
type TrackPreferences = NonNullable<Preferences['trackPreferences']>;
type TrackNotice = 'fallback' | 'unavailable';
function generatedChoice(label: string | undefined, key: string, number: number) {
  return label ? { label } : { label: '', labelKey: key, labelNumber: number };
}
export function playbackChoiceLabel(choice: Choice) {
  if (!choice.label && choice.language) {
    const language = trackLanguage(choice.language);
    if (language) {
      try {
        return new Intl.DisplayNames(getLanguage(), { type: 'language' }).of(language) ?? language;
      } catch {
        return language;
      }
    }
  }
  return choice.labelKey
    ? t(choice.labelKey, { number: choice.labelNumber, value: choice.labelNumber })
    : ['Русские', 'Английские'].includes(choice.label)
      ? t(choice.label)
      : choice.label;
}
type NativeAudioTrack = { enabled: boolean; label: string; language: string; kind?: string };
type NativeAudioTracks = EventTarget & ArrayLike<NativeAudioTrack>;
const nativeAudioTracks = (video: HTMLVideoElement) =>
  (video as HTMLVideoElement & { audioTracks?: NativeAudioTracks }).audioTracks;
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
  qualityActual?: string;
  audioTracks: Choice[];
  audioTrack: string;
  audioNotice?: TrackNotice;
  captions: Choice[];
  caption: string;
  captionNotice?: TrackNotice;
  sourceIndex: number;
  transport: Transport;
  stats: TransferStats;
  files: TransportFile[];
  connectNotice: string;
  previewUrl?: string;
};

const finite = (value: number, fallback = 0) => (Number.isFinite(value) ? value : fallback);
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, finite(value)));
export const playbackSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function savedSpeed() {
  try {
    const speed = Number(localStorage.getItem(deviceKey('frame:playbackSpeed')));
    return playbackSpeeds.includes(speed) ? speed : 1;
  } catch {
    return 1;
  }
}

function savedVolume(defaultValue: number) {
  try {
    const saved = localStorage.getItem(deviceKey('frame:playbackVolume'));
    if (saved !== null) {
      const volume = Number(saved);
      if (Number.isFinite(volume) && volume >= 0 && volume <= 1) return volume;
    }
  } catch {
    // Device storage is optional.
  }
  return defaultValue;
}

export function formatPlaybackTime(value: number): string {
  const seconds = Math.max(0, Math.floor(finite(value)));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

function initialState(): MediaState {
  const preferences = loadPreferences();
  const volume = savedVolume(clamp((preferences?.volume ?? 75) / 100, 0, 1));
  return {
    status: 'loading',
    manifest: null,
    currentTime: 0,
    duration: 0,
    buffered: 0,
    started: false,
    volume,
    muted: false,
    speed: savedSpeed(),
    error: null,
    qualities: [],
    quality: '-1',
    audioTracks: [],
    audioTrack: '0',
    captions: [],
    caption: 'off',
    sourceIndex: 0,
    transport: 'direct',
    stats: {},
    files: [],
    connectNotice: '',
  };
}

export function useMediaPlayback(
  showId: string,
  season: number,
  episode: number,
  autoplay = false,
  initialTime?: number,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const trackController = useRef<TrackController | null>(null);
  const locale = useLanguage();
  const shouldPlay = useRef(autoplay);
  const requestedTime = useRef(initialTime);
  const [state, setState] = useState<MediaState>(initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [attempt, setAttempt] = useState(0);
  const identity = `${showId}:${season}:${episode}`;
  const [selected, select] = useState<(Selection & { identity: string }) | null>(null);
  const selection = selected?.identity === identity ? selected : null;
  const cachedManifest = useRef<{
    identity: string;
    attempt: number;
    value: PlaybackManifest;
  } | null>(null);
  const selectSource = useCallback(
    (index: number, mode: Transport = 'direct', token?: string) => {
      select({ identity, index, mode, token });
    },
    [identity],
  );
  const selectFile = useCallback(
    (file: number) => {
      select((previous) => (previous?.identity === identity ? { ...previous, file } : previous));
    },
    [identity],
  );
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) retry();
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [retry]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const controller = new AbortController();
    const transport = new AbortController();
    let disposed = false;
    let terminal = false;
    let directUrl = '';
    let restored = false;
    let hasPlayed = false;
    let lastSave = 0;
    let recoveryCount = 0;
    let mediaRecoveryCount = 0;
    let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
    let mediaTimer: ReturnType<typeof setTimeout> | undefined;
    let pauseTimer: ReturnType<typeof setTimeout> | undefined;
    const mode = selection?.mode ?? 'direct';
    shouldPlay.current = autoplay || Boolean(selection && mode !== 'direct');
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
      qualityActual: undefined,
      audioTracks: [],
      audioTrack: '0',
      audioNotice: undefined,
      captions: [],
      caption: 'off',
      captionNotice: undefined,
      sourceIndex: selection?.index ?? 0,
      transport: mode,
      stats: {},
      files: [],
      connectNotice: '',
      previewUrl: undefined,
    });
    video.volume = stateRef.current.volume;
    video.muted = stateRef.current.muted;
    // load() resets playbackRate to the element's default, including after a source change.
    video.defaultPlaybackRate = stateRef.current.speed;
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
    const clearMediaTimer = () => {
      clearTimeout(mediaTimer);
      mediaTimer = undefined;
    };
    const releaseTransport = () => {
      clearTimeout(pauseTimer);
      clearMediaTimer();
      transport.abort();
    };
    const destroyHls = () => {
      clearTimeout(recoveryTimer);
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
    const fail = (message: string) => {
      if (disposed || terminal) return;
      terminal = true;
      if (directUrl) rememberSource(directUrl, false);
      persist();
      releaseTransport();
      destroyHls();
      video.pause();
      video.removeAttribute('src');
      video.load();
      update({ status: 'error', error: message, duration: 0 });
    };
    const armMediaTimer = () => {
      if (mediaTimer !== undefined) return;
      mediaTimer = setTimeout(
        () =>
          fail(
            mode === 'direct'
              ? 'Источник не прислал данные вовремя. Проверьте соединение или выберите другой источник.'
              : 'Раздающие не успевают присылать данные. Повторите подключение или выберите другой источник.',
          ),
        28_000,
      );
    };
    const requestPlay = () => {
      if (disposed || terminal || !shouldPlay.current) return;
      void video.play().catch((error: unknown) => {
        if (disposed || terminal) return;
        if (
          error instanceof DOMException &&
          (error.name === 'NotAllowedError' || error.name === 'AbortError')
        ) {
          shouldPlay.current = false;
          update({ status: hasPlayed ? 'paused' : 'ready' });
          return;
        }
        fail('Не удалось начать воспроизведение.');
      });
    };
    const metadata = () => {
      if (terminal) return;
      const duration = finite(video.duration);
      update({
        duration,
        qualityActual: video.videoHeight ? `${video.videoHeight}p` : undefined,
        ...(!hasPlayed && !shouldPlay.current && video.readyState >= 1
          ? { status: 'ready' as const }
          : {}),
      });
      if (!restored && duration > 0) {
        restored = true;
        const start = requestedTime.current;
        requestedTime.current = undefined;
        const position =
          start !== undefined && start >= 0 && start < duration - 1
            ? start
            : getResumePosition(showId, season, episode, duration);
        if (position > 0 && position < duration - 1) video.currentTime = position;
        update({ currentTime: video.currentTime });
      }
    };
    let audioOptions: Choice[] = [];
    let captionOptions: Choice[] = [];
    let currentCaption = 'off';
    let manualAudio: string | undefined;
    let manualCaption: string | undefined;
    let lastCaption: Choice | undefined;
    let saveFallback: TrackPreferences = {};
    let preferenceOwner = deviceKey('frame:settings');
    let syncQueued = false;

    const readTrackPreferences = () => {
      const owner = deviceKey('frame:settings');
      if (owner !== preferenceOwner) {
        preferenceOwner = owner;
        saveFallback = {};
        manualAudio = undefined;
        manualCaption = undefined;
        lastCaption = undefined;
      }
      return loadPreferences();
    };

    const remember = (patch: TrackPreferences) => {
      const preferences = readTrackPreferences();
      const owner = preferenceOwner;
      delete saveFallback[patch.audio ? 'audio' : 'captions'];
      void savePreferences({
        ...preferences,
        trackPreferences: { ...preferences.trackPreferences, ...patch },
      }).catch(() => {
        if (owner === preferenceOwner && owner === deviceKey('frame:settings'))
          saveFallback = { ...saveFallback, ...patch };
      });
    };

    const applyAudio = (id: string, notice?: TrackNotice) => {
      const index = Number(id);
      const hls = hlsRef.current;
      if (hls) {
        if (hls.audioTrack !== index) hls.audioTrack = index;
      } else {
        Array.from(nativeAudioTracks(video) ?? []).forEach((track, i) => {
          const shouldEnable = i === index;
          if (track.enabled !== shouldEnable) track.enabled = shouldEnable;
        });
      }
      update({ audioTrack: id, audioNotice: notice });
    };

    // HLS.js owns its in-band TextTracks. A literal <track> remains selectable
    // even if the HLS master also advertises subtitle renditions.
    const textOptions = (hls: Hls | null) => {
      const managed = new Set(hls?.subtitleTracks.map((track) => track.trackNode?.track));
      const own = hls
        ? new Set(
            Array.from(
              video.querySelectorAll<HTMLTrackElement>('track[data-frame-track]'),
              (tag) => tag.track,
            ),
          )
        : null;
      return Array.from(video.textTracks).flatMap((track, index) =>
        (track.kind === 'captions' || track.kind === 'subtitles') &&
        (!own || (own.has(track) && !managed.has(track)))
          ? [
              {
                id: `text:${index}`,
                language: track.language || undefined,
                ...generatedChoice(track.label, 'Субтитры {number}', index + 1),
              },
            ]
          : [],
      );
    };

    const applyCaption = (id: string, notice?: TrackNotice) => {
      const hls = hlsRef.current;
      const hlsIndex = id.startsWith('hls:') ? Number(id.split(':')[1]) : -1;
      if (hls && hls.subtitleDisplay !== hlsIndex >= 0) hls.subtitleDisplay = hlsIndex >= 0;
      if (hls && hls.subtitleTrack !== hlsIndex) hls.subtitleTrack = hlsIndex;
      for (const choice of textOptions(hls)) {
        const track = video.textTracks[Number(choice.id.split(':')[1])];
        const mode = choice.id === id ? 'showing' : 'disabled';
        if (track && track.mode !== mode) track.mode = mode;
      }
      currentCaption = id;
      update({ caption: id, captionNotice: notice });
    };

    const synchronize = () => {
      if (disposed || terminal) return;
      const hls = hlsRef.current;
      const nativeAudio = Array.from(nativeAudioTracks(video) ?? []);
      const preferences = readTrackPreferences();
      const requested = { ...preferences.trackPreferences, ...saveFallback };
      const preferredLanguage = getLanguage();
      audioOptions = hls
        ? hls.audioTracks.map((track, index) => ({
            id: String(index),
            language: track.lang,
            default: track.default,
            ...generatedChoice(track.name, 'Дорожка {number}', index + 1),
          }))
        : nativeAudio.map((track, index) => ({
            id: String(index),
            language: track.language,
            ...generatedChoice(track.label, 'Дорожка {number}', index + 1),
          }));

      const nativeCurrent = nativeAudio.findIndex((track) => track.enabled);
      const activeAudio = String(hls ? hls.audioTrack : nativeCurrent);
      const manualAudioChoice = audioOptions.find((choice) => choice.id === manualAudio);
      const audio = selectTrack(audioOptions, requested.audio, preferredLanguage, activeAudio);
      const chosenAudio = manualAudioChoice ?? audio.chosen;
      update({ audioTracks: audioOptions });
      if (chosenAudio)
        applyAudio(chosenAudio.id, !manualAudioChoice && audio.fallback ? 'fallback' : undefined);
      else
        update({
          audioTrack: activeAudio,
          audioNotice: requested.audio ? 'unavailable' : undefined,
        });

      captionOptions = [
        ...(hls?.subtitleTracks.map((track, index) => ({
          id: `hls:${index}`,
          language: track.lang,
          default: track.default,
          forced: track.forced,
          ...generatedChoice(track.name, 'Субтитры {number}', index + 1),
        })) ?? []),
        ...textOptions(hls),
      ];
      update({ captions: captionOptions });
      const manualCaptionChoice = captionOptions.find((choice) => choice.id === manualCaption);
      if (
        requested.captions === 'off' ||
        (!manualCaptionChoice && !requested.captions && !preferences.subtitles)
      ) {
        applyCaption('off');
        return;
      }
      const caption = selectTrack(
        captionOptions,
        requested.captions,
        preferredLanguage,
        currentCaption,
      );
      const chosenCaption = manualCaptionChoice ?? caption.chosen;
      if (chosenCaption)
        applyCaption(
          chosenCaption.id,
          !manualCaptionChoice && caption.fallback ? 'fallback' : undefined,
        );
      else applyCaption('off', 'unavailable');
    };

    // hls.js finalizes its active group synchronously after the update event.
    const queueTrackSync = () => {
      if (syncQueued) return;
      syncQueued = true;
      queueMicrotask(() => {
        syncQueued = false;
        synchronize();
      });
    };

    const changeCaption = (id: string) => {
      const before = captionOptions.find((option) => option.id === currentCaption);
      if (id === 'off') {
        lastCaption = before ?? lastCaption;
        manualCaption = undefined;
        applyCaption(id);
        remember({ captions: 'off' });
        return;
      }
      const choice = captionOptions.find((option) => option.id === id);
      if (!choice) return;
      lastCaption = choice;
      const identity = trackIdentity(choice);
      manualCaption = identity ? undefined : id;
      applyCaption(id);
      if (identity) remember({ captions: identity });
    };

    trackController.current = {
      synchronize,
      audio(id) {
        const choice = audioOptions.find((option) => option.id === id);
        if (!choice) return;
        const identity = trackIdentity(choice);
        manualAudio = identity ? undefined : id;
        applyAudio(id);
        if (identity) remember({ audio: identity });
      },
      caption: changeCaption,
      toggleCaptions() {
        if (currentCaption !== 'off') {
          changeCaption('off');
          return;
        }
        const preferred = lastCaption ? trackIdentity(lastCaption) : undefined;
        const option = selectTrack(captionOptions, preferred, getLanguage()).chosen;
        if (option) changeCaption(option.id);
      },
    };
    const canPlay = () => {
      if (terminal) return;
      clearMediaTimer();
      metadata();
      synchronize();
      if (video.paused) update({ status: hasPlayed ? 'paused' : 'ready' });
      requestPlay();
    };
    const timeUpdate = () => {
      if (terminal) return;
      let buffered = 0;
      for (let index = 0; index < video.buffered.length; index += 1) {
        if (video.buffered.start(index) <= video.currentTime) buffered = video.buffered.end(index);
      }
      update({ currentTime: finite(video.currentTime), buffered });
      if (Date.now() - lastSave >= 5000) persist();
    };
    const playing = () => {
      if (terminal) return;
      clearMediaTimer();
      clearTimeout(pauseTimer);
      hasPlayed = true;
      if (directUrl) rememberSource(directUrl, true);
      shouldPlay.current = true;
      update({ started: true, status: 'playing', error: null });
    };
    const paused = () => {
      if (terminal) return;
      shouldPlay.current = false;
      if (hasPlayed) clearMediaTimer();
      persist();
      if (!video.ended) update({ status: hasPlayed ? 'paused' : 'ready' });
      if (mode !== 'direct' && hasPlayed && !video.ended) {
        clearTimeout(pauseTimer);
        pauseTimer = setTimeout(
          () =>
            fail('P2P-соединение закрыто после паузы. Повторите подключение, чтобы продолжить.'),
          120_000,
        );
      }
    };
    const waiting = () => {
      if (terminal || (!hasPlayed && !shouldPlay.current)) return;
      if (video.paused && !shouldPlay.current) return;
      update({ status: 'buffering' });
      armMediaTimer();
    };
    const ended = () => {
      if (terminal) return;
      shouldPlay.current = false;
      persist();
      update({ status: 'ended', currentTime: finite(video.duration) });
      if (mode !== 'direct') {
        terminal = true;
        if (directUrl) rememberSource(directUrl, false);
        releaseTransport();
      }
    };
    const failed = () => {
      if (controller.signal.aborted || video.error?.code === MediaError.MEDIA_ERR_ABORTED) return;
      fail(
        video.error?.code === MediaError.MEDIA_ERR_NETWORK
          ? 'Соединение с видео прервалось.'
          : video.error?.code === MediaError.MEDIA_ERR_DECODE ||
              video.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
            ? 'Браузер не смог прочитать формат видео. Выберите другой источник.'
            : 'Не удалось загрузить это видео.',
      );
    };
    const volumeChanged = () => update({ volume: video.volume, muted: video.muted });
    const rateChanged = () => update({ speed: video.playbackRate });
    const nativeTracks = nativeAudioTracks(video);
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') persist();
    };
    const pageHidden = () => {
      persist();
      if (mode !== 'direct') releaseTransport();
    };
    const listeners: [string, EventListener][] = [
      ['loadedmetadata', metadata],
      [
        'resize',
        () => update({ qualityActual: video.videoHeight ? `${video.videoHeight}p` : undefined }),
      ],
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
    for (const event of ['addtrack', 'removetrack']) {
      video.textTracks.addEventListener(event, queueTrackSync);
      nativeTracks?.addEventListener?.(event, queueTrackSync);
    }
    window.addEventListener('frame:settings-updated', queueTrackSync);
    window.addEventListener('storage', queueTrackSync);
    window.addEventListener('pagehide', pageHidden);
    document.addEventListener('visibilitychange', visibilityChanged);

    const load = async () => {
      try {
        const cached = cachedManifest.current;
        const manifest =
          cached?.identity === identity && cached.attempt === attempt
            ? cached.value
            : await getPlayback(showId, season, episode, controller.signal);
        if (disposed) return;
        cachedManifest.current = { identity, attempt, value: manifest };
        const sourceIndex = selection?.index ?? chooseDirect(manifest.sources, video);
        update({ manifest, sourceIndex });
        const source = manifest.sources[sourceIndex];
        if (!source) throw new Error('Источник видео недоступен.');
        if (source.type === 'application/x-bittorrent') {
          if (mode === 'direct') {
            update({ status: 'choose' });
            return;
          }
          update({ status: 'connecting' });
          const request = {
            source,
            season,
            episode,
            file: selection?.file,
            signal: transport.signal,
            canPlay: (type: string) =>
              ['video/mp4', 'video/webm'].includes(type) && Boolean(video.canPlayType(type)),
            onStats: (stats: TransferStats) => update({ stats }),
            onFiles: (files: TransportFile[], connectNotice: string) => {
              releaseTransport();
              update({
                status: files.length ? 'choose' : 'error',
                files,
                connectNotice,
                error: files.length ? null : connectNotice,
              });
            },
            onError: fail,
          };
          const stream =
            mode === 'browser'
              ? await connectWebTorrent(request)
              : await connectEngine(request, mode, selection?.token);
          if (stream && !transport.signal.aborted && !disposed && !terminal) {
            update({ status: 'loading' });
            armMediaTimer();
            if (mode === 'local') video.crossOrigin = 'anonymous';
            video.src = stream.url;
            video.load();
          }
          return;
        }
        armMediaTimer();
        directUrl = source.src;
        const isHls = source.type === 'application/vnd.apple.mpegurl';
        const nativeHls = isHls && Boolean(video.canPlayType(source.type));
        const preferNativeHls =
          nativeHls &&
          (typeof MediaSource === 'undefined' || navigator.vendor === 'Apple Computer, Inc.');
        if (!isHls || preferNativeHls) {
          if (!isHls) update({ previewUrl: source.src });
          video.src = source.src;
          video.load();
          return;
        }
        const { default: HlsConstructor } = await import('hls.js');
        if (disposed) return;
        if (!HlsConstructor.isSupported()) {
          if (nativeHls) {
            video.src = source.src;
            video.load();
            return;
          }
          const fallback = manifest.sources.find(
            (item) =>
              item.type !== 'application/x-bittorrent' && Boolean(video.canPlayType(item.type)),
          );
          if (!fallback) throw new Error('Браузер не поддерживает этот формат видео.');
          update({ sourceIndex: manifest.sources.indexOf(fallback), previewUrl: fallback.src });
          directUrl = fallback.src;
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
              ...generatedChoice(
                level.height ? `${level.height}p` : undefined,
                '{value} кбит/с',
                Math.round(level.bitrate / 1000),
              ),
            })),
          });
          queueTrackSync();
          requestPlay();
        });
        hls.on(HlsConstructor.Events.AUDIO_TRACKS_UPDATED, queueTrackSync);
        hls.on(HlsConstructor.Events.SUBTITLE_TRACKS_UPDATED, queueTrackSync);
        hls.on(HlsConstructor.Events.ERROR, (_event, data) => {
          if (!data.fatal || disposed) return;
          if (data.type === HlsConstructor.ErrorTypes.NETWORK_ERROR && recoveryCount < 2) {
            recoveryCount += 1;
            update({ status: 'buffering' });
            armMediaTimer();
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
            fail('Поток видео прервался. Попробуйте подключиться снова.');
          }
        });
        hls.attachMedia(video);
        hls.loadSource(source.src);
      } catch (error: unknown) {
        if (disposed || controller.signal.aborted || transport.signal.aborted) return;
        fail(error instanceof Error ? error.message : 'Видео сейчас недоступно.');
      }
    };
    void load();
    return () => {
      persist();
      disposed = true;
      controller.abort();
      releaseTransport();
      listeners.forEach(([name, listener]) => video.removeEventListener(name, listener));
      trackController.current = null;
      for (const event of ['addtrack', 'removetrack']) {
        video.textTracks.removeEventListener(event, queueTrackSync);
        nativeTracks?.removeEventListener?.(event, queueTrackSync);
      }
      window.removeEventListener('frame:settings-updated', queueTrackSync);
      window.removeEventListener('storage', queueTrackSync);
      window.removeEventListener('pagehide', pageHidden);
      document.removeEventListener('visibilitychange', visibilityChanged);
      video.pause();
      destroyHls();
      video.removeAttribute('crossorigin');
      video.removeAttribute('src');
      video.load();
    };
  }, [showId, season, episode, identity, attempt, autoplay, selection]);

  useEffect(() => {
    trackController.current?.synchronize();
  }, [locale]);

  const play = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (stateRef.current.status === 'ended' && stateRef.current.transport !== 'direct') {
      retry();
      return;
    }
    if (
      !['loading', 'ready', 'playing', 'paused', 'buffering', 'ended'].includes(
        stateRef.current.status,
      )
    )
      return;
    shouldPlay.current = true;
    if (video.ended) video.currentTime = 0;
    if (!video.currentSrc && video.readyState === 0) return;
    void video.play().catch(() => {
      shouldPlay.current = false;
      setState((previous) => ({ ...previous, status: previous.started ? 'paused' : 'ready' }));
    });
  }, [retry]);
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
    try {
      localStorage.setItem(deviceKey('frame:playbackVolume'), String(video.volume));
    } catch {
      // The volume still applies to the current session.
    }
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
    if (!playbackSpeeds.includes(speed) || !videoRef.current) return;
    videoRef.current.defaultPlaybackRate = speed;
    videoRef.current.playbackRate = speed;
    try {
      localStorage.setItem(deviceKey('frame:playbackSpeed'), String(speed));
    } catch {
      // Playback settings can still be changed with storage disabled.
    }
  }, []);
  const setQuality = useCallback((quality: string) => {
    if (hlsRef.current) hlsRef.current.currentLevel = Number(quality);
    setState((previous) => ({ ...previous, quality }));
  }, []);
  const setAudioTrack = useCallback((id: string) => trackController.current?.audio(id), []);
  const setCaption = useCallback((id: string) => trackController.current?.caption(id), []);
  const toggleCaptions = useCallback(() => trackController.current?.toggleCaptions(), []);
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
    toggleCaptions,
    retry,
    selectSource,
    selectFile,
  };
}
