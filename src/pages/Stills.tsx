import { publicPath } from '../publicPath.ts';
import { sceneTimes } from '../components/scenes';
import { t } from '../i18n';
import { Link } from 'react-router-dom';
import { formatPlaybackTime } from '../components/player/useMediaPlayback';
import { useRef, useState, useEffect } from 'react';
import { ArrowLeft, ArrowRight, Expand, Play, X } from 'lucide-react';
import { Artwork } from '../components/Shared';
import { Dialog } from '../components/ui/Dialog';
import type { Show } from '../data';

export function Stills({ show, onScene }: { show: Show; onScene: (photo: string) => void }) {
  const [selected, setSelected] = useState(0);
  const [full, setFull] = useState(false);
  const swipe = useRef<number | null>(null);
  const extra = sceneTimes(show);
  const photos = Array.from(
    new Set([
      show.backdrop,
      ...(extra
        ? extra.map((s) => publicPath('films/scenes/') + show.id + '-' + s + '.webp')
        : show.id === 'caminandes'
          ? show.episodes.map((e) => e.thumbnail).filter((src): src is string => !!src)
          : []),
    ]),
  );
  if (show.id === 'spring' && extra) photos.push(photos.shift()!);
  const current = selected % photos.length;
  const photo = photos[current];
  const at = extra?.find(
    (time) => photo === publicPath('films/scenes/') + show.id + '-' + time + '.webp',
  );
  const episode = show.episodes.find((e) => e.availability === 'available');
  const scene =
    at !== undefined && episode && (!episode.durationSeconds || at < episode.durationSeconds) ? (
      <Link
        className="scene-play"
        to={`/watch/${show.id}?season=${episode.season}&episode=${episode.episode}&t=${at}`}
        aria-label={t('Смотреть с') + ' ' + formatPlaybackTime(at)}
      >
        <Play fill="currentColor" size={13} />
        {formatPlaybackTime(at)}
      </Link>
    ) : null;
  useEffect(() => {
    onScene(photo);
  }, [photo, onScene]);
  const move = (by: number) => setSelected((current + photos.length + by) % photos.length);
  const controls = {
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        move(e.key === 'ArrowRight' ? 1 : -1);
      }
    },
    onTouchStart: (e: React.TouchEvent) => {
      swipe.current = e.touches.length === 1 ? e.touches[0].clientX : null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      if (swipe.current !== null) {
        const distance = e.changedTouches[0].clientX - swipe.current;
        if (Math.abs(distance) > 48) {
          move(distance < 0 ? 1 : -1);
          if (e.cancelable) e.preventDefault();
        }
      }
      swipe.current = null;
    },
  };
  return (
    <div className="stills" role="group" aria-label={t('Кадры')}>
      <button
        className="still-main"
        aria-label={t('Развернуть кадр')}
        onClick={() => setFull(true)}
        {...controls}
      >
        <Artwork
          className="title-backdrop"
          priority
          src={photos[current]}
          sizes="(max-width:850px) 100vw, 60vw"
        />
        <Expand size={20} />
      </button>
      {scene}
      {photos.length > 1 && (
        <div className="strip" onKeyDown={controls.onKeyDown}>
          {photos.map((src, i) => (
            <button
              key={src}
              onClick={() => setSelected(i)}
              aria-label={t('Кадр') + ' ' + (i + 1)}
              aria-pressed={current === i}
            >
              <Artwork src={src} sizes="125px" />
            </button>
          ))}
        </div>
      )}
      {full && (
        <Dialog
          open
          label={t('Кадры ·') + ' ' + show.title}
          onClose={() => setFull(false)}
          className="lightbox"
        >
          <div className="lightbox-view" {...controls}>
            <div>
              <strong>{show.title}</strong>
              {scene}
              <button aria-label={t('Закрыть кадры')} onClick={() => setFull(false)}>
                <X />
              </button>
            </div>
            <Artwork src={photos[current]} priority sizes="100vw" alt={show.title} />
            {photos.length > 1 && (
              <div>
                <button aria-label={t('Предыдущий кадр')} onClick={() => move(-1)}>
                  <ArrowLeft />
                </button>
                <span aria-live="polite">
                  {current + 1} / {photos.length}
                </span>
                <button aria-label={t('Следующий кадр')} onClick={() => move(1)}>
                  <ArrowRight />
                </button>
              </div>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
