import { useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { formatPlaybackTime } from './useMediaPlayback';

export function parseTimecode(value: string) {
  if (!/^(?:\d{1,3}:){0,2}\d{1,6}(?:[.,]\d{1,2})?$/.test(value.trim())) return;
  const parts = value.trim().replace(',', '.').split(':').map(Number);
  if (parts.slice(1).some((n) => n >= 60)) return;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

/** Type seconds or a clock time without stopping the current playback. */
export function Timecode({
  current,
  duration,
  seek,
}: {
  current: number;
  duration: number;
  seek: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (draft === null && restoreFocus.current) {
      restoreFocus.current = false;
      button.current?.closest<HTMLElement>('.fp-player')?.focus({ preventScroll: true });
    }
  }, [draft]);
  const label = t('Перейти к моменту');
  const at = parseTimecode(draft ?? '');
  const invalid = at === undefined || at > duration;
  if (draft !== null)
    return (
      <form
        className="fp-time-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (invalid) return;
          seek(at);
          restoreFocus.current = true;
          setDraft(null);
        }}
      >
        <input
          autoFocus
          maxLength={14}
          value={draft}
          aria-label={label}
          aria-invalid={invalid}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              restoreFocus.current = true;
              setDraft(null);
            }
          }}
          onBlur={(e) => {
            if (!e.currentTarget.form?.contains(e.relatedTarget)) setDraft(null);
          }}
        />
        <button
          type="submit"
          disabled={invalid}
          onPointerDown={(e) => e.preventDefault()}
          aria-label={t('Перейти')}
        >
          ↵
        </button>
      </form>
    );
  return (
    <button
      className="fp-time"
      type="button"
      ref={button}
      disabled={!duration}
      onClick={() => setDraft(formatPlaybackTime(current))}
      title={label}
      aria-label={
        label + ' · ' + formatPlaybackTime(current) + ' / ' + formatPlaybackTime(duration)
      }
    >
      {formatPlaybackTime(current)}
      <span> / {formatPlaybackTime(duration)}</span>
    </button>
  );
}
