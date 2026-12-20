import { useRef, useState, useEffect } from 'react';
import { ArrowLeft, ArrowRight, Expand, X } from 'lucide-react';
import { Artwork } from '../components/Shared';
import { Dialog } from '../components/ui/Dialog';
import type { Show } from '../data';

const frames: Record<string, number[]> = {
  spring: [229, 28, 73, 138, 184],
  sintel: [92, 167, 229, 326, 470],
  charge: [73, 155, 187],
  'big-buck-bunny': [61, 133, 180, 282, 312],
  'cosmos-laundromat': [100, 160, 214, 312, 410],
  'tears-of-steel': [60, 120, 151, 210, 307],
  'elephants-dream': [51, 174, 209, 370],
};

export function Stills({ show, onScene }: { show: Show; onScene: (photo: string) => void }) {
  const [selected, setSelected] = useState(0);
  const [full, setFull] = useState(false);
  const swipe = useRef<number | null>(null);
  const extra =
    show.backdrop === '/films/' + show.id + '-backdrop.webp' ? frames[show.id] : undefined;
  const photos = Array.from(
    new Set([
      show.backdrop,
      ...(extra
        ? extra.map((s) => '/films/scenes/' + show.id + '-' + s + '.webp')
        : show.id === 'caminandes'
          ? show.episodes.map((e) => e.thumbnail).filter((src): src is string => !!src)
          : []),
    ]),
  );
  if (show.id === 'spring' && extra) photos.push(photos.shift()!);
  const current = selected % photos.length;
  const photo = photos[current];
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
    <div className="stills" role="group" aria-label="Кадры">
      <button
        className="still-main"
        aria-label="Развернуть кадр"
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
      {photos.length > 1 && (
        <div className="strip" onKeyDown={controls.onKeyDown}>
          {photos.map((src, i) => (
            <button
              key={src}
              onClick={() => setSelected(i)}
              aria-label={'Кадр ' + (i + 1)}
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
          label={'Кадры · ' + show.title}
          onClose={() => setFull(false)}
          className="lightbox"
        >
          <div className="lightbox-view" {...controls}>
            <div>
              <strong>{show.title}</strong>
              <button aria-label="Закрыть кадры" onClick={() => setFull(false)}>
                <X />
              </button>
            </div>
            <Artwork src={photos[current]} priority sizes="100vw" alt={show.title} />
            {photos.length > 1 && (
              <div>
                <button aria-label="Предыдущий кадр" onClick={() => move(-1)}>
                  <ArrowLeft />
                </button>
                <span aria-live="polite">
                  {current + 1} / {photos.length}
                </span>
                <button aria-label="Следующий кадр" onClick={() => move(1)}>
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
