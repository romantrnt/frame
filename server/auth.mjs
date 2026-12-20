import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { transaction } from './db.mjs';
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
const recoveryDigest = (code) => sha256('frame-recovery:v1\0' + code);
const newAccountId = () => randomBytes(16).toString('hex');
function newRecovery() {
  const code = 'frame-' + randomBytes(32).toString('base64url');
  return { code, digest: recoveryDigest(code) };
}
const badRecovery = () => new HttpError(401, 'Не удалось восстановить доступ.');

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
  const userFields = 'username, account_id, password_hash, admin, state, recovery_hash';
  const findUser = db.prepare(`SELECT ${userFields} FROM users WHERE username = ?`);
  const findAccount = db.prepare(`SELECT ${userFields} FROM users WHERE account_id = ?`);
  const findRecovery = db.prepare(`SELECT ${userFields} FROM users WHERE recovery_hash = ?`);
  const insert = db.prepare(`
    INSERT INTO users(username, account_id, password_hash, admin, recovery_hash)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(username) DO NOTHING
  `);
  const deleteUser = db.prepare(
    'DELETE FROM users WHERE username = ? AND admin = 0 RETURNING account_id',
  );
  const setRecovery = db.prepare('UPDATE users SET recovery_hash = ? WHERE account_id = ?');
  const resetPassword = db.prepare(
    'UPDATE users SET password_hash = ?, recovery_hash = ? WHERE account_id = ? AND recovery_hash = ?',
  );
  const findSession = db.prepare(`
    SELECT users.username, users.account_id, users.admin, users.state, sessions.token_hash
    FROM users JOIN sessions ON sessions.username = users.username
    WHERE sessions.token_hash = ? AND expires_at > ?
  `);
  const expireSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const removeSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const removeAccountSessions = db.prepare('DELETE FROM sessions WHERE username = ?');
  const limitSessions = db.prepare(`
    DELETE FROM sessions WHERE username = ? AND token_hash NOT IN (
      SELECT token_hash FROM sessions WHERE username = ? ORDER BY expires_at DESC, rowid DESC LIMIT 20
    )
  `);
  const addSession = db.prepare(
    'INSERT INTO sessions(token_hash, username, expires_at) VALUES (?, ?, ?)',
  );
  const updateState = db.prepare('UPDATE users SET state = ? WHERE account_id = ?');
  const allUsers = db.prepare(
    'SELECT username, account_id, admin FROM users ORDER BY admin DESC, username',
  );
  if (!db.prepare('SELECT 1 FROM users WHERE admin = 1 LIMIT 1').get()) {
    if (!password) throw new Error('Укажите ADMIN_PASSWORD для первой настройки.');
    const initial = validate(credentialsSchema, { username, password });
    const hashed = await hashPassword(initial.password);
    insert.run(initial.username, newAccountId(), hashed, 1, null);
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

  const view = (row) => ({ id: row.account_id, username: row.username, admin: Boolean(row.admin) });

  // Resolve credentials, revoke the old cookie and allocate the replacement in one write.
  function signIn(req, res, resolveUser) {
    const { user, token } = transaction(db, () => {
      const user = resolveUser();
      const previous = sessionToken(req);
      if (previous) removeSession.run(sha256(previous));
      const token = randomBytes(32).toString('base64url');
      const now = Date.now();
      expireSessions.run(now);
      addSession.run(sha256(token), user.username, now + 1000 * lifetimeSeconds);
      limitSessions.run(user.username, user.username);
      return { user, token };
    });
    res.setHeader('Set-Cookie', sessionCookie(token, lifetimeSeconds, secure));
    return { user: view(user), state: JSON.parse(user.state) };
  }

  return {
    session(req) {
      const token = sessionToken(req);
      const row = token ? findSession.get(sha256(token), Date.now()) : null;
      return row
        ? { user: view(row), state: JSON.parse(row.state), tokenHash: row.token_hash }
        : null;
    },
    async login(req, res, { username: login, password: secret }, checkBinding) {
      const user = findUser.get(login);
      const verified = await withHashLimit(() =>
        verifyPassword(secret, user?.password_hash ?? decoyHash),
      );
      return signIn(req, res, () => {
        checkBinding();
        const current = findUser.get(login);
        if (
          !user ||
          !verified ||
          current?.account_id !== user.account_id ||
          current.password_hash !== user.password_hash
        )
          throw new HttpError(401, 'Проверьте логин и пароль.');
        return current;
      });
    },
    async register(req, res, { username, password }, checkBinding) {
      const hashed = await withHashLimit(() => hashPassword(password));
      const id = newAccountId();
      const recovery = newRecovery();
      const session = signIn(req, res, () => {
        checkBinding();
        if (!insert.run(username, id, hashed, 0, recovery.digest).changes)
          throw new HttpError(409, 'Не удалось создать аккаунт с такими данными.');
        return findAccount.get(id);
      });
      return { ...session, recoveryCode: recovery.code };
    },
    async issueRecovery(session, password) {
      const user = findAccount.get(session.user.id);
      const verified = await withHashLimit(() =>
        verifyPassword(password, user?.password_hash ?? decoyHash),
      );
      const recovery = newRecovery();
      transaction(db, () => {
        const active = findSession.get(session.tokenHash, Date.now());
        const current = findAccount.get(session.user.id);
        if (active?.account_id !== session.user.id) throw new HttpError(401, 'Войдите в аккаунт.');
        if (!user || !verified || current?.password_hash !== user.password_hash)
          throw new HttpError(401, 'Проверьте пароль.');
        if (current.recovery_hash !== user.recovery_hash)
          throw new HttpError(409, 'Код уже обновлён. Повторите действие.');
        setRecovery.run(recovery.digest, user.account_id);
      });
      return recovery.code;
    },
    async recover(req, res, { recoveryCode, password }, checkBinding) {
      const digest = recoveryDigest(recoveryCode);
      const candidate = findRecovery.get(digest);
      if (!candidate) throw badRecovery();
      const hashed = await withHashLimit(() => hashPassword(password));
      const replacement = newRecovery();
      const session = signIn(req, res, () => {
        checkBinding();
        if (!resetPassword.run(hashed, replacement.digest, candidate.account_id, digest).changes)
          throw badRecovery();
        removeAccountSessions.run(candidate.username);
        return findAccount.get(candidate.account_id);
      });
      return { ...session, recoveryCode: replacement.code };
    },
    logout(req, res) {
      const token = sessionToken(req);
      if (token) removeSession.run(sha256(token));
      res.setHeader('Set-Cookie', sessionCookie('', 0, secure));
    },
    patchState(user, patch) {
      const row = findAccount.get(user.id);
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
      updateState.run(JSON.stringify(state), user.id);
      return state;
    },
    users: () => allUsers.all().map(view),
    async createUser({ username, password }, authorize) {
      if (findUser.get(username)) throw new HttpError(409, 'Такой пользователь уже есть.');
      const hash = await withHashLimit(() => hashPassword(password));
      const id = newAccountId();
      return transaction(db, () => {
        authorize();
        if (!insert.run(username, id, hash, 0, null).changes)
          throw new HttpError(409, 'Такой пользователь уже есть.');
        return view(findAccount.get(id));
      });
    },
    deleteUser(username) {
      return transaction(db, () => {
        if (findUser.get(username)?.admin)
          throw new HttpError(403, 'Удаление администратора недоступно.');
        const removed = deleteUser.get(username);
        if (!removed) throw new HttpError(404, 'Пользователь не найден.');
        return removed.account_id;
      });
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
