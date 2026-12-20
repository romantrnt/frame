import { t } from '../i18n';
import { Patron } from '../components/Projectionist';
import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Eye, EyeOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { request, session, saveBeforeLogout } from '../services/session';
import './account.css';
export function Access({ admin = false }: { admin?: boolean }) {
  const [error, setError] = useState('');
  const [typing, setTyping] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (session.user) {
        await saveBeforeLogout();
        await request('/logout', {});
      } else await request('/login', Object.fromEntries(new FormData(event.currentTarget)));
      if (!admin) window.location.hash = session.user ? '/' : '/profile';
      window.location.reload();
    } catch (e) {
      setError(
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : 'Не удалось связаться с сервером.',
      );
      setBusy(false);
    }
  }
  return (
    <div className="page-container access-page">
      <div className="access-window">
        <form onSubmit={submit} className="frame-form access-form" aria-busy={busy}>
          <h1>
            {session.user ? session.user.username : t('Вход в Frame')}
            {!session.user && <Patron pose="login" privateView={typing || visible} />}
          </h1>
          {session.user ? (
            <p>
              {admin
                ? t('Управление доступно только администратору.')
                : t('Профиль, история и коллекция синхронизируются между устройствами.')}
            </p>
          ) : (
            <>
              <p>
                {admin
                  ? t('Войдите как администратор для работы с каталогом.')
                  : t(
                      'Войдите, чтобы продолжить просмотр на другом устройстве. Гостевая коллекция останется в этом браузере.',
                    )}
              </p>
              <label>
                {t('Логин')}
                <input name="username" autoComplete="username" required maxLength={40} />
              </label>
              <div className="password-field">
                <label htmlFor="frame-password">{t('Пароль')}</label>
                <input
                  type={visible ? 'text' : 'password'}
                  onFocus={() => setTyping(true)}
                  onBlur={() => setTyping(false)}
                  id="frame-password"
                  name="password"
                  autoComplete="current-password"
                  required
                  maxLength={200}
                />
                <button
                  type="button"
                  aria-label={visible ? t('Скрыть символы') : t('Показать символы')}
                  aria-pressed={visible}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
            </>
          )}
          {error && <p role="alert">{t(error)}</p>}
          <div className="access-actions">
            <button className="btn btn-primary" disabled={busy}>
              {busy ? t('Подождите…') : session.user ? t('Выйти из аккаунта') : t('Войти')}
            </button>
            <Link to="/" className="text-button">
              {t('На главную')}
            </Link>
          </div>
        </form>
        <Link className="access-still" to="/title/sintel" aria-label={t('Открыть фильм Синтел')}>
          <img src="/films/sintel-backdrop.webp" alt="" width={1280} height={720} />
          <span className="access-still-caption">
            {t('Синтел')} <ArrowUpRight aria-hidden="true" />
          </span>
        </Link>
      </div>
    </div>
  );
}
