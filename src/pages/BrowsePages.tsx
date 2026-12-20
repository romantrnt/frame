import { PlayLabel } from '../components/Resume';
import { Lettering, Projection } from '../components/Projection';
import { Projectionist, Moviegoer, Patron } from '../components/Projectionist';
import { useDeferredValue, useRef, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useSearchParams, useParams } from 'react-router-dom';
import {
  Play,
  ArrowRight,
  SlidersHorizontal,
  LayoutGrid,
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
        aria-label={`Продолжить ${show.title}`}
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
          <span className="time-left">{formatTime(secondsLeft)} осталось</span>
        )}
        <span
          className="continue-progress"
          role="progressbar"
          aria-label="Просмотрено"
          aria-valuenow={Math.round(entry.progress)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${Math.min(100, entry.progress)}%`, background: show.color }} />
        </span>
      </Link>
      <button
        className="continue-remove icon-btn"
        aria-label={`Убрать ${show.title} из истории`}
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
            {entry.season} сезон, {entry.episode + 1} серия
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

export function HomePage({ library, toggleLibrary, notify }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const [activeId, setActiveId] = useState('spring');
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
      if (e.code === 'KeyR') {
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
          title="В каталоге пока пусто"
          description="Добавленные фильмы и сериалы появятся здесь."
          to="/admin"
          label="Управление каталогом"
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
      notify('Не удалось изменить историю. Попробуй ещё раз.');
    }
  };
  return (
    <>
      <section className="screening-room" aria-label={hero.title}>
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
              aria-label={'Показать ' + show.title}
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
                  aria-label={'Выбрать «' + show.title + '» по кадру ' + (i + 1)}
                  title={show.title}
                >
                  <Artwork src={'/films/still-' + still + '.webp'} sizes="185px" />
                </button>
              );
            })}
        </div>
        <div className="screening-focus">
          {featured.length > 1 ? (
            <button
              className="random-pick"
              aria-label="Выбрать случайный фильм"
              title="Случайный выбор · R"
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
                ? countLabel(hero.seasons, ['сезон', 'сезона', 'сезонов'])
                : hero.duration + ' мин'}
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
              <span className="unavailable-film">Видео недоступно</span>
            )}
            <Moviegoer right />
          </div>
          <div className="screening-links">
            <Link to={'/title/' + hero.id}>
              {hero.type === 'series' ? 'О сериале' : 'О фильме'}
            </Link>
            <button
              type="button"
              title="Сохранить · S"
              aria-label={saved ? 'Убрать из коллекции' : 'Добавить в коллекцию'}
              aria-pressed={saved}
              onClick={() => toggleLibrary(hero.id)}
            >
              <Bookmark size={14} fill={saved ? 'currentColor' : 'none'} />
              {saved ? 'В коллекции' : 'В коллекцию'}
            </button>
          </div>
        </div>
      </section>
      <div className="home-body">
        {continuation.length > 0 && (
          <MediaRail
            title="Продолжить просмотр"
            to="/history"
            label="История"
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
          <section className="now-playing" aria-label="Смотреть сейчас">
            {(library.length > 0 || history.length > 0 || list.length > 0) && (
              <SectionHead title="Для тебя" to="/catalog?play=1" label="Все доступные" />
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
            <SectionHead title="Миры сериалов" />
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
            title="Ещё в каталоге"
            to="/catalog?type=movie"
            label="Все фильмы"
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
  return (
    <>
      <div className="genre-chips" aria-label="Жанр">
        {['Все жанры', ...genres].map((genre) => (
          <button
            type="button"
            key={genre}
            className={`chip ${(params.get('genre') || 'Все жанры') === genre ? 'selected' : ''}`}
            aria-pressed={(params.get('genre') || 'Все жанры') === genre}
            onClick={() => set('genre', genre === 'Все жанры' ? '' : genre)}
          >
            {genre}
          </button>
        ))}
      </div>
      {expanded && (
        <div className="expanded-filters" id="catalog-filters">
          <label>
            Рейтинг
            <select
              value={params.get('rating') || '0'}
              onChange={(event) => set('rating', event.target.value)}
            >
              <option value="0">Любой</option>
              <option value="8">От 8.0</option>
              <option value="8.5">От 8.5</option>
              <option value="9">От 9.0</option>
            </select>
          </label>
          <label>
            Год выхода
            <select
              value={params.get('year') || ''}
              onChange={(event) => set('year', event.target.value)}
            >
              <option value="">Все годы</option>
              <option value="2020">С 2020</option>
              <option value="2010">С 2010</option>
              <option value="2000">С 2000</option>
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
        <Link to={'/title/' + current.id} aria-label={'Подробнее о «' + current.title + '»'}>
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
              <button aria-label="Предыдущий кадр" onClick={() => change(-1)}>
                <ChevronLeft size={19} />
              </button>
              <button aria-label="Следующий кадр" onClick={() => change(1)}>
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
              aria-label={'Смотреть «' + current.title + '»'}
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
              <Link aria-label={'Открыть ' + show.title} to={'/title/' + show.id}>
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
                    ? 'Без видео'
                    : show.type === 'series'
                      ? countLabel(show.seasons, ['сезон', 'сезона', 'сезонов'])
                      : show.duration + ' мин'}
                </span>
              </Link>
              <button
                type="button"
                aria-pressed={saved}
                aria-label={
                  saved
                    ? 'Убрать ' + show.title + ' из коллекции'
                    : 'Добавить ' + show.title + ' в коллекцию'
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
  const { catalog, loading, error, refresh } = useCatalog();
  const [params, setParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = params.get('q') || '';
  const deferred = useDeferredValue(query);
  const type = params.get('type') || 'all';
  const play = params.get('play') === '1';
  const genre = params.get('genre') || '';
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
            (!genre || show.genres.includes(genre)) &&
            show.rating >= (Number.isFinite(rating) ? rating : 0) &&
            show.year >= (Number.isFinite(year) ? year : 0) &&
            `${show.title} ${show.originalTitle} ${show.cast.join(' ')} ${show.directors?.join(' ') || ''}`
              .toLocaleLowerCase('ru')
              .replaceAll('ё', 'е')
              .includes(deferred.toLocaleLowerCase('ru').replaceAll('ё', 'е')),
        )
        .sort((a, b) =>
          sort === 'available'
            ? Number(playable(b)) - Number(playable(a)) || b.rating - a.rating
            : sort === 'new'
              ? b.year - a.year
              : sort === 'name'
                ? a.title.localeCompare(b.title, 'ru')
                : b.rating - a.rating,
        ),
    [catalog, type, genre, rating, year, sort, deferred, play],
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
    setParams({});
    setFiltersOpen(false);
  };
  const grid = params.get('view') === 'grid';
  const pageItems = filtered.slice((page - 1) * 24, page * 24);
  const activeFilters = Boolean(play || query || genre || type !== 'all' || rating || year);
  return (
    <div className="page-container catalog-page">
      <div className="catalog-toolbar">
        <h1>{latest ? 'Новинки' : 'Каталог'}</h1>
        <div className="segmented" aria-label="Тип контента">
          {[
            ['all', 'Всё'],
            ['series', 'Сериалы'],
            ['movie', 'Фильмы'],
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
        <div className="catalog-search">
          <Search size={19} />
          <input
            type="search"
            aria-label="Поиск в каталоге"
            placeholder="Название или актёр"
            value={query}
            maxLength={200}
            onChange={(event) => update('q', event.target.value)}
          />
          {query && (
            <button
              className="icon-btn"
              aria-label="Очистить поиск в каталоге"
              onClick={() => update('q', '')}
            >
              <X size={17} />
            </button>
          )}
        </div>
        <button
          type="button"
          className={`btn btn-secondary filter-button ${filtersOpen ? 'selected' : ''}`}
          aria-expanded={filtersOpen}
          aria-controls="catalog-filters"
          onClick={() => setFiltersOpen((value) => !value)}
        >
          <SlidersHorizontal size={19} />
          Фильтры
          {(rating > 0 || year > 0) && (
            <span className="filter-count">{Number(rating > 0) + Number(year > 0)}</span>
          )}
        </button>
      </div>
      <CatalogFilters params={params} set={update} genres={genres} expanded={filtersOpen} />
      <div className="results-heading">
        <span role="status">
          {countLabel(filtered.length, ['результат', 'результата', 'результатов'])}
          {activeFilters && (
            <button type="button" className="text-button" onClick={reset}>
              Сбросить
              <X size={14} />
            </button>
          )}
        </span>
        <label className="playable-toggle">
          <input
            type="checkbox"
            checked={play}
            onChange={(e) => update('play', e.target.checked ? '1' : '')}
          />{' '}
          С видео
        </label>
        <label>
          Сортировка
          <select
            aria-label="Сортировка"
            value={sort}
            onChange={(event) => update('sort', event.target.value)}
          >
            <option value="available">Сначала с видео</option>
            <option value="rating">По рейтингу</option>
            <option value="new">Сначала новые</option>
            <option value="name">По названию</option>
          </select>
        </label>
        <div className="catalog-switch">
          <button
            type="button"
            aria-label="Список с кадрами"
            aria-pressed={!grid}
            onClick={() => update('view', '')}
          >
            <List size={20} />
          </button>
          <button
            type="button"
            aria-label="Сетка постеров"
            aria-pressed={grid}
            onClick={() => update('view', 'grid')}
          >
            <LayoutGrid size={19} />
          </button>
        </div>
      </div>
      {loading ? (
        <PageSkeleton />
      ) : error ? (
        <LoadError retry={refresh} />
      ) : filtered.length ? (
        <div aria-busy={query !== deferred}>
          {!grid ? (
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
            <nav className="pagination" aria-label="Страницы каталога">
              <button
                className="btn btn-secondary"
                disabled={page === 1}
                onClick={() => update('page', String(page - 1))}
              >
                <ChevronLeft size={18} />
                Назад
              </button>
              <span>
                {page} из {maxPage}
              </span>
              <button
                className="btn btn-secondary"
                disabled={page === maxPage}
                onClick={() => update('page', String(page + 1))}
              >
                Далее
                <ChevronRight size={18} />
              </button>
            </nav>
          )}
        </div>
      ) : (
        <div className="empty-state">
          <Search size={32} />
          <h2>Ничего не найдено</h2>
          <p>Измени запрос или сбрось фильтры.</p>
          <button className="btn btn-secondary" onClick={reset}>
            Сбросить фильтры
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
          aria-label={'Подробнее о «' + top.title + '»'}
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
            <button aria-label="Предыдущая рекомендация" onClick={() => change(-1)}>
              <ChevronLeft size={20} />
            </button>
            <button aria-label="Следующая рекомендация" onClick={() => change(1)}>
              <ChevronRight size={20} />
            </button>
          </>
        )}
        <button
          className="pick-save"
          aria-label={
            later ? 'Смотреть позже · ' + top.title : 'Добавить ' + top.title + ' в коллекцию'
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
      notify('Не удалось обновить список');
    }
  };
  const [later, setLater] = useState(false);
  const saved = catalog.filter((show) => (later ? list : library).includes(show.id));
  const filtered = saved.filter((show) => type === 'all' || show.type === type);
  return (
    <div className="page-container programme">
      <div className="programme-menu">
        <h1>Моя коллекция</h1>
        <div>
          <button
            aria-pressed={!later}
            onClick={() => {
              setLater(false);
              setType('all');
            }}
          >
            Избранное <span>{library.length}</span>
          </button>
          <button
            aria-pressed={later}
            onClick={() => {
              setLater(true);
              setType('all');
            }}
          >
            Смотреть позже <span>{list.length}</span>
          </button>
        </div>
        <Link to="/history">
          <Clock size={18} />
          История просмотра
        </Link>
      </div>
      <div className="programme-results">
        {saved.length > 0 && (
          <div className="library-nav segmented" aria-label="Тип сохранённого контента">
            {[
              ['all', 'Всё'],
              ['series', 'Сериалы'],
              ['movie', 'Фильмы'],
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
                library={later ? list : library}
                toggleLibrary={later ? queue : toggleLibrary}
              />
            ))}
          </div>
        ) : saved.length ? (
          <EmptyState
            title="В этой категории пока пусто"
            description="Измени фильтр или посмотри другие фильмы."
          />
        ) : (
          <>
            <h2>{later ? 'Смотреть позже' : 'Собери свою коллекцию'}</h2>
            <p className="shelf-intro">
              {later
                ? 'Добавь фильм в очередь с помощью закладки.'
                : 'Нажми на закладку, чтобы добавить фильм в избранное.'}
            </p>
            <PickStack
              films={catalog.filter(playable)}
              later={later}
              onPick={later ? queue : toggleLibrary}
            />
            <Link className="btn btn-secondary" to="/catalog">
              Открыть каталог <ArrowRight size={17} />
            </Link>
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
      notify('История очищена');
    } catch {
      notify('Не удалось очистить историю. Попробуй ещё раз.');
    }
  };
  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <h1>История просмотра</h1>
          <p>Твои фильмы, сериалы и сохранённая позиция</p>
        </div>
        {history.length > 0 && (
          <button className="btn btn-secondary" onClick={() => setConfirm(true)}>
            <Trash2 size={18} />
            Очистить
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
                  aria-label={`Продолжить ${show.title}`}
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
                      ? `${entry.season} сезон, ${entry.episode + 1} серия`
                      : 'Фильм'}
                    <span>
                      {new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' }).format(
                        entry.updatedAt,
                      )}
                    </span>
                  </p>
                  <div
                    className="thin-progress"
                    role="progressbar"
                    aria-label="Просмотрено"
                    aria-valuenow={Math.round(entry.progress)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <i style={{ width: `${entry.progress}%` }} />
                  </div>
                  <small>
                    {entry.completed
                      ? 'Просмотрено'
                      : entry.currentTime !== undefined && entry.duration
                        ? `${formatTime(entry.currentTime)} из ${formatTime(entry.duration)}`
                        : `${Math.round(entry.progress)}% просмотрено`}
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
                  <span>{entry.completed ? 'Сначала' : 'Продолжить'}</span>
                </Link>
                <button
                  className="icon-btn"
                  aria-label={`Удалить ${show.title} из истории`}
                  onClick={() => {
                    try {
                      removeHistory(show.id);
                    } catch {
                      notify('Не удалось изменить историю');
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
          title="Просмотров пока нет"
          description="Здесь появятся фильмы и серии, которые ты начал смотреть."
        />
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        label="Очистить историю просмотра"
        className="confirm-dialog"
      >
        <div className="dialog-heading">
          <h2>Очистить историю?</h2>
          <button className="icon-btn" aria-label="Закрыть" onClick={() => setConfirm(false)}>
            <X size={20} />
          </button>
        </div>
        <p>Сохранённые позиции просмотра будут удалены. Коллекция останется на месте.</p>
        <div className="dialog-actions">
          <button className="btn btn-secondary" onClick={() => setConfirm(false)}>
            Отмена
          </button>
          <button className="btn btn-danger" onClick={clear}>
            Очистить историю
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
    include: (s: Show) => s.genres.includes('Фэнтези'),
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
    <div className="page-container programme">
      <div className="programme-menu">
        <h1>Подборки</h1>
        <div role="group" aria-label="Выбрать подборку">
          {collections.map((collection) => (
            <button
              type="button"
              key={collection.id}
              aria-pressed={active.id === collection.id}
              onClick={() => setParams({ collection: collection.id })}
            >
              <span>
                {collection.title}
                <small>{collection.description}</small>
              </span>
              {active.id === collection.id && <ArrowRight size={23} />}
            </button>
          ))}
        </div>
      </div>
      <div key={active.id} className="programme-results" aria-label={active.title} role="region">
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
            title="Пока нет подходящих фильмов"
            description="Выбери другую подборку или открой каталог."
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
        title="Страница не найдена"
        description="Проверь адрес или вернись на главную."
        to="/"
        label="На главную"
      />
    </div>
  );
}

export function PersonPage({ library, toggleLibrary }: BrowseProps) {
  const { name } = useParams();
  const { catalog, loading, error, refresh } = useCatalog();
  if (loading) return <PageSkeleton />;
  if (error) return <LoadError retry={refresh} />;
  const groups = [
    { label: 'Режиссура', shows: catalog.filter((s) => s.directors?.includes(name || '')) },
    { label: 'В ролях', shows: catalog.filter((s) => s.cast.includes(name || '')) },
  ];
  return (
    <section className="page-container person-page">
      <Link to="/catalog" className="text-button">
        Каталог
      </Link>
      <h1>{name}</h1>
      {groups.every((g) => !g.shows.length) && <p>В каталоге пока нет работ.</p>}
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
