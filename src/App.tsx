import { Credits } from './components/Projection';
import { session, serverMode } from './services/session';
import { Access } from './pages/Access';
import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Routes, Route, NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Search,
  X,
  Sun,
  Moon,
  Keyboard,
  Check,
  ArrowUpRight,
  Menu,
  Settings,
  Shield,
  User,
  Bookmark,
  Clock,
  Home,
  Compass,
  Film,
} from 'lucide-react';
import { readStorage, writeStorage } from './data';
import { useCatalog } from './hooks/useCatalog';
import { useLibrary } from './hooks/useLibrary';
import { initEngine } from './engine';
import { loadPreferences } from './stores/preferences';
import { loadProfile } from './stores/profile';
import { Artwork, PageSkeleton } from './components/Shared';
import { Dialog } from './components/ui/Dialog';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

const CinemaIntro = lazy(() => import('./components/intro/CinemaIntro'));
const browse = () => import('./pages/BrowsePages');
const titlePages = () => import('./pages/TitlePages');
const account = () => import('./pages/AccountPages');
const HomePage = lazy(() => browse().then((module) => ({ default: module.HomePage })));
const PersonPage = lazy(() => browse().then((module) => ({ default: module.PersonPage })));
const CatalogPage = lazy(() => browse().then((module) => ({ default: module.CatalogPage })));
const LibraryPage = lazy(() => browse().then((module) => ({ default: module.LibraryPage })));
const HistoryPage = lazy(() => browse().then((module) => ({ default: module.HistoryPage })));
const CollectionsPage = lazy(() =>
  browse().then((module) => ({ default: module.CollectionsPage })),
);
const NotFoundPage = lazy(() => browse().then((module) => ({ default: module.NotFoundPage })));
const TitlePage = lazy(() => titlePages().then((module) => ({ default: module.TitlePage })));
const WatchPage = lazy(() => titlePages().then((module) => ({ default: module.WatchPage })));
const ProfilePage = lazy(() => account().then((module) => ({ default: module.ProfilePage })));
const SettingsPage = lazy(() => account().then((module) => ({ default: module.SettingsPage })));
const AdminPage = lazy(() => account().then((module) => ({ default: module.AdminPage })));

const pageTitles: Record<string, string> = {
  '/catalog': 'Каталог',
  '/new': 'Новинки',
  '/library': 'Моя коллекция',
  '/history': 'История просмотра',
  '/collections': 'Подборки',
  '/profile': 'Профиль',
  '/settings': 'Настройки',
  '/admin': 'Управление',
};
const avatarColors: Record<string, string> = {
  orbit: '#b8bfcb',
  portal: '#b8e986',
  ladybug: '#ff647e',
  star: '#f2b8db',
  chemistry: '#a6c39b',
  moon: '#b5c9f0',
};
const getViewer = loadProfile;
const getRecent = (): string[] => {
  const value = readStorage<unknown>('frame:recent-searches', []);
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string').slice(0, 5)
    : [];
};
const normalize = (query: string) =>
  query
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();

import { Projectionist } from './components/Projectionist';
export default function App() {
  const [night, setNight] = useState(() => readStorage('frame:night', false));
  useEffect(() => {
    document.documentElement.classList.toggle('night', night);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', night ? '#141415' : '#ffffff');
  }, [night]);
  const { catalog, allCatalog, loading, error } = useCatalog();
  const location = useLocation();
  const navigate = useNavigate();
  const [viewer, setViewer] = useState(getViewer);
  const [intro, setIntro] = useState(false);
  const finishIntro = useCallback(() => setIntro(false), []);
  const [syncFailed, setSyncFailed] = useState(false);
  useEffect(() => {
    const handle = (event: Event) => setSyncFailed((event as CustomEvent<boolean>).detail);
    window.addEventListener('frame:sync', handle);
    return () => window.removeEventListener('frame:sync', handle);
  }, []);
  const [shortcuts, setShortcuts] = useState(false);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [recentIds, setRecentIds] = useState(getRecent);
  const deferredQuery = useDeferredValue(query);
  const [activeResult, setActiveResult] = useState(-1);
  const [profile, setProfile] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [toast, setToast] = useState('');
  const [online, setOnline] = useState(() => navigator.onLine);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const initialRoute = useRef(true);
  const isWatch = location.pathname.startsWith('/watch/');
  const isImmersive =
    location.pathname === '/' || isWatch || location.pathname.startsWith('/title/');
  const notify = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 4000);
  }, []);
  const reportLibraryError = useCallback(
    () => notify('Не удалось сохранить коллекцию. Проверь доступ к хранилищу браузера.'),
    [notify],
  );
  const { library, toggleLibrary } = useLibrary(reportLibraryError);
  const api = useMemo(() => ({ library, toggleLibrary, notify }), [library, toggleLibrary, notify]);

  useEffect(() => {
    let warned = false;
    const reportStorageFailure = () => {
      if (warned) return;
      warned = true;
      notify('История доступна до закрытия вкладки: браузер не разрешает сохранить её.');
    };
    window.addEventListener('frame:storage-error', reportStorageFailure);
    return () => window.removeEventListener('frame:storage-error', reportStorageFailure);
  }, [notify]);

  useEffect(() => {
    void initEngine().then(() => window.dispatchEvent(new Event('frame:engine-ready')));
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    const sync = () => {
      setViewer(getViewer());
      const preferences = loadPreferences();
      document.documentElement.classList.toggle(
        'reduce-motion',
        preferences?.reduceMotion === true,
      );
      document.documentElement.classList.toggle('spoiler-safe', preferences?.spoilerSafe === true);
    };
    const connection = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener('frame:profile-updated', sync);
    window.addEventListener('frame:settings-updated', sync);
    window.addEventListener('storage', sync);
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    return () => {
      window.removeEventListener('frame:profile-updated', sync);
      window.removeEventListener('frame:settings-updated', sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
    };
  }, []);
  useEffect(() => {
    setSearch(false);
    setProfile(false);
    setMobile(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
    const show = catalog.find((item) => location.pathname.endsWith(`/${item.id}`));
    document.title = show
      ? `${show.title} — FRAME`
      : pageTitles[location.pathname]
        ? `${pageTitles[location.pathname]} — FRAME`
        : 'FRAME';
    if (!initialRoute.current) mainRef.current?.focus({ preventScroll: true });
    initialRoute.current = false;
  }, [location.pathname]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof Element &&
        event.target.closest('input,textarea,select,[contenteditable=true]');
      if (event.key === 'Escape') setShortcuts(false);
      if (
        !typing &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !document.querySelector('dialog[open]')
      ) {
        if (event.key === '?' || (event.code === 'Slash' && event.shiftKey)) {
          event.preventDefault();
          setShortcuts(true);
          return;
        }
        if (event.code === 'Slash') {
          event.preventDefault();
          setSearch(true);
          return;
        }
        if (!location.pathname.startsWith('/watch/') && /^Digit[1-4]$/.test(event.code)) {
          event.preventDefault();
          navigate(['/', '/catalog', '/collections', '/library'][Number(event.code.slice(-1)) - 1]);
          return;
        }
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        (event.code === 'KeyK' || event.key.toLowerCase() === 'k')
      ) {
        setShortcuts(false);
        event.preventDefault();
        setSearch((value) => !value);
      }
      if (event.key === 'Escape') {
        setSearch(false);
        setProfile(false);
        setMobile(false);
      }
    };
    const outside = (event: PointerEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node))
        setProfile(false);
    };
    document.addEventListener('keydown', keyboard);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', keyboard);
      document.removeEventListener('pointerdown', outside);
    };
  }, [navigate, location.pathname]);
  const results = useMemo(() => {
    const terms = normalize(deferredQuery).split(/\s+/).filter(Boolean);
    return catalog
      .filter((show) => {
        const haystack = normalize(
          `${show.title} ${show.originalTitle} ${show.genres.join(' ')} ${show.cast.join(' ')} ${show.directors?.join(' ') || ''}`,
        );
        return terms.every((term) => haystack.includes(term));
      })
      .slice(0, 8);
  }, [catalog, deferredQuery]);
  useEffect(() => setActiveResult(-1), [deferredQuery]);
  useEffect(() => {
    if (activeResult >= 0)
      document
        .getElementById(`search-result-${activeResult}`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [activeResult]);
  const openResult = (id: string) => {
    const searches = readStorage<unknown>('frame:recent-searches', []);
    const previous = Array.isArray(searches)
      ? searches.filter((value): value is string => typeof value === 'string')
      : [];
    const next = [id, ...previous.filter((value) => value !== id)].slice(0, 5);
    writeStorage('frame:recent-searches', next);
    setRecentIds(next);
    setSearch(false);
    navigate(`/title/${id}`);
  };
  const recent = Array.isArray(recentIds)
    ? recentIds.map((id) => catalog.find((show) => show.id === id)).filter(Boolean)
    : [];

  return (
    <>
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        К содержимому
      </a>
      <header className={`header ${isImmersive ? 'header-immersive' : ''}`}>
        <Link to="/" className="brand" aria-label="FRAME — главная">
          <Projectionist small />
        </Link>
        <nav className="desktop-nav" aria-label="Главная навигация">
          <NavLink to="/" end>
            Главная
          </NavLink>
          <NavLink to="/catalog">Каталог</NavLink>
          <NavLink to="/collections">Подборки</NavLink>
        </nav>
        <div className="header-tools">
          <button
            type="button"
            className="search-trigger"
            onClick={() => setSearch(true)}
            aria-label="Поиск"
          >
            <Search size={19} />
            <span>Поиск по каталогу</span>
            <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <NavLink className="shelf-link" to="/library" aria-label="Моя коллекция">
            <Bookmark size={17} />
            <span>Моя коллекция</span>
          </NavLink>
          <button
            className="open-keys"
            title="Горячие клавиши · ?"
            aria-label="Горячие клавиши"
            onClick={() => setShortcuts(true)}
          >
            <Keyboard size={19} />
          </button>
          <button
            className="light-switch"
            aria-pressed={night}
            aria-label="Ночной режим"
            title={night ? 'Включить свет' : 'Выключить свет'}
            onClick={() => {
              setNight(!night);
              try {
                writeStorage('frame:night', !night);
              } catch {
                notify('Настройка действует до перезагрузки.');
              }
            }}
          >
            {night ? <Moon size={20} /> : <Sun size={21} />}
          </button>
          <div className="profile-host" ref={profileRef}>
            <button
              type="button"
              className="avatar-button"
              aria-label="Меню профиля"
              aria-expanded={profile}
              aria-controls="profile-menu"
              style={
                {
                  '--avatar-color': avatarColors[viewer.avatar] || avatarColors.orbit,
                } as React.CSSProperties
              }
              onClick={() => setProfile((value) => !value)}
            >
              <User size={20} />
            </button>
            {profile && (
              <nav id="profile-menu" className="popover profile-menu" aria-label="Профиль">
                <div className="profile-menu-name">{session.user?.username || viewer.name}</div>
                {serverMode && (
                  <Link to="/access">
                    <User size={18} />
                    {session.user ? 'Аккаунт и выход' : 'Войти'}
                  </Link>
                )}
                <Link to="/profile">
                  <User size={18} />
                  Мой профиль
                </Link>
                <Link to="/library">
                  <Bookmark size={18} />
                  Моя коллекция
                </Link>
                <Link to="/history">
                  <Clock size={18} />
                  История просмотра
                </Link>
                <Link to="/settings">
                  <Settings size={18} />
                  Настройки
                </Link>
                {(!serverMode || session.user?.admin) && (
                  <Link to="/admin" onPointerEnter={() => void account()}>
                    <Shield size={18} />
                    Управление
                  </Link>
                )}
              </nav>
            )}
          </div>
          <button
            type="button"
            className="icon-btn mobile-menu-button"
            aria-label={mobile ? 'Закрыть навигацию' : 'Открыть навигацию'}
            aria-expanded={mobile}
            aria-controls="mobile-navigation"
            onClick={() => setMobile((value) => !value)}
          >
            {mobile ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      {mobile && (
        <nav id="mobile-navigation" className="mobile-nav" aria-label="Навигация">
          <NavLink to="/" end>
            <Home size={20} />
            Главная
          </NavLink>
          <NavLink to="/catalog">
            <Film size={20} />
            Каталог
          </NavLink>
          <NavLink to="/collections">
            <Compass size={20} />
            Подборки
          </NavLink>
          <NavLink to="/library">
            <Bookmark size={20} />
            Коллекция
          </NavLink>
          <NavLink to="/history">
            <Clock size={20} />
            История
          </NavLink>
          <NavLink to="/settings">
            <Settings size={20} />
            Настройки
          </NavLink>
          <button
            onClick={() => {
              setNight(!night);
              writeStorage('frame:night', !night);
              setMobile(false);
            }}
          >
            {night ? <Sun size={20} /> : <Moon size={20} />}
            {night ? 'Светлая тема' : 'Тёмная тема'}
          </button>
          <button
            onClick={() => {
              setShortcuts(true);
              setMobile(false);
            }}
          >
            <Keyboard size={20} />
            Клавиши
          </button>
        </nav>
      )}
      {syncFailed && online && (
        <div className="offline-notice" role="alert">
          Не удалось синхронизировать изменения. Проверьте подключение и вход в аккаунт.
        </div>
      )}
      {!online && (
        <div className="offline-notice" role="status">
          Нет подключения к сети. Сохранённые данные доступны.
        </div>
      )}
      <main id="main-content" ref={mainRef} tabIndex={-1}>
        <ErrorBoundary key={location.pathname}>
          <Suspense fallback={<PageSkeleton />}>
            <Routes>
              <Route path="/" element={<HomePage {...api} />} />
              <Route path="/catalog" element={<CatalogPage {...api} />} />
              <Route path="/new" element={<CatalogPage {...api} latest />} />
              <Route path="/library" element={<LibraryPage {...api} />} />
              <Route path="/history" element={<HistoryPage {...api} />} />
              <Route path="/collections" element={<CollectionsPage {...api} />} />
              <Route path="/person/:name" element={<PersonPage {...api} />} />
              <Route path="/title/:id" element={<TitlePage {...api} />} />
              <Route path="/watch/:id" element={<WatchPage {...api} />} />
              <Route path="/profile" element={<ProfilePage notify={notify} />} />
              <Route path="/settings" element={<SettingsPage notify={notify} />} />
              <Route path="/access" element={<Access />} />
              <Route
                path="/admin"
                element={
                  serverMode && !session.user?.admin ? (
                    <Access admin />
                  ) : (
                    <AdminPage shows={allCatalog} notify={notify} />
                  )
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      {!isWatch && (
        <footer>
          <Credits catalog={catalog} />
          <div className="footer">
            <Link to="/" className="brand" aria-label="FRAME — главная">
              frame<span className="brand-dot">.</span>
            </Link>
            <nav aria-label="Дополнительно">
              <Link to="/catalog">Каталог</Link>
              <Link to="/history">История</Link>
              <Link to="/settings">Настройки</Link>
              {!serverMode || session.user?.admin ? (
                <Link to="/admin">Управление</Link>
              ) : (
                <Link to="/access">{session.user ? 'Аккаунт' : 'Войти'}</Link>
              )}
              <button
                type="button"
                onClick={() => {
                  if (
                    loadPreferences().reduceMotion ||
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches
                  )
                    notify('Анимация отключена в настройках движения');
                  else setIntro(true);
                }}
              >
                <Film size={15} />
                Заставка
              </button>
            </nav>
          </div>
        </footer>
      )}
      <Dialog
        open={shortcuts}
        onClose={() => setShortcuts(false)}
        label="Горячие клавиши"
        className="key-window"
      >
        <div className="window-title">
          <button aria-label="Закрыть окно" onClick={() => setShortcuts(false)}>
            <X size={12} />
          </button>
          Горячие клавиши
        </div>
        <dl>
          {[
            ['Поиск', '⌘ / Ctrl K', '/'],
            ['Главная, каталог, подборки, коллекция', '1 – 4'],
            ['Другой фильм на главной', '←', '→'],
            ['Случайный фильм на главной', 'R'],
            ['В коллекцию с главной', 'S'],
            ['Воспроизведение или пауза', 'Пробел'],
            ['Перемотка на 10 секунд', '←', '→'],
            ['Громкость', '↑', '↓'],
            ['Кинозал', 'T'],
            ['Полный экран', 'F'],
            ['Без звука', 'M'],
            ['Это окно', '?'],
          ].map(([label, ...keys]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Dialog>
      <Dialog
        open={search}
        onClose={() => setSearch(false)}
        label="Поиск по каталогу"
        className="search-dialog"
        initialFocus={searchInput}
      >
        <div className="search-input-row">
          <Search size={23} />
          <input
            ref={searchInput}
            value={query}
            aria-label="Название, жанр или актёр"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={results.length > 0 && !loading && !error}
            aria-controls={results.length > 0 && !loading && !error ? 'search-results' : undefined}
            aria-activedescendant={
              results[activeResult] ? `search-result-${activeResult}` : undefined
            }
            placeholder="Фильм, сериал или жанр"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveResult((value) => Math.min(value + 1, results.length - 1));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveResult((value) => Math.max(value - 1, 0));
              }
              if (event.key === 'Enter' && results[activeResult < 0 ? 0 : activeResult])
                openResult(results[activeResult < 0 ? 0 : activeResult].id);
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Очистить поиск"
              onClick={() => {
                setQuery('');
                searchInput.current?.focus();
              }}
            >
              <X size={17} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn close-search"
            aria-label="Закрыть поиск"
            onClick={() => setSearch(false)}
          >
            <X size={21} />
          </button>
        </div>
        <div className="search-body">
          {!query && recent.length > 0 && (
            <div className="recent-searches">
              <div className="search-section-head">
                <h2>Недавно искали</h2>
                <button
                  className="text-button"
                  onClick={() => {
                    writeStorage('frame:recent-searches', []);
                    setRecentIds([]);
                  }}
                >
                  Очистить
                </button>
              </div>
              <div>
                {recent.map(
                  (show) =>
                    show && (
                      <button type="button" key={show.id} onClick={() => openResult(show.id)}>
                        <Clock size={14} />
                        {show.title}
                      </button>
                    ),
                )}
              </div>
            </div>
          )}
          <div className="search-section-head">
            <h2>{query ? 'Результаты поиска' : 'В каталоге'}</h2>
            <span aria-live="polite">{query ? results.length : ''}</span>
          </div>
          {loading ? (
            <p className="search-empty" role="status">
              Загрузка каталога…
            </p>
          ) : error ? (
            <p className="search-empty" role="alert">
              Каталог недоступен. Попробуй позже.
            </p>
          ) : results.length ? (
            <ul
              className="search-result-list"
              id="search-results"
              role="listbox"
              aria-label="Найденные фильмы и сериалы"
            >
              {results.map((show, index) => (
                <li
                  key={show.id}
                  id={`search-result-${index}`}
                  role="option"
                  aria-selected={activeResult === index}
                  onClick={() => openResult(show.id)}
                >
                  <div className={`search-result ${activeResult === index ? 'active' : ''}`}>
                    <Artwork src={show.poster} sizes="64px" alt="" />
                    <span>
                      <strong>{show.title}</strong>
                      <small>
                        {show.year}
                        <span>{show.genres[0]}</span>
                        <span>{show.age}</span>
                      </small>
                    </span>
                    <span className="search-rating">
                      {show.rating ? show.rating.toFixed(1) : ''}
                    </span>
                    <ArrowUpRight size={18} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="search-empty">
              <Search size={28} />
              <h3>Ничего не найдено</h3>
              <p>Попробуй другое название или жанр.</p>
            </div>
          )}
        </div>
        <div className="search-hint">
          <span>↑ ↓ выбрать</span>
          <span>Enter открыть</span>
          <span>Esc закрыть</span>
        </div>
      </Dialog>
      {intro && (
        <Suspense fallback={null}>
          <CinemaIntro onComplete={finishIntro} />
        </Suspense>
      )}
      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toast && (
          <div className="snackbar">
            <Check size={18} />
            <span>{toast}</span>
            <button type="button" aria-label="Закрыть уведомление" onClick={() => setToast('')}>
              <X size={17} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
