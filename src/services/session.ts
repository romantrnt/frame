import type { HistoryEntry } from '../stores/history';
type Viewer = { id: string; username: string; admin: boolean };
export type Session = {
  registrationEnabled: boolean;
  user: Viewer | null;
  state: Record<string, unknown>;
  engine: boolean;
};
export const session: Session = {
  registrationEnabled: false,
  user: null,
  state: {},
  engine: false,
};
export const demoMode = import.meta.env?.MODE === 'pages';
export const serverMode = !demoMode && !!import.meta.env?.VITE_API_BASE_URL;
const changedKey = 'frame:session-change';

export function deviceKey(key: string) {
  return session.user ? key + ':account:' + session.user.id : demoMode ? key + ':pages' : key;
}
let switchingAccount = false;
export function announceSessionChange() {
  // Keep the one-time recovery receipt visible while the user switches to a password manager.
  switchingAccount = true;
  try {
    localStorage.setItem(changedKey, crypto.randomUUID());
  } catch {
    // A visibility check also catches cookie changes when storage is disabled.
  }
}
const fields: Record<string, string> = {
  'frame:profile': 'profile',
  'frame:settings': 'preferences',
  'frame:history': 'history',
  'frame:library': 'library',
  'frame:watchlist': 'watchlist',
};
export async function request<T>(
  route: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  extra: RequestInit = {},
): Promise<T> {
  const result = await fetch('/api/v1' + route, {
    method,
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
    ...extra,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(session.user && route !== '/session' ? { 'X-Frame-Account': session.user.id } : {}),
      ...extra.headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!result.ok) {
    if (session.user && (result.status === 401 || result.status === 409) && route === '/state') {
      // A stale tab must stop replaying writes with another account's cookie.
      location.reload();
    }
    const message = (
      {
        401:
          route === '/recover'
            ? 'Не удалось восстановить доступ.'
            : route === '/recovery-code'
              ? 'Проверьте пароль или войдите заново.'
              : 'Проверьте логин и пароль или войдите заново.',
        403: 'Недостаточно прав.',
        409: 'Запись уже существует или аккаунт изменился.',
        429: 'Слишком много запросов. Попробуйте чуть позже.',
        400: 'Проверьте формат данных.',
        413: 'Файл слишком большой.',
      } as Record<number, string>
    )[result.status];
    const reason =
      result.status === 400 && route.startsWith('/admin/')
        ? await result.json().catch(() => null)
        : null;
    throw new Error(reason?.error || message || 'Сервер не выполнил запрос. Повторите позже.');
  }
  return result.status === 204 ? undefined : result.json();
}
export function accountField(key: string) {
  return session.user ? fields[key] : undefined;
}
const dirty = new Set<string>();

let writing: Promise<void> | undefined;
let retry = 0,
  timer: number | undefined,
  revision = 0;
let baseline: Session['state'] = {};
const status = (failed: boolean) =>
  window.dispatchEvent(new CustomEvent('frame:sync', { detail: failed }));
export function stage(field: string, value: unknown) {
  revision++;
  session.state[field] = value;
  dirty.add(field);
  if (!timer && !writing) timer = window.setTimeout(() => void flush(), 50);
  if (document.hidden) void flush(true);
}
export function buildPatch(before: Session['state'], snapshot: Session['state']) {
  const changes: Record<string, unknown> = {};
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(snapshot)) {
    if (key === 'watchlist' || key === 'library') {
      const prev = new Set((before[key] ?? []) as string[]);
      const next = new Set(value as string[]);
      changes[key] = {
        add: [...next].filter((x) => !prev.has(x)),
        remove: [...prev].filter((x) => !next.has(x)),
      };
    } else if (key === 'history') {
      const prev = new Map(((before.history ?? []) as HistoryEntry[]).map((x) => [x.showId, x]));
      const next = new Map((value as HistoryEntry[]).map((x) => [x.showId, x]));
      changes.history = {
        upsert: [...next.values()].filter((x) => x.updatedAt !== prev.get(x.showId)?.updatedAt),
        remove: [...prev.keys()].filter((id) => !next.has(id)),
      };
    } else fields[key] = value;
  }
  return { ...fields, changes };
}
export async function flush(leaving = false): Promise<void> {
  if (writing) {
    await writing;
    if (!dirty.size || retry) return;
  }
  window.clearTimeout(timer);
  timer = undefined;
  if (!dirty.size || writing) return;
  const snapshot = Object.fromEntries([...dirty].map((field) => [field, session.state[field]]));
  const previous = baseline;
  const patch = buildPatch(baseline, snapshot);
  const keepalive = leaving && new Blob([JSON.stringify(patch)]).size < 60000;
  dirty.clear();
  writing = request<{ state: Session['state'] }>(
    '/state',
    patch,
    'PUT',
    keepalive ? { keepalive: true } : {},
  )
    .then(({ state }) => {
      // Preserve changes made while this request was in flight for the next delta.
      baseline = { ...state };
      for (const field of dirty)
        baseline[field] = field in snapshot ? snapshot[field] : previous[field];
      const pending = Object.fromEntries([...dirty].map((key) => [key, session.state[key]]));
      session.state = { ...state, ...pending };
      retry = 0;
      status(false);
      window.dispatchEvent(new Event('storage'));
    })
    .catch(() => {
      Object.keys(snapshot).forEach((key) => dirty.add(key));
      retry = Math.min(30000, Math.max(3000, retry * 2));
      status(true);
    })
    .finally(() => {
      writing = undefined;
      if (dirty.size) timer = window.setTimeout(() => void flush(document.hidden), retry);
    });
  await writing;
}
export async function saveBeforeLogout() {
  await flush();
  if (dirty.size || writing)
    throw new Error('Не все изменения сохранены. Проверьте соединение и повторите выход.');
}
export async function bootstrap() {
  if (!serverMode) return;
  Object.assign(session, await request<Session>('/session'));
  baseline = { ...session.state };
  window.addEventListener('storage', (event) => {
    if (event.key === changedKey) location.reload();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });
  window.addEventListener('online', () => void flush());
  window.addEventListener('pagehide', () => void flush(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      void flush(true);
      return;
    }
    if (switchingAccount) return;
    const observed = ++revision;
    void request<Session>('/session')
      .then((next) => {
        if (switchingAccount) return;
        if (next.user?.id !== session.user?.id) return location.reload();
        if (writing || dirty.size || revision !== observed) return;
        status(false);
        baseline = { ...next.state };
        session.state = next.state;
        window.dispatchEvent(new Event('storage'));
      })
      .catch(() => status(true));
  });
}
