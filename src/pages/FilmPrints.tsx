import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, Bookmark } from 'lucide-react';
import { Artwork } from '../components/Shared';
import { sceneTimes } from '../components/scenes';
import type { Show, HistoryEntry } from '../data';
import { t } from '../i18n';
import { publicPath } from '../publicPath';

function clock(s: number) {
  const time = Math.floor(s);
  return Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
}

export function FilmPrint({
  show,
  priority,
  saved,
  toggle,
  resume,
}: {
  show: Show;
  priority: boolean;
  saved: boolean;
  toggle: (id: string) => void;
  resume?: HistoryEntry;
}) {
  const scenes = sceneTimes(show);
  const [frame, setFrame] = useState<number | null>(null);
  const start = useRef<number | null>(null);
  const resumeEpisode =
    resume &&
    show.episodes.find(
      (e) =>
        e.season === resume.season &&
        e.episode === resume.episode &&
        e.availability !== 'unavailable',
    );
  const selected = resumeEpisode || show.episodes.find((e) => e.availability !== 'unavailable');
  const position = resumeEpisode && resume?.currentTime;
  const image =
    frame !== null && scenes
      ? publicPath('films/scenes/') + show.id + '-' + scenes[frame] + '.webp'
      : show.backdrop;
  const open = '/title/' + show.id;
  const scrub = (el: HTMLElement, x: number) => {
    if (!scenes?.length) return;
    const box = el.getBoundingClientRect();
    setFrame(
      Math.max(
        0,
        Math.min(scenes.length - 1, Math.floor(((x - box.left) / box.width) * scenes.length)),
      ),
    );
  };
  const title = t('Открыть {title}', { title: show.title });
  return (
    <article className="poster-card register-line film-print" data-film={show.id}>
      <Link
        to={open}
        state={frame !== null ? { frame: image } : undefined}
        className="print-open"
        aria-label={title}
        onFocus={() => void import('./TitlePages')}
        onPointerEnter={() => void import('./TitlePages')}
      >
        <span
          className="print-photo"
          onPointerMove={(e) => {
            if (
              e.pointerType === 'mouse' &&
              !matchMedia('(prefers-reduced-motion: reduce)').matches &&
              !document.documentElement.classList.contains('reduce-motion')
            )
              scrub(e.currentTarget, e.clientX);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setFrame(null);
          }}
          onTouchStart={(e) => {
            start.current = e.touches.length === 1 ? e.touches[0].clientX : null;
          }}
          onTouchMove={(e) => {
            if (start.current !== null && Math.abs(e.touches[0].clientX - start.current) > 14)
              scrub(e.currentTarget, e.touches[0].clientX);
          }}
          onTouchEnd={() => {
            start.current = null;
          }}
        >
          <Artwork src={show.backdrop} priority={priority} sizes="(max-width:700px) 100vw, 54vw" />
          {frame !== null && scenes && (
            <>
              <Artwork
                className="print-scan"
                priority
                src={image}
                sizes="(max-width:700px) 100vw, 54vw"
              />
              <span className="print-time">{clock(scenes[frame])}</span>
              <span className="print-perfs">
                {scenes.map((time, i) => (
                  <i key={time} data-lit={i === frame} />
                ))}
              </span>
            </>
          )}
          {position ? (
            <span
              className="print-progress"
              style={{ width: Math.min(resume?.progress ?? 0, 100) + '%' }}
            />
          ) : null}
        </span>
        <span className="print-credit">
          <span className="register-title">{show.title}</span>
          <span className="print-facts">
            {show.year}　
            {show.type === 'movie' ? t('{minutes} мин', { minutes: show.duration }) : t('Сериалы')}
          </span>
        </span>
      </Link>
      <button
        type="button"
        className="print-save"
        aria-pressed={saved}
        data-save-hint={saved ? t('Убрать из коллекции') : t('Добавить в коллекцию')}
        aria-label={
          saved
            ? t('Убрать {title} из коллекции', { title: show.title })
            : t('Добавить {title} в коллекцию', { title: show.title })
        }
        onClick={() => toggle(show.id)}
      >
        <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
      </button>
      {selected ? (
        <Link
          className="print-play"
          to={
            '/watch/' +
            show.id +
            '?season=' +
            selected.season +
            '&episode=' +
            selected.episode +
            '&autoplay=1'
          }
          aria-label={
            (position ? t('Продолжить') + ' ' + clock(position) : t('Смотреть')) +
            ' · ' +
            show.title
          }
        >
          <Play size={16} fill="currentColor" />
          {position ? <span>{clock(position)}</span> : null}
        </Link>
      ) : (
        <span className="print-unavailable">{t('Без видео')}</span>
      )}
    </article>
  );
}
