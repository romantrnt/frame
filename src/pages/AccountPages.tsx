import { serverMode, session } from '../services/session';
import { Management, downloadCatalog } from './Management';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Aperture,
  ArrowDownToLine,
  ArrowUpRight,
  Bookmark,
  Bug,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clapperboard,
  Film,
  Glasses,
  History,
  LoaderCircle,
  Moon,
  Pencil,
  Search,
  Settings2,
  Shield,
  Star,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Show } from '../data';
import { loadProfile, saveProfile, type Profile } from '../stores/profile';
import {
  loadPreferences,
  savePreferences,
  resetPreferences,
  type Preferences,
} from '../stores/preferences';
import { getAdminCatalog, updateCatalogEntry } from '../services/api';
import './account.css';

export { loadProfile } from '../stores/profile';
type PageProps = { notify: (message: string) => void };
type AvatarOption = {
  id: Profile['avatar'];
  name: string;
  icon: LucideIcon;
};
export const avatarOptions: AvatarOption[] = [
  {
    id: 'orbit',
    name: 'Хлопушка',
    icon: Clapperboard,
  },
  {
    id: 'portal',
    name: 'Объектив',
    icon: Aperture,
  },
  {
    id: 'ladybug',
    name: 'Леди Баг',
    icon: Bug,
  },
  { id: 'star', name: 'Звезда', icon: Star },
  {
    id: 'chemistry',
    name: 'Очки',
    icon: Glasses,
  },
  { id: 'moon', name: 'Луна', icon: Moon },
];

export function ProfileAvatar({
  id,
  size = 'normal',
}: {
  id: string;
  size?: 'small' | 'normal' | 'large';
}) {
  const option = avatarOptions.find((avatar) => avatar.id === id) ?? avatarOptions[0];
  return (
    <span
      className={`account-avatar account-avatar--${size} account-avatar--${option.id}`}
      aria-hidden="true"
    >
      <option.icon />
    </span>
  );
}

function AccountNavigation() {
  return (
    <aside className="account-sidebar">
      <nav aria-label="Личный кабинет">
        <NavLink to="/profile">
          <UserRound aria-hidden="true" />
          Профиль
        </NavLink>
        <NavLink to="/settings">
          <Settings2 aria-hidden="true" />
          Настройки
        </NavLink>
        <NavLink to="/library">
          <Bookmark aria-hidden="true" />
          Коллекция
        </NavLink>
        <NavLink to="/history">
          <History aria-hidden="true" />
          История
        </NavLink>
        {serverMode && (
          <NavLink to="/access">
            <UserRound aria-hidden="true" />
            {session.user ? 'Аккаунт' : 'Войти'}
          </NavLink>
        )}
        {(!serverMode || session.user?.admin) && (
          <NavLink
            to="/admin"
            className={({ isActive }) => `account-nav-admin${isActive ? ' active' : ''}`}
          >
            <Shield aria-hidden="true" />
            Управление
          </NavLink>
        )}
      </nav>
    </aside>
  );
}

function AccountLayout({
  title,
  children,
  actions,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`page-container account-page${wide ? ' account-page--wide' : ''}`}>
      <div className="account-window">
        <header className="account-heading">
          <h1>{title}</h1>
          <div className="account-window-actions">
            {actions}
            <Link to="/" className="icon-btn account-window-close" aria-label="Закрыть кабинет">
              <X aria-hidden="true" />
            </Link>
          </div>
        </header>
        <div className="account-layout">
          <AccountNavigation />
          <div className="account-main">{children}</div>
        </div>
      </div>
    </div>
  );
}

function Dialog({
  title,
  children,
  onClose,
  busy = false,
  description,
  className = '',
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  description?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    heading.current?.focus();
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`account-dialog ${className}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (busy || event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <div className="account-dialog-heading">
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Закрыть"
          disabled={busy}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>
      {description && (
        <p id={descriptionId} className="account-dialog-description">
          {description}
        </p>
      )}
      {children}
    </dialog>
  );
}

function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
  error,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  error?: string;
}) {
  return (
    <Dialog title={title} description={description} onClose={onCancel} busy={busy}>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className="account-dialog-actions">
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
          Отмена
        </button>
        <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy}>
          {busy && <LoaderCircle className="account-spinner" aria-hidden="true" />}
          {busy ? 'Сохранение…' : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

function ErrorNotice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="account-error" role="alert">
      <CircleAlert aria-hidden="true" />
      <div>{children}</div>
      {action}
    </div>
  );
}

function persistenceError(error: unknown, subject = 'Изменения'): string {
  const status =
    typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 0;
  if (status === 401 || status === 403)
    return 'Нет доступа к изменению каталога. Обратись к администратору.';
  if (status === 409) return 'Запись уже изменилась. Обнови каталог и повтори изменение.';
  if (error instanceof Error && /quota|storage|хран|мест|доступ.*данн/i.test(error.message))
    return `${subject} не сохранены. Проверь доступное место и разрешение на хранение данных.`;
  return `${subject} не сохранены. Повтори попытку.`;
}

function useUnsavedChanges(dirty: boolean) {
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      const route = destination.hash.startsWith('#/')
        ? destination.hash.slice(1)
        : destination.pathname + destination.search + destination.hash;
      if (route.split('?')[0] === location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingPath(route);
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, location.pathname]);
  return pendingPath ? (
    <ConfirmDialog
      title="Выйти без сохранения?"
      description="Изменения в этой форме не будут сохранены."
      confirmLabel="Выйти без сохранения"
      onCancel={() => setPendingPath(null)}
      onConfirm={() => {
        const path = pendingPath;
        setPendingPath(null);
        navigate(path);
      }}
    />
  ) : null;
}

function SaveBar({
  dirty,
  busy,
  onReset,
  status,
}: {
  dirty: boolean;
  busy: boolean;
  onReset: () => void;
  status?: string;
}) {
  return (
    <div className="account-savebar">
      <span aria-live="polite">
        {busy
          ? 'Сохранение изменений…'
          : dirty
            ? 'Есть несохранённые изменения'
            : status || 'Без изменений'}
      </span>
      <div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!dirty || busy}
          onClick={onReset}
        >
          Отменить
        </button>
        <button type="submit" className="btn btn-primary" disabled={!dirty || busy}>
          {busy ? (
            <LoaderCircle className="account-spinner" aria-hidden="true" />
          ) : (
            <Check aria-hidden="true" />
          )}
          {busy ? 'Сохранение…' : 'Сохранить'}
        </button>
      </div>
    </div>
  );
}

export function ProfilePage({ notify }: PageProps) {
  const [saved, setSaved] = useState(loadProfile);
  const [draft, setDraft] = useState<Profile>(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<{ name?: string; bio?: string }>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);
  const dirty =
    draft.name !== saved.name || draft.bio !== saved.bio || draft.avatar !== saved.avatar;
  const leaveConfirmation = useUnsavedChanges(dirty);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const validation = {
      name: !draft.name.trim()
        ? 'Введи имя профиля'
        : draft.name.trim().length > 40
          ? 'Имя должно быть короче 41 символа'
          : undefined,
      bio: draft.bio.length > 160 ? 'Описание должно быть короче 161 символа' : undefined,
    };
    setErrors(validation);
    if (validation.name) {
      nameRef.current?.focus();
      return;
    }
    if (validation.bio) {
      bioRef.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await saveProfile({ ...draft, name: draft.name.trim(), bio: draft.bio.trim() });
      setSaved(next);
      setDraft(next);
      notify('Профиль сохранён');
    } catch (failure) {
      setError(persistenceError(failure, 'Данные профиля'));
    } finally {
      setBusy(false);
    }
  }
  function reset() {
    setDraft(saved);
    setErrors({});
    setError('');
  }
  return (
    <AccountLayout title="Профиль">
      <form className="account-form" onSubmit={submit} noValidate aria-busy={busy}>
        <section className="account-section account-profile-content">
          <div className="account-viewer">
            <ProfileAvatar id={draft.avatar} size="large" />
            <div className="account-viewer-name">
              <strong>{saved.name}</strong>
              {serverMode && <span>{session.user?.username ?? 'Гостевой профиль'}</span>}
            </div>
          </div>
          <fieldset className="account-avatar-field" disabled={busy}>
            <legend>Аватар</legend>
            <div className="account-avatar-picker">
              <div className="account-avatar-options">
                {avatarOptions.map((option) => (
                  <label
                    key={option.id}
                    className={`account-avatar-option${draft.avatar === option.id ? ' selected' : ''}`}
                    title={option.name}
                  >
                    <input
                      type="radio"
                      name="avatar"
                      value={option.id}
                      checked={draft.avatar === option.id}
                      onChange={() => setDraft((previous) => ({ ...previous, avatar: option.id }))}
                    />
                    <ProfileAvatar id={option.id} />
                    <span className="account-sr-only">{option.name}</span>
                    {draft.avatar === option.id && (
                      <span className="account-avatar-check">
                        <Check aria-hidden="true" />
                      </span>
                    )}
                  </label>
                ))}
              </div>
            </div>
          </fieldset>
          <div className="account-form-fields">
            <div className="account-field">
              <label htmlFor="profile-name">Имя</label>
              <input
                id="profile-name"
                ref={nameRef}
                name="name"
                autoComplete="nickname"
                maxLength={40}
                value={draft.name}
                disabled={busy}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'profile-name-error' : 'profile-name-hint'}
                onChange={(event) => {
                  setDraft((previous) => ({ ...previous, name: event.target.value }));
                  setErrors((previous) => ({ ...previous, name: undefined }));
                }}
              />
              <span className="account-field-hint" id="profile-name-hint">
                До 40 символов
              </span>
              {errors.name && (
                <span className="account-field-error" id="profile-name-error">
                  {errors.name}
                </span>
              )}
            </div>
            <div className="account-field">
              <label htmlFor="profile-bio">
                О себе <span>необязательно</span>
              </label>
              <textarea
                id="profile-bio"
                ref={bioRef}
                name="bio"
                autoComplete="off"
                maxLength={160}
                rows={3}
                value={draft.bio}
                disabled={busy}
                aria-invalid={Boolean(errors.bio)}
                aria-describedby={errors.bio ? 'profile-bio-error' : 'profile-bio-count'}
                onChange={(event) => {
                  setDraft((previous) => ({ ...previous, bio: event.target.value }));
                  setErrors((previous) => ({ ...previous, bio: undefined }));
                }}
              />
              <span className="account-field-hint account-character-count" id="profile-bio-count">
                {draft.bio.length} / 160
              </span>
              {errors.bio && (
                <span className="account-field-error" id="profile-bio-error">
                  {errors.bio}
                </span>
              )}
            </div>
          </div>
        </section>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <SaveBar dirty={dirty} busy={busy} onReset={reset} />
      </form>
      {leaveConfirmation}
    </AccountLayout>
  );
}

function PreferenceSwitch({
  name,
  title,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  name: string;
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="account-setting-row" htmlFor={name}>
      <span className="account-setting-copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
      <span className="account-switch">
        <input
          id={name}
          type="checkbox"
          role="switch"
          name={name}
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          disabled={disabled}
        />
        <span className="account-switch-track" aria-hidden="true">
          <span>
            <Check />
          </span>
        </span>
      </span>
    </label>
  );
}

export function SettingsPage({ notify }: PageProps) {
  const [params, setParams] = useSearchParams();
  const section = ['playback', 'appearance', 'data'].includes(params.get('section') || '')
    ? params.get('section')!
    : 'playback';
  const [saved, setSaved] = useState(loadPreferences);
  const [draft, setDraft] = useState<Preferences>(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [resetError, setResetError] = useState('');
  const dirty = Object.keys(saved).some(
    (key) => draft[key as keyof Preferences] !== saved[key as keyof Preferences],
  );
  const leaveConfirmation = useUnsavedChanges(dirty);
  function update<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await savePreferences(draft);
      setSaved(next);
      setDraft(next);
      notify('Настройки сохранены');
    } catch (failure) {
      setError(persistenceError(failure, 'Настройки'));
    } finally {
      setBusy(false);
    }
  }
  async function reset() {
    setBusy(true);
    setResetError('');
    try {
      const next = await resetPreferences();
      setSaved(next);
      setDraft(next);
      setError('');
      setResetOpen(false);
      notify('Настройки сброшены');
    } catch (failure) {
      setResetError(persistenceError(failure, 'Настройки'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AccountLayout title="Настройки">
      <nav className="account-tabs account-segmented" aria-label="Разделы настроек">
        {[
          { id: 'playback', label: 'Воспроизведение' },
          { id: 'appearance', label: 'Интерфейс' },
          { id: 'data', label: 'Данные' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-current={section === tab.id ? 'page' : undefined}
            className={section === tab.id ? 'active' : ''}
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set('section', tab.id);
              setParams(next, { replace: true });
            }}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <form className="account-form" onSubmit={submit} aria-busy={busy}>
        {section === 'playback' && (
          <section className="account-section" aria-label="Воспроизведение">
            <PreferenceSwitch
              name="autoplay"
              title="Следующая серия автоматически"
              description="Продолжать просмотр после окончания серии"
              checked={draft.autoplay}
              onChange={(value) => update('autoplay', value)}
              disabled={busy}
            />
            <PreferenceSwitch
              name="subtitles"
              title="Субтитры по умолчанию"
              description="Включать субтитры при запуске видео"
              checked={draft.subtitles}
              onChange={(value) => update('subtitles', value)}
              disabled={busy}
            />
            <div className="account-setting-row">
              <div className="account-setting-copy">
                <label htmlFor="default-volume">Громкость по умолчанию</label>
                <span>Применяется при открытии плеера</span>
              </div>
              <div className="account-volume">
                <input
                  id="default-volume"
                  name="volume"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={draft.volume}
                  disabled={busy}
                  onChange={(event) => update('volume', Number(event.target.value))}
                />
                <output htmlFor="default-volume">{draft.volume}%</output>
              </div>
            </div>
          </section>
        )}
        {section === 'appearance' && (
          <section className="account-section" aria-label="Интерфейс">
            <PreferenceSwitch
              name="reduce-motion"
              title="Уменьшить движение"
              description="Отключить необязательные анимации"
              checked={draft.reduceMotion}
              onChange={(value) => update('reduceMotion', value)}
              disabled={busy}
            />
            <PreferenceSwitch
              name="spoiler-safe"
              title="Скрывать спойлеры"
              description="Размывать кадры серий до наведения или выбора"
              checked={draft.spoilerSafe}
              onChange={(value) => update('spoilerSafe', value)}
              disabled={busy}
            />
          </section>
        )}
        {section === 'data' && (
          <section className="account-section" aria-label="Данные">
            <Link to="/history" className="account-setting-row account-setting-link">
              <span className="account-setting-copy">
                <strong>История просмотра</strong>
                <span>Просмотреть или удалить сохранённые позиции</span>
              </span>
              <ChevronRight aria-hidden="true" />
            </Link>
            <div className="account-setting-row">
              <div className="account-setting-copy">
                <strong>Исходные настройки</strong>
                <span>Профиль, коллекция и история сохранятся</span>
              </div>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => {
                  setResetOpen(true);
                  setResetError('');
                }}
                disabled={busy}
              >
                Сбросить
              </button>
            </div>
          </section>
        )}
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <SaveBar
          dirty={dirty}
          busy={busy}
          onReset={() => {
            setDraft(saved);
            setError('');
          }}
        />
      </form>
      {resetOpen && (
        <ConfirmDialog
          title="Сбросить настройки?"
          description="Воспроизведение и интерфейс вернутся к исходным настройкам. Профиль, коллекция и история сохранятся."
          confirmLabel="Сбросить настройки"
          busy={busy}
          error={resetError}
          onCancel={() => setResetOpen(false)}
          onConfirm={reset}
        />
      )}
      {leaveConfirmation}
    </AccountLayout>
  );
}

type EditDraft = { title: string; rating: string; visible: boolean };
function CatalogEditor({
  entry,
  onClose,
  onSaved,
}: {
  entry: Show;
  onClose: () => void;
  onSaved: (entry: Show) => void;
}) {
  const initial: EditDraft = {
    title: entry.title,
    rating: String(entry.rating),
    visible: entry.visible !== false,
  };
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<{ title?: string; rating?: string }>({});
  const [discard, setDiscard] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const ratingRef = useRef<HTMLInputElement>(null);
  const dirty =
    draft.title !== initial.title ||
    draft.rating !== initial.rating ||
    draft.visible !== initial.visible;
  const leaveConfirmation = useUnsavedChanges(dirty);
  const close = () => {
    if (!busy) dirty ? setDiscard(true) : onClose();
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const validation = {
      title: !draft.title.trim()
        ? 'Введи название'
        : draft.title.trim().length > 100
          ? 'Название должно быть короче 101 символа'
          : undefined,
      rating:
        draft.rating.trim() === '' ||
        !Number.isFinite(Number(draft.rating)) ||
        Number(draft.rating) < 0 ||
        Number(draft.rating) > 10
          ? 'Введи рейтинг от 0 до 10'
          : Math.abs(Number(draft.rating) * 10 - Math.round(Number(draft.rating) * 10)) > 0.000001
            ? 'Оставь не больше одного знака после запятой'
            : undefined,
    };
    setErrors(validation);
    if (validation.title) {
      titleRef.current?.focus();
      return;
    }
    if (validation.rating) {
      ratingRef.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await updateCatalogEntry(entry.id, {
        title: draft.title.trim(),
        rating: Number(draft.rating),
        visible: draft.visible,
      });
      onSaved(next);
    } catch (failure) {
      setError(persistenceError(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Dialog
        title="Изменить запись"
        onClose={close}
        busy={busy}
        className="account-catalog-dialog"
      >
        <div className="account-edit-summary">
          <img src={entry.poster} width={48} height={72} alt="" />
          <div>
            <strong>{entry.originalTitle}</strong>
            <span>
              {entry.year} · {entry.type === 'series' ? 'Сериал' : 'Фильм'}
            </span>
          </div>
          <Link
            to={`/title/${entry.id}`}
            className="icon-btn"
            aria-label={`Открыть ${entry.title}`}
          >
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
        <form onSubmit={submit} noValidate aria-busy={busy}>
          <div className="account-field">
            <label htmlFor="edit-title">Название</label>
            <input
              id="edit-title"
              ref={titleRef}
              name="title"
              autoComplete="off"
              value={draft.title}
              disabled={busy}
              maxLength={100}
              aria-invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? 'edit-title-error' : undefined}
              onChange={(event) => {
                setDraft((previous) => ({ ...previous, title: event.target.value }));
                setErrors((previous) => ({ ...previous, title: undefined }));
              }}
            />
            {errors.title && (
              <span id="edit-title-error" className="account-field-error">
                {errors.title}
              </span>
            )}
          </div>
          <div className="account-field account-rating-field">
            <label htmlFor="edit-rating">Рейтинг</label>
            <div className="account-rating-input">
              <input
                id="edit-rating"
                ref={ratingRef}
                name="rating"
                type="number"
                inputMode="decimal"
                min={0}
                max={10}
                step={0.1}
                value={draft.rating}
                disabled={busy}
                aria-invalid={Boolean(errors.rating)}
                aria-describedby={errors.rating ? 'edit-rating-error' : 'edit-rating-hint'}
                onChange={(event) => {
                  setDraft((previous) => ({ ...previous, rating: event.target.value }));
                  setErrors((previous) => ({ ...previous, rating: undefined }));
                }}
              />
              <span>из 10</span>
            </div>
            <span className="account-field-hint" id="edit-rating-hint">
              Один знак после запятой
            </span>
            {errors.rating && (
              <span id="edit-rating-error" className="account-field-error">
                {errors.rating}
              </span>
            )}
          </div>
          <PreferenceSwitch
            name="catalog-visible"
            title="Показывать в каталоге"
            description="Запись появится в поиске и подборках"
            checked={draft.visible}
            disabled={busy}
            onChange={(visible) => setDraft((previous) => ({ ...previous, visible }))}
          />
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <div className="account-dialog-actions">
            <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>
              Отмена
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>
              {busy && <LoaderCircle className="account-spinner" aria-hidden="true" />}
              {busy ? 'Сохранение…' : 'Сохранить изменения'}
            </button>
          </div>
        </form>
      </Dialog>
      {discard && (
        <ConfirmDialog
          title="Закрыть без сохранения?"
          description="Изменения этой записи будут отменены."
          confirmLabel="Закрыть без сохранения"
          onCancel={() => setDiscard(false)}
          onConfirm={onClose}
        />
      )}
      {leaveConfirmation}
    </>
  );
}

export function AdminPage({ notify }: PageProps & { shows?: Show[] }) {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const type = ['series', 'movie'].includes(params.get('type') || '') ? params.get('type')! : 'all';
  const visibility = ['visible', 'hidden'].includes(params.get('visibility') || '')
    ? params.get('visibility')!
    : 'all';
  const sort = ['title', 'rating', 'year'].includes(params.get('sort') || '')
    ? params.get('sort')!
    : 'title';
  const pageFromURL = Math.max(1, Math.floor(Number(params.get('page')) || 1));
  const [entries, setEntries] = useState<Show[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Show | null>(null);
  const hasLoaded = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    getAdminCatalog(controller.signal)
      .then((catalog) => {
        if (!controller.signal.aborted) {
          setEntries(catalog);
          hasLoaded.current = true;
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        const status =
          typeof error === 'object' && error !== null && 'status' in error
            ? Number(error.status)
            : 0;
        setLoadError(
          status === 401 || status === 403
            ? 'Нет доступа к управлению каталогом.'
            : 'Каталог не загрузился. Повтори попытку.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    const storage = (event: StorageEvent) => {
      if (event.key === 'frame:admin:catalog' || event.key === null) refresh();
    };
    window.addEventListener('frame:catalog-updated', refresh);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('frame:catalog-updated', refresh);
      window.removeEventListener('storage', storage);
    };
  }, []);
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    value && value !== 'all' ? next.set(key, value) : next.delete(key);
    next.delete('page');
    setParams(next, { replace: true });
  }
  const filtered = useMemo(
    () =>
      entries
        .filter(
          (entry) =>
            (type === 'all' || entry.type === type) &&
            (visibility === 'all' ||
              (visibility === 'visible' ? entry.visible !== false : entry.visible === false)) &&
            `${entry.title} ${entry.originalTitle}`
              .toLocaleLowerCase('ru')
              .includes(query.trim().toLocaleLowerCase('ru')),
        )
        .sort((a, b) =>
          sort === 'rating'
            ? b.rating - a.rating
            : sort === 'year'
              ? b.year - a.year
              : a.title.localeCompare(b.title, 'ru'),
        ),
    [entries, type, visibility, query, sort],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / 12));
  const page = Math.min(pageFromURL, pageCount);
  const visibleEntries = filtered.slice((page - 1) * 12, page * 12);
  const visibleCount = entries.filter((entry) => entry.visible !== false).length;
  async function toggleVisibility(entry: Show) {
    if (busyId) return;
    setBusyId(entry.id);
    setActionError('');
    try {
      const next = await updateCatalogEntry(entry.id, { visible: entry.visible === false });
      setEntries((previous) => previous.map((item) => (item.id === next.id ? next : item)));
      notify(next.visible ? 'Запись показана в каталоге' : 'Запись скрыта из каталога');
    } catch (failure) {
      setActionError(persistenceError(failure));
    } finally {
      setBusyId(null);
    }
  }
  function exportCatalog() {
    if (serverMode) {
      void downloadCatalog()
        .then(() => notify('Экспорт подготовлен'))
        .catch(() => setActionError('Не удалось экспортировать каталог.'));
      return;
    }
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), catalog: entries }, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'frame-catalog.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Каталог экспортирован');
  }
  function resetFilters() {
    const next = new URLSearchParams(params);
    ['q', 'type', 'visibility', 'sort', 'page'].forEach((key) => next.delete(key));
    setParams(next, { replace: true });
  }
  return (
    <AccountLayout
      title="Управление каталогом"
      wide
      actions={
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!entries.length || loading}
          onClick={exportCatalog}
        >
          <ArrowDownToLine aria-hidden="true" />
          Экспорт
        </button>
      }
    >
      {serverMode && <Management notify={notify} />}
      <div className="account-catalog-header">
        <div>
          <h2>Фильмы и сериалы</h2>
          <p>
            {hasLoaded.current
              ? `${entries.length} записей · ${visibleCount} в каталоге`
              : loading
                ? 'Загрузка каталога…'
                : 'Каталог недоступен'}
          </p>
        </div>
        {loading && hasLoaded.current && (
          <LoaderCircle className="account-spinner" aria-label="Обновление каталога" />
        )}
      </div>
      <nav className="account-tabs" aria-label="Тип контента">
        {[
          { id: 'all', label: 'Все', count: entries.length },
          {
            id: 'series',
            label: 'Сериалы',
            count: entries.filter((entry) => entry.type === 'series').length,
          },
          {
            id: 'movie',
            label: 'Фильмы',
            count: entries.filter((entry) => entry.type === 'movie').length,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={type === tab.id}
            className={type === tab.id ? 'active' : ''}
            onClick={() => filter('type', tab.id)}
          >
            {tab.label}
            <span>{tab.count}</span>
          </button>
        ))}
      </nav>
      <div className="account-catalog-toolbar">
        <label className="account-search">
          <Search aria-hidden="true" />
          <span className="account-sr-only">Поиск по названию</span>
          <input
            type="search"
            name="catalog-query"
            autoComplete="off"
            placeholder="Поиск по названию…"
            value={query}
            onChange={(event) => filter('q', event.target.value)}
          />
          {query && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Очистить поиск"
              onClick={() => filter('q', '')}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </label>
        <label className="account-filter">
          <span>Доступность</span>
          <select
            name="visibility"
            value={visibility}
            onChange={(event) => filter('visibility', event.target.value)}
          >
            <option value="all">Все записи</option>
            <option value="visible">В каталоге</option>
            <option value="hidden">Скрытые</option>
          </select>
        </label>
        <label className="account-filter">
          <span>Сортировка</span>
          <select name="sort" value={sort} onChange={(event) => filter('sort', event.target.value)}>
            <option value="title">По названию</option>
            <option value="rating">По рейтингу</option>
            <option value="year">По году</option>
          </select>
        </label>
      </div>
      {loadError && (
        <ErrorNotice
          action={
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setRevision((value) => value + 1)}
            >
              Повторить
            </button>
          }
        >
          {loadError}
        </ErrorNotice>
      )}
      {actionError && <ErrorNotice>{actionError}</ErrorNotice>}
      {loading && !hasLoaded.current ? (
        <div className="account-loading" role="status">
          <LoaderCircle className="account-spinner" aria-hidden="true" />
          <span>Загрузка каталога…</span>
        </div>
      ) : (
        !loadError && (
          <>
            {filtered.length > 0 ? (
              <div
                className="account-table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Каталог фильмов и сериалов"
                aria-busy={loading}
              >
                <table className="account-catalog-table">
                  <thead>
                    <tr>
                      <th scope="col">Название</th>
                      <th scope="col">Тип</th>
                      <th scope="col" className="account-cell-number">
                        Рейтинг
                      </th>
                      <th scope="col">Доступность</th>
                      <th scope="col">
                        <span className="account-sr-only">Действия</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEntries.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <div className="account-catalog-title">
                            <img src={entry.poster} alt="" width={40} height={60} loading="lazy" />
                            <div>
                              <Link to={`/title/${entry.id}`}>{entry.title}</Link>
                              <span>
                                {entry.originalTitle} · {entry.year}
                              </span>
                              <span className="account-catalog-mobile-meta">
                                {entry.type === 'series' ? 'Сериал' : 'Фильм'}
                                {entry.rating ? ` · ${entry.rating.toFixed(1)}` : ''}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="account-cell-type">
                          {entry.type === 'series' ? 'Сериал' : 'Фильм'}
                        </td>
                        <td className="account-cell-number">
                          {entry.rating ? entry.rating.toFixed(1) : '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`account-visibility${entry.visible === false ? ' is-hidden' : ''}`}
                            disabled={Boolean(busyId)}
                            onClick={() => toggleVisibility(entry)}
                            aria-label={`${entry.visible === false ? 'Показать' : 'Скрыть'} «${entry.title}»`}
                            title={
                              entry.visible === false ? 'Показать в каталоге' : 'Скрыть из каталога'
                            }
                          >
                            {busyId === entry.id ? (
                              <LoaderCircle className="account-spinner" aria-hidden="true" />
                            ) : (
                              <span aria-hidden="true" />
                            )}
                            {entry.visible === false ? 'Скрыто' : 'В каталоге'}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="icon-btn account-edit-button"
                            disabled={busyId === entry.id}
                            aria-label={`Изменить «${entry.title}»`}
                            onClick={() => {
                              setEditing(entry);
                              setActionError('');
                            }}
                          >
                            <Pencil aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="account-empty">
                <Film aria-hidden="true" />
                <h3>{entries.length ? 'Ничего не найдено' : 'В каталоге пока нет записей'}</h3>
                {entries.length > 0 && (
                  <>
                    <p>Измени запрос или сбрось фильтры</p>
                    <button type="button" className="btn btn-secondary" onClick={resetFilters}>
                      Сбросить фильтры
                    </button>
                  </>
                )}
              </div>
            )}
            {filtered.length > 0 && (
              <div className="account-pagination">
                <span>
                  {(page - 1) * 12 + 1}–{Math.min(page * 12, filtered.length)} из {filtered.length}
                </span>
                <nav aria-label="Страницы каталога">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Предыдущая страница"
                    disabled={page <= 1}
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      next.set('page', String(page - 1));
                      setParams(next);
                    }}
                  >
                    <ChevronLeft aria-hidden="true" />
                  </button>
                  <span>
                    {page} / {pageCount}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Следующая страница"
                    disabled={page >= pageCount}
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      next.set('page', String(page + 1));
                      setParams(next);
                    }}
                  >
                    <ChevronRight aria-hidden="true" />
                  </button>
                </nav>
              </div>
            )}
          </>
        )
      )}
      {editing && (
        <CatalogEditor
          key={editing.id}
          entry={editing}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setEntries((previous) =>
              previous.map((entry) => (entry.id === next.id ? next : entry)),
            );
            setEditing(null);
            notify('Изменения сохранены');
          }}
        />
      )}
    </AccountLayout>
  );
}
