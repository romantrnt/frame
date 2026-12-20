import { t } from '../i18n';
import { Patron } from '../components/Projectionist';
import { publicPath } from '../publicPath';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Eye, EyeOff, KeyRound, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  announceSessionChange,
  demoMode,
  request,
  saveBeforeLogout,
  session,
} from '../services/session';
import { AccessRecovery, recoveryCodePattern } from './AccessRecovery';
import './account.css';

type Mode = 'login' | 'register' | 'recover' | 'rotate';
type Field = 'username' | 'password' | 'recoveryCode';
type FieldIssue = { field: Field; copy: string };
type Receipt = { code?: string; reload: boolean };
const usernamePattern = /^[a-z0-9][a-z0-9_.-]{2,39}$/i;

function AccountStill() {
  return (
    <Link className="access-still" to="/title/sintel" aria-label={t('Открыть фильм Синтел')}>
      <img src={publicPath('films/sintel-backdrop.webp')} alt="" width={1280} height={720} />
      <span className="access-still-caption">
        {t('Синтел')} <ArrowUpRight aria-hidden="true" />
      </span>
    </Link>
  );
}

function LocalAccount() {
  return (
    <div className="page-container access-page">
      <div className="access-window">
        <section className="frame-form access-form">
          <h1>{t('Просмотр на этом устройстве')}</h1>
          <p>
            {t(
              'В этой версии аккаунты не нужны. Профиль, коллекция и история сохраняются в этом браузере.',
            )}
          </p>
          <div className="access-actions">
            <Link to="/profile" className="btn btn-primary">
              {t('Профиль')}
            </Link>
            <Link to="/" className="text-button">
              {t('На главную')}
            </Link>
          </div>
        </section>
        <AccountStill />
      </div>
    </div>
  );
}

function refreshAccount(route?: '/' | '/profile') {
  if (route) window.location.hash = route;
  window.location.reload();
}

function passwordError(password: string) {
  if (password.length < 12 || password.length > 200) {
    return { field: 'password', copy: 'Пароль должен содержать от 12 до 200 символов.' } as const;
  }
}

function AccountForm({ admin = false }: { admin?: boolean }) {
  const user = session.user;
  const allowRegister = !admin && !user && session.registrationEnabled;
  const [mode, setMode] = useState<Mode>('login');
  const [error, setError] = useState('');
  const [fieldIssue, setFieldIssue] = useState<FieldIssue>();
  const [typing, setTyping] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt>();
  const pending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const focusOnMode = useRef(false);
  const isRegister = mode === 'register' && allowRegister;
  const isRecover = mode === 'recover' && !user;
  const isRotate = mode === 'rotate' && Boolean(user);
  const isLogout = Boolean(user) && !isRotate;

  useEffect(() => {
    if (!focusOnMode.current) return;
    focusOnMode.current = false;
    heading.current?.focus();
  }, [mode]);

  useEffect(() => {
    if (fieldIssue) {
      const field = formRef.current?.elements.namedItem(fieldIssue.field);
      if (field instanceof HTMLElement) field.focus();
    } else if (error) {
      errorRef.current?.focus();
    }
  }, [error, fieldIssue]);

  function changeMode(next: Mode) {
    if (pending.current) return;
    setError('');
    setFieldIssue(undefined);
    setVisible(false);
    setTyping(false);
    focusOnMode.current = true;
    setMode(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || receipt) return;
    setError('');
    setFieldIssue(undefined);
    const form = event.currentTarget;
    const data = new FormData(form);
    const username = String(data.get('username') ?? '').trim();
    const password = String(data.get('password') ?? '');
    const recoveryCode = String(data.get('recoveryCode') ?? '').trim();
    if (!isLogout && !isRecover && !isRotate && !usernamePattern.test(username)) {
      setFieldIssue({
        field: 'username',
        copy: username
          ? 'Укажите логин из 3–40 латинских букв, цифр, точек, подчёркиваний или дефисов. Первый символ — буква или цифра.'
          : 'Введите логин.',
      });
      return;
    }
    if (isRecover && !recoveryCodePattern.test(recoveryCode)) {
      setFieldIssue({
        field: 'recoveryCode',
        copy: 'Вставьте код восстановления целиком, включая frame-.',
      });
      return;
    }
    const issue = isLogout ? undefined : passwordError(password);
    if (issue) {
      setFieldIssue(issue);
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      if (isLogout) {
        await saveBeforeLogout();
        await request('/logout', {});
        announceSessionChange();
        refreshAccount(admin ? undefined : '/');
        return;
      }
      if (!isRegister && !isRecover && !isRotate) {
        await request('/login', { username, password });
        announceSessionChange();
        refreshAccount(admin ? undefined : '/profile');
        return;
      }
      const result = isRegister
        ? await request<{ recoveryCode?: string }>('/register', { username, password })
        : isRecover
          ? await request<{ recoveryCode?: string }>('/recover', { recoveryCode, password })
          : await request<{ recoveryCode?: string }>('/recovery-code', { password });
      if (!isRotate) announceSessionChange();
      form.reset();
      setVisible(false);
      setTyping(false);
      setReceipt({
        code:
          typeof result?.recoveryCode === 'string' && recoveryCodePattern.test(result.recoveryCode)
            ? result.recoveryCode
            : undefined,
        reload: !isRotate,
      });
    } catch (failure) {
      setError(
        failure instanceof Error &&
          !(failure instanceof TypeError) &&
          !(failure instanceof DOMException)
          ? failure.message
          : 'Не удалось связаться с сервером.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const title = isRegister
    ? t('Регистрация')
    : isRecover
      ? t('Восстановление доступа')
      : isRotate
        ? t('Смена кода восстановления')
        : (user?.username ?? t('Вход в Frame'));
  const description = isRegister
    ? t('После регистрации вы получите код для восстановления доступа.')
    : isRecover
      ? t('Введите код восстановления и придумайте новый пароль.')
      : isRotate
        ? t('Подтвердите пароль. После выпуска нового кода предыдущий перестанет действовать.')
        : user
          ? admin
            ? t('Управление доступно только администратору.')
            : t('Профиль, история и коллекция синхронизируются между устройствами.')
          : admin
            ? t('Войдите как администратор для работы с каталогом.')
            : t(
                'Войдите, чтобы продолжить просмотр на другом устройстве. Гостевая коллекция останется в этом браузере.',
              );
  const submitLabel = isLogout
    ? t('Выйти из аккаунта')
    : isRegister
      ? t('Зарегистрироваться')
      : isRecover
        ? t('Восстановить доступ')
        : isRotate
          ? t('Получить новый код')
          : t('Войти');
  const needsPasswordHint = isRegister || isRecover;
  const problem = (field: Field, hint?: string) =>
    fieldIssue?.field === field ? 'access-field-error' : hint;
  const fieldError = (field: Field) =>
    fieldIssue?.field === field ? (
      <p id="access-field-error" className="access-field-error" role="alert">
        {t(fieldIssue.copy)}
      </p>
    ) : null;

  return (
    <>
      <form
        onSubmit={submit}
        ref={formRef}
        key={mode}
        className="frame-form access-form"
        noValidate
        aria-busy={busy}
      >
        <h1 ref={heading} tabIndex={-1}>
          {title}
          {!user && <Patron pose="login" privateView={typing || visible} />}
        </h1>
        <p>{description}</p>
        {!isLogout && (
          <fieldset className="access-fields" disabled={busy}>
            {!isRecover && !isRotate && (
              <label>
                {t('Логин')}
                <input
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={40}
                  aria-invalid={fieldIssue?.field === 'username' || undefined}
                  aria-describedby={problem('username')}
                  onChange={() => fieldIssue?.field === 'username' && setFieldIssue(undefined)}
                />
              </label>
            )}
            {fieldError('username')}
            {isRecover && (
              <label>
                {t('Код восстановления')}
                <input
                  name="recoveryCode"
                  type="password"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={128}
                  aria-invalid={fieldIssue?.field === 'recoveryCode' || undefined}
                  aria-describedby={problem('recoveryCode')}
                  onFocus={() => setTyping(true)}
                  onBlur={() => setTyping(false)}
                  onChange={() => fieldIssue?.field === 'recoveryCode' && setFieldIssue(undefined)}
                />
              </label>
            )}
            {fieldError('recoveryCode')}
            <div className="password-field">
              <label htmlFor="frame-password">{isRecover ? t('Новый пароль') : t('Пароль')}</label>
              <input
                type={visible ? 'text' : 'password'}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                id="frame-password"
                name="password"
                autoComplete={needsPasswordHint ? 'new-password' : 'current-password'}
                required
                maxLength={200}
                aria-invalid={fieldIssue?.field === 'password' || undefined}
                aria-describedby={problem(
                  'password',
                  needsPasswordHint ? 'access-password-hint' : undefined,
                )}
                onChange={() => fieldIssue?.field === 'password' && setFieldIssue(undefined)}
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
            {fieldError('password')}
            {needsPasswordHint && fieldIssue?.field !== 'password' && (
              <p id="access-password-hint">{t('От 12 до 200 символов')}</p>
            )}
          </fieldset>
        )}
        {error && (
          <p ref={errorRef} tabIndex={-1} className="access-request-error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="access-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? t('Подождите…') : submitLabel}
          </button>
          {mode === 'login' && (
            <Link to="/" className="text-button">
              {t('На главную')}
            </Link>
          )}
          {mode !== 'login' && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => changeMode('login')}
            >
              {user ? t('К аккаунту') : t('Ко входу')}
            </button>
          )}
        </div>
        {mode === 'login' && (
          <div className="access-secondary">
            {user ? (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => changeMode('rotate')}
              >
                <KeyRound aria-hidden="true" />
                {t('Сменить код восстановления')}
              </button>
            ) : (
              <>
                {allowRegister && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => changeMode('register')}
                  >
                    <UserPlus aria-hidden="true" />
                    {t('Создать аккаунт')}
                  </button>
                )}
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => changeMode('recover')}
                >
                  <KeyRound aria-hidden="true" />
                  {t('Забыли пароль?')}
                </button>
              </>
            )}
          </div>
        )}
      </form>
      {receipt && (
        <AccessRecovery
          code={receipt.code}
          onDone={() => {
            setReceipt(undefined);
            if (receipt.reload) refreshAccount('/profile');
            else changeMode('login');
          }}
        />
      )}
    </>
  );
}

export function Access({ admin = false }: { admin?: boolean }) {
  if (demoMode) return <LocalAccount />;
  return (
    <div className="page-container access-page">
      <div className="access-window">
        <AccountForm admin={admin} />
        <AccountStill />
      </div>
    </div>
  );
}
