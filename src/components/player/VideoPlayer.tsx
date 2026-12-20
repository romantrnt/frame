import { Timecode } from './Timecode';
import { t, useLanguage } from '../../i18n';
import { deviceKey } from '../../services/session';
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
  Gauge,
  AudioLines,
  MonitorPlay,
  RotateCw,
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
import { playbackSpeeds, playbackChoiceLabel, useMediaPlayback } from './useMediaPlayback';
import { SeekBar } from './SeekBar';
import { SourcePanel, sourceLabel } from './SourcePanel';
import { TheaterLight } from './TheaterLight';
import {
  loadSubtitleStyle,
  SubtitleStyleEditor,
  subtitleVariables,
  useSubtitlePosition,
} from './SubtitleStyleEditor';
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

const compactSettings = '(max-width: 760px) and (orientation:portrait)';
const physicalKeys: Record<string, string> = {
  KeyJ: 'j',
  KeyL: 'l',
  KeyC: 'c',
  KeyF: 'f',
  KeyK: 'k',
  KeyM: 'm',
  KeyT: 't',
};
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
  const dismissVideoTap = useRef(false);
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
  const [captionAppearance, setCaptionAppearance] = useState(loadSubtitleStyle);
  const subtitleScope = deviceKey('frame:subtitleAppearance');
  useEffect(() => {
    if (!settingsOpen) setCaptionAppearance(loadSubtitleStyle());
  }, [settingsOpen, subtitleScope]);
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
      if (target?.closest('button, a') && !/^[fkmtjlc]$/.test(key)) return;
      if (
        ![
          ' ',
          'k',
          'j',
          'l',
          'c',
          'arrowleft',
          'arrowright',
          'arrowup',
          'arrowdown',
          'f',
          'm',
          't',
        ].includes(key)
      )
        return;
      if (
        (key === 't' && (!theaterAvailable || document.fullscreenElement)) ||
        (key === 'c' && !state.captions.length) ||
        (key === 'f' && !canFullscreen)
      )
        return;
      event.preventDefault();
      revealControls();
      if (key === ' ' || key === 'k') media.togglePlay();
      if (key === 'arrowleft' || key === 'j') media.skip(-10);
      if (key === 'arrowright' || key === 'l') media.skip(10);
      if (key === 'c') media.toggleCaptions();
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
    media.toggleCaptions,
    state.captions.length,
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

  useLayoutEffect(() => {
    const player = containerRef.current;
    const panel = settingsRef.current;
    if (!settingsInPortal || !settingsOpen || !player || !panel) return;
    const place = () => {
      const { bottom } = player.getBoundingClientRect();
      if (bottom < 0 || bottom > window.innerHeight + 8) {
        setSettingsOpen(false);
        return;
      }
      panel.style.setProperty(
        '--player-bottom',
        Math.max(8, Math.min(window.innerHeight - 164, bottom + 8)) + 'px',
      );
    };
    place();
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [settingsOpen, settingsInPortal, videoRatio]);

  useEffect(() => {
    if (!settingsOpen) return;
    const panelEl = settingsRef.current;
    if (panelEl) {
      const keyboard = settingsButtonRef.current?.matches(':focus-visible');
      const first = panelEl.querySelector<HTMLElement>(
        '.fp-option select, .fp-rate button[aria-pressed=true]',
      );
      if (keyboard || !settingsButtonRef.current?.matches(':focus'))
        first?.focus({ preventScroll: true });
      else panelEl.focus({ preventScroll: true });
    }
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !settingsRef.current?.contains(event.target) &&
        !settingsButtonRef.current?.contains(event.target) &&
        !(event.target instanceof Element && event.target.closest('.fp-bottom'))
      ) {
        dismissVideoTap.current = event.target === videoRef.current;
        setSettingsOpen(false);
      }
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
  useSubtitlePosition(
    videoRef,
    containerRef,
    state.caption,
    state.started,
    captionAppearance.position,
  );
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
  const sources = state.manifest?.sources ?? [];
  const directQuality =
    sources.length > 1 &&
    state.qualities.length < 2 &&
    sources.every(
      (source) =>
        source.height && !source.language && ['video/mp4', 'video/webm'].includes(source.type),
    ) &&
    new Set(sources.map((source) => source.height)).size === sources.length;
  const closeSettings = () => {
    setSettingsOpen(false);
    settingsButtonRef.current?.focus();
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
            ...subtitleVariables(captionAppearance),
            '--film-aspect': Math.max(16 / 9, Math.min(2.08, videoRatio)),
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
          onPointerDown={() => {
            dismissVideoTap.current = false;
          }}
          onClick={(event) => {
            if (dismissVideoTap.current) return;
            if (
              !(event.nativeEvent instanceof PointerEvent) ||
              event.nativeEvent.pointerType !== 'touch'
            ) {
              media.togglePlay();
            }
          }}
          onPointerUp={(event) => {
            if (event.pointerType !== 'touch' || dismissVideoTap.current) return;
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
            <track key={`${track.srcLang}:${track.src}`} data-frame-track="true" {...track} />
          ))}
        </video>
        {!state.started && state.currentTime === 0 && (
          <img className="fp-cover" src={poster} alt="" />
        )}
        <div className="fp-shade" />
        <div className="fp-top fp-chrome" inert={state.status === 'error'}>
          {state.manifest?.isDemo && (
            <span className="fp-playing-title">{state.manifest.title}</span>
          )}
          {fullscreen && !state.manifest?.isDemo && (
            <span className="fp-playing-title">{title}</span>
          )}
          <div className="fp-top-actions">
            {theaterAvailable && !theater && !fullscreen && (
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
                        {source.label === 'Локальная копия' && source.height
                          ? 'Frame · ' + source.height + 'p'
                          : sourceLabel(source, index)}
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
            {state.duration > 0 && (
              <>
                <button
                  className="fp-icon fp-jump"
                  aria-label={t('Назад на 10 секунд')}
                  onClick={() => media.skip(-10)}
                >
                  <RotateCcw size={24} />
                  <span>10</span>
                </button>
                <button
                  className="fp-icon fp-jump"
                  aria-label={t('Вперёд на 10 секунд')}
                  onClick={() => media.skip(10)}
                >
                  <RotateCw size={24} />
                  <span>10</span>
                </button>
              </>
            )}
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
            <Timecode
              current={scrubbedTime ?? state.currentTime}
              duration={state.duration}
              seek={media.seek}
            />
            <div className="fp-control-spacer" />
            {state.captions.length > 0 && (
              <button
                className="fp-icon fp-caption-toggle"
                aria-label={
                  state.caption === 'off' ? t('Включить субтитры') : t('Выключить субтитры')
                }
                aria-pressed={state.caption !== 'off'}
                onClick={media.toggleCaptions}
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
        {settingsOpen &&
          renderSettings(
            <div
              ref={settingsRef}
              className={settingsInPortal ? 'fp-settings fp-settings-compact' : 'fp-settings'}
              style={
                settingsInPortal && containerRef.current
                  ? ({
                      '--world-color': getComputedStyle(containerRef.current).getPropertyValue(
                        '--world-color',
                      ),
                    } as CSSProperties)
                  : undefined
              }
              tabIndex={-1}
              id="playback-settings"
              role="dialog"
              aria-label={t('Настройки воспроизведения')}
            >
              <div className="fp-settings-heading">
                <strong>{t('Настройки')}</strong>
                <button
                  className="fp-icon"
                  aria-label={t('Закрыть настройки')}
                  onClick={closeSettings}
                >
                  <X size={18} />
                </button>
              </div>
              {state.audioTracks.length > 1 && (
                <label className="fp-option">
                  <AudioLines size={18} />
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
              {state.audioNotice && (
                <p className="fp-track-notice" role="status">
                  {state.audioNotice === 'fallback'
                    ? t('Предпочтительная аудиодорожка недоступна. Включена {track}.', {
                        track: playbackChoiceLabel(
                          state.audioTracks.find((item) => item.id === state.audioTrack) ?? {
                            id: '',
                            label: '',
                          },
                        ),
                      })
                    : t('Этот источник не позволяет выбрать аудиодорожку.')}
                </p>
              )}
              {state.captions.length > 0 && (
                <label className="fp-option">
                  <Subtitles size={18} />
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
              {state.captionNotice && (
                <p className="fp-track-notice" role="status">
                  {state.captionNotice === 'fallback'
                    ? t('Предпочтительные субтитры недоступны. Включены {track}.', {
                        track: playbackChoiceLabel(
                          state.captions.find((item) => item.id === state.caption) ?? {
                            id: '',
                            label: '',
                          },
                        ),
                      })
                    : t('У этого источника нет субтитров.')}
                </p>
              )}
              {state.qualities.length > 1 && (
                <label className="fp-option">
                  <Monitor size={18} />
                  {t('Качество')}
                  <select
                    value={state.quality}
                    onChange={(event) => media.setQuality(event.target.value)}
                  >
                    <option value="-1">
                      {state.qualityActual
                        ? t('Автоматически · {quality}', { quality: state.qualityActual })
                        : t('Автоматически')}
                    </option>
                    {state.qualities.map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {playbackChoiceLabel(choice)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {sources.length > 1 && (
                <label className="fp-option">
                  {directQuality ? <Monitor size={18} /> : <MonitorPlay size={18} />}
                  {directQuality ? t('Качество') : t('Источник')}
                  <select
                    value={state.sourceIndex}
                    onChange={(event) => {
                      media.selectSource(Number(event.target.value));
                      closeSettings();
                    }}
                  >
                    {sources.map((source, index) => (
                      <option key={index} value={index}>
                        {directQuality
                          ? source.height + 'p'
                          : source.label === 'Локальная копия' && source.height
                            ? 'Frame · ' + source.height + 'p'
                            : sourceLabel(source, index)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="fp-rate">
                <span>
                  <Gauge size={18} />
                  {t('Скорость')}
                </span>
                <div role="group" aria-label={t('Скорость')}>
                  {playbackSpeeds.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      aria-pressed={state.speed === rate}
                      aria-label={rate + '×'}
                      onClick={() => media.setSpeed(rate)}
                    >
                      {rate}
                      {rate === 1 ? '×' : ''}
                    </button>
                  ))}
                </div>
              </div>
              {state.captions.length > 0 && (
                <details
                  className="fp-style-options"
                  onToggle={(event) => {
                    if (event.currentTarget.open)
                      event.currentTarget.parentElement?.scrollTo?.({
                        top: event.currentTarget.offsetTop,
                      });
                  }}
                >
                  <summary>
                    {t('Вид субтитров')}
                    <ChevronRight size={17} />
                  </summary>
                  <SubtitleStyleEditor value={captionAppearance} onChange={setCaptionAppearance} />
                </details>
              )}
            </div>,
          )}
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
