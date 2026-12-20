import { t, useLanguage } from '../../i18n';
import { Patron } from '../Projectionist';
import { createPortal } from 'react-dom';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ChevronRight,
  LoaderCircle,
  Maximize,
  Minimize,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Settings2,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatPlaybackTime, playbackChoiceLabel, useMediaPlayback } from './useMediaPlayback';
import { SeekBar } from './SeekBar';
import { SourcePanel, sourceLabel } from './SourcePanel';
import { TheaterLight } from './TheaterLight';
import './player.css';

type VideoPlayerProps = {
  showId: string;
  season: number;
  episode: number;
  title: string;
  poster: string;
  autoplay?: boolean;
  initialTime?: number;
  autoNext: boolean;
  nextTitle?: string;
  onNext?: () => void;
  theater: boolean;
  theaterAvailable?: boolean;
  onTheaterChange: () => void;
};

const compactSettings = '(max-width: 600px), (max-height: 480px)';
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

function controlAt(target: EventTarget | null) {
  if (!(target instanceof HTMLElement) && !(target instanceof SVGElement)) return null;
  return target.closest<HTMLButtonElement>('.fp-chrome button.fp-icon:not(:disabled)');
}

function ControlHint({ anchor, frame }: { anchor: HTMLButtonElement; frame: HTMLDivElement }) {
  const bubble = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tooltip = bubble.current;
    if (!tooltip) return;
    const place = () => {
      const parent = frame.getBoundingClientRect();
      const target = anchor.getBoundingClientRect();
      const padding = 8;
      const half = tooltip.offsetWidth / 2;
      const center = target.left - parent.left + target.width / 2;
      const left = Math.min(Math.max(padding, center - half), parent.width - 2 * half - padding);
      const above = target.top - parent.top - tooltip.offsetHeight - padding;
      const below = target.bottom - parent.top + padding;
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${above >= padding ? above : below}px`;
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(frame);
    resize.observe(tooltip);
    return () => resize.disconnect();
  }, [anchor, frame]);
  return (
    <div ref={bubble} className="fp-control-hint" aria-hidden="true">
      <span>{anchor.getAttribute('aria-label')}</span>
      {anchor.classList.contains('fp-theater-toggle') && <kbd>T</kbd>}
    </div>
  );
}

function loadOldTvEffect() {
  try {
    return localStorage.getItem(oldTvKey) === '1';
  } catch {
    return false;
  }
}

function bitRate(bytesPerSecond: number) {
  const speed = Math.round((bytesPerSecond * 8) / 1000);
  return speed >= 1000
    ? t('{value} Мбит/с', { value: (speed / 1000).toFixed(1) })
    : t('{value} кбит/с', { value: speed });
}

export function VideoPlayer({
  showId,
  season,
  episode,
  title,
  poster,
  autoplay = false,
  initialTime,
  autoNext,
  nextTitle,
  onNext,
  theater,
  theaterAvailable = true,
  onTheaterChange,
}: VideoPlayerProps) {
  useLanguage();
  const media = useMediaPlayback(showId, season, episode, autoplay, initialTime);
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
  const [scrubbedTime, setScrubbedTime] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [hoveredButton, setHoveredButton] = useState<HTMLButtonElement | null>(null);
  const [focusedButton, setFocusedButton] = useState<HTMLButtonElement | null>(null);
  const hint = hoveredButton ?? focusedButton;
  const onScrub = useCallback((time: number | null, active: boolean) => {
    setScrubbedTime(time);
    setPreviewing(active);
  }, []);
  const [captionAppearance, setCaptionAppearance] = useState<string>(subtitleAppearance);
  const [oldTvEffect, setOldTvEffect] = useState(loadOldTvEffect);
  const video = videoRef.current;
  const videoRatio = video?.videoHeight ? video.videoWidth / video.videoHeight : 0;
  const playing = state.status === 'playing' || state.status === 'buffering';
  const controlsPinned =
    !playing || settingsOpen || countdown !== null || previewing || hint !== null;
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
        setHoveredButton(null);
        setFocusedButton(null);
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
      ? t('Загрузка видео')
      : state.status === 'buffering'
        ? t('Ожидаем данные для продолжения')
        : t('Ищем раздающих и загружаем метаданные');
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
        aria-label={t('Видеоплеер: {title}', { title: title })}
        onPointerMove={revealControls}
        onPointerDown={() => {
          setHoveredButton(null);
          setFocusedButton(null);
          revealControls();
        }}
        onPointerOver={(event) => {
          if (event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover)').matches) return;
          const button = controlAt(event.target);
          if (button && button !== controlAt(event.relatedTarget)) setHoveredButton(button);
        }}
        onPointerOut={(event) => {
          const button = controlAt(event.target);
          if (button !== controlAt(event.relatedTarget)) {
            setHoveredButton((current) => (current === button ? null : current));
          }
        }}
        onFocus={(event) => {
          const button = controlAt(event.target);
          if (button?.matches(':focus-visible')) setFocusedButton(button);
          revealControls();
        }}
        onBlur={(event) => {
          const button = controlAt(event.target);
          setFocusedButton((current) => (current === button ? null : current));
          revealControls();
        }}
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
        {!state.started && state.currentTime === 0 && (
          <img className="fp-cover" src={poster} alt="" />
        )}
        <div className="fp-shade" />
        <div className="fp-top fp-chrome" inert={state.status === 'error'}>
          {state.manifest?.isDemo && (
            <span className="fp-playing-title">{state.manifest.title}</span>
          )}
          <div className="fp-top-actions">
            {theaterAvailable && !theater && (
              <button
                className="fp-icon fp-theater-toggle"
                aria-label={t('Режим кинотеатра')}
                aria-keyshortcuts="T"
                onClick={onTheaterChange}
              >
                <Monitor size={20} />
              </button>
            )}
            {canPicture && (
              <button
                className="fp-icon"
                aria-label={inPicture ? t('Вернуть видео') : t('Картинка в картинке')}
                aria-pressed={inPicture}
                disabled={!state.duration}
                onClick={() => void togglePicture()}
              >
                <PictureInPicture2 size={20} />
              </button>
            )}
          </div>
        </div>
        {hint?.isConnected &&
          !hint.disabled &&
          !hidden &&
          !settingsOpen &&
          state.status !== 'error' &&
          containerRef.current && <ControlHint anchor={hint} frame={containerRef.current} />}

        {busy && (
          <div className="fp-loading" role="status" aria-label={statusLabel}>
            <LoaderCircle size={36} />
            <span className="fp-loading-label">{statusLabel}</span>
            {state.status === 'connecting' && (
              <button
                className="fp-cancel-connection"
                onClick={() => media.selectSource(state.sourceIndex)}
              >
                {t('Отменить подключение')}
              </button>
            )}
          </div>
        )}
        {!busy && !needsSource && state.status !== 'error' && !state.started && (
          <button
            className="fp-big-play"
            onClick={media.play}
            aria-label={t('Воспроизвести видео')}
          >
            <Play size={34} fill="currentColor" />
          </button>
        )}
        {state.status === 'error' && (
          <div className="fp-error" role="alert">
            <Patron pose="booth" />
            <h2>{t('Видео недоступно')}</h2>
            <p>{t(state.error ?? '')}</p>
            <button className="fp-retry" onClick={media.retry}>
              <RotateCcw size={17} />
              {t('Повторить')}
            </button>
            {fullscreen && (
              <button className="fp-retry fp-retry-alt" onClick={() => void toggleFullscreen()}>
                {t('Выйти из полного экрана')}
              </button>
            )}
            {(state.manifest?.sources.length ?? 0) > 1 && (
              <select
                aria-label={t('Другой источник')}
                className="fp-alternative"
                value=""
                onChange={(event) => media.selectSource(Number(event.currentTarget.value))}
              >
                <option value="" disabled>
                  {t('Другой источник')}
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
                {t('Способ воспроизведения')}
              </button>
            )}
          </div>
        )}
        {needsSource && (
          <div role="status" className="fp-source-hint">
            {t('Выберите способ просмотра под плеером')}
          </div>
        )}
        {message && (
          <div className="fp-message" role="status">
            {t(message)}
          </div>
        )}
        {countdown !== null && nextTitle && (
          <div className="fp-next" aria-label={t('Следующая серия')}>
            <button
              className="fp-next-cancel"
              aria-label={t('Отменить переход к следующей серии')}
              onClick={() => setCountdown(null)}
            >
              <X size={18} />
            </button>
            <span>{t('Следующая серия через {countdown} с', { countdown: countdown })}</span>
            <strong>{nextTitle}</strong>
            <button
              onClick={() => {
                setCountdown(null);
                onNext?.();
              }}
            >
              {t('Смотреть сейчас')}
              <ChevronRight size={17} />
            </button>
          </div>
        )}

        <div className="fp-bottom fp-chrome" inert={state.status === 'error'}>
          <SeekBar
            currentTime={state.currentTime}
            duration={state.duration}
            buffered={videoRef.current?.buffered}
            previewUrl={state.previewUrl}
            world={showId}
            onSeek={media.seek}
            onScrub={onScrub}
          />
          <div className="fp-controls-row">
            <button
              className="fp-icon fp-play-control"
              onClick={media.togglePlay}
              disabled={state.status === 'error' || needsSource || state.status === 'connecting'}
              aria-label={
                playing
                  ? t('Пауза')
                  : state.status === 'ended'
                    ? t('Смотреть снова')
                    : t('Воспроизвести')
              }
            >
              {playing ? (
                <Pause size={24} fill="currentColor" />
              ) : (
                <Play size={24} fill="currentColor" />
              )}
            </button>
            <div className="fp-volume">
              <button
                className="fp-icon"
                onClick={media.toggleMute}
                aria-label={
                  state.muted || state.volume === 0 ? t('Включить звук') : t('Выключить звук')
                }
              >
                {state.muted || state.volume === 0 ? <VolumeX size={22} /> : <Volume2 size={22} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={state.muted ? 0 : state.volume}
                style={{ '--level': (state.muted ? 0 : state.volume * 100) + '%' } as CSSProperties}
                onChange={(event) => media.setVolume(Number(event.target.value))}
                aria-label={t('Громкость')}
                aria-valuetext={`${Math.round((state.muted ? 0 : state.volume) * 100)}%`}
              />
            </div>
            <span className="fp-time">
              {formatPlaybackTime(scrubbedTime ?? state.currentTime)}
              <span> / {formatPlaybackTime(state.duration)}</span>
            </span>
            <div className="fp-control-spacer" />
            {state.captions.length > 0 && (
              <button
                className="fp-icon fp-caption-toggle"
                aria-label={
                  state.caption === 'off' ? t('Включить субтитры') : t('Выключить субтитры')
                }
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
                aria-label={t('Настройки плеера')}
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
                    aria-label={t('Настройки воспроизведения')}
                  >
                    <div className="fp-settings-heading">
                      <strong>{t('Настройки')}</strong>
                      <button
                        className="fp-icon"
                        aria-label={t('Закрыть настройки')}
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
                        {t('Источник')}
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
                      {t('Скорость')}
                      <select
                        value={state.speed}
                        onChange={(event) => media.setSpeed(Number(event.target.value))}
                      >
                        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => (
                          <option key={speed} value={speed}>
                            {speed === 1 ? t('Обычная') : `${speed}×`}
                          </option>
                        ))}
                      </select>
                    </label>
                    {state.qualities.length > 1 && (
                      <label>
                        {t('Качество')}
                        <select
                          value={state.quality}
                          onChange={(event) => media.setQuality(event.target.value)}
                        >
                          <option value="-1">{t('Автоматически')}</option>
                          {state.qualities.map((choice) => (
                            <option key={choice.id} value={choice.id}>
                              {playbackChoiceLabel(choice)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {state.audioTracks.length > 1 && (
                      <label>
                        {t('Аудиодорожка')}
                        <select
                          value={state.audioTrack}
                          onChange={(event) => media.setAudioTrack(event.target.value)}
                        >
                          {state.audioTracks.map((choice) => (
                            <option key={choice.id} value={choice.id}>
                              {playbackChoiceLabel(choice)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {state.captions.length > 0 && (
                      <label>
                        {t('Субтитры')}
                        <select
                          value={state.caption}
                          onChange={(event) => media.setCaption(event.target.value)}
                        >
                          <option value="off">{t('Выключены')}</option>
                          {state.captions.map((choice) => (
                            <option key={choice.id} value={choice.id}>
                              {playbackChoiceLabel(choice)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {state.captions.length > 0 && (
                      <label>
                        {t('Вид субтитров')}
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
                          <option value="default">{t('Обычные')}</option>
                          <option value="large">{t('Крупные')}</option>
                          <option value="opaque">{t('Чёрный фон')}</option>
                        </select>
                      </label>
                    )}
                    <label className="fp-settings-switch">
                      {t('Эффект старого ТВ')}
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
                    {state.manifest && !needsSource && (
                      <details className="fp-diagnostics">
                        <summary>{t('Диагностика воспроизведения')}</summary>
                        <dl>
                          <dt>{t('Подключение')}</dt>
                          <dd>{t(transportLabels[state.transport])}</dd>
                          <dt>{t('Запас видео')}</dt>
                          <dd>
                            {t('{value} с', {
                              value: Math.max(0, state.buffered - state.currentTime).toFixed(1),
                            })}
                          </dd>
                          {state.manifest.sources[state.sourceIndex]?.bitrate && (
                            <>
                              <dt>{t('Битрейт по каталогу')}</dt>
                              <dd>
                                {t('{value} Мбит/с', {
                                  value: (
                                    state.manifest.sources[state.sourceIndex].bitrate! / 1e6
                                  ).toFixed(2),
                                })}
                              </dd>
                            </>
                          )}
                          {state.stats.file && (
                            <>
                              <dt>{t('Файл')}</dt>
                              <dd>{state.stats.file}</dd>
                            </>
                          )}
                          {state.stats.peers !== undefined && (
                            <>
                              <dt>{t('Раздающие')}</dt>
                              <dd>{state.stats.peers}</dd>
                            </>
                          )}
                          {state.stats.downloadRate !== undefined && (
                            <>
                              <dt>{t('Получение')}</dt>
                              <dd>{bitRate(state.stats.downloadRate)}</dd>
                            </>
                          )}
                          {state.stats.uploadRate !== undefined && (
                            <>
                              <dt>{t('Отдача')}</dt>
                              <dd>{bitRate(state.stats.uploadRate)}</dd>
                            </>
                          )}
                          {state.stats.downloadedBytes !== undefined && (
                            <>
                              <dt>{t('Получено')}</dt>
                              <dd>
                                {t('{value} МБ', {
                                  value: (state.stats.downloadedBytes / 1024 ** 2).toFixed(2),
                                })}
                              </dd>
                            </>
                          )}
                          {state.error && (
                            <>
                              <dt>{t('Ошибка')}</dt>
                              <dd>{t(state.error ?? '')}</dd>
                            </>
                          )}
                        </dl>
                      </details>
                    )}
                  </div>,
                )}
            </div>
            {nextTitle && (
              <button
                className="fp-icon fp-next-control"
                aria-label={t('Следующая серия')}
                onClick={onNext}
              >
                <SkipForward size={21} />
              </button>
            )}
            {canFullscreen && (
              <button
                className="fp-icon"
                onClick={() => void toggleFullscreen()}
                aria-label={fullscreen ? t('Выйти из полного экрана') : t('На весь экран')}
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
            <h2>{t('Файлы раздачи')}</h2>
            <p>{t(state.connectNotice)}</p>
            <div className="fp-source-actions">
              {state.files.map((file) => (
                <button key={file.index} onClick={() => media.selectFile(file.index)}>
                  {file.name}
                </button>
              ))}
              <button onClick={() => media.selectSource(state.sourceIndex)}>
                {t('Способ воспроизведения')}
              </button>
            </div>
          </div>
        ) : (
          <SourcePanel
            chooseMode={(mode, token) => media.selectSource(state.sourceIndex, mode, token)}
            chooseDirect={directIndex < 0 ? undefined : () => media.selectSource(directIndex)}
          />
        ))}
    </>
  );
}
