import { useDeferredValue, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Play,
  Plus,
  Check,
  ArrowRight,
  SlidersHorizontal,
  Search,
  X,
  Clock,
  Trash2,
  Shuffle,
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
import { recommendationScore } from '../engine';

export type BrowseProps = {
  library: string[];
  toggleLibrary: (id: string) => void;
  notify: (message: string) => void;
};
const worldIds = ['rick', 'ladybug', 'star', 'breaking'];
const worldNames: Record<string, string> = {
  rick: 'Рик и Морти',
  ladybug: 'Леди Баг',
  star: 'Стар',
  breaking: 'Во все тяжкие',
};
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

function changeHero(update: () => void) {
  const transitionDocument = document as Document & {
    startViewTransition?: (update: () => void) => { finished: Promise<void> };
  };
  if (
    transitionDocument.startViewTransition &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !document.documentElement.classList.contains('reduce-motion')
  ) {
    void transitionDocument.startViewTransition(() => flushSync(update)).finished.catch(() => {});
  } else update();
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
        {show.type === 'series' ? `${entry.season} сезон, ${entry.episode + 1} серия` : 'Фильм'}
        <span>
          {
            show.episodes.find(
              (item) => item.season === entry.season && item.episode === entry.episode,
            )?.title
          }
        </span>
      </p>
    </article>
  );
}

export function HomePage({ library, toggleLibrary, notify }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const [activeId, setActiveId] = useState('rick');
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
  const hero = worlds.find((show) => show.id === activeId) || worlds[0] || catalog[0];
  const continuation = history.filter(
    (entry) =>
      !entry.completed &&
      entry.progress > 0 &&
      entry.progress < 98 &&
      catalog.some((show) => show.id === entry.showId),
  );
  const recommendations = useMemo(() => {
    const genres = new Set(
      catalog.filter((show) => library.includes(show.id)).flatMap((show) => show.genres),
    );
    return [...catalog].sort(
      (a, b) =>
        recommendationScore(
          b.genres.filter((genre) => genres.has(genre)).length,
          library.includes(b.id),
          b.rating,
        ) -
        recommendationScore(
          a.genres.filter((genre) => genres.has(genre)).length,
          library.includes(a.id),
          a.rating,
        ),
    );
  }, [catalog, library, engineReady]);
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
  const featuredDrama = catalog.find((show) => show.id === 'breaking');
  const remove = (id: string) => {
    try {
      removeHistory(id);
    } catch {
      notify('Не удалось изменить историю. Попробуй ещё раз.');
    }
  };
  return (
    <>
      <section
        className={`home-hero home-hero-${hero.id}`}
        style={{ '--hero-color': hero.color } as CSSProperties}
        aria-label={hero.title}
      >
        <div className="hero-artwork" key={hero.id}>
          <Artwork src={hero.backdrop} className="hero-image" priority sizes="100vw" />
          <div className="hero-shade" />
        </div>
        <div className="hero-content">
          <h1 className="sr-only">{hero.title}</h1>
          <div className="hero-logo">
            <ShowLogo show={hero} large />
          </div>
          <div className="hero-meta">
            <span className="score" aria-label={`Рейтинг ${hero.rating}`}>
              {hero.rating.toFixed(1)}
            </span>
            <span>{hero.year}</span>
            <span>
              {hero.type === 'series'
                ? countLabel(hero.seasons, ['сезон', 'сезона', 'сезонов'])
                : `${hero.duration} мин`}
            </span>
            <span>{hero.genres.slice(0, 2).join(', ')}</span>
            <span className="age-label">{hero.age}</span>
          </div>
          <p className="hero-description">{hero.description}</p>
          <div className="hero-actions">
            <Link
              className="btn btn-primary btn-watch"
              to={
                resume
                  ? `/watch/${hero.id}?season=${resume.season}&episode=${resume.episode}`
                  : `/watch/${hero.id}`
              }
            >
              <Play size={20} fill="currentColor" />
              {resume ? 'Продолжить' : 'Смотреть'}
            </Link>
            <button
              type="button"
              className={`btn btn-secondary hero-save ${saved ? 'is-saved' : ''}`}
              aria-pressed={saved}
              aria-label={saved ? 'Убрать из коллекции' : 'Добавить в коллекцию'}
              onClick={() => toggleLibrary(hero.id)}
            >
              {saved ? <Check size={20} /> : <Plus size={20} />}
              <span>{saved ? 'В коллекции' : 'В коллекцию'}</span>
            </button>
            <Link className="hero-detail" to={`/title/${hero.id}`}>
              Подробнее
              <ArrowUpRight size={19} />
            </Link>
          </div>
        </div>
        {worlds.length > 1 && (
          <div className="hero-bottom">
            <div className="hero-selector" aria-label="Выбрать сериал">
              {worlds.map((show) => (
                <button
                  type="button"
                  key={show.id}
                  onClick={() => changeHero(() => setActiveId(show.id))}
                  aria-label={`Показать ${show.title}`}
                  aria-pressed={hero.id === show.id}
                  className={hero.id === show.id ? 'selected' : ''}
                >
                  <Artwork src={show.backdrop} sizes="160px" />
                  <span>{worldNames[show.id] || show.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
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
        <MediaRail
          title={library.length ? 'Тебе может понравиться' : 'В центре внимания'}
          to="/catalog"
          label="Весь каталог"
        >
          {recommendations.map((show) => (
            <PosterCard key={show.id} show={show} library={library} toggleLibrary={toggleLibrary} />
          ))}
        </MediaRail>
        <section className="worlds-section">
          <SectionHead title="Вселенные" />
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
        <MediaRail
          title="Полнометражное кино"
          to="/catalog?type=movie"
          label="Все фильмы"
          className="film-section"
        >
          {catalog
            .filter((show) => show.type === 'movie')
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
        {featuredDrama && (
          <section
            className="editorial-feature"
            style={{ '--world-color': featuredDrama.color } as CSSProperties}
          >
            <Artwork src={featuredDrama.backdrop} sizes="100vw" />
            <div className="editorial-shade" />
            <div className="editorial-copy">
              <ShowLogo show={featuredDrama} />
              <h2 className="sr-only">{featuredDrama.title}</h2>
              <p>{featuredDrama.description}</p>
              <Link className="btn btn-primary" to={`/title/${featuredDrama.id}`}>
                Открыть сериал
                <ArrowRight size={18} />
              </Link>
            </div>
          </section>
        )}
        <section className="discovery-footer">
          <div>
            <h2>Что посмотрим?</h2>
            <p>Выбери жанр или доверь выбор случаю.</p>
          </div>
          <div>
            <Link className="btn btn-secondary" to="/collections">
              Подборки
              <ArrowRight size={18} />
            </Link>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                const show = catalog[Math.floor(Math.random() * catalog.length)];
                window.location.hash = `/title/${show.id}`;
              }}
            >
              <Shuffle size={18} />
              Случайный выбор
            </button>
          </div>
        </section>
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
  const genre = params.get('genre') || '';
  const rating = Number(params.get('rating') || 0);
  const year = Number(params.get('year') || 0);
  const sort = params.get('sort') || (latest ? 'new' : 'rating');
  const requestedPage = Math.max(1, Math.floor(Number(params.get('page')) || 1));
  const genres = useMemo(() => [...new Set(catalog.flatMap((show) => show.genres))], [catalog]);
  const filtered = useMemo(
    () =>
      catalog
        .filter(
          (show) =>
            (type === 'all' || show.type === type) &&
            (!genre || show.genres.includes(genre)) &&
            show.rating >= (Number.isFinite(rating) ? rating : 0) &&
            show.year >= (Number.isFinite(year) ? year : 0) &&
            `${show.title} ${show.originalTitle} ${show.cast.join(' ')}`
              .toLocaleLowerCase('ru')
              .replaceAll('ё', 'е')
              .includes(deferred.toLocaleLowerCase('ru').replaceAll('ё', 'е')),
        )
        .sort((a, b) =>
          sort === 'new'
            ? b.year - a.year
            : sort === 'name'
              ? a.title.localeCompare(b.title, 'ru')
              : b.rating - a.rating,
        ),
    [catalog, type, genre, rating, year, sort, deferred],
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
  const activeFilters = Boolean(query || genre || type !== 'all' || rating || year);
  return (
    <div className="page-container catalog-page">
      <div className="page-heading">
        <div>
          <h1>{latest ? 'Новинки каталога' : 'Каталог'}</h1>
          <p>
            {countLabel(catalog.length, [
              'фильм и сериал',
              'фильма и сериала',
              'фильмов и сериалов',
            ])}
          </p>
        </div>
      </div>
      <div className="catalog-toolbar">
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
        <label>
          Сортировка
          <select
            aria-label="Сортировка"
            value={sort}
            onChange={(event) => update('sort', event.target.value)}
          >
            <option value="rating">По рейтингу</option>
            <option value="new">Сначала новые</option>
            <option value="name">По названию</option>
          </select>
        </label>
      </div>
      {loading ? (
        <PageSkeleton />
      ) : error ? (
        <LoadError retry={refresh} />
      ) : filtered.length ? (
        <>
          <div className="poster-grid catalog-grid" aria-busy={query !== deferred}>
            {filtered.slice((page - 1) * 24, page * 24).map((show) => (
              <PosterCard
                key={show.id}
                show={show}
                library={library}
                toggleLibrary={toggleLibrary}
              />
            ))}
          </div>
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
        </>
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

export function LibraryPage({ library, toggleLibrary }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const [type, setType] = useState('all');
  const saved = catalog.filter((show) => library.includes(show.id));
  const filtered = saved.filter((show) => type === 'all' || show.type === type);
  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <h1>Моя коллекция</h1>
          <p>
            {saved.length
              ? countLabel(saved.length, [
                  'сохранённый тайтл',
                  'сохранённых тайтла',
                  'сохранённых тайтлов',
                ])
              : 'Фильмы и сериалы, к которым хочется вернуться'}
          </p>
        </div>
        <Link to="/history" className="btn btn-secondary">
          <Clock size={18} />
          История просмотра
        </Link>
      </div>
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
      {loading ? (
        <PageSkeleton />
      ) : error ? (
        <LoadError retry={refresh} />
      ) : filtered.length ? (
        <div className="poster-grid catalog-grid">
          {filtered.map((show) => (
            <PosterCard key={show.id} show={show} library={library} toggleLibrary={toggleLibrary} />
          ))}
        </div>
      ) : (
        <EmptyState
          title={saved.length ? 'Здесь пока пусто' : 'Собери свою коллекцию'}
          description="Сохраняй фильмы и сериалы кнопкой «В коллекцию»."
        />
      )}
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
    id: 'animation',
    title: 'За пределами обычного',
    genre: 'Анимация',
    art: 'rick',
    description: 'Миры, которые возможны только в анимации',
  },
  {
    id: 'space',
    title: 'Другие миры',
    genre: 'Фантастика',
    art: 'interstellar',
    description: 'От Земли до края известной Вселенной',
  },
  {
    id: 'fantasy',
    title: 'Магия рядом',
    genre: 'Фэнтези',
    art: 'star',
    description: 'Приключения по ту сторону привычного',
  },
  {
    id: 'drama',
    title: 'На грани',
    genre: 'Драма',
    art: 'breaking',
    description: 'Решения, после которых всё меняется',
  },
];

export function CollectionsPage({ library, toggleLibrary }: BrowseProps) {
  const { catalog, loading, error, refresh } = useCatalog();
  const [params, setParams] = useSearchParams();
  const active = collections.find((item) => item.id === params.get('collection')) || collections[0];
  const items = catalog.filter((show) => show.genres.includes(active.genre));
  return (
    <div className="page-container collections-page">
      <div className="page-heading">
        <h1>Подборки</h1>
      </div>
      <div className="collection-grid" aria-label="Выбрать подборку">
        {collections.map((collection) => {
          const show = catalog.find((item) => item.id === collection.art);
          return (
            <button
              type="button"
              className={`collection-tile ${active.id === collection.id ? 'selected' : ''}`}
              key={collection.id}
              aria-pressed={active.id === collection.id}
              onClick={() => setParams({ collection: collection.id })}
            >
              {show && <Artwork src={show.backdrop} sizes="(max-width: 650px) 90vw, 45vw" />}
              <span className="collection-shade" />
              <span className="collection-copy">
                <strong>{collection.title}</strong>
                <span>{collection.description}</span>
              </span>
              <span className="collection-check">
                {active.id === collection.id ? <Check size={20} /> : <ArrowUpRight size={20} />}
              </span>
            </button>
          );
        })}
      </div>
      <SectionHead title={active.title} sub={active.genre} />
      {loading ? (
        <PageSkeleton />
      ) : error ? (
        <LoadError retry={refresh} />
      ) : items.length ? (
        <div className="poster-grid catalog-grid">
          {items.map((show) => (
            <PosterCard key={show.id} show={show} library={library} toggleLibrary={toggleLibrary} />
          ))}
        </div>
      ) : (
        <EmptyState
          title="Пока нет подходящих фильмов"
          description="Выбери другую подборку или открой каталог."
        />
      )}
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
