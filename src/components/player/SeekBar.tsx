import { t } from '../../i18n';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { SeekPreview, type SeekTarget } from './SeekPreview';
import { formatPlaybackTime } from './useMediaPlayback';
import { TimelineArt, timelineInk } from './TimelineArt';
import './seek.css';

type Intent = SeekTarget & { kind: 'hover' | 'drag' | 'touch' | 'keyboard' };

function percent(time: number, duration: number) {
  return duration > 0 ? Math.max(0, Math.min(100, (time / duration) * 100)) : 0;
}

function pointerPosition(event: PointerEvent<HTMLInputElement>, duration: number) {
  const rect = event.currentTarget.getBoundingClientRect();
  if (!rect.width || duration <= 0) return undefined;
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  return {
    time: ratio * duration,
    percent: ratio * 100,
    width: rect.width,
    inside:
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom,
  };
}

export function SeekBar({
  currentTime,
  duration,
  buffered,
  previewUrl,
  world,
  onSeek,
  onScrub,
}: {
  currentTime: number;
  duration: number;
  buffered?: TimeRanges;
  previewUrl?: string;
  world: string;
  onSeek: (time: number) => void;
  onScrub: (time: number | null, active: boolean) => void;
}) {
  const [intent, setIntent] = useState<Intent | null>(null);
  const pointer = useRef<number | null>(null);
  // Lifting the finger above the rail turns a broad scrub into a precise trim.
  // Follow relative motion at reduced speed to avoid a jump on mode changes.
  const drag = useRef({ x: 0, y: 0, time: 0, fine: false, trimmed: false });
  function dragPosition(event: PointerEvent<HTMLInputElement>) {
    const direct = pointerPosition(event, duration);
    if (!direct || pointer.current === null) return direct;
    const previous = drag.current;
    const fine = previous.y - event.clientY > (previous.fine ? 28 : 46) || event.shiftKey;
    const trimmed = previous.trimmed || fine;
    const secondsPerPixel = duration / direct.width;
    const speed = fine ? Math.min(0.1, secondsPerPixel / 8) : secondsPerPixel;
    const deltaX = event.clientX - previous.x;
    const reachedEdge =
      !fine &&
      !previous.fine &&
      ((direct.percent === 0 && deltaX < 0) || (direct.percent === 100 && deltaX > 0));
    const time = trimmed
      ? Math.min(duration, Math.max(0, reachedEdge ? direct.time : previous.time + deltaX * speed))
      : direct.time;
    drag.current = { x: event.clientX, y: previous.y, time, fine, trimmed };
    return { time, percent: percent(time, duration), fine, inside: direct.inside };
  }
  const engaged = intent?.kind === 'drag' || intent?.kind === 'touch';
  const position = engaged ? intent.time : currentTime;
  const active = intent !== null;
  const draft = engaged ? position : null;
  const previousPosition = useRef(position);
  const glide =
    !active && position > previousPosition.current && position - previousPosition.current <= 0.6;
  useEffect(() => {
    previousPosition.current = position;
  }, [position]);
  useEffect(() => onScrub(draft, active), [draft, active, onScrub]);
  useEffect(() => {
    pointer.current = null;
    setIntent(null);
  }, [previewUrl, duration]);

  const progress = percent(position, duration);
  const buffers =
    duration > 0 && buffered
      ? Array.from({ length: buffered.length }, (_, index) => ({
          left: percent(buffered.start(index), duration),
          right: percent(buffered.end(index), duration),
        }))
      : [];
  const target =
    intent?.kind === 'keyboard'
      ? { time: currentTime, percent: percent(currentTime, duration) }
      : intent;
  const abort = (id: number) => {
    if (pointer.current === id) {
      pointer.current = null;
      setIntent(null);
    }
  };

  return (
    <div
      className="fp-seek fp-themed-seek"
      data-engaged={engaged}
      data-previewing={active}
      data-fine={intent?.fine === true}
      data-glide={glide}
      data-world={world}
      style={
        { '--progress': `${progress}%`, '--timeline-ink': timelineInk(world) } as CSSProperties
      }
    >
      {target && duration > 0 && (
        <SeekPreview target={target} src={intent?.kind === 'keyboard' ? undefined : previewUrl} />
      )}
      <TimelineArt world={world} progress={progress} buffers={buffers} enabled={duration > 0} />
      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.1}
        value={Math.max(0, Math.min(position, duration || 1))}
        disabled={!duration}
        onChange={(event) => {
          if (pointer.current === null) onSeek(Number(event.currentTarget.value));
        }}
        onKeyDown={(event) => {
          const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
          if (!direction || !duration) return;
          event.preventDefault();
          const time = Math.min(
            duration,
            Math.max(0, currentTime + direction * (event.shiftKey ? 1 : 5)),
          );
          onSeek(time);
          setIntent({ kind: 'keyboard', time, percent: percent(time, duration) });
        }}
        onFocus={(event) => {
          if (
            duration &&
            event.currentTarget.matches(':focus-visible') &&
            pointer.current === null
          ) {
            setIntent({
              kind: 'keyboard',
              time: currentTime,
              percent: percent(currentTime, duration),
            });
          }
        }}
        onBlur={() => setIntent((current) => (current?.kind === 'keyboard' ? null : current))}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary || pointer.current !== null) return;
          const next = pointerPosition(event, duration);
          if (!next) return;
          event.preventDefault();
          pointer.current = event.pointerId;
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            time: next.time,
            fine: false,
            trimmed: false,
          };
          if (event.pointerType !== 'touch') event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture?.(event.pointerId);
          setIntent({ ...next, kind: event.pointerType === 'touch' ? 'touch' : 'drag' });
        }}
        onPointerMove={(event) => {
          if (pointer.current !== null && pointer.current !== event.pointerId) return;
          if (event.pointerType === 'touch' && pointer.current === null) return;
          const next = dragPosition(event);
          if (!next) return;
          setIntent({
            ...next,
            kind:
              pointer.current === null ? 'hover' : event.pointerType === 'touch' ? 'touch' : 'drag',
          });
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return;
          const next = dragPosition(event);
          pointer.current = null;
          if (next) onSeek(next.time);
          setIntent(
            next?.inside && event.pointerType !== 'touch'
              ? { ...next, fine: false, kind: 'hover' }
              : null,
          );
        }}
        onPointerCancel={(event) => abort(event.pointerId)}
        onLostPointerCapture={(event) => abort(event.pointerId)}
        onPointerLeave={() => {
          if (pointer.current === null)
            setIntent((current) => (current?.kind === 'keyboard' ? current : null));
        }}
        aria-label={t('Позиция воспроизведения')}
        aria-valuetext={t('{current} из {duration}', {
          current: formatPlaybackTime(position),
          duration: formatPlaybackTime(duration),
        })}
      />
    </div>
  );
}
