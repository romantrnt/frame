import { FilmPrint } from './FilmPrints';
import { publicPath } from '../publicPath.ts';
import { t, getLanguage } from '../i18n';
import { PlayLabel } from '../components/Resume';
import { Lettering, Projection } from '../components/Projection';
import { Projectionist, Moviegoer, Patron } from '../components/Projectionist';
import { useDeferredValue, useRef, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useSearchParams, useParams, useLocation } from 'react-router-dom';
import {
  Play,
  ArrowRight,
  SlidersHorizontal,
  LayoutGrid,
  GalleryHorizontal,
  List,
  Bookmark,
  Search,
  X,
  Clock,
  Trash2,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RotateCw,
} from 'lucide-react';
import { countLabel, type HistoryEntry, type Show } from '../data';
import {
  Artwork,
  PosterCard,
  ShowLogo,
  SectionHead,
  EmptyState,
  MediaRail,
  LoadError,
  PageSkeleton,
} from '../components/Shared';
import { Dialog } from '../components/ui/Dialog';
import { useCatalog } from '../hooks/useCatalog';
import { getHistory, clearHistory, removeHistory } from '../stores/history';
import { useWatchlist } from '../stores/watchlist';
import { recommendationScore } from '../engine';

export type BrowseProps = {
  library: string[];
  toggleLibrary: (id: string) => void;
  notify: (message: string) => void;
};
const stills = [
  ['sintel', 'sintel-trailer-27'],
  ['spring', 'spring-225'],
  ['caminandes', 'caminandes-1-49'],
  ['sintel', 'sintel-trailer-14'],
  ['spring', 'spring-112'],
  ['caminandes', 'caminandes-1-14'],
] as const;
const worldIds = ['rick', 'ladybug', 'star', 'breaking'];
const playable = (show: Show) => show.episodes.some((e) => e.availability === 'available');
const formatTime = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function useHistory() {
  const [history, setHistory] = useState(getHistory);
  useEffect(() => {
    const sync = () => setHistory(getHistory());
    window.addEventListener('frame:history-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('frame:history-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return history;
}

function ContinueCard({
  entry,
  show,
  onRemove,
}: {
  entry: HistoryEntry;
  show: Show;
  onRemove: () => void;
}) {
  const secondsLeft =
    entry.duration && entry.currentTime !== undefined ? entry.duration - entry.currentTime : null;
  return (
    <article className="continue-card">
      <Link
        to={`/watch/${show.id}?season=${entry.season}&episode=${entry.episode}`}
        className="continue-art"
        aria-label={t('Продолжить {title}', { title: show.title })}
      >
        <Artwork
          src={
            show.episodes.find(
              (item) => item.season === entry.season && item.episode === entry.episode,
            )?.thumbnail || show.backdrop
          }
          sizes="(max-width: 600px) 75vw, 32vw"
        />
        <span className="continue-shade" />
        <span className="continue-play" aria-hidden="true">
          <Play size={20} fill="currentColor" />
        </span>
        {secondsLeft !== null && (
          <span className="time-left">
            {formatTime(secondsLeft)} {t('осталось')}
          </span>
        )}
        <span
          className="continue-progress"
          role="progressbar"
          aria-label={t('Просмотрено')}
          aria-valuenow={Math.round(entry.progress)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${Math.min(100, entry.progress)}%`, background: show.color }} />
        </span>
      </Link>
      <button
        className="continue-remove icon-btn"
        aria-label={t('Убрать {title} из истории', { title: show.title })}
        onClick={onRemove}
      >
        <X size={16} />
      </button>
      <Link
        className="continue-title"
        to={`/watch/${show.id}?season=${entry.season}&episode=${entry.episode}`}
      >
        {show.title}
      </Link>
      <p>
        {show.type === 'series' ? (
          <>
            {t('{season} сезон, {episode} серия', {
              season: entry.season,
              episode: entry.episode + 1,
            })}
            <span>
              {
                show.episodes.find(
                  (item) => item.season === entry.season && item.episode === entry.episode,
                )?.title
              }
            </span>
          </>
        ) : (
          <>
            {show.year}
            <span>{show.genres[0]}</span>
          </>
        )}
      </p>
    </article>
  );
}

// Selection belongs to the entry in the browser's back stack.
const homeSelections = new Map<string, string>();
export function HomePage({ library, toggleLibrary, notify }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const { key } = useLocation();
  const [activeId, setActiveId] = useState(() => homeSelections.get(key) ?? 'spring');
  useEffect(() => {
    homeSelections.set(key, activeId);
    if (homeSelections.size > 32) homeSelections.delete(homeSelections.keys().next().value!);
  }, [key, activeId]);
  const swipeOrigin = useRef<[number, number] | null>(null);
  const [engineReady, setEngineReady] = useState(0);
  const history = useHistory();
  useEffect(() => {
    const ready = () => setEngineReady((value) => value + 1);
    window.addEventListener('frame:engine-ready', ready);
    return () => window.removeEventListener('frame:engine-ready', ready);
  }, []);
  const worlds = worldIds
    .map((id) => catalog.find((show) => show.id === id))
    .filter((show): show is Show => Boolean(show));
  const available = catalog.filter(playable);
  const featured = (available.length ? available : worlds.length ? worlds : catalog).slice(0, 14);
  const hero = featured.find((show) => show.id === activeId) || featured[0] || catalog[0];
  const pickRandom = () => {
    const pool = featured.filter((item) => item !== hero);
    if (pool.length) setActiveId(pool[Math.floor(Math.random() * pool.length)].id);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        !featured.length ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')
      )
        return;
      if (e.code === 'KeyR' && window.scrollY < 240) {
        pickRandom();
        return;
      }
      if (e.code === 'KeyS' && window.scrollY < 240) {
        toggleLibrary(hero.id);
        return;
      }
      if (window.scrollY > 240) return;
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        setActiveId(
          featured[
            (featured.indexOf(hero) + (e.key === 'ArrowLeft' ? -1 : 1) + featured.length) %
              featured.length
          ].id,
        );
      }
      if (e.code === 'Space' && !(e.target as HTMLElement)?.closest?.('button,a')) {
        e.preventDefault();
        document.querySelector<HTMLAnchorElement>('.screening-room .btn-watch')?.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const { list } = useWatchlist();
  const continuation = history.filter(
    (entry) =>
      !entry.completed &&
      entry.progress > 0 &&
      entry.progress < 98 &&
      catalog.some(
        (show) =>
          show.id === entry.showId &&
          show.episodes.some(
            (e) =>
              e.availability === 'available' &&
              e.season === entry.season &&
              e.episode === entry.episode,
          ),
      ),
  );
  const recommendations = useMemo(() => {
    const watched = history.map((entry) => entry.showId);
    const favorites = new Set([...library, ...list, ...watched]);
    const genres = new Set(
      catalog.filter((show) => favorites.has(show.id)).flatMap((show) => show.genres),
    );
    const score = (show: Show) =>
      recommendationScore(
        show.genres.filter((g) => genres.has(g)).length,
        list.includes(show.id),
        show.rating,
      );
    return catalog
      .filter((show) => playable(show) && !watched.includes(show.id))
      .sort((a, b) => score(b) - score(a));
  }, [catalog, library, history, list, engineReady]);
  if (loading) return <PageSkeleton />;
  if (error)
    return (
      <div className="page-container">
        <LoadError retry={refresh} />
      </div>
    );
  if (!hero)
    return (
      <div className="page-container">
        <EmptyState
          title={t('В каталоге пока пусто')}
          description={t('Добавленные фильмы и сериалы появятся здесь.')}
          to="/admin"
          label={t('Управление каталогом')}
        />
      </div>
    );
  const resume = continuation.find((entry) => entry.showId === hero.id);
  const saved = library.includes(hero.id);
  const first = hero.episodes.find((e) => e.availability === 'available');
  const remove = (id: string) => {
    try {
      removeHistory(id);
    } catch {
      notify(t('Не удалось изменить историю. Попробуй ещё раз.'));
    }
  };
  return (
    <>
      <section
        className="screening-room"
        aria-label={hero.title}
        onTouchStart={(e) => {
          const finger = e.touches[0];
          swipeOrigin.current = e.touches.length === 1 ? [finger.clientX, finger.clientY] : null;
        }}
        onTouchEnd={(e) => {
          const start = swipeOrigin.current;
          swipeOrigin.current = null;
          if (!start || featured.length < 2) return;
          const dx = e.changedTouches[0].clientX - start[0],
            dy = e.changedTouches[0].clientY - start[1];
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            if (e.cancelable) e.preventDefault();
            setActiveId(
              featured[
                (featured.indexOf(hero) + (dx < 0 ? 1 : -1) + featured.length) % featured.length
              ].id,
            );
          }
        }}
      >
        <Projection src={hero.backdrop} />
        <div className="film-orbit">
          {featured.map((show, index) => (
            <button
              type="button"
              key={show.id}
              data-frame={index}
              className="orbit-frame"
              onClick={() => setActiveId(show.id)}
              title={show.title}
              aria-label={t('Показать') + ' ' + show.title}
              aria-pressed={hero.id === show.id}
            >
              <Artwork src={show.backdrop} sizes="190px" priority />
            </button>
          ))}
          {featured.length >= 6 &&
            stills.slice(0, 14 - featured.length).map(([id, still], i) => {
              const show = featured.find((s) => s.id === id);
              if (!show) return null;
              return (
                <button
                  type="button"
                  key={still}
                  onClick={() => setActiveId(show.id)}
                  data-frame={i + featured.length}
                  className="orbit-frame"
                  aria-label={t('Выбрать «') + show.title + t('» по кадру') + ' ' + (i + 1)}
                  title={show.title}
                >
                  <Artwork src={publicPath('films/still-') + still + '.webp'} sizes="185px" />
                </button>
              );
            })}
        </div>
        <div className="screening-focus">
          {featured.length > 1 ? (
            <button
              className="random-pick"
              aria-label={t('Выбрать случайный фильм')}
              aria-keyshortcuts="R"
              data-key="R"
              onClick={pickRandom}
            >
              <Projectionist key={hero.id} />
            </button>
          ) : (
            <Projectionist />
          )}
          <div aria-live="polite" aria-atomic="true">
            <p className="screening-credit">
              {hero.type === 'series'
                ? countLabel(hero.seasons, [t('сезон'), t('сезона'), t('сезонов')])
                : hero.duration + ' ' + t('мин')}
              <span>·</span>
              {hero.genres[0] && (
                <>
                  {hero.genres[0]}
                  <span>·</span>
                </>
              )}
              {hero.year}
            </p>
            <h1 className={hero.title.length > 20 ? 'long-name' : ''}>
              <Link to={'/title/' + hero.id} aria-label={hero.title}>
                <Lettering key={hero.id} title={hero.title} />
              </Link>
            </h1>
          </div>
          <div className="screening-play">
            <Moviegoer />
            {first ? (
              <Link
                className="btn-watch"
                to={
                  '/watch/' +
                  hero.id +
                  '?season=' +
                  (resume?.season ?? first.season) +
                  '&episode=' +
                  (resume?.episode ?? first.episode) +
                  '&autoplay=1'
                }
              >
                <Play fill="currentColor" size={17} />
                <PlayLabel resume={resume} />
              </Link>
            ) : (
              <span className="unavailable-film">{t('Видео недоступно')}</span>
            )}
            <Moviegoer right />
          </div>
          <div className="screening-links">
            <Link to={'/title/' + hero.id}>
              {hero.type === 'series' ? t('О сериале') : t('О фильме')}
            </Link>
            <button
              type="button"
              aria-keyshortcuts="S"
              data-key="S"
              aria-label={saved ? t('Убрать из коллекции') : t('Добавить в коллекцию')}
              aria-pressed={saved}
              onClick={() => toggleLibrary(hero.id)}
            >
              <Bookmark size={14} fill={saved ? 'currentColor' : 'none'} />
              {saved ? t('В коллекции') : t('В коллекцию')}
            </button>
          </div>
        </div>
      </section>
      <div className="home-body">
        {continuation.length > 0 && (
          <MediaRail
            title={t('Продолжить просмотр')}
            to="/history"
            label={t('История')}
            className="continue-section"
          >
            {continuation.map((entry) => (
              <ContinueCard
                key={entry.showId}
                entry={entry}
                show={catalog.find((show) => show.id === entry.showId)!}
                onRemove={() => remove(entry.showId)}
              />
            ))}
          </MediaRail>
        )}
        {available.length > 0 && (
          <section className="now-playing" aria-label={t('Смотреть сейчас')}>
            {(library.length > 0 || history.length > 0 || list.length > 0) && (
              <SectionHead title={t('Для тебя')} to="/catalog?play=1" label={t('Все доступные')} />
            )}
            <div className="cinema-grid">
              {(recommendations.length ? recommendations : available)
                .filter(
                  (s) => s.id !== hero.id || available.length === 1 || recommendations.length === 1,
                )
                .map((show) => (
                  <PosterCard
                    landscape
                    key={show.id}
                    show={show}
                    library={library}
                    toggleLibrary={toggleLibrary}
                  />
                ))}
            </div>
          </section>
        )}
        {worlds.length > 0 && (
          <section className="worlds-section">
            <SectionHead title={t('Миры сериалов')} />
            <div className="world-grid">
              {worlds.map((show) => (
                <Link
                  className={`world-tile world-${show.id}`}
                  to={`/title/${show.id}`}
                  key={show.id}
                  style={{ '--world-color': show.color } as CSSProperties}
                >
                  <Artwork src={show.backdrop} sizes="(max-width: 650px) 90vw, 45vw" />
                  <div className="world-shade" />
                  <ShowLogo show={show} />
                  <div className="world-enter">
                    <span>
                      {show.genres[0]}
                      <span>{show.age}</span>
                    </span>
                    <span className="world-arrow">
                      <ArrowUpRight size={22} />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
        {catalog.some((show) => show.type === 'movie' && !playable(show)) && (
          <MediaRail
            title={t('Ещё в каталоге')}
            to="/catalog?type=movie"
            label={t('Все фильмы')}
            className="film-section"
          >
            {catalog
              .filter((show) => show.type === 'movie' && !playable(show))
              .map((show) => (
                <PosterCard
                  landscape
                  key={show.id}
                  show={show}
                  library={library}
                  toggleLibrary={toggleLibrary}
                />
              ))}
          </MediaRail>
        )}
      </div>
    </>
  );
}

function CatalogFilters({
  params,
  set,
  genres,
  expanded,
}: {
  params: URLSearchParams;
  set: (key: string, value: string) => void;
  genres: string[];
  expanded: boolean;
}) {
  const { index, catalog } = useCatalog();
  const raw = params.get('genre') || '';
  const selected = index.genres.get(raw) ?? raw;
  return (
    <>
      <div className="genre-chips" aria-label={t('Жанр')}>
        {[t('Все жанры'), ...genres].map((genre) => (
          <button
            type="button"
            key={genre}
            className={`chip ${(selected || t('Все жанры')) === (index.genres.get(genre) ?? genre) ? 'selected' : ''}`}
            aria-pressed={(selected || t('Все жанры')) === (index.genres.get(genre) ?? genre)}
            onClick={() =>
              set('genre', genre === t('Все жанры') ? '' : (index.genres.get(genre) ?? genre))
            }
          >
            {genre}
          </button>
        ))}
      </div>
      {expanded && (
        <div className="expanded-filters" id="catalog-filters">
          {(catalog.some((f) => f.rating > 0) || params.has('rating')) && (
            <label>
              {t('Рейтинг')}
              <select
                value={params.get('rating') || '0'}
                onChange={(event) => set('rating', event.target.value)}
              >
                <option value="0">{t('Любой')}</option>
                <option value="8">{t('От 8.0')}</option>
                <option value="8.5">{t('От 8.5')}</option>
                <option value="9">{t('От 9.0')}</option>
              </select>
            </label>
          )}
          <label>
            {t('Год выхода')}
            <select
              value={params.get('year') || ''}
              onChange={(event) => set('year', event.target.value)}
            >
              <option value="">{t('Все годы')}</option>
              <option value="2020">{t('С 2020')}</option>
              <option value="2010">{t('С 2010')}</option>
              <option value="2000">{t('С 2000')}</option>
            </select>
          </label>
        </div>
      )}
    </>
  );
}

function FilmIndex({
  items,
  library,
  toggleLibrary,
}: Pick<BrowseProps, 'library' | 'toggleLibrary'> & { items: Show[] }) {
  const [focus, setFocus] = useState('');
  const current = items.find((show) => show.id === focus) ?? items[0];
  const index = items.indexOf(current);
  const episode = current.episodes.find((e) => e.availability === 'available');
  const change = (step: number) => setFocus(items[(index + step + items.length) % items.length].id);
  return (
    <div className="film-index">
      <div className="contact-print">
        <Link to={'/title/' + current.id} aria-label={t('Подробнее о «') + current.title + '»'}>
          <Artwork
            key={current.id}
            priority
            src={current.backdrop}
            sizes="(min-width:1600px) 795px, 52vw"
          />
        </Link>
        <div className="contact-caption">
          <span>
            {String(index + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
          </span>
          <span>
            {current.originalTitle || current.title} · {current.year}
          </span>
          {items.length > 1 && (
            <>
              <button aria-label={t('Предыдущий кадр')} onClick={() => change(-1)}>
                <ChevronLeft size={19} />
              </button>
              <button aria-label={t('Следующий кадр')} onClick={() => change(1)}>
                <ChevronRight size={19} />
              </button>
            </>
          )}
        </div>
        <div className="contact-info">
          <h2>
            <Link to={'/title/' + current.id}>{current.title}</Link>
          </h2>
          {episode && (
            <Link
              className="contact-play"
              aria-label={t('Смотреть «') + current.title + '»'}
              to={
                '/watch/' +
                current.id +
                '?season=' +
                episode.season +
                '&episode=' +
                episode.episode +
                '&autoplay=1'
              }
            >
              <Play fill="currentColor" size={20} />
            </Link>
          )}
        </div>
        <p>{current.description}</p>
      </div>
      <div className="film-register">
        {items.map((show, i) => {
          const saved = library.includes(show.id);
          return (
            <article
              className="poster-card register-line"
              key={show.id}
              data-current={current === show}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setFocus(show.id);
              }}
              onFocus={() => setFocus(show.id)}
            >
              <Link
                aria-label={t('Открыть {title}', { title: show.title })}
                to={'/title/' + show.id}
              >
                <span className="register-number">{String(i + 1).padStart(2, '0')}</span>
                <Artwork src={show.backdrop} sizes="115px" />
                <span className="register-title">
                  {show.title}
                  <small>
                    {show.year}
                    {show.genres[0] && '  ·  ' + show.genres[0]}
                  </small>
                </span>
                <span className="register-runtime">
                  {!playable(show)
                    ? t('Без видео')
                    : show.type === 'series'
                      ? countLabel(show.seasons, [t('сезон'), t('сезона'), t('сезонов')])
                      : show.duration + ' ' + t('мин')}
                </span>
              </Link>
              <button
                type="button"
                aria-pressed={saved}
                data-save-hint={saved ? t('Убрать из коллекции') : t('Добавить в коллекцию')}
                aria-label={
                  saved
                    ? t('Убрать {title} из коллекции', { title: show.title })
                    : t('Добавить {title} в коллекцию', { title: show.title })
                }
                onClick={() => toggleLibrary(show.id)}
              >
                <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function CatalogPage({
  library,
  toggleLibrary,
  latest = false,
}: BrowseProps & { latest?: boolean }) {
  const { catalog, loading, error, refresh, index } = useCatalog();
  const [params, setParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = params.get('q') || '';
  const deferred = useDeferredValue(query);
  const type = params.get('type') || 'all';
  const mixedAvailability = catalog.some(playable) && catalog.some((f) => !playable(f));
  const hasScores = catalog.some((f) => f.rating > 0);
  const play = params.get('play') === '1' && catalog.some((f) => !playable(f));
  const requestedGenre = params.get('genre') || '';
  const genre = index.genres.get(requestedGenre) ?? requestedGenre;
  const match = useMemo(() => index.find(deferred), [index, deferred]);
  const rating = Number(params.get('rating') || 0);
  const year = Number(params.get('year') || 0);
  const sort = params.get('sort') || (latest ? 'new' : 'available');
  const requestedPage = Math.max(1, Math.floor(Number(params.get('page')) || 1));
  const genres = useMemo(() => [...new Set(catalog.flatMap((show) => show.genres))], [catalog]);
  const filtered = useMemo(
    () =>
      catalog
        .filter(
          (show) =>
            (!play || playable(show)) &&
            (type === 'all' || show.type === type) &&
            (!genre || show.genres.some((g) => (index.genres.get(g) ?? g) === genre)) &&
            show.rating >= (Number.isFinite(rating) ? rating : 0) &&
            show.year >= (Number.isFinite(year) ? year : 0) &&
            match(show),
        )
        .sort((a, b) =>
          sort === 'available'
            ? Number(playable(b)) - Number(playable(a)) || b.rating - a.rating
            : sort === 'new'
              ? b.year - a.year
              : sort === 'name'
                ? a.title.localeCompare(b.title, getLanguage())
                : b.rating - a.rating,
        ),
    [catalog, type, genre, rating, year, sort, match, play, index],
  );
  const maxPage = Math.max(1, Math.ceil(filtered.length / 24));
  const page = Math.min(requestedPage, maxPage);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== 'all' && value !== '0') next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: key === 'q' });
  };
  const reset = () => {
    setParams(params.has('view') ? { view: params.get('view')! } : {});
    setFiltersOpen(false);
  };
  const grid = params.get('view') === 'grid';
  const rows = params.get('view') === 'list';
  const history = useHistory();
  const pageItems = filtered.slice((page - 1) * 24, page * 24);
  const activeFilters = Boolean(play || query || genre || type !== 'all' || rating || year);
  return (
    <div
      className="page-container catalog-page"
      data-filtering={filtersOpen || !!genre}
      data-filtered={activeFilters}
    >
      <div className="catalog-toolbar">
        <h1>{latest ? t('Новинки') : t('Каталог')}</h1>
        <div className="segmented" aria-label={t('Тип контента')}>
          {[
            ['all', t('Всё')],
            ['series', t('Сериалы')],
            ['movie', t('Фильмы')],
          ].map(([value, title]) => (
            <button
              type="button"
              key={value}
              className={type === value ? 'active' : ''}
              aria-pressed={type === value}
              onClick={() => update('type', value)}
            >
              {title}
            </button>
          ))}
        </div>
        <div className="catalog-switch">
          <button
            type="button"
            aria-label={t('Кадры')}
            aria-pressed={!grid && !rows}
            onClick={() => update('view', '')}
          >
            <GalleryHorizontal size={20} />
          </button>
          <button
            type="button"
            aria-label={t('Список с кадрами')}
            aria-pressed={rows}
            onClick={() => update('view', 'list')}
          >
            <List size={20} />
          </button>
          <button
            type="button"
            aria-label={t('Сетка постеров')}
            aria-pressed={grid}
            onClick={() => update('view', 'grid')}
          >
            <LayoutGrid size={19} />
          </button>
          <button
            type="button"
            className="cycle-view"
            aria-label={grid ? t('Список с кадрами') : rows ? t('Кадры') : t('Сетка постеров')}
            onClick={() => update('view', grid ? 'list' : rows ? '' : 'grid')}
          >
            {grid ? (
              <List size={20} />
            ) : rows ? (
              <GalleryHorizontal size={20} />
            ) : (
              <LayoutGrid size={19} />
            )}
          </button>
        </div>
        <button
          type="button"
          className={`btn btn-secondary filter-button ${filtersOpen ? 'selected' : ''}`}
          data-hint
          aria-label={t('Фильтры')}
          aria-expanded={filtersOpen}
          aria-controls="catalog-filters"
          onClick={() => setFiltersOpen((value) => !value)}
        >
          <SlidersHorizontal size={20} />
          {(rating > 0 || year > 0) && (
            <span className="filter-count">{Number(rating > 0) + Number(year > 0)}</span>
          )}
        </button>
      </div>
      <CatalogFilters params={params} set={update} genres={genres} expanded={filtersOpen} />
      <div className="results-heading">
        <span role="status">
          {countLabel(filtered.length, [t('результат'), t('результата'), t('результатов')])}
          {activeFilters && filtered.length > 0 && (
            <button type="button" className="text-button" onClick={reset}>
              {t('Сбросить')}
              <X size={14} />
            </button>
          )}
        </span>
        {(mixedAvailability || play) && (
          <label className="playable-toggle">
            <input
              type="checkbox"
              checked={play}
              onChange={(e) => update('play', e.target.checked ? '1' : '')}
            />{' '}
            {t('С видео')}
          </label>
        )}
        <label>
          {t('Сортировка')}
          <select
            aria-label={t('Сортировка')}
            value={sort}
            onChange={(event) => update('sort', event.target.value)}
          >
            <option value="available">
              {mixedAvailability ? t('Сначала с видео') : t('По умолчанию')}
            </option>
            {(hasScores || sort === 'rating') && <option value="rating">{t('По рейтингу')}</option>}
            <option value="new">{t('Сначала новые')}</option>
            <option value="name">{t('По названию')}</option>
          </select>
        </label>
      </div>
      {loading ? (
        <PageSkeleton />
      ) : error ? (
        <LoadError retry={refresh} />
      ) : filtered.length ? (
        <div aria-busy={query !== deferred}>
          {!grid && !rows ? (
            <div className="film-prints">
              {pageItems.map((show, i) => (
                <FilmPrint
                  key={show.id}
                  show={show}
                  priority={i < 2}
                  saved={library.includes(show.id)}
                  toggle={toggleLibrary}
                  resume={history.find(
                    (entry) => entry.showId === show.id && entry.progress < 98 && !entry.completed,
                  )}
                />
              ))}
            </div>
          ) : rows ? (
            <FilmIndex items={pageItems} library={library} toggleLibrary={toggleLibrary} />
          ) : (
            <div className="poster-grid catalog-grid">
              {pageItems.map((show) => (
                <PosterCard
                  key={show.id}
                  show={show}
                  library={library}
                  toggleLibrary={toggleLibrary}
                />
              ))}
            </div>
          )}
          {maxPage > 1 && (
            <nav className="pagination" aria-label={t('Страницы каталога')}>
              <button
                className="btn btn-secondary"
                disabled={page === 1}
                onClick={() => update('page', String(page - 1))}
              >
                <ChevronLeft size={18} />
                {t('Назад')}
              </button>
              <span>
                {page} {t('из')} {maxPage}
              </span>
              <button
                className="btn btn-secondary"
                disabled={page === maxPage}
                onClick={() => update('page', String(page + 1))}
              >
                {t('Далее')}
                <ChevronRight size={18} />
              </button>
            </nav>
          )}
        </div>
      ) : (
        <div className="empty-state">
          <Search size={32} />
          <h2>{t('Ничего не найдено')}</h2>
          <p>{t('Измени запрос или сбрось фильтры.')}</p>
          <button className="btn btn-secondary" onClick={reset}>
            {t('Сбросить фильтры')}
          </button>
        </div>
      )}
    </div>
  );
}

function PickStack({
  films,
  onPick,
  later,
}: {
  films: Show[];
  onPick: (id: string) => void;
  later: boolean;
}) {
  const [start, setStart] = useState(0);
  const initial = useRef<number | null>(null);
  const swipe = useRef(false);
  if (!films.length) return null;
  const change = (n: number) => setStart((pos) => (pos + n + films.length) % films.length);
  const cards = films.slice(0, 3).map((_, i) => films[(start + i) % films.length]);
  const top = cards[0];
  return (
    <div
      className="pick-stack"
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          change(e.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
    >
      <div
        className="pick-preview"
        onPointerDown={(e) => {
          initial.current = e.clientX;
          swipe.current = false;
        }}
        onPointerCancel={() => {
          initial.current = null;
        }}
        onPointerUp={(e) => {
          if (initial.current !== null && Math.abs(e.clientX - initial.current) > 45) {
            swipe.current = true;
            change(e.clientX > initial.current ? -1 : 1);
          }
          initial.current = null;
        }}
      >
        <Patron pose="curls" />
        {cards.map((film, i) => (
          <div key={film.id} className="pick-layer" data-level={i}>
            <Artwork src={film.backdrop} draggable={false} sizes="(max-width:750px) 100vw, 50vw" />
          </div>
        ))}
        <Link
          to={'/title/' + top.id}
          draggable={false}
          onClick={(e) => {
            if (swipe.current && e.detail > 0) e.preventDefault();
            swipe.current = false;
          }}
          aria-label={t('Подробнее о «') + top.title + '»'}
        />
      </div>
      <div className="pick-tools">
        <div aria-live="polite">
          <strong>{top.title}</strong>
          <small>
            {top.year} · {top.genres[0]}
          </small>
        </div>
        {cards.length > 1 && (
          <>
            <button aria-label={t('Предыдущая рекомендация')} onClick={() => change(-1)}>
              <ChevronLeft size={20} />
            </button>
            <button aria-label={t('Следующая рекомендация')} onClick={() => change(1)}>
              <ChevronRight size={20} />
            </button>
          </>
        )}
        <button
          className="pick-save"
          aria-label={
            later
              ? t('Смотреть позже ·') + ' ' + top.title
              : t('Добавить') + ' ' + top.title + ' ' + t('в коллекцию')
          }
          onClick={() => onPick(top.id)}
        >
          <Bookmark size={19} />
        </button>
      </div>
    </div>
  );
}

export function LibraryPage({ library, toggleLibrary, notify }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const [type, setType] = useState('all');
  const { list, toggle } = useWatchlist();
  const queue = (id: string) => {
    try {
      toggle(id);
    } catch {
      notify(t('Не удалось обновить список'));
    }
  };
  const [later, setLater] = useState(false);
  const saved = catalog.filter((show) => (later ? list : library).includes(show.id));
  const filtered = saved.filter((show) => type === 'all' || show.type === type);
  const shelf = useRef<HTMLDivElement>(null);
  const history = useHistory();
  function remove(id: string) {
    const active = document.activeElement;
    if (active?.matches('.save-small:focus-visible') && shelf.current?.contains(active)) {
      // Move off a disappearing button and avoid deleting a second film on repeated Enter.
      const index = filtered.findIndex((film) => film.id === id);
      const cards = shelf.current.querySelectorAll<HTMLElement>('.poster-art > a');
      const fallback = shelf.current.querySelector<HTMLElement>(
        filtered.length === 1 && saved.length > 1
          ? '.library-nav button'
          : '.programme-menu button[aria-pressed=true]',
      );
      (cards[index + 1] ?? cards[index - 1] ?? fallback)?.focus({ preventScroll: true });
    }
    (later ? queue : toggleLibrary)(id);
  }
  return (
    <div ref={shelf} className="page-container programme library-page">
      <div className="programme-menu">
        <h1>{t('Моя коллекция')}</h1>
        <div>
          <button
            aria-pressed={!later}
            onClick={() => {
              setLater(false);
              setType('all');
            }}
          >
            <span className="library-menu-label">
              <Bookmark size={18} aria-hidden="true" />
              {t('Избранное')}
            </span>
            <span className="library-count">{library.length}</span>
          </button>
          <button
            aria-pressed={later}
            onClick={() => {
              setLater(true);
              setType('all');
            }}
          >
            <span className="library-menu-label">
              <Clock size={18} aria-hidden="true" />
              {t('Смотреть позже')}
            </span>
            <span className="library-count">{list.length}</span>
          </button>
        </div>
        <Link to="/history">
          <Clock size={18} />
          {t('История просмотра')}
          <ArrowRight size={16} className="library-history-arrow" aria-hidden="true" />
        </Link>
      </div>
      <div className="programme-results">
        {(new Set(saved.map((show) => show.type)).size > 1 || type !== 'all') && (
          <div className="library-nav segmented" aria-label={t('Тип сохранённого контента')}>
            {[
              ['all', t('Всё')],
              ['series', t('Сериалы')],
              ['movie', t('Фильмы')],
            ].map(([value, title]) => (
              <button
                type="button"
                aria-pressed={type === value}
                className={type === value ? 'active' : ''}
                key={value}
                onClick={() => setType(value)}
              >
                {title}
              </button>
            ))}
          </div>
        )}
        {loading ? (
          <PageSkeleton />
        ) : error ? (
          <LoadError retry={refresh} />
        ) : filtered.length ? (
          <div className="poster-grid catalog-grid">
            {filtered.map((show) => (
              <PosterCard
                key={show.id}
                show={show}
                later={later}
                landscape
                resume={history.find(
                  (entry) => entry.showId === show.id && !entry.completed && entry.progress < 98,
                )}
                library={later ? list : library}
                toggleLibrary={remove}
              />
            ))}
          </div>
        ) : saved.length ? (
          <EmptyState
            title={t('В этой категории пока пусто')}
            description={t('Измени фильтр или посмотри другие фильмы.')}
          />
        ) : (
          <>
            <h2>{later ? t('Смотреть позже') : t('Собери свою коллекцию')}</h2>
            <p className="shelf-intro">
              {later
                ? t('Добавь фильм в очередь с помощью закладки.')
                : t('Нажми на закладку, чтобы добавить фильм в избранное.')}
            </p>
            <PickStack
              films={catalog.filter(playable)}
              later={later}
              onPick={later ? queue : toggleLibrary}
            />
            {!catalog.some(playable) && (
              <Link className="btn btn-secondary" to="/catalog">
                {t('Открыть каталог')} <ArrowRight size={17} />
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function HistoryPage({ notify }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const history = useHistory();
  const [confirm, setConfirm] = useState(false);
  const rows = history.filter((entry) => catalog.some((show) => show.id === entry.showId));
  const clear = () => {
    try {
      clearHistory();
      setConfirm(false);
      notify(t('История очищена'));
    } catch {
      notify(t('Не удалось очистить историю. Попробуй ещё раз.'));
    }
  };
  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <h1>{t('История просмотра')}</h1>
          <p>{t('Твои фильмы, сериалы и сохранённая позиция')}</p>
        </div>
        {history.length > 0 && (
          <button className="btn btn-secondary" onClick={() => setConfirm(true)}>
            <Trash2 size={18} />
            {t('Очистить')}
          </button>
        )}
      </div>
      {loading ? (
        <PageSkeleton />
      ) : error ? (
        <LoadError retry={refresh} />
      ) : rows.length ? (
        <div className="history-list">
          {rows.map((entry) => {
            const show = catalog.find((item) => item.id === entry.showId)!;
            return (
              <article className="history-item" key={entry.showId}>
                <Link
                  className="history-art"
                  to={`/watch/${show.id}?season=${entry.season}&episode=${entry.episode}`}
                  aria-label={t('Продолжить {title}', { title: show.title })}
                >
                  <Artwork src={show.backdrop} sizes="240px" />
                  <Play fill="currentColor" size={26} />
                </Link>
                <div className="history-copy">
                  <Link to={`/title/${show.id}`}>
                    <h2>{show.title}</h2>
                  </Link>
                  <p>
                    {show.type === 'series'
                      ? t('{season} сезон, {episode} серия', {
                          season: entry.season,
                          episode: entry.episode + 1,
                        })
                      : t('Фильм')}
                    <span>
                      {new Intl.DateTimeFormat(getLanguage(), {
                        day: 'numeric',
                        month: 'long',
                      }).format(entry.updatedAt)}
                    </span>
                  </p>
                  <div
                    className="thin-progress"
                    role="progressbar"
                    aria-label={t('Просмотрено')}
                    aria-valuenow={Math.round(entry.progress)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <i style={{ width: `${entry.progress}%` }} />
                  </div>
                  <small>
                    {entry.completed
                      ? t('Просмотрено')
                      : entry.currentTime !== undefined && entry.duration
                        ? t('{time} из {duration}', {
                            time: formatTime(entry.currentTime),
                            duration: formatTime(entry.duration),
                          })
                        : t('{percent}% просмотрено', { percent: Math.round(entry.progress) })}
                  </small>
                </div>
                <Link
                  className="btn btn-secondary"
                  to={`/watch/${show.id}?season=${entry.season}&episode=${entry.episode}`}
                >
                  {entry.completed ? (
                    <RotateCw size={17} />
                  ) : (
                    <Play size={17} fill="currentColor" />
                  )}
                  <span>{entry.completed ? t('Сначала') : t('Продолжить')}</span>
                </Link>
                <button
                  className="icon-btn"
                  aria-label={t('Удалить {title} из истории', { title: show.title })}
                  onClick={() => {
                    try {
                      removeHistory(show.id);
                    } catch {
                      notify(t('Не удалось изменить историю'));
                    }
                  }}
                >
                  <X size={19} />
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={t('Просмотров пока нет')}
          description={t('Здесь появятся фильмы и серии, которые ты начал смотреть.')}
        />
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        label={t('Очистить историю просмотра')}
        className="confirm-dialog"
      >
        <div className="dialog-heading">
          <h2>{t('Очистить историю?')}</h2>
          <button className="icon-btn" aria-label={t('Закрыть')} onClick={() => setConfirm(false)}>
            <X size={20} />
          </button>
        </div>
        <p>{t('Сохранённые позиции просмотра будут удалены. Коллекция останется на месте.')}</p>
        <div className="dialog-actions">
          <button className="btn btn-secondary" onClick={() => setConfirm(false)}>
            {t('Отмена')}
          </button>
          <button className="btn btn-danger" onClick={clear}>
            {t('Очистить историю')}
          </button>
        </div>
      </Dialog>
    </div>
  );
}

const collections = [
  {
    id: 'short',
    title: 'Пока закипает чайник',
    description: 'До десяти минут',
    include: (s: Show) => s.duration <= 10,
  },
  {
    id: 'animation',
    title: 'Без единого слова',
    description: 'Кино без диалогов',
    include: (s: Show) => ['spring', 'big-buck-bunny', 'caminandes'].includes(s.id),
  },
  {
    id: 'space',
    title: 'Железо и люди',
    description: 'Роботы, машины и их создатели',
    include: (s: Show) =>
      ['charge', 'tears-of-steel', 'elephants-dream', 'interstellar'].includes(s.id),
  },
  {
    id: 'fantasy',
    title: 'Есть драконы?',
    description: 'Фэнтези',
    include: (s: Show) => s.genres.includes(t('Фэнтези')),
  },
];

export function CollectionsPage({ library, toggleLibrary }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const [params, setParams] = useSearchParams();
  const active = collections.find((item) => item.id === params.get('collection')) || collections[0];
  const items = catalog
    .filter(active.include)
    .sort((a, b) => Number(playable(b)) - Number(playable(a)));
  return (
    <div className="page-container programme collections-page">
      <div className="programme-menu">
        <h1>{t('Подборки')}</h1>
        <div role="group" aria-label={t('Выбрать подборку')}>
          {collections.map((collection) => (
            <button
              type="button"
              key={collection.id}
              aria-pressed={active.id === collection.id}
              onClick={() => setParams({ collection: collection.id })}
            >
              <span>
                {t(collection.title)}
                <small>{t(collection.description)}</small>
              </span>
              <span className="collection-preview" aria-hidden="true">
                {catalog
                  .filter(collection.include)
                  .slice(0, 2)
                  .map((f) => (
                    <Artwork key={f.id} src={f.poster} sizes="36px" alt="" />
                  ))}
                <ArrowRight size={18} />
              </span>
            </button>
          ))}
        </div>
      </div>
      <div key={active.id} className="programme-results" aria-label={t(active.title)} role="region">
        {loading ? (
          <PageSkeleton />
        ) : error ? (
          <LoadError retry={refresh} />
        ) : items.length ? (
          <div className="poster-grid catalog-grid">
            {items.map((show) => (
              <PosterCard
                key={show.id}
                show={show}
                library={library}
                toggleLibrary={toggleLibrary}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            title={t('Пока нет подходящих фильмов')}
            description={t('Выбери другую подборку или открой каталог.')}
          />
        )}
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="page-container">
      <EmptyState
        title={t('Страница не найдена')}
        description={t('Проверь адрес или вернись на главную.')}
        to="/"
        label={t('На главную')}
      />
    </div>
  );
}

export function PersonPage({ library, toggleLibrary }: BrowseProps) {
  const { name } = useParams();
  const { index } = useCatalog();
  const original = index.people.get(name ?? '') ?? name;
  const same = (value: string) => (index.people.get(value) ?? value) === original;
  const { catalog, loading, error, refresh } = useCatalog();
  if (loading) return <PageSkeleton />;
  if (error) return <LoadError retry={refresh} />;
  const display = catalog.flatMap((s) => [...s.cast, ...(s.directors ?? [])]).find(same) ?? name;
  const groups = [
    { label: t('Режиссура'), shows: catalog.filter((s) => s.directors?.some(same)) },
    { label: t('В ролях'), shows: catalog.filter((s) => s.cast.some(same)) },
  ];
  return (
    <section className="page-container person-page">
      <Link to="/catalog" className="text-button">
        {t('Каталог')}
      </Link>
      <h1>{display}</h1>
      {groups.every((g) => !g.shows.length) && <p>{t('В каталоге пока нет работ.')}</p>}
      {groups
        .filter((g) => g.shows.length)
        .map((g) => (
          <MediaRail title={g.label} key={g.label}>
            {g.shows.map((show) => (
              <PosterCard
                key={show.id}
                show={show}
                library={library}
                toggleLibrary={toggleLibrary}
              />
            ))}
          </MediaRail>
        ))}
    </section>
  );
}
