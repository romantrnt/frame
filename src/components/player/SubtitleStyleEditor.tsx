import { useEffect, useState, type CSSProperties, type RefObject } from 'react';
import { t } from '../../i18n';
import { deviceKey } from '../../services/session';
import './subtitle-style.css';

export type SubtitleStyle = {
  size: number;
  background: number;
  position: 'auto' | 'top' | 'center' | 'bottom';
};
const key = 'frame:subtitleAppearance';
const defaults: SubtitleStyle = { size: 100, background: 80, position: 'auto' };

export function loadSubtitleStyle(): SubtitleStyle {
  try {
    const stored = localStorage.getItem(deviceKey(key));
    // Earlier versions persisted a single preset.
    if (stored === 'large') return { ...defaults, size: 135 };
    if (stored === 'opaque') return { ...defaults, background: 100 };
    const row: Partial<SubtitleStyle> | null = stored ? JSON.parse(stored) : null;
    if (
      row &&
      typeof row.size === 'number' &&
      Number.isFinite(row.size) &&
      row.size >= 80 &&
      row.size <= 160 &&
      typeof row.background === 'number' &&
      Number.isFinite(row.background) &&
      row.background >= 0 &&
      row.background <= 100 &&
      (row.position === 'auto' ||
        row.position === 'top' ||
        row.position === 'center' ||
        row.position === 'bottom')
    ) {
      return { size: row.size, background: row.background, position: row.position };
    }
  } catch {
    // The device may disallow storage.
  }
  return { ...defaults };
}

export function subtitleVariables(value: SubtitleStyle): CSSProperties {
  return {
    '--frame-cue-size': `${value.size}%`,
    '--frame-cue-bg': `rgb(0 0 0 / ${value.background}%)`,
  } as CSSProperties;
}

export function useSubtitlePosition(
  videoRef: RefObject<HTMLVideoElement | null>,
  playerRef: RefObject<HTMLDivElement | null>,
  selected: string,
  playingMedia: boolean,
  position: SubtitleStyle['position'],
) {
  useEffect(() => {
    const video = videoRef.current;
    const controls = playerRef.current?.querySelector('.fp-bottom');
    if (!video || !controls || !playingMedia || selected === 'off') return;
    const tracked = new Set<TextTrack>();
    const originals = new Map<VTTCue, Pick<VTTCue, 'line' | 'snapToLines' | 'lineAlign'>>();
    const restore = (cue: VTTCue) => {
      const original = originals.get(cue);
      if (!original) return;
      Object.assign(cue, original);
      originals.delete(cue);
    };
    const layout = () => {
      if (!video.clientHeight || typeof VTTCue === 'undefined') return;
      const active = new Set<VTTCue>();
      const chrome = video.getBoundingClientRect().bottom - controls.getBoundingClientRect().top;
      const margin = 10;
      const bottom = Math.max(
        35,
        Math.min(85, 100 - ((chrome + margin) * 100) / video.clientHeight),
      );
      const line = position === 'top' ? 14 : position === 'center' ? 48 : bottom;
      const alignment = position === 'top' ? 'start' : position === 'center' ? 'center' : 'end';
      for (const track of video.textTracks) {
        if (track.mode !== 'showing' || (track.kind !== 'captions' && track.kind !== 'subtitles'))
          continue;
        for (const cue of Array.from(track.activeCues ?? [])) {
          if (
            !(cue instanceof VTTCue) ||
            (position === 'auto' && cue.line !== 'auto' && !originals.has(cue))
          )
            continue;
          active.add(cue);
          if (!originals.has(cue)) {
            originals.set(cue, {
              line: cue.line,
              snapToLines: cue.snapToLines,
              lineAlign: cue.lineAlign,
            });
          }
          if (cue.snapToLines) cue.snapToLines = false;
          if (cue.line !== line) cue.line = line;
          if (cue.lineAlign !== alignment) cue.lineAlign = alignment;
        }
      }
      for (const cue of originals.keys()) if (!active.has(cue)) restore(cue);
    };
    const synchronize = () => {
      for (const track of video.textTracks) {
        if (tracked.has(track)) continue;
        track.addEventListener?.('cuechange', layout);
        tracked.add(track);
      }
      layout();
    };
    const size = new ResizeObserver(layout);
    size.observe(video);
    video.textTracks.addEventListener('addtrack', synchronize);
    video.textTracks.addEventListener('removetrack', synchronize);
    video.textTracks.addEventListener('change', synchronize);
    synchronize();
    return () => {
      for (const track of tracked) track.removeEventListener?.('cuechange', layout);
      video.textTracks.removeEventListener('addtrack', synchronize);
      video.textTracks.removeEventListener('removetrack', synchronize);
      video.textTracks.removeEventListener('change', synchronize);
      size.disconnect();
      for (const cue of originals.keys()) restore(cue);
    };
  }, [videoRef, playerRef, selected, playingMedia, position]);
}

export function SubtitleStyleEditor({
  value,
  onChange,
}: {
  value: SubtitleStyle;
  onChange: (value: SubtitleStyle) => void;
}) {
  const [notice, setNotice] = useState('');
  const save = (next: SubtitleStyle) => {
    try {
      localStorage.setItem(deviceKey(key), JSON.stringify(next));
      setNotice('Вид субтитров сохранён');
    } catch {
      setNotice('Не удалось сохранить вид субтитров');
    }
  };
  const change = (patch: Partial<SubtitleStyle>) => {
    onChange({ ...value, ...patch });
    setNotice('');
  };
  return (
    <fieldset className="fp-subtitle-style">
      <legend className="sr-only">{t('Вид субтитров')}</legend>
      <div
        className="fp-subtitle-sample"
        data-position={value.position}
        style={subtitleVariables(value)}
      >
        <span>{t('Пример оформления')}</span>
      </div>
      <label>
        <span>
          {t('Размер текста')} <output>{value.size}%</output>
        </span>
        <input
          type="range"
          min={80}
          max={160}
          step={5}
          style={{ '--level': (value.size - 80) * 1.25 + '%' } as CSSProperties}
          value={value.size}
          aria-label={t('Размер текста')}
          aria-valuetext={`${value.size}%`}
          onChange={(event) => change({ size: Number(event.currentTarget.value) })}
        />
      </label>
      <label>
        <span>
          {t('Плотность фона')} <output>{value.background}%</output>
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          style={{ '--level': value.background + '%' } as CSSProperties}
          value={value.background}
          aria-label={t('Плотность фона')}
          aria-valuetext={`${value.background}%`}
          onChange={(event) => change({ background: Number(event.currentTarget.value) })}
        />
      </label>
      <div className="fp-subtitle-position" role="group" aria-label={t('Позиция субтитров')}>
        <span aria-hidden="true">{t('Позиция субтитров')}</span>
        {(
          [
            ['auto', 'Автоматически'],
            ['top', 'Вверху'],
            ['center', 'По центру'],
            ['bottom', 'Внизу'],
          ] as const
        ).map(([position, label]) => (
          <button
            key={position}
            type="button"
            aria-pressed={value.position === position}
            onClick={() => change({ position })}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="fp-subtitle-actions">
        <button
          type="button"
          onClick={() => {
            const reset = { ...defaults };
            onChange(reset);
            save(reset);
          }}
        >
          {t('Сбросить вид субтитров')}
        </button>
        <button type="button" onClick={() => save(value)}>
          {t('Сохранить')}
        </button>
      </div>
      {notice && (
        <p className="fp-subtitle-notice" role="status">
          {t(notice)}
        </p>
      )}
    </fieldset>
  );
}
