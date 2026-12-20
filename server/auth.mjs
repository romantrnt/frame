import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError, validate } from './http.mjs';
import { credentialsSchema, savedStateSchema } from './validation.mjs';

const cookieName = 'frame_session';
const lifetimeSeconds = 30 * 24 * 60 * 60;
const scryptAsync = promisify(scrypt);
const derive = (password, salt) =>
  scryptAsync(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
const sha256 = (input) => createHash('sha256').update(input).digest('hex');

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':', 2).map((part) => Buffer.from(part, 'hex'));
  const actual = await derive(password, salt);
  return actual.length === hash.length && timingSafeEqual(actual, hash);
}

const decoyHash = `${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;

function sessionToken(req) {
  const value = req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value ?? '') ? value : null;
}

function sessionCookie(token, maxAge, secure) {
  return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export async function createAuth(db, { username, password, secure }) {
  const findUser = db.prepare(
    'SELECT username, password_hash, admin, state FROM users WHERE username = ?',
  );
  const insert = db.prepare('INSERT INTO users(username, password_hash, admin) VALUES (?, ?, ?)');
  const deleteUser = db.prepare('DELETE FROM users WHERE username = ? AND admin = 0');
  const findSession = db.prepare(`
    SELECT users.username, users.admin, users.state, sessions.token_hash
    FROM users JOIN sessions ON sessions.username = users.username
    WHERE sessions.token_hash = ? AND expires_at > ?
  `);
  const expireSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const removeSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const limitSessions = db.prepare(`
    DELETE FROM sessions WHERE username = ? AND token_hash NOT IN (
      SELECT token_hash FROM sessions WHERE username = ? ORDER BY expires_at DESC, rowid DESC LIMIT 20
    )
  `);
  const addSession = db.prepare(
    'INSERT INTO sessions(token_hash, username, expires_at) VALUES (?, ?, ?)',
  );
  const updateState = db.prepare('UPDATE users SET state = ? WHERE username = ?');
  const allUsers = db.prepare('SELECT username, admin FROM users ORDER BY admin DESC, username');
  if (!db.prepare('SELECT 1 FROM users WHERE admin = 1 LIMIT 1').get()) {
    if (!password) throw new Error('Укажите ADMIN_PASSWORD для первой настройки.');
    const initial = validate(credentialsSchema, { username, password });
    const hashed = await hashPassword(initial.password);
    db.prepare('INSERT OR IGNORE INTO users(username, password_hash, admin) VALUES (?, ?, 1)').run(
      initial.username,
      hashed,
    );
    if (!db.prepare('SELECT 1 FROM users WHERE admin = 1 LIMIT 1').get()) {
      throw new Error('Не удалось создать первого администратора.');
    }
  }

  let activeHashes = 0;
  async function withHashLimit(operation) {
    if (activeHashes >= 3) throw new HttpError(429, 'Слишком много запросов. Попробуйте снова.');
    activeHashes += 1;
    try {
      return await operation();
    } finally {
      activeHashes -= 1;
    }
  }

  const view = (row) => ({ username: row.username, admin: Boolean(row.admin) });
  return {
    session(req) {
      const token = sessionToken(req);
      const row = token ? findSession.get(sha256(token), Date.now()) : null;
      return row
        ? { user: view(row), state: JSON.parse(row.state), tokenHash: row.token_hash }
        : null;
    },
    async login(req, res, { username: login, password: secret }) {
      const user = findUser.get(login);
      const verified = await withHashLimit(() =>
        verifyPassword(secret, user?.password_hash ?? decoyHash),
      );
      const current = findUser.get(login);
      if (!user || !verified || current?.password_hash !== user.password_hash)
        throw new HttpError(401, 'Проверьте логин и пароль.');
      const previous = sessionToken(req);
      if (previous) removeSession.run(sha256(previous));
      const token = randomBytes(32).toString('base64url');
      expireSessions.run(Date.now());
      addSession.run(sha256(token), login, Date.now() + 1000 * lifetimeSeconds);
      limitSessions.run(login, login);
      res.setHeader('Set-Cookie', sessionCookie(token, lifetimeSeconds, secure));
      return { user: view(current), state: JSON.parse(current.state) };
    },
    logout(req, res) {
      const token = sessionToken(req);
      if (token) removeSession.run(sha256(token));
      res.setHeader('Set-Cookie', sessionCookie('', 0, secure));
    },
    patchState(user, patch) {
      const row = findUser.get(user.username);
      if (!row) throw new HttpError(401, 'Войдите в аккаунт.');
      const { changes, ...fields } = patch;
      const state = { ...JSON.parse(row.state), ...fields };
      for (const key of ['library', 'watchlist']) {
        const delta = changes?.[key];
        if (!delta) continue;
        const ids = new Set(state[key] ?? []);
        for (const id of delta.remove) ids.delete(id);
        state[key] = [...new Set([...delta.add, ...ids])];
      }
      if (changes?.history) {
        const entries = new Map((state.history ?? []).map((row) => [row.showId, row]));
        for (const id of changes.history.remove) entries.delete(id);
        for (const entry of changes.history.upsert) {
          if ((entries.get(entry.showId)?.updatedAt ?? -1) <= entry.updatedAt)
            entries.set(entry.showId, entry);
        }
        state.history = [...entries.values()]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 1000);
      }
      validate(savedStateSchema, state);
      updateState.run(JSON.stringify(state), user.username);
      return state;
    },
    users: () => allUsers.all().map(view),
    async createUser({ username, password }) {
      if (findUser.get(username)) throw new HttpError(409, 'Такой пользователь уже есть.');
      const hash = await withHashLimit(() => hashPassword(password));
      if (findUser.get(username)) throw new HttpError(409, 'Такой пользователь уже есть.');
      insert.run(username, hash, 0);
      return { username, admin: false };
    },
    deleteUser(username) {
      if (findUser.get(username)?.admin)
        throw new HttpError(403, 'Удаление администратора недоступно.');
      if (!deleteUser.run(username).changes) throw new HttpError(404, 'Пользователь не найден.');
    },
  };
}

export function createRateLimit({ maximumKeys = 4096 } = {}) {
  const buckets = new Map();
  return (key, limit, windowMs) => {
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || entry.reset <= now) {
      for (const [id, value] of buckets) if (value.reset <= now) buckets.delete(id);
      if (buckets.size >= maximumKeys) throw new HttpError(429, 'Слишком много запросов.');
      entry = { hits: 0, reset: now + windowMs };
      buckets.set(key, entry);
    }
    if (++entry.hits > limit) throw new HttpError(429, 'Слишком много запросов. Попробуйте позже.');
  };
}
