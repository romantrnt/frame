import { publicPath } from '../publicPath.ts';
import { sceneTimes } from '../components/scenes';
import { t } from '../i18n';
import { Link, useLocation } from 'react-router-dom';
import { formatPlaybackTime } from '../components/player/useMediaPlayback';
import { useRef, useState, useEffect } from 'react';
import { ArrowLeft, ArrowRight, Expand, Play, X } from 'lucide-react';
import { Artwork } from '../components/Shared';
import { Dialog } from '../components/ui/Dialog';
import type { Show } from '../data';

// Sample one small image per cut. A remote or protected frame keeps the film's own colour.
function paperInk(image: HTMLImageElement, fallback: string) {
  if (!image.naturalWidth || !image.currentSrc.startsWith(location.origin + '/')) return fallback;
  const canvas = document.createElement('canvas');
  canvas.width = 12;
  canvas.height = 8;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;
    ctx.drawImage(image, 0, 0, 12, 8);
    const pixels = ctx.getImageData(0, 0, 12, 8).data;
    let weight = 0,
      r = 0,
      g = 0,
      b = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [x, y, z] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const w = Math.max(x, y, z) - Math.min(x, y, z);
      weight += w;
      r += w * x;
      g += w * y;
      b += w * z;
    }
    return weight
      ? 'rgb(' + [r, g, b].map((n) => Math.round(n / weight)).join(' ') + ')'
      : fallback;
  } catch {
    return fallback;
  }
}

export function Stills({ show, onInk }: { show: Show; onInk: (color: string) => void }) {
  const { state } = useLocation();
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
  const [selected, setSelected] = useState(() => Math.max(0, photos.indexOf(state?.frame)));
  const current = selected % photos.length;
  const offset = (i: number) => {
    const n = photos.length;
    const right = (i - current + n) % n;
    return right > n / 2 ? right - n : right;
  };
  const drag = useRef<HTMLDivElement>(null);
  const swipeY = useRef(0);
  const ignoreTap = useRef(false);
  const mouseStart = useRef<number | null>(null);
  const photo = photos[current];
  useEffect(() => {
    const image = drag.current?.querySelector<HTMLImageElement>('button[data-offset="0"] img');
    if (!image) return;
    const sample = () => onInk(paperInk(image, show.color));
    if (image.complete) sample();
    else image.addEventListener('load', sample, { once: true });
    return () => image.removeEventListener('load', sample);
  }, [photo, show.color, onInk]);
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
  const move = (by: number) => setSelected((current + photos.length + by) % photos.length);
  const controls = {
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        move(e.key === 'ArrowRight' ? 1 : -1);
      }
    },
    onTouchStart: (e: React.TouchEvent) => {
      ignoreTap.current = false;
      swipe.current = e.touches.length === 1 ? e.touches[0].clientX : null;
      swipeY.current = e.touches[0]?.clientY ?? 0;
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (swipe.current === null || full || photos.length < 2) return;
      const x = e.touches[0].clientX - swipe.current;
      if (Math.abs(e.touches[0].clientY - swipeY.current) > Math.abs(x)) {
        swipe.current = null;
        drag.current?.removeAttribute('style');
        return;
      }
      if (Math.abs(x) > 6) {
        ignoreTap.current = true;
        drag.current?.style.setProperty('--pull', x + 'px');
      }
    },
    onTouchCancel: () => {
      swipe.current = null;
      drag.current?.removeAttribute('style');
    },
    onTouchEnd: (e: React.TouchEvent) => {
      drag.current?.removeAttribute('style');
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
    <div
      ref={drag}
      className="stills reel-view"
      data-count={photos.length}
      role="group"
      aria-label={t('Кадры')}
    >
      <div className="strip">
        {photos.map((src, i) => (
          <button
            key={src}
            type="button"
            data-offset={offset(i)}
            aria-label={t('Кадр') + ' ' + (i + 1)}
            aria-pressed={i === current}
            tabIndex={Math.abs(offset(i)) === 1 ? 0 : -1}
            onClick={() => setSelected(i)}
            onKeyDown={controls.onKeyDown}
          >
            <Artwork
              priority={Math.abs(offset(i)) <= 1}
              src={src}
              alt=""
              sizes="(max-width:760px) 100vw, 72vw"
            />
          </button>
        ))}
      </div>
      <button
        type="button"
        className="still-main"
        aria-label={t('Развернуть кадр')}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse' || e.button !== 0) return;
          mouseStart.current = e.clientX;
          ignoreTap.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (mouseStart.current === null || photos.length < 2) return;
          const dx = e.clientX - mouseStart.current;
          if (Math.abs(dx) > 4) {
            ignoreTap.current = true;
            drag.current?.style.setProperty('--pull', dx + 'px');
          }
        }}
        onPointerUp={(e) => {
          if (mouseStart.current === null) return;
          const dx = e.clientX - mouseStart.current;
          mouseStart.current = null;
          drag.current?.removeAttribute('style');
          if (Math.abs(dx) > 42) move(dx < 0 ? 1 : -1);
        }}
        onPointerCancel={() => {
          mouseStart.current = null;
          drag.current?.removeAttribute('style');
        }}
        onClick={(e) => {
          if (!ignoreTap.current || !e.detail) setFull(true);
          ignoreTap.current = false;
        }}
        {...controls}
      >
        <Expand size={20} />
      </button>
      {scene}
      {photos.length > 1 && (
        <div className="reel-track">
          {photos.map((src, i) => (
            <button
              type="button"
              key={src}
              aria-label={t('Кадр') + ' ' + (i + 1) + ' / ' + photos.length}
              aria-current={i === current ? 'true' : undefined}
              onClick={() => setSelected(i)}
            >
              <span />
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
