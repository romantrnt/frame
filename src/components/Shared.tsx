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
  Play,
  Bookmark,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Film,
  RefreshCw,
} from 'lucide-react';
import type { Show } from '../data';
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
          e.currentTarget.src = '/assets/fallback.svg';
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
}: {
  show: Show;
  library: string[];
  toggleLibrary: (id: string) => void;
  index?: number;
  landscape?: boolean;
  later?: boolean;
}) {
  const saved = library.includes(show.id);
  const prefetch = () => {
    void import('../pages/TitlePages');
  };
  return (
    <article className={`poster-card ${landscape ? 'landscape-card' : ''}`}>
      <div className="poster-art">
        <Link
          to={`/title/${show.id}`}
          aria-label={`Открыть ${show.title}`}
          onPointerEnter={prefetch}
          onFocus={prefetch}
        >
          <Artwork
            src={landscape ? show.backdrop : show.poster}
            sizes={landscape ? '(max-width: 700px) 80vw, 33vw' : undefined}
            alt=""
          />
          <span className="poster-shade" />
          <span className="poster-play" aria-hidden="true">
            <Play size={22} fill="currentColor" />
          </span>
        </Link>
        {show.rating > 0 && (
          <span className="rating" aria-label={`Рейтинг ${show.rating.toFixed(1)} из 10`}>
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
          aria-label={
            later
              ? saved
                ? 'Убрать «' + show.title + '» из очереди'
                : 'Смотреть позже · ' + show.title
              : saved
                ? `Убрать ${show.title} из коллекции`
                : `Добавить ${show.title} в коллекцию`
          }
          onClick={() => toggleLibrary(show.id)}
        >
          <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <Link className="poster-title" to={`/title/${show.id}`}>
        {show.title}
      </Link>
      <p className="poster-meta">
        <span>{show.year}</span>
        <span>{show.genres[0]}</span>
        {show.age && <span>{show.age}</span>}
        {!show.episodes.some((e) => e.availability === 'available') && <span>Без видео</span>}
      </p>
    </article>
  );
});

export function SectionHead({
  title,
  sub,
  to,
  label = 'Все',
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
              aria-label={`${title}: назад`}
              disabled={edges.start}
              onClick={() => slide(-1)}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`${title}: дальше`}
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
  label = 'Открыть каталог',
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
  title = 'Не удалось загрузить каталог',
}: {
  retry: () => void;
  title?: string;
}) {
  return (
    <div className="empty-state" role="alert">
      <Patron pose="booth" />
      <h2>{title}</h2>
      <p>Проверь соединение и попробуй ещё раз.</p>
      <button className="btn btn-secondary" onClick={retry}>
        <RefreshCw size={18} />
        Повторить
      </button>
    </div>
  );
}

export function PageSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div className="page-container skeleton-page" aria-label="Загрузка" role="status">
      <span className="sr-only">Загрузка страницы</span>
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
