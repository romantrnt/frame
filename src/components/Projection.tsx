import { t } from '../i18n';
import { Patron } from './Projectionist';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ArrowUp } from 'lucide-react';
import type { Show } from '../data';
import { Artwork } from './Shared';

/** Dots are sampled once per selected still. Only the light mask follows the pointer. */
export function Projection({ src }: { src: string }) {
  const paper = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = paper.current,
      host = canvas?.parentElement;
    if (!canvas || !host || !src.startsWith('/') || src.startsWith('//') || !window.ResizeObserver)
      return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const photo = new Image();
    const draw = () => {
      const w = host.clientWidth,
        h = host.clientHeight;
      if (!w || !h || !photo.naturalWidth) return;
      const step = w < 600 ? 4 : 5,
        cols = Math.ceil(w / step),
        rows = Math.ceil(h / step);
      const sample = document.createElement('canvas');
      sample.width = cols;
      sample.height = rows;
      const target = sample.getContext('2d');
      if (!target) return;
      const scale = Math.max(cols / photo.width, rows / photo.height);
      const sw = photo.width * scale,
        sh = photo.height * scale;
      target.drawImage(photo, (cols - sw) / 2, (rows - sh) / 2, sw, sh);
      let data;
      try {
        data = target.getImageData(0, 0, cols, rows).data;
      } catch {
        return;
      }
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.scale(ratio, ratio);
      for (let i = 0; i < cols * rows; i++) {
        const r = data[4 * i],
          g = data[4 * i + 1],
          b = data[4 * i + 2];
        const radius = (1 - (r + g + b) / 880) * step * 0.44;
        ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
        ctx.beginPath();
        ctx.arc(
          ((i % cols) + 0.5) * step,
          (Math.floor(i / cols) + 0.5) * step,
          radius,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    };
    const resize = new ResizeObserver(draw);
    photo.onload = () => {
      resize.observe(host);
    };
    photo.src = src;
    const move = (event: PointerEvent) => {
      if (
        event.pointerType === 'touch' ||
        document.documentElement.classList.contains('reduce-motion')
      )
        return;
      const rect = host.getBoundingClientRect();
      canvas.style.setProperty('--px', event.clientX - rect.left + 'px');
      canvas.style.setProperty('--py', event.clientY - rect.top + 'px');
    };
    const quiet = matchMedia('(prefers-reduced-motion: reduce)');
    if (!quiet.matches) host.addEventListener('pointermove', move);
    return () => {
      resize.disconnect();
      photo.onload = null;
      host.removeEventListener('pointermove', move);
    };
  }, [src]);
  return (
    <>
      <canvas key={src} aria-hidden="true" className="contact-light" ref={paper} />
      <div className="screening-exposure" aria-hidden="true">
        <img
          key={src}
          alt=""
          src={src}
          decoding="async"
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      </div>
    </>
  );
}

export function Lettering({ title }: { title: string }) {
  return (
    <span aria-hidden="true" className="lettering">
      {title.split(/(\s+)/u).map((word, i) =>
        word.trim() ? (
          <span className="letter-word" key={i}>
            {Array.from(word).map((c, j) => (
              <span
                key={j}
                style={{ '--delay': Math.min(15, i * 2 + j) * 22 + 'ms' } as CSSProperties}
              >
                {c}
              </span>
            ))}
          </span>
        ) : (
          word
        ),
      )}
    </span>
  );
}

export function Credits({ catalog }: { catalog: Show[] }) {
  const [choice, setChoice] = useState('');
  const films = catalog
    .filter((s) => s.episodes.some((e) => e.availability === 'available'))
    .slice(0, 10);
  const film = films.find((s) => s.id === choice) ?? films[0];
  if (!film) return null;
  const current = films.indexOf(film);
  const next = (i: number) => setChoice(films[(i + films.length) % films.length].id);
  return (
    <section className="credits" aria-label={t('Кинолента')}>
      <div className="closing-line">
        <span>{t('Кинолента')}</span>
        <button
          onClick={() => {
            document.querySelector<HTMLElement>('.header .brand')?.focus({ preventScroll: true });
            window.scrollTo({
              top: 0,
              behavior:
                matchMedia('(prefers-reduced-motion:reduce)').matches ||
                document.documentElement.classList.contains('reduce-motion')
                  ? 'instant'
                  : 'smooth',
            });
          }}
        >
          {t('Наверх')}
          <ArrowUp size={18} />
        </button>
      </div>
      <div className="film-crew" aria-hidden="true">
        <Patron />
        <Patron pose="curls" />
      </div>
      <div className="credits-strip">
        {films.map((f, i) => (
          <button
            key={f.id}
            title={f.title}
            aria-label={t('Кинолента ·') + ' ' + f.title}
            aria-pressed={film === f}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') next(i);
            }}
            onFocus={() => next(i)}
            onClick={() => next(i)}
          >
            <Artwork src={f.backdrop} sizes="170px" />
          </button>
        ))}
      </div>
      <Link
        className="credits-type"
        aria-label={t('К фильму «') + film.title + '»'}
        to={'/title/' + film.id}
        onKeyDown={(e) => {
          if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault();
            next(current + (e.key === 'ArrowLeft' ? -1 : 1));
          }
        }}
        onPointerMove={(e) => {
          if (
            e.pointerType !== 'mouse' ||
            matchMedia('(prefers-reduced-motion:reduce)').matches ||
            document.documentElement.classList.contains('reduce-motion')
          )
            return;
          const bounds = e.currentTarget.getBoundingClientRect();
          const idx = Math.max(
            0,
            Math.min(
              films.length - 1,
              Math.floor(((e.clientX - bounds.left) * films.length) / bounds.width),
            ),
          );
          if (idx !== current) next(idx);
        }}
      >
        <svg viewBox="0 0 1200 364" aria-hidden="true">
          <defs>
            <clipPath id="frame-cut">
              <text x="-9" y="357" textLength="1200" lengthAdjust="spacingAndGlyphs">
                frame
              </text>
            </clipPath>
          </defs>
          <g clipPath="url(#frame-cut)">
            <rect width="1200" height="364" fill="currentColor" />
            <image
              href={film.backdrop}
              width="1200"
              height="364"
              preserveAspectRatio="xMidYMid slice"
            />
          </g>
        </svg>
        <span>
          {film.title} <ArrowUpRight size={19} />
        </span>
      </Link>
    </section>
  );
}
