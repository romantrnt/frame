import { t } from '../../i18n';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { SeekPreview, type SeekTarget } from './SeekPreview';
import { formatPlaybackTime } from './useMediaPlayback';

type Intent = SeekTarget & { kind: 'hover' | 'drag' | 'touch' | 'keyboard' };

function percent(time: number, duration: number) {
  return duration > 0 ? Math.max(0, Math.min(100, (time / duration) * 100)) : 0;
}

function pointerPosition(event: PointerEvent<HTMLInputElement>, duration: number) {
  const rect = event.currentTarget.getBoundingClientRect();
  if (!rect.width || duration <= 0) return undefined;
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  return { time: ratio * duration, percent: ratio * 100 };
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
  const engaged = intent?.kind === 'drag' || intent?.kind === 'touch';
  const position = engaged ? intent.time : currentTime;
  const active = intent !== null;
  const draft = engaged ? position : null;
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
      className="fp-seek"
      data-engaged={engaged}
      data-previewing={active}
      style={{ '--progress': `${progress}%` } as CSSProperties}
    >
      {target && duration > 0 && (
        <SeekPreview
          target={target}
          src={intent?.kind === 'keyboard' ? undefined : previewUrl}
          world={world}
        />
      )}
      <div className="fp-seek-rail" aria-hidden="true">
        {buffers.map(({ left, right }, index) => (
          <span
            className="fp-seek-buffer"
            key={index}
            style={{ left: `${left}%`, width: `${right - left}%` }}
          />
        ))}
        <span className="fp-seek-elapsed" />
      </div>
      {duration > 0 && <span className="fp-seek-position" aria-hidden="true" />}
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
          const time = Math.min(duration, Math.max(0, currentTime + direction * 5));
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
          if (event.button !== 0 || !event.isPrimary) return;
          const next = pointerPosition(event, duration);
          if (!next) return;
          event.preventDefault();
          pointer.current = event.pointerId;
          if (event.pointerType !== 'touch') event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture?.(event.pointerId);
          setIntent({ ...next, kind: event.pointerType === 'touch' ? 'touch' : 'drag' });
        }}
        onPointerMove={(event) => {
          if (pointer.current !== null && pointer.current !== event.pointerId) return;
          if (event.pointerType === 'touch' && pointer.current === null) return;
          const next = pointerPosition(event, duration);
          if (!next) return;
          setIntent({
            ...next,
            kind:
              pointer.current === null ? 'hover' : event.pointerType === 'touch' ? 'touch' : 'drag',
          });
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return;
          pointer.current = null;
          const next = pointerPosition(event, duration);
          if (next) onSeek(next.time);
          setIntent(next && event.pointerType !== 'touch' ? { ...next, kind: 'hover' } : null);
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
