import { PlayLabel } from './Resume';
import { Play } from 'lucide-react';
import { publicPath } from '../publicPath.ts';
import { sceneTimes } from './scenes';
import { t } from '../i18n';
import { Patron } from './Projectionist';
import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  type ImgHTMLAttributes,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  Clock,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Film,
  RefreshCw,
} from 'lucide-react';
import type { Show, HistoryEntry } from '../data';
import artwork from '../generated/artwork.json';

type ImageAsset = { width: number; height: number; variants: { src: string; width: number }[] };
const images = artwork as Record<string, ImageAsset>;

export function Artwork({
  src,
  alt = '',
  priority = false,
  sizes = '(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 20vw',
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string; priority?: boolean }) {
  const [broken, setBroken] = useState('');
  const failed = broken === src;
  const asset = images[src];
  return (
    <img
      {...props}
      src={asset && !failed ? asset.variants.at(-1)?.src : src}
      srcSet={
        asset && !failed
          ? asset.variants.map((image) => `${image.src} ${image.width}w`).join(', ')
          : undefined
      }
      sizes={asset ? sizes : undefined}
      width={asset?.width}
      height={asset?.height}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      onError={(e) => {
        if (asset && !failed) setBroken(src);
        else if (!e.currentTarget.src.endsWith('/assets/fallback.svg'))
          e.currentTarget.src = publicPath('assets/fallback.svg');
      }}
    />
  );
}

export const ShowLogo = memo(function ShowLogo({
  show,
  large = false,
}: {
  show: Show;
  large?: boolean;
}) {
  const official = ['rick', 'breaking', 'ladybug', 'star'].includes(show.id);
  return (
    <div className={`show-logo logo-${show.id} ${large ? 'large' : ''}`}>
      {official ? (
        <img
          src={`/assets/${show.id}-logo.${['rick', 'breaking'].includes(show.id) ? 'svg' : 'png'}`}
          alt={show.title}
          width="440"
          height="170"
        />
      ) : (
        <span>{show.title}</span>
      )}
    </div>
  );
});

export const PosterCard = memo(function PosterCard({
  show,
  library,
  toggleLibrary,
  index,
  landscape = false,
  later = false,
  resume,
}: {
  show: Show;
  library: string[];
  toggleLibrary: (id: string) => void;
  index?: number;
  landscape?: boolean;
  later?: boolean;
  resume?: HistoryEntry;
}) {
  const saved = library.includes(show.id);
  const shots = landscape ? sceneTimes(show) : undefined;
  const [preview, setPreview] = useState<number | null>(null);
  const swipe = useRef<number | null>(null);
  const browse = (el: HTMLElement, x: number) => {
    if (
      !shots ||
      document.documentElement.matches('.reduce-motion') ||
      matchMedia('(prefers-reduced-motion:reduce)').matches
    )
      return;
    const rect = el.getBoundingClientRect();
    setPreview(
      Math.min(
        shots.length - 1,
        Math.max(0, Math.floor(((x - rect.left) / rect.width) * shots.length)),
      ),
    );
  };
  const prefetch = () => {
    void import('../pages/TitlePages');
  };
  return (
    <article className={`poster-card ${landscape ? 'landscape-card' : ''}`}>
      <div className="poster-art">
        <Link
          to={`/title/${show.id}`}
          aria-label={t('Открыть {title}', { title: show.title })}
          onPointerEnter={prefetch}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse') browse(e.currentTarget, e.clientX);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setPreview(null);
          }}
          onTouchStart={(e) => {
            swipe.current = e.touches.length === 1 ? e.touches[0].clientX : null;
          }}
          onTouchMove={(e) => {
            if (swipe.current !== null && Math.abs(e.touches[0].clientX - swipe.current) > 14)
              browse(e.currentTarget, e.touches[0].clientX);
          }}
          onTouchCancel={() => setPreview(null)}
          onTouchEnd={() => setPreview(null)}
          onFocus={prefetch}
        >
          <Artwork
            src={landscape ? show.backdrop : show.poster}
            sizes={landscape ? '(max-width: 700px) 80vw, 33vw' : undefined}
            alt=""
          />
          <span className="poster-shade" />
          {shots && preview !== null && (
            <span className="poster-scan" aria-hidden="true">
              <img
                alt=""
                src={publicPath('films/scenes/') + show.id + '-' + shots[preview] + '.webp'}
                onError={() => setPreview(null)}
              />
              <span>
                {shots.map((time, i) => (
                  <i key={time} data-active={i === preview} />
                ))}
              </span>
            </span>
          )}
        </Link>
        {show.rating > 0 && (
          <span
            className="rating"
            aria-label={t('Рейтинг {rating} из 10', { rating: show.rating.toFixed(1) })}
          >
            {show.rating.toFixed(1)}
          </span>
        )}
        {index !== undefined && (
          <span className="rank" aria-hidden="true">
            {index + 1}
          </span>
        )}
        <button
          type="button"
          className={`save-small ${saved ? 'saved' : ''}`}
          aria-pressed={saved}
          data-save-hint={
            later
              ? saved
                ? t('Убрать из очереди')
                : t('Смотреть позже')
              : saved
                ? t('Убрать из коллекции')
                : t('Добавить в коллекцию')
          }
          aria-label={
            later
              ? saved
                ? t('Убрать «') + show.title + t('» из очереди')
                : t('Смотреть позже ·') + ' ' + show.title
              : saved
                ? t('Убрать {title} из коллекции', { title: show.title })
                : t('Добавить {title} в коллекцию', { title: show.title })
          }
          onClick={() => toggleLibrary(show.id)}
        >
          {later ? (
            <Clock size={18} />
          ) : (
            <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
          )}
        </button>
      </div>
      {resume && (
        <Link
          className="library-resume"
          to={'/watch/' + show.id + '?season=' + resume.season + '&episode=' + resume.episode}
        >
          <Play size={14} fill="currentColor" />
          <PlayLabel resume={resume} />
        </Link>
      )}
      <Link className="poster-title" to={`/title/${show.id}`}>
        {show.title}
      </Link>
      <p className="poster-meta">
        <span>{show.year}</span>
        <span>{show.genres[0]}</span>
        {show.age && <span>{show.age}</span>}
        {!show.episodes.some((e) => e.availability === 'available') && (
          <span>{t('Без видео')}</span>
        )}
      </p>
    </article>
  );
});

export function SectionHead({
  title,
  sub,
  to,
  label = t('Все'),
  id,
  children,
}: {
  title: string;
  sub?: string;
  to?: string;
  label?: string;
  id?: string;
  children?: ReactNode;
}) {
  return (
    <div className="section-head">
      <div>
        <h2 id={id}>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      <div className="section-actions">
        {to && (
          <Link className="section-link" to={to}>
            {label}
            <ArrowRight size={17} />
          </Link>
        )}
        {children}
      </div>
    </div>
  );
}

export function MediaRail({
  title,
  to,
  label,
  children,
  className = '',
}: {
  title: string;
  to?: string;
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    const update = () =>
      setEdges({
        start: rail.scrollLeft < 2,
        end: rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2,
      });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(rail);
    rail.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      rail.removeEventListener('scroll', update);
    };
  }, [children]);
  const slide = (direction: number) => {
    const rail = ref.current;
    if (!rail) return;
    rail.scrollBy({
      left: rail.clientWidth * 0.85 * direction,
      behavior:
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.classList.contains('reduce-motion')
          ? 'instant'
          : 'smooth',
    });
  };
  return (
    <section className={`media-section ${className}`} aria-labelledby={id}>
      <SectionHead title={title} to={to} label={label} id={id}>
        {(!edges.start || !edges.end) && (
          <div className="rail-controls">
            <button
              type="button"
              className="icon-btn"
              aria-label={t('{title}: назад', { title: title })}
              disabled={edges.start}
              onClick={() => slide(-1)}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('{title}: дальше', { title: title })}
              disabled={edges.end}
              onClick={() => slide(1)}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        )}
      </SectionHead>
      <div className="media-rail" ref={ref}>
        {children}
      </div>
    </section>
  );
}

export function EmptyState({
  title,
  description,
  to = '/catalog',
  label = t('Открыть каталог'),
}: {
  title: string;
  description: string;
  to?: string;
  label?: string;
}) {
  return (
    <div className="empty-state">
      <Film size={32} strokeWidth={1.5} aria-hidden="true" />
      <h2>{title}</h2>
      <p>{description}</p>
      <Link className="btn btn-secondary" to={to}>
        {label}
        <ArrowRight size={18} />
      </Link>
    </div>
  );
}

export function LoadError({
  retry,
  title = t('Не удалось загрузить каталог'),
}: {
  retry: () => void;
  title?: string;
}) {
  return (
    <div className="empty-state" role="alert">
      <Patron pose="booth" />
      <h2>{title}</h2>
      <p>{t('Проверь соединение и попробуй ещё раз.')}</p>
      <button className="btn btn-secondary" onClick={retry}>
        <RefreshCw size={18} />
        {t('Повторить')}
      </button>
    </div>
  );
}

export function PageSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div className="page-container skeleton-page" aria-label={t('Загрузка')} role="status">
      <span className="sr-only">{t('Загрузка страницы')}</span>
      <div className="skeleton skeleton-heading" />
      <div className="skeleton skeleton-line" />
      <div className="poster-grid">
        {Array.from({ length: cards }, (_, i) => (
          <div key={i}>
            <div className="skeleton skeleton-poster" />
            <div className="skeleton skeleton-label" />
          </div>
        ))}
      </div>
    </div>
  );
}
