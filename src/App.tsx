import { t } from './i18n';
import { LanguageSelect, useLanguage } from './i18n';
import { Credits } from './components/Projection';
import { demoMode, session, serverMode } from './services/session';
import { Access } from './pages/Access';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Routes,
  Route,
  NavLink,
  Link,
  useLocation,
  useNavigationType,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  Search,
  X,
  Sun,
  Moon,
  Info,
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
import { avatarOptions } from './components/avatars';
import { loadProfile } from './stores/profile';
import { Artwork, PageSkeleton } from './components/Shared';
import { Dialog } from './components/ui/Dialog';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

// A transition keeps the previous screen interactive. Only announce a slow chunk
// if the viewer is still going to the same destination.
function pageChunk<T>(load: Promise<T>) {
  const destination = window.location.hash;
  const timer = window.setTimeout(() => {
    if (destination === window.location.hash) {
      window.dispatchEvent(new CustomEvent('frame:route-wait', { detail: destination }));
    }
  }, 350);
  return load.finally(() => window.clearTimeout(timer));
}

function RouteProgress() {
  const route = useLocation();
  const [waiting, setWaiting] = useState('');
  useEffect(() => {
    const show = (event: Event) => setWaiting((event as CustomEvent<string>).detail);
    const clear = () => setWaiting('');
    window.addEventListener('frame:route-wait', show);
    window.addEventListener('popstate', clear);
    return () => {
      window.removeEventListener('frame:route-wait', show);
      window.removeEventListener('popstate', clear);
    };
  }, []);
  useEffect(() => setWaiting(''), [route.key]);
  if (!waiting || waiting === '#' + route.pathname + route.search + route.hash) return null;
  return <progress className="route-progress" aria-label={t('Загрузка страницы')} />;
}

const FilmCredits = lazy(() =>
  pageChunk(import('./pages/FilmCredits')).then((m) => ({ default: m.FilmCredits })),
);
const CinemaIntro = lazy(() => import('./components/intro/CinemaIntro'));
const browse = () => pageChunk(import('./pages/BrowsePages'));
const titlePages = () => pageChunk(import('./pages/TitlePages'));
const account = () => pageChunk(import('./pages/AccountPages'));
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
  '/credits': 'Авторы и лицензии',
  '/catalog': 'Каталог',
  '/new': 'Новинки',
  '/library': 'Моя коллекция',
  '/history': 'История просмотра',
  '/collections': 'Подборки',
  '/profile': 'Профиль',
  '/settings': 'Настройки',
  '/admin': 'Управление',
};
const getViewer = loadProfile;
const getRecent = (): string[] => {
  const value = readStorage<unknown>('frame:recent-searches', []);
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string').slice(0, 5)
    : [];
};
import { Projectionist } from './components/Projectionist';
export default function App() {
  const lang = useLanguage();
  const [night, setNight] = useState(() => readStorage('frame:night', false));
  useEffect(() => {
    document.documentElement.classList.toggle('night', night);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', night ? '#141415' : '#ffffff');
  }, [night]);
  const { catalog, allCatalog, loading, error, index } = useCatalog();
  const location = useLocation();
  const navigate = useNavigate();
  const [viewer, setViewer] = useState(getViewer);
  const Avatar =
    !session.user && viewer.avatar === 'orbit' && viewer.name === 'Киноман'
      ? User
      : (avatarOptions.find((item) => item.id === viewer.avatar)?.icon ?? User);
  const [intro, setIntro] = useState(false);
  const finishIntro = useCallback(() => setIntro(false), []);
  const [syncFailed, setSyncFailed] = useState(false);
  useEffect(() => {
    const handle = (event: Event) => setSyncFailed((event as CustomEvent<boolean>).detail);
    window.addEventListener('frame:sync', handle);
    return () => window.removeEventListener('frame:sync', handle);
  }, []);
  const [shortcuts, setShortcuts] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle('key-tips', shortcuts);
    return () => document.documentElement.classList.remove('key-tips');
  }, [shortcuts]);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [recentIds, setRecentIds] = useState(getRecent);
  const [activeResult, setActiveResult] = useState(-1);
  const [profile, setProfile] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [toast, setToast] = useState('');
  const [online, setOnline] = useState(() => navigator.onLine);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  const mobileButton = useRef<HTMLButtonElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const initialRoute = useRef(true);
  const navigation = useNavigationType();
  const positions = useRef(new Map<string, number>());
  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = previous;
    };
  }, []);
  useEffect(() => {
    const { key, pathname } = location;
    const map = positions.current;
    if (pathname.startsWith('/watch/')) return;
    const remember = () => {
      map.set(key, window.scrollY);
      if (map.size > 48) map.delete(map.keys().next().value!);
    };
    const y = map.get(key);
    if (navigation === 'POP' && y !== undefined) window.scrollTo({ top: y, behavior: 'instant' });
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [location.key, navigation, location.pathname]);
  const isCatalog = ['/catalog', '/new'].includes(location.pathname);
  const isWatch = location.pathname.startsWith('/watch/');
  const isImmersive =
    location.pathname === '/' || isWatch || location.pathname.startsWith('/title/');
  const notify = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 4000);
  }, []);
  const reportLibraryError = useCallback(
    () => notify(t('Не удалось сохранить коллекцию. Проверь доступ к хранилищу браузера.')),
    [notify],
  );
  const { library, toggleLibrary } = useLibrary(reportLibraryError);
  const api = useMemo(() => ({ library, toggleLibrary, notify }), [library, toggleLibrary, notify]);

  useEffect(() => {
    let warned = false;
    const reportStorageFailure = () => {
      if (warned) return;
      warned = true;
      notify(t('История доступна до закрытия вкладки: браузер не разрешает сохранить её.'));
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
    if (!initialRoute.current) setToast('');
    setShortcuts(false);
    setSearch(false);
    setProfile(false);
    setMobile(false);
    if (navigation !== 'POP' || !positions.current.has(location.key))
      window.scrollTo({ top: 0, behavior: 'instant' });
    if (!initialRoute.current) mainRef.current?.focus({ preventScroll: true });
    initialRoute.current = false;
  }, [location.pathname]);
  useEffect(() => {
    const show = catalog.find((item) => location.pathname.endsWith(`/${item.id}`));
    document.title = show
      ? `${show.title} — FRAME`
      : pageTitles[location.pathname]
        ? `${t(pageTitles[location.pathname])} — FRAME`
        : 'FRAME';
  }, [location.pathname, lang, catalog]);
  useEffect(() => {
    const focusSearch = () => {
      setMobile(false);
      setProfile(false);
      setShortcuts(false);
      if (isCatalog) {
        const field = document.querySelector<HTMLInputElement>('.catalog-search input');
        field?.focus();
        field?.select();
      } else setSearch((v) => !v);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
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
          if (!event.repeat && !isWatch) setShortcuts((v) => !v);
          return;
        }
        if (event.code === 'Slash') {
          event.preventDefault();
          focusSearch();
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
        if (!document.querySelector('dialog[open]:not(.search-dialog)')) focusSearch();
      }
      if (event.key === 'Escape') {
        if (profile) avatarButton.current?.focus({ preventScroll: true });
        if (mobile) mobileButton.current?.focus({ preventScroll: true });
        setSearch(false);
        setProfile(false);
        setMobile(false);
      }
    };
    const outside = (event: PointerEvent | FocusEvent) => {
      if (event.type === 'pointerdown') setShortcuts(false);
      if (
        event.target instanceof Element &&
        !event.target.closest('#mobile-navigation,.mobile-menu-button')
      )
        setMobile(false);
      if (profileRef.current && !profileRef.current.contains(event.target as Node))
        setProfile(false);
    };
    document.addEventListener('keydown', keyboard);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('keydown', keyboard);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [navigate, location.pathname, isCatalog, isWatch, profile, mobile]);
  const matching = useMemo(
    () => (search ? catalog.filter(index.find(query)) : []),
    [index, catalog, query, search],
  );
  const results = matching.slice(0, 8);
  useEffect(() => {
    setActiveResult(-1);
    const body = searchInput.current?.closest('dialog')?.querySelector('.search-body');
    if (body) body.scrollTop = 0;
  }, [query, search]);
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
    setQuery('');
    navigate(`/title/${id}`);
  };
  const closeNavigation = (event: React.MouseEvent) => {
    if (
      event.target instanceof Element &&
      event.target.closest('a') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      setMobile(false);
      setProfile(false);
    }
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
        {t('К содержимому')}
      </a>
      {!isWatch && (
        <header className={`header ${isImmersive ? 'header-immersive' : ''}`}>
          <Link to="/" className="brand" aria-label={t('FRAME — главная')}>
            <Projectionist small />
            <span className="frame-word">frame.</span>
          </Link>
          <nav className="desktop-nav" aria-label={t('Главная навигация')}>
            <NavLink to="/" end data-key="1" aria-keyshortcuts="1">
              {t('Главная')}
            </NavLink>
            <NavLink data-key="2" aria-keyshortcuts="2" to="/catalog">
              {t('Каталог')}
            </NavLink>
            <NavLink data-key="3" aria-keyshortcuts="3" to="/collections">
              {t('Подборки')}
            </NavLink>
          </nav>
          <div className="header-tools">
            {isCatalog ? (
              <CatalogSearch />
            ) : (
              <button
                type="button"
                aria-keyshortcuts="Control+k Meta+k /"
                className="search-trigger"
                onClick={() => {
                  setSearch(true);
                  setMobile(false);
                }}
                aria-label={t('Поиск')}
              >
                <Search size={19} />
                <span data-short={t('Поиск')}>{t('Поиск по каталогу')}</span>
                <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
              </button>
            )}
            <NavLink
              data-key="4"
              aria-keyshortcuts="4"
              className="shelf-link"
              to="/library"
              aria-label={t('Моя коллекция')}
            >
              <Bookmark size={17} />
              <span>{t('Моя коллекция')}</span>
            </NavLink>
            <button
              className="light-switch"
              aria-pressed={night}
              aria-label={t('Ночной режим')}
              title={night ? t('Включить свет') : t('Выключить свет')}
              onClick={() => {
                setNight(!night);
                try {
                  writeStorage('frame:night', !night);
                } catch {
                  notify(t('Настройка действует до перезагрузки.'));
                }
              }}
            >
              {night ? <Moon size={20} /> : <Sun size={21} />}
            </button>
            <div className="profile-host" ref={profileRef}>
              <button
                type="button"
                className="avatar-button"
                aria-label={t('Меню профиля')}
                aria-expanded={profile}
                aria-controls="profile-menu"
                ref={avatarButton}
                onClick={() => {
                  setMobile(false);
                  setProfile((value) => !value);
                }}
              >
                <Avatar size={20} />
              </button>
              {profile && (
                <nav
                  onClick={closeNavigation}
                  id="profile-menu"
                  className="popover profile-menu"
                  aria-label={t('Профиль')}
                >
                  <div className="profile-menu-name">
                    {viewer.name === 'Киноман'
                      ? session.user?.username || t('Киноман')
                      : viewer.name}
                    {session.user &&
                      viewer.name !== 'Киноман' &&
                      session.user.username !== viewer.name && (
                        <small>{session.user.username}</small>
                      )}
                  </div>
                  <LanguageSelect />
                  {serverMode && (
                    <NavLink to="/access">
                      <User size={18} />
                      {session.user ? t('Аккаунт и выход') : t('Войти')}
                    </NavLink>
                  )}
                  <NavLink to="/profile">
                    <Avatar size={18} />
                    {t('Мой профиль')}
                  </NavLink>
                  <NavLink to="/history">
                    <Clock size={18} />
                    {t('История просмотра')}
                  </NavLink>
                  <NavLink to="/settings">
                    <Settings size={18} />
                    {t('Настройки')}
                  </NavLink>
                  {!demoMode && (!serverMode || session.user?.admin) && (
                    <NavLink to="/admin" onPointerEnter={() => void import('./pages/AccountPages')}>
                      <Shield size={18} />
                      {t('Управление')}
                    </NavLink>
                  )}
                </nav>
              )}
            </div>
            <button
              type="button"
              ref={mobileButton}
              className="icon-btn mobile-menu-button"
              aria-label={mobile ? t('Закрыть навигацию') : t('Открыть навигацию')}
              aria-expanded={mobile}
              aria-controls="mobile-navigation"
              onClick={() => {
                setProfile(false);
                setMobile((value) => !value);
              }}
            >
              {mobile ? <X /> : <Menu />}
            </button>
          </div>
        </header>
      )}
      {mobile && !isWatch && (
        <nav
          onClick={closeNavigation}
          id="mobile-navigation"
          className="mobile-nav"
          aria-label={t('Навигация')}
        >
          <NavLink to="/" end>
            <Home size={20} />
            {t('Главная')}
          </NavLink>
          <NavLink to="/catalog">
            <Film size={20} />
            {t('Каталог')}
          </NavLink>
          <NavLink to="/collections">
            <Compass size={20} />
            {t('Подборки')}
          </NavLink>
          <NavLink to="/library">
            <Bookmark size={20} />
            {t('Коллекция')}
          </NavLink>
          <NavLink to="/history">
            <Clock size={20} />
            {t('История')}
          </NavLink>
          <NavLink to="/settings">
            <Settings size={20} />
            {t('Настройки')}
          </NavLink>
          <button
            onClick={() => {
              setNight(!night);
              writeStorage('frame:night', !night);
              setMobile(false);
            }}
          >
            {night ? <Sun size={20} /> : <Moon size={20} />}
            {night ? t('Светлая тема') : t('Тёмная тема')}
          </button>
        </nav>
      )}
      {demoMode && !isWatch && (
        <aside className="demo-note">{t('Демо · Данные только в этом браузере')}</aside>
      )}
      {syncFailed && online && (
        <div className="offline-notice" role="alert">
          {t('Не удалось синхронизировать изменения. Проверьте подключение и вход в аккаунт.')}
        </div>
      )}
      {!online && (
        <div className="offline-notice" role="status">
          {t('Нет подключения к сети. Сохранённые данные доступны.')}
        </div>
      )}
      <RouteProgress />
      <main id="main-content" ref={mainRef} tabIndex={-1}>
        {/* Keep the current page visible while React resolves a lazy route. */}
        <Suspense fallback={<PageSkeleton />}>
          <ErrorBoundary key={location.pathname}>
            <Routes>
              <Route path="/" element={<HomePage {...api} />} />
              <Route path="/credits" element={<FilmCredits />} />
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
              {demoMode ? (
                <Route path="/admin" element={<Access />} />
              ) : (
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
              )}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </ErrorBoundary>
        </Suspense>
      </main>
      {!isWatch && (
        <footer>
          <Credits catalog={catalog} />
          <div className="footer">
            <Link to="/" className="brand" aria-label={t('FRAME — главная')}>
              frame<span className="brand-dot">.</span>
            </Link>
            <nav aria-label={t('Дополнительно')}>
              <Link to="/catalog">{t('Каталог')}</Link>
              <Link to="/history">{t('История')}</Link>
              <Link to="/settings">{t('Настройки')}</Link>
              <Link to="/credits">{t('Авторы и лицензии')}</Link>
              {demoMode ? null : !serverMode || session.user?.admin ? (
                <Link to="/admin">{t('Управление')}</Link>
              ) : (
                <Link to="/access">{session.user ? t('Аккаунт') : t('Войти')}</Link>
              )}
              <button
                type="button"
                onClick={() => {
                  if (
                    loadPreferences().reduceMotion ||
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches
                  )
                    notify(t('Анимация отключена в настройках движения'));
                  else setIntro(true);
                }}
              >
                <Film size={15} />
                {t('Заставка')}
              </button>
            </nav>
          </div>
        </footer>
      )}
      <Dialog
        open={search}
        onClose={() => setSearch(false)}
        label={t('Поиск по каталогу')}
        className="search-dialog"
        initialFocus={searchInput}
      >
        <div className="search-input-row">
          <div className="search-field">
            <Search size={20} />
            <input
              ref={searchInput}
              value={query}
              maxLength={200}
              enterKeyHint="search"
              autoComplete="off"
              aria-label={t('Название, жанр или актёр')}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={results.length > 0 && !loading && !error}
              aria-controls={
                results.length > 0 && !loading && !error ? 'search-results' : undefined
              }
              aria-activedescendant={
                results[activeResult] ? `search-result-${activeResult}` : undefined
              }
              placeholder={t('Поиск по каталогу')}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || !results.length || loading || error) return;
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setActiveResult((value) => (value + 1) % results.length);
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setActiveResult((value) => (value <= 0 ? results.length - 1 : value - 1));
                }
                if (event.key === 'Enter' && results[activeResult < 0 ? 0 : activeResult])
                  openResult(results[activeResult < 0 ? 0 : activeResult].id);
              }}
            />
            {query && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Очистить поиск')}
                onClick={() => {
                  setQuery('');
                  searchInput.current?.focus();
                }}
              >
                <X size={17} />
              </button>
            )}
          </div>
          <button
            type="button"
            className="close-search"
            aria-label={t('Закрыть поиск')}
            onClick={() => setSearch(false)}
          >
            {t('Отмена')}
          </button>
        </div>
        <div className="search-body">
          {!query && recent.length > 0 && (
            <div className="recent-searches">
              <div className="search-section-head">
                <h2>{t('Недавно искали')}</h2>
                <button
                  className="text-button"
                  onClick={() => {
                    searchInput.current?.focus();
                    writeStorage('frame:recent-searches', []);
                    setRecentIds([]);
                  }}
                >
                  {t('Очистить')}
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
            <h2>{query ? t('Результаты поиска') : t('В каталоге')}</h2>
            <span aria-live="polite">
              {query
                ? matching.length > results.length
                  ? results.length + ' / ' + matching.length
                  : matching.length
                : ''}
            </span>
          </div>
          {loading ? (
            <p className="search-empty" role="status">
              {t('Загрузка каталога…')}
            </p>
          ) : error ? (
            <p className="search-empty" role="alert">
              {t('Каталог недоступен. Попробуй позже.')}
            </p>
          ) : results.length ? (
            <ul
              className="search-result-list"
              id="search-results"
              role="listbox"
              aria-label={t('Найденные фильмы и сериалы')}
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
                        {show.age && <span>{show.age}</span>}
                      </small>
                    </span>
                    {show.rating > 0 && (
                      <span className="search-rating">{show.rating.toFixed(1)}</span>
                    )}
                    <ArrowUpRight size={18} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="search-empty" role="status">
              <Projectionist />
              <h3>{t('Ничего не найдено')}</h3>
              <p>{t('Попробуй другое название или жанр.')}</p>
            </div>
          )}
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
            <Info size={18} aria-hidden="true" />
            <span>{toast}</span>
            <button
              type="button"
              aria-label={t('Закрыть уведомление')}
              onClick={() => setToast('')}
            >
              <X size={17} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function CatalogSearch() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const field = useRef<HTMLInputElement>(null);
  const update = (q: string) => {
    const next = new URLSearchParams(params);
    if (q) next.set('q', q);
    else next.delete('q');
    next.delete('page');
    setParams(next, { replace: true });
  };
  return (
    <div className="search-trigger catalog-search" onClick={() => field.current?.focus()}>
      <Search size={19} />
      <input
        type="search"
        ref={field}
        aria-label={t('Поиск в каталоге')}
        aria-keyshortcuts="Control+k Meta+k /"
        placeholder={t('Поиск по каталогу')}
        value={query}
        maxLength={200}
        onChange={(e) => update(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            if (query) update('');
            else field.current?.blur();
          }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing)
            document
              .querySelector<HTMLAnchorElement>('.register-line > a, .catalog-grid .poster-art a')
              ?.click();
        }}
      />
      {query ? (
        <button
          className="icon-btn"
          aria-label={t('Очистить поиск в каталоге')}
          onClick={() => update('')}
        >
          <X size={17} />
        </button>
      ) : (
        <kbd aria-hidden="true">
          {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}
        </kbd>
      )}
    </div>
  );
}
