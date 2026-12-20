import { FilmCreditLink } from './FilmCredits';
import { t } from '../i18n';
import { Moments } from './Moments';
import { PlayLabel } from '../components/Resume';
import { Stills } from './Stills';
import { useWatchlist } from '../stores/watchlist';
import { Dialog } from '../components/ui/Dialog';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Bookmark,
  Check,
  ChevronRight,
  LoaderCircle,
  Play,
  X,
  Heart,
  Share2,
  SkipBack,
  SkipForward,
  Star,
} from 'lucide-react';
import { countLabel, type Show } from '../data';
import { loadPreferences, savePreferences } from '../stores/preferences';
import { useCatalog, useTitle } from '../hooks/useCatalog';
import { getHistory } from '../stores/history';
import { Artwork, EmptyState, PosterCard, ShowLogo } from '../components/Shared';
import { VideoPlayer } from '../components/player/VideoPlayer';
import type { BrowseProps } from './BrowsePages';
import './titles.css';
import './theater.css';
import './cinematheque.css';
import { sceneTimes } from '../components/scenes';
import { publicPath } from '../publicPath';
import { formatPlaybackTime } from '../components/player/useMediaPlayback';

type Episode = Show['episodes'][number];
type Tab = { id: string; label: string };
const TITLE_TABS: Tab[] = [
  { id: 'episodes', label: 'Серии' },
  { id: 'about', label: 'О сериале' },
  { id: 'similar', label: 'Похожие' },
];
const WORLD_ACCENTS: Record<string, string> = {
  rick: '#c2ed94',
  ladybug: '#ff697b',
  star: '#efb6e0',
  breaking: '#d9cb92',
};

function worldStyle(show: Show): CSSProperties {
  return { '--world-color': WORLD_ACCENTS[show.id] ?? show.color } as CSSProperties;
}

function WorldAtmosphere({ id }: { id: string }) {
  return (
    <div className={`world-atmosphere world-atmosphere-${id}`} aria-hidden="true">
      {id === 'ladybug' && (
        <svg viewBox="0 0 1440 1200" preserveAspectRatio="xMidYMid slice">
          <path
            className="world-ribbon"
            d="M-210 20C250-280 600 420 1170 80s520 180 290 560-820 100-1110 450-700 80-630-210S-490 130-210 20Z"
          />
          <g className="world-spots">
            <ellipse cx="70" cy="190" rx="56" ry="85" transform="rotate(-35 70 190)" />
            <ellipse cx="1270" cy="220" rx="84" ry="48" transform="rotate(-30 1270 220)" />
            <ellipse cx="1390" cy="490" rx="48" ry="72" />
            <ellipse cx="1100" cy="865" rx="75" ry="49" transform="rotate(-32 1100 865)" />
            <ellipse cx="360" cy="1000" rx="56" ry="85" transform="rotate(32 360 1000)" />
            <ellipse cx="-10" cy="740" rx="80" ry="48" />
          </g>
        </svg>
      )}
      {id === 'rick' && (
        <svg viewBox="0 0 1440 1200" preserveAspectRatio="xMidYMid slice">
          <g className="world-portal" transform="translate(1320 580) rotate(-25)">
            <ellipse rx="290" ry="420" />
            <ellipse rx="252" ry="380" />
            <ellipse rx="210" ry="332" />
            <path d="M-25-290C180-220 180 50 20 210S-160 30-55-50 140 25 20 80" />
          </g>
          <path className="world-orbit" d="M-200 980C270 570 890 1360 1570 680" />
        </svg>
      )}
      {id === 'star' && (
        <svg viewBox="0 0 1440 1200" preserveAspectRatio="xMidYMid slice">
          <g className="world-stars">
            <path d="m1270 50 23 69 72 1-58 44 21 69-58-42-59 42 22-69-58-44 72-1Z" />
            <path d="m95 700 13 39 42 1-34 25 12 41-33-25-34 25 13-41-34-25 41-1Z" />
            <path d="m1255 960 17 50 53 1-43 32 16 51-43-31-43 31 17-51-44-32 53-1Z" />
          </g>
          <path
            className="world-magic-orbit"
            d="M-180 1040C230 830 920 1340 1510 640M-160 1070C280 860 950 1370 1540 670"
          />
        </svg>
      )}
      {id === 'breaking' && (
        <svg viewBox="0 0 1440 1200" preserveAspectRatio="xMidYMid slice">
          <g className="world-molecule" transform="translate(1220 740)">
            <path d="m0 0 90-52 90 52v104l-90 52L0 104Zm180 0 90-52m-270 156-90 52M90-52V-155m0 311v103" />
            <circle cy="0" cx="0" r="7" />
            <circle cy="-52" cx="90" r="7" />
            <circle cy="104" cx="180" r="7" />
          </g>
          <g className="world-elements">
            <rect x="55" y="910" width="94" height="110" rx="5" />
            <text x="66" y="932" className="world-atomic-number">
              35
            </text>
            <text x="71" y="986">
              Br
            </text>
            <rect x="150" y="1021" width="94" height="110" rx="5" />
            <text x="161" y="1043" className="world-atomic-number">
              56
            </text>
            <text x="163" y="1097">
              Ba
            </text>
          </g>
        </svg>
      )}
    </div>
  );
}

function TitleState({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: Error | null;
  onRetry?: () => Promise<void>;
}) {
  const [retrying, setRetrying] = useState(false);
  const missing = !error || ('code' in error && error.code === 'NOT_FOUND');
  if (loading)
    return (
      <div className="title-route-state" role="status">
        <LoaderCircle size={28} />
        <span>{t('Загрузка')}</span>
      </div>
    );
  return (
    <div className="title-route-state title-route-error">
      <EmptyState
        title={missing ? t('История не найдена') : t('Не удалось загрузить страницу')}
        description={
          !missing
            ? t('Проверьте соединение и попробуйте ещё раз.')
            : t('Выберите другую историю в каталоге.')
        }
      />
      {!missing && onRetry && (
        <button
          className="btn btn-secondary"
          disabled={retrying}
          onClick={() => {
            setRetrying(true);
            void onRetry().then(
              () => setRetrying(false),
              () => setRetrying(false),
            );
          }}
        >
          {retrying ? t('Загрузка…') : t('Повторить')}
        </button>
      )}
    </div>
  );
}

function Tabs({
  tabs,
  active,
  onChange,
  label,
  prefix,
}: {
  tabs: Tab[];
  active: string;
  onChange: (tab: string) => void;
  label: string;
  prefix: string;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    onChange(tabs[next].id);
    document.getElementById(`${prefix}-tab-${tabs[next].id}`)?.focus();
  };
  return (
    <div className="title-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          role="tab"
          id={`${prefix}-tab-${tab.id}`}
          aria-controls={`${prefix}-panel-${tab.id}`}
          aria-selected={tab.id === active}
          tabIndex={tab.id === active ? 0 : -1}
          onKeyDown={(event) => onKeyDown(event, index)}
          onClick={() => onChange(tab.id)}
        >
          {t(tab.label)}
        </button>
      ))}
    </div>
  );
}

function SeasonSelect({
  show,
  value,
  onChange,
}: {
  show: Show;
  value: number;
  onChange: (season: number) => void;
}) {
  return (
    <label className="title-season-select">
      <span className="sr-only">{t('Сезон')}</span>
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {show.availableSeasons.map((season) => (
          <option key={season} value={season}>
            {t('Сезон {season}', { season })}
          </option>
        ))}
      </select>
    </label>
  );
}

function EpisodeCard({ show, episode }: { show: Show; episode: Episode }) {
  const content = (
    <>
      <div className="title-episode-art">
        <Artwork
          src={episode.thumbnail || show.backdrop}
          alt=""
          sizes="(max-width: 600px) 90vw, (max-width: 1000px) 44vw, 28vw"
        />
        <span className="title-episode-play">
          <Play size={24} fill="currentColor" />
        </span>
        {episode.durationSeconds && (
          <span className="title-episode-duration">
            {Math.round(episode.durationSeconds / 60)} {t('мин')}
          </span>
        )}
      </div>
      <div className="title-episode-label">
        <span>{String(episode.episode + 1).padStart(2, '0')}</span>
        <div>
          <h3>{episode.title}</h3>
          {episode.description && <p>{episode.description}</p>}
        </div>
      </div>
    </>
  );
  if (episode.availability === 'unavailable')
    return (
      <article className="title-episode-card is-unavailable">
        {content}
        <span className="title-unavailable">{t('Недоступно')}</span>
      </article>
    );
  return (
    <Link
      className="title-episode-card"
      to={`/watch/${show.id}?season=${episode.season}&episode=${episode.episode}`}
      aria-label={t('Смотреть: {title}', { title: episode.title })}
    >
      {content}
    </Link>
  );
}

async function shareCurrentPage(notify: BrowseProps['notify']) {
  try {
    await navigator.clipboard.writeText(window.location.href);
    notify(t('Ссылка скопирована'));
  } catch {
    notify(t('Не удалось скопировать ссылку. Скопируйте адрес из браузера.'));
  }
}

export function TitlePage(props: BrowseProps) {
  const { id } = useParams();
  const { show, loading, error } = useTitle(id);
  const { refresh } = useCatalog();
  return show ? (
    <TitleContent key={show.id} show={show} {...props} />
  ) : (
    <TitleState loading={loading} error={error} onRetry={refresh} />
  );
}

function TitleContent({ show, library, toggleLibrary, notify }: BrowseProps & { show: Show }) {
  const { catalog, index } = useCatalog();
  const [tab, setTab] = useState(show.type === 'movie' ? 'about' : 'episodes');

  const [ink, setInk] = useState(show.color);
  const [chooseList, setChooseList] = useState(false);
  const [trailer, setTrailer] = useState(false);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        window.scrollY > 240 ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')
      )
        return;
      if (e.code === 'KeyS') {
        e.preventDefault();
        setChooseList(true);
      }
      if (e.code === 'Space' && !(e.target as HTMLElement)?.closest?.('button,a')) {
        const button = document.querySelector<HTMLAnchorElement>('.title-actions a.btn-world');
        if (button) {
          e.preventDefault();
          button.click();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const { list, toggle } = useWatchlist();
  const [season, setSeason] = useState(show.availableSeasons[0] ?? 1);
  const episodes = show.episodes.filter((episode) => episode.season === season);
  const saved = library.includes(show.id);
  const resume = getHistory().find(
    (entry) =>
      entry.showId === show.id &&
      entry.progress < 98 &&
      show.episodes.some(
        (episode) =>
          episode.season === entry.season &&
          episode.episode === entry.episode &&
          episode.availability !== 'unavailable',
      ),
  );
  const firstEpisode = show.episodes.find((episode) => episode.availability !== 'unavailable');
  const watchLink = resume
    ? `/watch/${show.id}?season=${resume.season}&episode=${resume.episode}`
    : `/watch/${show.id}?season=${firstEpisode?.season ?? 1}&episode=${firstEpisode?.episode ?? 0}`;
  const similar = catalog
    .filter((item) => item.id !== show.id)
    .sort(
      (a, b) =>
        b.genres.filter((genre) => show.genres.includes(genre)).length -
        a.genres.filter((genre) => show.genres.includes(genre)).length,
    )
    .slice(0, 6);
  const tabs =
    show.type === 'movie'
      ? [
          { id: 'about', label: t('О фильме') },
          { id: 'similar', label: t('Похожие') },
        ]
      : TITLE_TABS;
  useEffect(() => {
    document.title = `${show.title} — FRAME`;
  }, [show.title]);

  return (
    <div
      className={`title-page theme-${show.id}`}
      style={{ ...worldStyle(show), '--frame-ink': ink } as CSSProperties}
    >
      <section className="title-hero" aria-labelledby="title-heading">
        <div className="title-hero-content">
          {['rick', 'ladybug', 'star', 'breaking'].includes(show.id) ? (
            <>
              <ShowLogo show={show} large />
              <h1 className="sr-only" id="title-heading">
                {show.title}
              </h1>
            </>
          ) : (
            <h1 id="title-heading">{show.title}</h1>
          )}
          <div className="title-metadata">
            {show.rating > 0 && (
              <span className="title-rating">
                <Star size={15} fill="currentColor" />
                {show.rating.toFixed(1)}
              </span>
            )}
            <span>{show.year}</span>
            <span>
              {show.type === 'series'
                ? countLabel(show.seasons, [t('сезон'), t('сезона'), t('сезонов')])
                : t('{minutes} мин', { minutes: show.duration })}
            </span>
            {show.age && <span className="title-age">{show.age}</span>}
            {show.genres.map((genre) => (
              <Link
                key={genre}
                to={'/catalog?genre=' + encodeURIComponent(index.genres.get(genre) ?? genre)}
              >
                {genre}
              </Link>
            ))}
          </div>
          <div className="title-actions">
            {firstEpisode ? (
              <Link className="btn btn-world" to={watchLink}>
                <Play size={19} fill="currentColor" />
                <PlayLabel resume={resume} />
              </Link>
            ) : (
              <span className="no-stream">{t('Видео недоступно')}</span>
            )}
            <button
              type="button"
              className="list-action"
              aria-label={
                saved || list.includes(show.id) ? t('Изменить списки') : t('Сохранить в список')
              }
              aria-keyshortcuts="S"
              data-key="S"
              aria-haspopup="dialog"
              aria-expanded={chooseList}
              data-saved={saved || list.includes(show.id)}
              onClick={() => setChooseList(true)}
            >
              <Bookmark
                fill={saved || list.includes(show.id) ? 'currentColor' : 'none'}
                size={22}
              />
            </button>
            <button
              type="button"
              className="list-action"
              aria-label={t('Поделиться')}
              onClick={() => void shareCurrentPage(notify)}
            >
              <Share2 size={21} />
            </button>
          </div>
          <Stills key={show.id} show={show} onInk={setInk} />
          <p className="title-description">{show.description}</p>
          {show.trailer && (
            <button
              className="film-trailer"
              aria-haspopup="dialog"
              aria-expanded={trailer}
              onClick={() => setTrailer(true)}
            >
              <Play size={16} fill="currentColor" />
              {t('Трейлер')}
            </button>
          )}
          {chooseList && (
            <Dialog
              open
              label={t('Сохранить в список')}
              className="list-dialog"
              onClose={() => setChooseList(false)}
            >
              <div>
                <strong>{show.title}</strong>
                <button aria-label={t('Закрыть')} onClick={() => setChooseList(false)}>
                  <X size={20} />
                </button>
              </div>
              <button aria-pressed={saved} onClick={() => toggleLibrary(show.id)}>
                <Heart size={20} />
                {t('Избранное')}
                <span className="list-choice-state" aria-hidden="true">
                  {saved && <Check size={16} />}
                </span>
              </button>
              <button
                aria-pressed={list.includes(show.id)}
                onClick={() => {
                  try {
                    toggle(show.id);
                  } catch {
                    notify(t('Не удалось сохранить фильм'));
                  }
                }}
              >
                <Clock size={20} />
                {t('Смотреть позже')}
                <span className="list-choice-state" aria-hidden="true">
                  {list.includes(show.id) && <Check size={16} />}
                </span>
              </button>
            </Dialog>
          )}
          {show.trailer && trailer && (
            <Dialog
              open
              onClose={() => setTrailer(false)}
              label={t('Трейлер')}
              className="trailer-dialog"
            >
              <button className="btn" onClick={() => setTrailer(false)}>
                {t('Закрыть')}
              </button>
              <video src={show.trailer} autoPlay playsInline controls />
            </Dialog>
          )}
        </div>
      </section>

      <div className="title-content">
        <Tabs
          tabs={tabs}
          active={tab}
          onChange={setTab}
          label={t('Информация о тайтле')}
          prefix="title"
        />
        {tabs
          .filter((item) => item.id !== tab)
          .map((item) => (
            <section
              key={item.id}
              hidden
              id={`title-panel-${item.id}`}
              role="tabpanel"
              aria-labelledby={`title-tab-${item.id}`}
            />
          ))}
        <section
          className="title-tab-panel"
          id={`title-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`title-tab-${tab}`}
          tabIndex={0}
        >
          {tab === 'episodes' && (
            <>
              <div className="title-season-heading">
                {show.type === 'series' ? (
                  <SeasonSelect show={show} value={season} onChange={setSeason} />
                ) : (
                  <h2>{show.title}</h2>
                )}
                <span>
                  {show.type === 'series'
                    ? countLabel(episodes.length, [t('серия'), t('серии'), t('серий')])
                    : t('{minutes} мин', { minutes: show.duration })}
                </span>
              </div>
              <h2 className="sr-only">{show.type === 'series' ? t('Серии') : t('Фильм')}</h2>
              {episodes.length ? (
                <div className="title-episode-grid">
                  {episodes.map((episode) => (
                    <EpisodeCard key={episode.id} show={show} episode={episode} />
                  ))}
                </div>
              ) : (
                <p className="title-empty">{t('Серии этого сезона пока недоступны.')}</p>
              )}
            </>
          )}
          {tab === 'about' && (
            <div className="title-about">
              <div>
                {show.tagline && show.tagline !== show.description && <h2>{show.tagline}</h2>}
                {show.tvmazeId && (
                  <p>
                    {t('Данные и изображения')}{' '}
                    <a
                      href={'https://www.tvmaze.com/shows/' + show.tvmazeId}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <u>TVmaze</u>
                    </a>{' '}
                    ·{' '}
                    <a
                      href="https://creativecommons.org/licenses/by-sa/4.0/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      CC BY-SA
                    </a>
                    {t(', с изменениями')}
                  </p>
                )}
                {!!show.directors?.length && (
                  <>
                    <h3>{t('Режиссура')}</h3>
                    <ul className="title-cast">
                      {show.directors.map((name) => (
                        <li key={name}>
                          <Link
                            to={'/person/' + encodeURIComponent(index.people.get(name) ?? name)}
                          >
                            {name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {show.cast.length > 0 && <h3>{t('В главных ролях')}</h3>}
                <ul className="title-cast">
                  {show.cast.map((name) => (
                    <li key={name}>
                      <Link to={'/person/' + encodeURIComponent(index.people.get(name) ?? name)}>
                        {name}
                      </Link>
                    </li>
                  ))}
                </ul>
                <FilmCreditLink show={show} />
              </div>
              <dl>
                <div>
                  <dt>{t('Оригинальное название')}</dt>
                  <dd>{show.originalTitle}</dd>
                </div>
                <div>
                  <dt>{t('Год выпуска')}</dt>
                  <dd>{show.year}</dd>
                </div>
                <div>
                  <dt>{t('Жанры')}</dt>
                  <dd>{show.genres.join(', ')}</dd>
                </div>
                <div>
                  <dt>{t('Возрастной рейтинг')}</dt>
                  <dd>{show.age || t('Не указан')}</dd>
                </div>
              </dl>
            </div>
          )}
          {tab === 'similar' && (
            <div className="title-similar-grid">
              {similar.map((item) => (
                <PosterCard
                  key={item.id}
                  show={item}
                  library={library}
                  toggleLibrary={toggleLibrary}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function WatchPage(props: BrowseProps) {
  const { id } = useParams();
  const { show, loading, error } = useTitle(id);
  const { refresh } = useCatalog();
  return show ? (
    <WatchContent key={show.id} show={show} {...props} />
  ) : (
    <TitleState loading={loading} error={error} onRetry={refresh} />
  );
}

function WatchContent({ show, library, toggleLibrary, notify }: BrowseProps & { show: Show }) {
  const { catalog } = useCatalog();
  const [params, setParams] = useSearchParams();
  const initialTime = /^\d{1,7}$/.test(params.get('t') ?? '') ? Number(params.get('t')) : undefined;
  const requestedSeason = Number(params.get('season') ?? show.availableSeasons[0] ?? 1);
  const season = show.availableSeasons.includes(requestedSeason)
    ? requestedSeason
    : (show.availableSeasons[0] ?? 1);
  const episodes = show.episodes.filter((episode) => episode.season === season);
  const requestedEpisode = Number(params.get('episode') ?? 0);
  const selected = episodes.find((episode) => episode.episode === requestedEpisode) ?? episodes[0];
  const ordered = [...show.episodes].sort((a, b) => a.season - b.season || a.episode - b.episode);
  const currentIndex = ordered.findIndex((episode) => episode.id === selected?.id);
  const next = ordered
    .slice(currentIndex + 1)
    .find((episode) => episode.availability !== 'unavailable');
  const previous = ordered
    .slice(0, currentIndex)
    .reverse()
    .find((episode) => episode.availability !== 'unavailable');
  const [panel, setPanel] = useState('episodes');
  const [revealed, setRevealed] = useState(false);
  const [theater, setTheater] = useState(false);
  const desktopTheater = '(min-width: 760px) and (hover: hover) and (pointer: fine)';
  const [theaterAvailable, setTheaterAvailable] = useState(
    () => window.matchMedia(desktopTheater).matches,
  );
  const watchRef = useRef<HTMLDivElement>(null);
  const exitRef = useRef<HTMLButtonElement>(null);
  const wasTheater = useRef(false);
  const normalScroll = useRef(0);
  useEffect(() => {
    const query = window.matchMedia(desktopTheater);
    const update = () => {
      setTheaterAvailable(query.matches);
      if (!query.matches) setTheater(false);
    };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (theater) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      exitRef.current?.focus({ preventScroll: true });
    } else if (wasTheater.current) {
      window.scrollTo({ top: normalScroll.current, behavior: 'instant' });
      const button = watchRef.current?.querySelector<HTMLElement>('.fp-theater-toggle');
      if (button && !button.closest('[inert]')) button.focus({ preventScroll: true });
      else
        watchRef.current
          ?.querySelector<HTMLElement>('.watch-heading a')
          ?.focus({ preventScroll: true });
    }
    wasTheater.current = theater;
  }, [theater]);
  const [autoNext, setAutoNext] = useState(() => loadPreferences().autoplay);
  const saved = library.includes(show.id);
  const selectEpisode = useCallback(
    (episode: Episode, autoplay = false) => {
      setParams({
        season: String(episode.season),
        episode: String(episode.episode),
        ...(autoplay ? { autoplay: '1' } : {}),
      });
    },
    [setParams],
  );
  const nextEpisode = useCallback(() => {
    if (next) selectEpisode(next, true);
  }, [next, selectEpisode]);
  const toggleTheater = useCallback(() => {
    if (!theater && theaterAvailable) normalScroll.current = window.scrollY;
    setTheater(!theater && theaterAvailable);
  }, [theater, theaterAvailable]);
  const updateAutoNext = (enabled: boolean) => {
    setAutoNext(enabled);
    void savePreferences({ ...loadPreferences(), autoplay: enabled }).catch(() =>
      notify(t('Настройка действует до закрытия страницы. Не удалось сохранить её на устройстве.')),
    );
  };
  useEffect(() => {
    document.title = `${selected?.title ?? show.title} — FRAME`;
  }, [show.title, selected?.title]);
  if (!selected || selected.availability === 'unavailable')
    return (
      <div className="title-route-state">
        <EmptyState
          title={t('Видео пока недоступно')}
          description={t('Вернитесь к описанию или выберите другую историю.')}
          to={`/title/${show.id}`}
          label={t('К описанию')}
        />
      </div>
    );
  const panelTabs = [
    { id: 'episodes', label: show.type === 'movie' ? t('Фильм') : t('Серии') },
    { id: 'about', label: t('Описание') },
    { id: 'similar', label: t('Похожие') },
  ];

  return (
    <div
      ref={watchRef}
      className={`watch-page ${show.type === 'movie' ? 'watch-movie' : ''} theme-${show.id}${theater ? ' watch-theater' : ''}`}
      style={worldStyle(show)}
    >
      <div className="watch-backdrop">
        <Artwork src={show.backdrop} alt="" sizes="100vw" />
      </div>
      <WorldAtmosphere id={show.id} />
      {theater && (
        <div className="watch-cinema-bar">
          <span>{selected.title}</span>
          <button type="button" ref={exitRef} className="watch-cinema-exit" onClick={toggleTheater}>
            {t('Выйти из кинозала')}
          </button>
        </div>
      )}
      <div className="watch-content">
        <header className="watch-heading">
          <Link
            to={`/title/${show.id}`}
            className="title-back"
            aria-label={show.type === 'movie' ? t('К описанию') : show.title}
            data-hint={show.type === 'movie' ? '' : undefined}
          >
            <ArrowLeft size={21} />
            <span>{show.title}</span>
          </Link>
          <Link to="/" className="watch-home" aria-label={t('FRAME — главная')}>
            frame.
          </Link>
        </header>
        <div className="watch-layout">
          <div className="watch-video-column">
            <VideoPlayer
              key={`${show.id}:${season}:${selected.episode}:${initialTime}`}
              initialTime={initialTime}
              showId={show.id}
              season={season}
              episode={selected.episode}
              title={selected.title}
              poster={selected.thumbnail || show.backdrop}
              autoplay={params.get('autoplay') !== '0'}
              autoNext={autoNext}
              nextTitle={next?.title}
              onNext={nextEpisode}
              theater={theater}
              theaterAvailable={theaterAvailable}
              onTheaterChange={toggleTheater}
            />
            <div className="watch-episode-info">
              <div className="watch-episode-title">
                <h1>{selected.title}</h1>
                <div className="watch-episode-meta">
                  {show.type === 'series' && (
                    <span>
                      {t('Сезон {season}, серия {episode}', {
                        season,
                        episode: selected.episode + 1,
                      })}
                    </span>
                  )}
                  {show.age && <span className="title-age">{show.age}</span>}
                  {selected.durationSeconds && (
                    <span>
                      {Math.round(selected.durationSeconds / 60)} {t('мин')}
                    </span>
                  )}
                  {show.type === 'series' && (
                    <div className="watch-episode-navigation">
                      <button
                        className="icon-btn"
                        data-hint
                        aria-label={t('Предыдущая')}
                        disabled={!previous}
                        onClick={() => {
                          if (previous) selectEpisode(previous);
                        }}
                      >
                        <SkipBack size={17} />
                      </button>
                      <button
                        className="icon-btn"
                        data-hint
                        aria-label={t('Следующая серия')}
                        disabled={!next}
                        onClick={nextEpisode}
                      >
                        <SkipForward size={17} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <Moments
                key={selected.id + ':' + initialTime}
                identity={JSON.stringify([show.id, season, selected.episode])}
                host={watchRef}
                notify={notify}
              />
              <div className="watch-save-actions">
                <button
                  className="icon-btn"
                  aria-label={saved ? t('Убрать из коллекции') : t('Добавить в коллекцию')}
                  aria-pressed={saved}
                  onClick={() => toggleLibrary(show.id)}
                >
                  <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} />
                </button>
              </div>
              <div className="watch-description">
                {sceneTimes(show) && (
                  <>
                    <button
                      className="reveal-scenes"
                      type="button"
                      aria-expanded={revealed}
                      onClick={() => setRevealed(!revealed)}
                    >
                      {t('Кадры')} <ChevronRight size={18} />
                    </button>
                    <div
                      className="chapter-print"
                      data-revealed={revealed}
                      role="group"
                      aria-label={t('Кадры')}
                    >
                      {sceneTimes(show)!
                        .slice()
                        .sort((a, b) => a - b)
                        .filter((at) => !selected.durationSeconds || at < selected.durationSeconds)
                        .map((at) => (
                          <button
                            key={at}
                            type="button"
                            aria-label={t('Смотреть с') + ' ' + formatPlaybackTime(at)}
                            onClick={() => {
                              const video =
                                watchRef.current?.querySelector<HTMLVideoElement>(
                                  '.fp-player > video',
                                );
                              if (
                                !video ||
                                video.readyState < 1 ||
                                !Number.isFinite(video.duration)
                              )
                                return;
                              video.currentTime = Math.min(at, video.duration);
                              video.scrollIntoView({ block: 'nearest' });
                              void video.play().catch(() => video.focus());
                            }}
                          >
                            <Artwork
                              src={publicPath('films/scenes/') + show.id + '-' + at + '.webp'}
                              sizes="200px"
                            />
                            <span>{formatPlaybackTime(at)}</span>
                          </button>
                        ))}
                    </div>
                  </>
                )}
                <p>{selected.description || show.description}</p>
                <FilmCreditLink show={show} />
              </div>
            </div>
          </div>

          {show.type === 'series' && (
            <aside className="watch-sidebar" aria-label={t('Навигация по тайтлу')}>
              <Tabs
                tabs={panelTabs}
                active={panel}
                onChange={setPanel}
                prefix="watch"
                label={t('Панель просмотра')}
              />
              {panelTabs
                .filter((item) => item.id !== panel)
                .map((item) => (
                  <div
                    key={item.id}
                    hidden
                    id={`watch-panel-${item.id}`}
                    role="tabpanel"
                    aria-labelledby={`watch-tab-${item.id}`}
                  />
                ))}
              <div
                className="watch-sidebar-panel"
                role="tabpanel"
                id={`watch-panel-${panel}`}
                aria-labelledby={`watch-tab-${panel}`}
                tabIndex={0}
              >
                {panel === 'episodes' && (
                  <>
                    {show.type === 'series' && (
                      <div className="watch-season-heading">
                        <SeasonSelect
                          show={show}
                          value={season}
                          onChange={(value) => {
                            const first = show.episodes.find(
                              (episode) =>
                                episode.season === value && episode.availability === 'available',
                            );
                            if (first) selectEpisode(first);
                            else notify(t('В этом сезоне пока нет доступных серий'));
                          }}
                        />
                        <span>
                          {countLabel(episodes.length, [t('серия'), t('серии'), t('серий')])}
                        </span>
                      </div>
                    )}
                    <div className="watch-episode-list">
                      {episodes.map((episode) => (
                        <button
                          key={episode.id}
                          className={`watch-episode-row${episode.id === selected.id ? ' is-current' : ''}`}
                          aria-current={episode.id === selected.id ? 'true' : undefined}
                          disabled={episode.availability === 'unavailable'}
                          onClick={() => selectEpisode(episode)}
                        >
                          <div className="watch-episode-thumbnail">
                            <Artwork
                              src={episode.thumbnail || show.backdrop}
                              alt=""
                              sizes="120px"
                            />
                            {episode.id === selected.id && <Play size={19} fill="currentColor" />}
                          </div>
                          <div>
                            <strong>
                              {episode.episode + 1}. {episode.title}
                            </strong>
                            <span>
                              {episode.availability === 'unavailable'
                                ? t('Недоступно')
                                : episode.id === selected.id
                                  ? t('Сейчас')
                                  : episode.durationSeconds
                                    ? t('{minutes} мин', {
                                        minutes: Math.round(episode.durationSeconds / 60),
                                      })
                                    : t('{season} сезон', { season: episode.season })}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                    {show.type === 'series' && (
                      <label className="watch-auto-next">
                        <span>
                          <SkipForward size={17} />
                          {t('Следующая серия автоматически')}
                        </span>
                        <input
                          type="checkbox"
                          checked={autoNext}
                          onChange={(event) => updateAutoNext(event.target.checked)}
                        />
                        <span className="watch-switch" aria-hidden="true" />
                      </label>
                    )}
                  </>
                )}
                {panel === 'about' && (
                  <div className="watch-about">
                    <h2>{show.title}</h2>
                    <div className="title-metadata">
                      {show.rating > 0 && (
                        <span className="title-rating">
                          <Star size={14} fill="currentColor" />
                          {show.rating.toFixed(1)}
                        </span>
                      )}
                      <span>{show.year}</span>
                      <span>{show.age}</span>
                    </div>
                    <p>{show.description}</p>
                    {show.tvmazeId && (
                      <p>
                        {t('Данные и изображения')}{' '}
                        <a
                          href={'https://www.tvmaze.com/shows/' + show.tvmazeId}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <u>TVmaze</u>
                        </a>{' '}
                        ·{' '}
                        <a
                          href="https://creativecommons.org/licenses/by-sa/4.0/"
                          target="_blank"
                          rel="noreferrer"
                        >
                          CC BY-SA
                        </a>
                        {t(', с изменениями')}
                      </p>
                    )}
                    <Link to={`/title/${show.id}`}>
                      {t('Подробнее')}
                      <ArrowRight size={16} />
                    </Link>
                  </div>
                )}
                {panel === 'similar' && (
                  <div className="watch-related">
                    {catalog
                      .filter((item) => item.id !== show.id)
                      .slice(0, 5)
                      .map((item) => (
                        <Link to={`/title/${item.id}`} key={item.id}>
                          <Artwork src={item.poster} alt="" sizes="55px" />
                          <div>
                            <strong>{item.title}</strong>
                            <span>
                              {item.year} · {item.genres[0]}
                            </span>
                          </div>
                          <ChevronRight size={18} />
                        </Link>
                      ))}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
