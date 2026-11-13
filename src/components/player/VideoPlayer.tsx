import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AlertCircle,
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
  Star,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatPlaybackTime, useMediaPlayback } from './useMediaPlayback';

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
  onTheaterChange: () => void;
};

function SeekEmblem({ world }: { world: string }) {
  if (world === 'star') return <Star size={24} fill="currentColor" strokeWidth={1.5} />;
  if (world === 'breaking') return <span className="fp-chemical-thumb">Br</span>;
  return null;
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
  onTheaterChange,
}: VideoPlayerProps) {
  const media = useMediaPlayback(showId, season, episode, autoplay);
  const { state, videoRef } = media;
  const containerRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nextRef = useRef(onNext);
  nextRef.current = onNext;
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [inPicture, setInPicture] = useState(false);
  const [message, setMessage] = useState('');
  const [countdown, setCountdown] = useState<number | null>(null);
  const playing = state.status === 'playing' || state.status === 'buffering';
  const controlsPinned = !playing || settingsOpen || countdown !== null;
  const progress =
    state.duration > 0 ? Math.min(100, (state.currentTime / state.duration) * 100) : 0;
  const buffered = state.duration > 0 ? Math.min(100, (state.buffered / state.duration) * 100) : 0;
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
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target?.closest(
          'input, textarea, select, button, a, [contenteditable="true"], [role="dialog"]',
        )
      )
        return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const key = event.key.toLowerCase();
      if (![' ', 'k', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'f', 'm'].includes(key))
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
  }, [settingsOpen]);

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
  const busy = state.status === 'loading' || state.status === 'buffering';
  const statusLabel =
    state.status === 'loading'
      ? 'Загрузка видео'
      : state.status === 'buffering'
        ? 'Буферизация'
        : '';
  return (
    <div
      ref={containerRef}
      className={`fp-player fp-world-${showId}${hidden ? ' fp-controls-hidden' : ''}${state.started ? ' fp-started' : ''}`}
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
        aria-label={state.manifest?.isDemo ? 'Sintel — трейлер, Blender Foundation' : title}
        onClick={media.togglePlay}
        onDoubleClick={() => {
          if (canFullscreen) void toggleFullscreen();
        }}
      >
        {state.manifest?.tracks.map((track) => (
          <track key={`${track.srcLang}:${track.src}`} {...track} />
        ))}
      </video>
      {!state.started && <img className="fp-cover" src={poster} alt="" />}
      <div className="fp-shade" />
      <div className="fp-top fp-chrome">
        <span className="fp-playing-title">
          {state.started && state.manifest?.isDemo ? 'Sintel · Blender Foundation' : title}
        </span>
        <div className="fp-top-actions">
          <button
            className="fp-icon fp-theater-toggle"
            aria-label={theater ? 'Обычный режим' : 'Режим кинотеатра'}
            aria-pressed={theater}
            onClick={onTheaterChange}
          >
            <Monitor size={20} />
          </button>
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
          <span className="sr-only">{statusLabel}</span>
        </div>
      )}
      {!busy && state.status !== 'error' && !state.started && (
        <button className="fp-big-play" onClick={media.play} aria-label="Воспроизвести видео">
          <Play size={34} fill="currentColor" />
        </button>
      )}
      {state.status === 'error' && (
        <div className="fp-error" role="alert">
          <AlertCircle size={30} />
          <h2>Видео недоступно</h2>
          <p>{state.error}</p>
          <button className="fp-retry" onClick={media.retry}>
            <RotateCcw size={17} />
            Повторить
          </button>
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

      <div className="fp-bottom fp-chrome">
        <div
          className="fp-seek"
          style={{ '--progress': `${progress}%`, '--buffered': `${buffered}%` } as CSSProperties}
        >
          <div className="fp-seek-track">
            <span className="fp-buffer" />
            <span className="fp-progress" />
          </div>
          <span className="fp-seek-thumb">
            <SeekEmblem world={showId} />
          </span>
          <input
            type="range"
            min={0}
            max={state.duration || 1}
            step={0.1}
            value={Math.min(state.currentTime, state.duration || 1)}
            disabled={!state.duration}
            onChange={(event) => media.seek(Number(event.target.value))}
            aria-label="Позиция воспроизведения"
            aria-valuetext={`${formatPlaybackTime(state.currentTime)} из ${formatPlaybackTime(state.duration)}`}
          />
        </div>
        <div className="fp-controls-row">
          <button
            className="fp-icon fp-play-control"
            onClick={media.togglePlay}
            disabled={state.status === 'error'}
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
            {settingsOpen && (
              <div
                ref={settingsRef}
                className="fp-settings"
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
              </div>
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
  );
}
