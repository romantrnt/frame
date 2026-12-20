import { Patron } from '../Projectionist';
import { createPortal } from 'react-dom';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Check,
  ChevronRight,
  LoaderCircle,
  Maximize,
  Minimize,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatPlaybackTime, useMediaPlayback } from './useMediaPlayback';
import { SeekPreview, type SeekTarget } from './SeekPreview';
import { SourcePanel, sourceLabel } from './SourcePanel';
import { TimelineArt } from './TimelineArt';
import { TheaterLight } from './TheaterLight';
import './player.css';

type VideoPlayerProps = {
  showId: string;
  season: number;
  episode: number;
  title: string;
  poster: string;
  autoplay?: boolean;
  autoNext: boolean;
  nextTitle?: string;
  onNext?: () => void;
  theater: boolean;
  theaterAvailable?: boolean;
  onTheaterChange: () => void;
};

function bufferedSegments(buffered: TimeRanges | undefined, duration: number) {
  if (!buffered || !duration) return [];
  return Array.from({ length: buffered.length }, (_, index) => ({
    start: (buffered.start(index) / duration) * 100,
    end: Math.min(100, (buffered.end(index) / duration) * 100),
  }));
}

const compactSettings = '(max-width: 600px)';
const physicalKeys: Record<string, string> = { KeyF: 'f', KeyK: 'k', KeyM: 'm', KeyT: 't' };
function useCompactSettings() {
  const [compact, setCompact] = useState(
    () => window.matchMedia?.(compactSettings).matches ?? false,
  );
  useEffect(() => {
    const query = window.matchMedia?.(compactSettings);
    if (!query) return;
    const update = () => setCompact(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return compact;
}

const transportLabels = {
  direct: 'Прямой поток',
  browser: 'P2P в браузере',
  local: 'Движок на устройстве',
  server: 'Движок на сервере',
};

function subtitleAppearance() {
  try {
    const saved = localStorage.getItem('frame:subtitleAppearance');
    if (saved === 'large' || saved === 'opaque') return saved;
  } catch {
    // Playback is available when storage is disabled.
  }
  return 'default';
}

const oldTvKey = 'frame:oldTvEffect';

function loadOldTvEffect() {
  try {
    return localStorage.getItem(oldTvKey) === '1';
  } catch {
    return false;
  }
}

function bitRate(bytesPerSecond: number) {
  const speed = Math.round((bytesPerSecond * 8) / 1000);
  return speed >= 1000 ? `${(speed / 1000).toFixed(1)} Мбит/с` : `${speed} кбит/с`;
}

export function VideoPlayer({
  showId,
  season,
  episode,
  title,
  poster,
  autoplay = false,
  autoNext,
  nextTitle,
  onNext,
  theater,
  theaterAvailable = true,
  onTheaterChange,
}: VideoPlayerProps) {
  const media = useMediaPlayback(showId, season, episode, autoplay);
  const { state, videoRef } = media;
  const containerRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTouchTime = useRef(-Infinity);
  const lastTap = useRef<{ time: number; side: number } | undefined>(undefined);
  const nextRef = useRef(onNext);
  nextRef.current = onNext;
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [inPicture, setInPicture] = useState(false);
  const settingsInPortal = useCompactSettings() && !fullscreen;
  const [message, setMessage] = useState('');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [seekTarget, setSeekTarget] = useState<SeekTarget | null>(null);
  const [captionAppearance, setCaptionAppearance] = useState<string>(subtitleAppearance);
  const [oldTvEffect, setOldTvEffect] = useState(loadOldTvEffect);
  const video = videoRef.current;
  const videoRatio = video?.videoHeight ? video.videoWidth / video.videoHeight : 0;
  const playing = state.status === 'playing' || state.status === 'buffering';
  const controlsPinned = !playing || settingsOpen || countdown !== null || seekTarget !== null;
  const progress =
    state.duration > 0 ? Math.min(100, (state.currentTime / state.duration) * 100) : 0;
  const buffers = bufferedSegments(videoRef.current?.buffered, state.duration);
  const previewPosition = (event: ReactPointerEvent<HTMLInputElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!state.duration || !rect.width) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setSeekTarget({ time: ratio * state.duration, percent: ratio * 100 });
  };
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled;
  const canPicture =
    typeof document !== 'undefined' &&
    document.pictureInPictureEnabled &&
    typeof videoRef.current?.requestPictureInPicture === 'function';

  const announce = useCallback((text: string) => {
    clearTimeout(messageTimer.current);
    setMessage(text);
    messageTimer.current = setTimeout(() => setMessage(''), 4000);
  }, []);
  const revealControls = useCallback(() => {
    setControlsVisible(true);
    clearTimeout(hideTimer.current);
    if (controlsPinned) return;
    hideTimer.current = setTimeout(() => {
      if (!containerRef.current?.querySelector(':focus-visible')) setControlsVisible(false);
    }, 3000);
  }, [controlsPinned]);

  useEffect(() => {
    revealControls();
    return () => clearTimeout(hideTimer.current);
  }, [revealControls]);
  useEffect(() => () => clearTimeout(messageTimer.current), []);
  useEffect(() => setSeekTarget(null), [state.previewUrl]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await containerRef.current?.requestFullscreen();
    } catch {
      announce('Полный экран недоступен в этом окне.');
    }
  }, [announce]);
  const togglePicture = useCallback(async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (videoRef.current?.readyState) await videoRef.current.requestPictureInPicture();
    } catch {
      announce('Не удалось открыть отдельное окно видео.');
    }
  }, [announce, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === containerRef.current);
    const syncPicture = () => setInPicture(document.pictureInPictureElement === video);
    document.addEventListener('fullscreenchange', syncFullscreen);
    video?.addEventListener('enterpictureinpicture', syncPicture);
    video?.addEventListener('leavepictureinpicture', syncPicture);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      video?.removeEventListener('enterpictureinpicture', syncPicture);
      video?.removeEventListener('leavepictureinpicture', syncPicture);
    };
  }, [videoRef]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.repeat
      )
        return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      // A dialog can close itself before this bubbling handler receives the event.
      if (
        document.querySelector('dialog[open], [aria-modal="true"]') ||
        event
          .composedPath()
          .some((node) => node instanceof HTMLElement && node.matches('dialog, [role="dialog"]'))
      )
        return;
      const key = physicalKeys[event.code] ?? event.key.toLowerCase();
      if (key === 'escape') {
        // Native fullscreen and the settings panel get the first Escape.
        if (fullscreen || document.fullscreenElement) return;
        if (settingsOpen) {
          event.preventDefault();
          setSettingsOpen(false);
          settingsButtonRef.current?.focus();
        } else if (theater) {
          event.preventDefault();
          onTheaterChange();
        }
        return;
      }
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (target?.closest('button, a') && !/^[fkmt]$/.test(key)) return;
      if (
        ![' ', 'k', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'f', 'm', 't'].includes(key)
      )
        return;
      if (
        (key === 't' && (!theaterAvailable || document.fullscreenElement)) ||
        (key === 'f' && !canFullscreen)
      )
        return;
      event.preventDefault();
      revealControls();
      if (key === ' ' || key === 'k') media.togglePlay();
      if (key === 'arrowleft') media.skip(-10);
      if (key === 'arrowright') media.skip(10);
      if (key === 'arrowup') media.setVolume((videoRef.current?.volume ?? 0) + 0.05);
      if (key === 'arrowdown') media.setVolume((videoRef.current?.volume ?? 0) - 0.05);
      if (key === 'm') media.toggleMute();
      if (key === 'f' && canFullscreen) void toggleFullscreen();
      if (key === 't') onTheaterChange();
    };
    document.addEventListener('keydown', keyboard);
    return () => document.removeEventListener('keydown', keyboard);
  }, [
    media.togglePlay,
    media.skip,
    media.setVolume,
    media.toggleMute,
    revealControls,
    canFullscreen,
    toggleFullscreen,
    videoRef,
    theater,
    theaterAvailable,
    onTheaterChange,
    settingsOpen,
    fullscreen,
  ]);

  useEffect(() => {
    if (!settingsOpen) return;
    settingsRef.current?.querySelector<HTMLSelectElement>('select')?.focus();
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !settingsRef.current?.contains(event.target) &&
        !settingsButtonRef.current?.contains(event.target)
      )
        setSettingsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setSettingsOpen(false);
      settingsButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    settingsRef.current?.addEventListener('keydown', escape);
    const panel = settingsRef.current;
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      panel?.removeEventListener('keydown', escape);
    };
  }, [settingsOpen, settingsInPortal]);

  useEffect(() => {
    if (state.status !== 'ended' || !autoNext || !nextTitle) {
      setCountdown(null);
      return;
    }
    setCountdown(8);
    const timer = setInterval(
      () => setCountdown((value) => (value === null ? null : Math.max(0, value - 1))),
      1000,
    );
    return () => clearInterval(timer);
  }, [state.status, autoNext, nextTitle]);
  useEffect(() => {
    if (countdown !== 0) return;
    setCountdown(null);
    nextRef.current?.();
  }, [countdown]);

  const hidden = !controlsVisible && !controlsPinned;
  useEffect(() => {
    const video = videoRef.current;
    const controls = containerRef.current?.querySelector('.fp-bottom');
    if (!oldTvEffect || !state.started || state.caption === 'off' || !video || !controls) return;
    const tracks = Array.from(video.textTracks);
    const lifted = new Map<VTTCue, boolean>();
    const setLayout = () => {
      if (!video.clientHeight || typeof VTTCue === 'undefined') return;
      const active = new Set<VTTCue>();
      const room = video.getBoundingClientRect().bottom - controls.getBoundingClientRect().top;
      const line = Math.max(20, Math.min(85, 100 - (100 * (room + 12)) / video.clientHeight));
      for (const track of tracks) {
        if (track.mode !== 'showing' || (track.kind !== 'captions' && track.kind !== 'subtitles'))
          continue;
        for (const cue of Array.from(track.activeCues ?? [])) {
          if (!(cue instanceof VTTCue) || (cue.line !== 'auto' && !lifted.has(cue))) continue;
          active.add(cue);
          if (!lifted.has(cue)) lifted.set(cue, cue.snapToLines);
          if (cue.snapToLines) cue.snapToLines = false;
          if (cue.line !== line) cue.line = line;
        }
      }
      for (const [cue, snaps] of lifted) {
        if (!active.has(cue)) {
          cue.line = 'auto';
          cue.snapToLines = snaps;
          lifted.delete(cue);
        }
      }
    };
    tracks.forEach((track) => track.addEventListener?.('cuechange', setLayout));
    const size = new ResizeObserver(setLayout);
    size.observe(video);
    setLayout();
    return () => {
      tracks.forEach((track) => track.removeEventListener?.('cuechange', setLayout));
      size.disconnect();
      for (const [cue, snaps] of lifted) {
        cue.line = 'auto';
        cue.snapToLines = snaps;
      }
    };
  }, [oldTvEffect, state.caption, state.started, videoRef]);
  const busy = ['loading', 'buffering', 'connecting'].includes(state.status);
  const needsSource = state.status === 'choose';
  const directIndex =
    state.manifest?.sources.findIndex((source) => source.type !== 'application/x-bittorrent') ?? -1;
  const statusLabel =
    state.status === 'loading'
      ? 'Загрузка видео'
      : state.status === 'buffering'
        ? 'Ожидаем данные для продолжения'
        : 'Ищем раздающих и загружаем метаданные';
  const closeSettings = () => {
    setSettingsOpen(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  const renderSettings = (panel: React.ReactNode) =>
    settingsInPortal ? createPortal(panel, document.body) : panel;
  return (
    <>
      {theater && <TheaterLight videoRef={videoRef} playing={state.status === 'playing'} />}
      <div
        ref={containerRef}
        className={`fp-player fp-world-${showId}${hidden ? ' fp-controls-hidden' : ''}${state.started ? ' fp-started' : ''}${state.status === 'error' ? ' fp-player-message' : ''}`}
        style={
          {
            '--frame-cue-size': captionAppearance === 'large' ? '135%' : '100%',
            '--frame-cue-bg': captionAppearance === 'opaque' ? '#000' : '#000d',
          } as CSSProperties
        }
        tabIndex={0}
        role="region"
        aria-label={`Видеоплеер: ${title}`}
        onPointerMove={revealControls}
        onPointerDown={revealControls}
        onFocus={revealControls}
        onBlur={revealControls}
      >
        <video
          ref={videoRef}
          poster={poster}
          preload="metadata"
          playsInline
          aria-label={state.manifest?.isDemo ? state.manifest.title : title}
          onClick={(event) => {
            if (
              !(event.nativeEvent instanceof PointerEvent) ||
              event.nativeEvent.pointerType !== 'touch'
            ) {
              media.togglePlay();
            }
          }}
          onPointerUp={(event) => {
            if (event.pointerType !== 'touch') return;
            const rect = event.currentTarget.getBoundingClientRect();
            const position = (event.clientX - rect.left) / rect.width;
            const side = position < 0.35 ? -1 : position > 0.65 ? 1 : 0;
            const now = performance.now();
            lastTouchTime.current = now;
            const previous = lastTap.current;
            lastTap.current = { time: now, side };
            if (previous?.side === side && now - previous.time < 320) {
              lastTap.current = undefined;
              if (!side || !state.duration) media.togglePlay();
              else {
                media.skip(side * 10);
                announce(side > 0 ? 'Вперёд на 10 секунд' : 'Назад на 10 секунд');
              }
            }
          }}
          onDoubleClick={() => {
            if (performance.now() - lastTouchTime.current < 500) return;
            if (canFullscreen) void toggleFullscreen();
          }}
        >
          {state.manifest?.tracks.map((track) => (
            <track key={`${track.srcLang}:${track.src}`} {...track} />
          ))}
        </video>
        {oldTvEffect && state.started && state.status !== 'error' && videoRatio > 0 && (
          <div
            aria-hidden="true"
            className="fp-tv-overlay"
            data-captions={state.caption !== 'off'}
            style={{ '--media-aspect': videoRatio } as CSSProperties}
          >
            <div className="fp-tv-texture" />
          </div>
        )}
        {!state.started && <img className="fp-cover" src={poster} alt="" />}
        <div className="fp-shade" />
        <div className="fp-top fp-chrome" inert={state.status === 'error'}>
          <span className="fp-playing-title">
            {state.manifest?.isDemo ? state.manifest.title : title}
          </span>
          <div className="fp-top-actions">
            {theaterAvailable && !theater && (
              <button
                className="fp-icon fp-theater-toggle"
                aria-label="Режим кинотеатра"
                title="Кинозал (T)"
                onClick={onTheaterChange}
              >
                <Monitor size={20} />
              </button>
            )}
            {canPicture && (
              <button
                className="fp-icon"
                aria-label={inPicture ? 'Вернуть видео' : 'Картинка в картинке'}
                aria-pressed={inPicture}
                disabled={!state.duration}
                onClick={() => void togglePicture()}
              >
                <PictureInPicture2 size={20} />
              </button>
            )}
          </div>
        </div>

        {busy && (
          <div className="fp-loading" role="status" aria-label={statusLabel}>
            <LoaderCircle size={36} />
            <span className="fp-loading-label">{statusLabel}</span>
            {state.status === 'connecting' && (
              <button
                className="fp-cancel-connection"
                onClick={() => media.selectSource(state.sourceIndex)}
              >
                Отменить подключение
              </button>
            )}
          </div>
        )}
        {!busy && !needsSource && state.status !== 'error' && !state.started && (
          <button className="fp-big-play" onClick={media.play} aria-label="Воспроизвести видео">
            <Play size={34} fill="currentColor" />
          </button>
        )}
        {state.status === 'error' && (
          <div className="fp-error" role="alert">
            <Patron pose="booth" />
            <h2>Видео недоступно</h2>
            <p>{state.error}</p>
            <button className="fp-retry" onClick={media.retry}>
              <RotateCcw size={17} />
              Повторить
            </button>
            {fullscreen && (
              <button className="fp-retry fp-retry-alt" onClick={() => void toggleFullscreen()}>
                Выйти из полного экрана
              </button>
            )}
            {(state.manifest?.sources.length ?? 0) > 1 && (
              <select
                aria-label="Другой источник"
                className="fp-alternative"
                value=""
                onChange={(event) => media.selectSource(Number(event.currentTarget.value))}
              >
                <option value="" disabled>
                  Другой источник
                </option>
                {state.manifest?.sources.map(
                  (source, index) =>
                    index !== state.sourceIndex && (
                      <option value={index} key={index}>
                        {sourceLabel(source, index)}
                      </option>
                    ),
                )}
              </select>
            )}
            {state.transport !== 'direct' && (
              <button
                className="fp-retry fp-retry-alt"
                onClick={() => media.selectSource(state.sourceIndex)}
              >
                Способ воспроизведения
              </button>
            )}
          </div>
        )}
        {needsSource && (
          <div role="status" className="fp-source-hint">
            Выберите способ просмотра под плеером
          </div>
        )}
        {message && (
          <div className="fp-message" role="status">
            {message}
          </div>
        )}
        {countdown !== null && nextTitle && (
          <div className="fp-next" aria-label="Следующая серия">
            <button
              className="fp-next-cancel"
              aria-label="Отменить переход к следующей серии"
              onClick={() => setCountdown(null)}
            >
              <X size={18} />
            </button>
            <span>Следующая серия через {countdown} с</span>
            <strong>{nextTitle}</strong>
            <button
              onClick={() => {
                setCountdown(null);
                onNext?.();
              }}
            >
              Смотреть сейчас
              <ChevronRight size={17} />
            </button>
          </div>
        )}

        <div className="fp-bottom fp-chrome" inert={state.status === 'error'}>
          <div
            className="fp-seek"
            data-probing={seekTarget !== null}
            style={
              {
                '--progress': `${progress}%`,
                '--intent': `${seekTarget?.percent ?? progress}%`,
              } as CSSProperties
            }
          >
            {seekTarget && state.duration > 0 && (
              <SeekPreview target={seekTarget} src={state.previewUrl} />
            )}
            <TimelineArt
              world={showId}
              progress={progress}
              buffers={buffers}
              hasDuration={state.duration > 0}
            />
            <input
              type="range"
              min={0}
              max={state.duration || 1}
              step={0.1}
              value={Math.min(state.currentTime, state.duration || 1)}
              disabled={!state.duration}
              onChange={(event) => media.seek(Number(event.target.value))}
              onPointerDown={(event) => {
                if (event.pointerType === 'touch') previewPosition(event);
              }}
              onPointerMove={(event) => {
                if (event.pointerType !== 'touch' || event.buttons) previewPosition(event);
              }}
              onPointerUp={(event) => {
                if (event.pointerType === 'touch') setSeekTarget(null);
              }}
              onPointerCancel={() => setSeekTarget(null)}
              onPointerLeave={() => setSeekTarget(null)}
              aria-label="Позиция воспроизведения"
              aria-valuetext={`${formatPlaybackTime(state.currentTime)} из ${formatPlaybackTime(state.duration)}`}
            />
          </div>
          <div className="fp-controls-row">
            <button
              className="fp-icon fp-play-control"
              onClick={media.togglePlay}
              disabled={state.status === 'error' || needsSource || state.status === 'connecting'}
              aria-label={
                playing ? 'Пауза' : state.status === 'ended' ? 'Смотреть снова' : 'Воспроизвести'
              }
            >
              {playing ? (
                <Pause size={24} fill="currentColor" />
              ) : (
                <Play size={24} fill="currentColor" />
              )}
            </button>
            <button
              className="fp-icon fp-skip"
              onClick={() => media.skip(-10)}
              disabled={!state.duration}
              aria-label="Назад на 10 секунд"
            >
              <RotateCcw size={25} />
              <span>10</span>
            </button>
            <button
              className="fp-icon fp-skip"
              onClick={() => media.skip(10)}
              disabled={!state.duration}
              aria-label="Вперёд на 10 секунд"
            >
              <RotateCw size={25} />
              <span>10</span>
            </button>
            <span className="fp-time">
              {formatPlaybackTime(state.currentTime)}
              <span> / {formatPlaybackTime(state.duration)}</span>
            </span>
            <div className="fp-control-spacer" />
            <div className="fp-volume">
              <button
                className="fp-icon"
                onClick={media.toggleMute}
                aria-label={state.muted || state.volume === 0 ? 'Включить звук' : 'Выключить звук'}
              >
                {state.muted || state.volume === 0 ? <VolumeX size={22} /> : <Volume2 size={22} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={state.muted ? 0 : state.volume}
                onChange={(event) => media.setVolume(Number(event.target.value))}
                aria-label="Громкость"
                aria-valuetext={`${Math.round((state.muted ? 0 : state.volume) * 100)}%`}
              />
            </div>
            {state.captions.length > 0 && (
              <button
                className="fp-icon fp-caption-toggle"
                aria-label={state.caption === 'off' ? 'Включить субтитры' : 'Выключить субтитры'}
                aria-pressed={state.caption !== 'off'}
                onClick={() =>
                  media.setCaption(state.caption === 'off' ? state.captions[0].id : 'off')
                }
              >
                <Subtitles size={21} />
              </button>
            )}
            <div className="fp-settings-host">
              <button
                ref={settingsButtonRef}
                className="fp-icon"
                aria-label="Настройки плеера"
                aria-expanded={settingsOpen}
                aria-controls={settingsOpen ? 'playback-settings' : undefined}
                onClick={() => setSettingsOpen((value) => !value)}
              >
                <Settings2 size={21} />
              </button>
              {settingsOpen &&
                renderSettings(
                  <div
                    ref={settingsRef}
                    className={settingsInPortal ? 'fp-settings fp-settings-compact' : 'fp-settings'}
                    id="playback-settings"
                    role="dialog"
                    aria-label="Настройки воспроизведения"
                  >
                    <div className="fp-settings-heading">
                      <strong>Воспроизведение</strong>
                      <button
                        className="fp-icon"
                        aria-label="Закрыть настройки"
                        onClick={() => {
                          setSettingsOpen(false);
                          settingsButtonRef.current?.focus();
                        }}
                      >
                        <X size={18} />
                      </button>
                    </div>
                    {(state.manifest?.sources.length ?? 0) > 1 && (
                      <label>
                        Источник
                        <select
                          value={state.sourceIndex}
                          onChange={(event) => {
                            media.selectSource(Number(event.target.value));
                            closeSettings();
                          }}
                        >
                          {state.manifest?.sources.map((source, index) => (
                            <option key={index} value={index}>
                              {sourceLabel(source, index)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Скорость
                      <select
                        value={state.speed}
                        onChange={(event) => media.setSpeed(Number(event.target.value))}
                      >
                        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => (
                          <option key={speed} value={speed}>
                            {speed === 1 ? 'Обычная' : `${speed}×`}
                          </option>
                        ))}
                      </select>
                    </label>
                    {state.qualities.length > 1 && (
                      <label>
                        Качество
                        <select
                          value={state.quality}
                          onChange={(event) => media.setQuality(event.target.value)}
                        >
                          <option value="-1">Автоматически</option>
                          {state.qualities.map((choice) => (
                            <option key={choice.id} value={choice.id}>
                              {choice.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {state.audioTracks.length > 1 && (
                      <label>
                        Аудиодорожка
                        <select
                          value={state.audioTrack}
                          onChange={(event) => media.setAudioTrack(event.target.value)}
                        >
                          {state.audioTracks.map((choice) => (
                            <option key={choice.id} value={choice.id}>
                              {choice.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {state.captions.length > 0 && (
                      <label>
                        Субтитры
                        <select
                          value={state.caption}
                          onChange={(event) => media.setCaption(event.target.value)}
                        >
                          <option value="off">Выключены</option>
                          {state.captions.map((choice) => (
                            <option key={choice.id} value={choice.id}>
                              {choice.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {state.captions.length > 0 && (
                      <label>
                        Вид субтитров
                        <select
                          value={captionAppearance}
                          onChange={(event) => {
                            setCaptionAppearance(event.target.value);
                            try {
                              localStorage.setItem('frame:subtitleAppearance', event.target.value);
                            } catch {
                              /* Optional storage. */
                            }
                          }}
                        >
                          <option value="default">Обычные</option>
                          <option value="large">Крупные</option>
                          <option value="opaque">Чёрный фон</option>
                        </select>
                      </label>
                    )}
                    <label className="fp-settings-switch">
                      Эффект старого ТВ
                      <input
                        type="checkbox"
                        role="switch"
                        checked={oldTvEffect}
                        onChange={(event) => {
                          const enabled = event.currentTarget.checked;
                          setOldTvEffect(enabled);
                          try {
                            localStorage.setItem(oldTvKey, enabled ? '1' : '0');
                          } catch {
                            // The switch still works for this visit without storage.
                          }
                        }}
                      />
                    </label>
                    <button
                      className="fp-settings-done"
                      onClick={() => {
                        setSettingsOpen(false);
                        settingsButtonRef.current?.focus();
                      }}
                    >
                      Готово
                      <Check size={16} />
                    </button>
                  </div>,
                )}
            </div>
            {nextTitle && (
              <button
                className="fp-icon fp-next-control"
                aria-label="Следующая серия"
                onClick={onNext}
              >
                <SkipForward size={21} />
              </button>
            )}
            {canFullscreen && (
              <button
                className="fp-icon"
                onClick={() => void toggleFullscreen()}
                aria-label={fullscreen ? 'Выйти из полного экрана' : 'На весь экран'}
              >
                {fullscreen ? <Minimize size={22} /> : <Maximize size={22} />}
              </button>
            )}
          </div>
        </div>
      </div>
      {needsSource &&
        (state.files.length ? (
          <div className="fp-source-panel">
            <h2>Файлы раздачи</h2>
            <p>{state.connectNotice}</p>
            <div className="fp-source-actions">
              {state.files.map((file) => (
                <button key={file.index} onClick={() => media.selectFile(file.index)}>
                  {file.name}
                </button>
              ))}
              <button onClick={() => media.selectSource(state.sourceIndex)}>
                Способ воспроизведения
              </button>
            </div>
          </div>
        ) : (
          <SourcePanel
            chooseMode={(mode, token) => media.selectSource(state.sourceIndex, mode, token)}
            chooseDirect={directIndex < 0 ? undefined : () => media.selectSource(directIndex)}
          />
        ))}
      {state.manifest && !needsSource && (
        <details className="fp-diagnostics">
          <summary>Диагностика воспроизведения</summary>
          <dl>
            <dt>Подключение</dt>
            <dd>{transportLabels[state.transport]}</dd>
            <dt>Запас видео</dt>
            <dd>{Math.max(0, state.buffered - state.currentTime).toFixed(1)} с</dd>
            {state.manifest.sources[state.sourceIndex]?.bitrate && (
              <>
                <dt>Битрейт по каталогу</dt>
                <dd>
                  {(state.manifest.sources[state.sourceIndex].bitrate! / 1e6).toFixed(2)} Мбит/с
                </dd>
              </>
            )}
            {state.stats.file && (
              <>
                <dt>Файл</dt>
                <dd>{state.stats.file}</dd>
              </>
            )}
            {state.stats.peers !== undefined && (
              <>
                <dt>Раздающие</dt>
                <dd>{state.stats.peers}</dd>
              </>
            )}
            {state.stats.downloadRate !== undefined && (
              <>
                <dt>Получение</dt>
                <dd>{bitRate(state.stats.downloadRate)}</dd>
              </>
            )}
            {state.stats.uploadRate !== undefined && (
              <>
                <dt>Отдача</dt>
                <dd>{bitRate(state.stats.uploadRate)}</dd>
              </>
            )}
            {state.stats.downloadedBytes !== undefined && (
              <>
                <dt>Получено</dt>
                <dd>{(state.stats.downloadedBytes / 1024 ** 2).toFixed(2)} МБ</dd>
              </>
            )}
            {state.error && (
              <>
                <dt>Ошибка</dt>
                <dd>{state.error}</dd>
              </>
            )}
          </dl>
        </details>
      )}
    </>
  );
}
