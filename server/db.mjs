import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { playbackKey } from './validation.mjs';

export const databasePath = (dir = process.env.DATA_DIR || 'var') => resolve(dir, 'frame.sqlite');

const migrations = [
  `CREATE TABLE users (
      username TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      admin INTEGER NOT NULL DEFAULT 0 CHECK(admin IN (0, 1)),
      state TEXT NOT NULL DEFAULT '{}'
    ) STRICT;
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX sessions_by_expiry ON sessions(expires_at);
    CREATE INDEX sessions_by_user ON sessions(username);
    CREATE TABLE titles (
      id TEXT PRIMARY KEY,
      visible INTEGER NOT NULL,
      document TEXT NOT NULL
    ) STRICT;
    CREATE TABLE playback (
      show_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
      season INTEGER NOT NULL,
      episode INTEGER NOT NULL,
      document TEXT NOT NULL,
      PRIMARY KEY(show_id, season, episode)
    ) STRICT;
    CREATE TABLE metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT;`,
  `ALTER TABLE users ADD COLUMN account_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN recovery_hash TEXT;
    UPDATE users SET account_id = lower(hex(randomblob(16)));
    CREATE UNIQUE INDEX users_by_account_id ON users(account_id);
    CREATE UNIQUE INDEX users_by_recovery_hash ON users(recovery_hash);
    CREATE TRIGGER users_valid_account_id BEFORE INSERT ON users
      WHEN length(NEW.account_id) != 32 OR NEW.account_id GLOB '*[^0-9a-f]*'
      BEGIN SELECT RAISE(ABORT, 'Invalid account identity'); END;
    CREATE TRIGGER users_immutable_account_id BEFORE UPDATE OF account_id ON users
      WHEN OLD.account_id != NEW.account_id
      BEGIN SELECT RAISE(ABORT, 'Immutable account identity'); END;`,
];

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(dataDir) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(databasePath(dataDir));
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    transaction(db, () => {
      const version = db.prepare('PRAGMA user_version').get().user_version;
      if (version > migrations.length) throw new Error('Версия БД новее версии приложения.');
      for (let index = version; index < migrations.length; index += 1) {
        db.exec(migrations[index]);
        db.exec(`PRAGMA user_version = ${index + 1}`);
      }
    });
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

const decode = (row) => JSON.parse(row.document);
export function createCatalogStore(db) {
  const titles = db.prepare('SELECT document FROM titles ORDER BY rowid');
  const visibleTitles = db.prepare('SELECT document FROM titles WHERE visible = 1 ORDER BY rowid');
  const getTitle = db.prepare(
    'SELECT document FROM titles WHERE id = ? AND (visible = 1 OR ? = 1)',
  );
  const upsertTitle = db.prepare(`
    INSERT INTO titles(id, visible, document) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET visible = excluded.visible, document = excluded.document`);
  const manifests = db.prepare('SELECT document FROM playback ORDER BY show_id, season, episode');
  const manifest = db.prepare(
    'SELECT document FROM playback WHERE show_id = ? AND season = ? AND episode = ?',
  );
  const removeManifests = db.prepare('DELETE FROM playback WHERE show_id = ?');
  const insertManifest = db.prepare('INSERT INTO playback VALUES (?, ?, ?, ?)');
  const write = (item) => upsertTitle.run(item.id, Number(item.visible), JSON.stringify(item));

  function importCatalog({ items, playback }) {
    const byEpisode = new Map(playback.map((item) => [playbackKey(item), item]));
    for (const title of items) {
      const episodes = title.episodes.map((episode) => {
        const media = byEpisode.get(playbackKey(episode));
        const availability = media ? (media.isDemo ? 'demo' : 'available') : 'unavailable';
        return { ...episode, availability };
      });
      write({ ...title, episodes });
      removeManifests.run(title.id);
    }
    for (const item of playback) {
      insertManifest.run(item.showId, item.season, item.episode, JSON.stringify(item));
    }
  }

  return {
    list: (admin = false) => (admin ? titles : visibleTitles).all().map(decode),
    title(id, admin = false) {
      const row = getTitle.get(id, Number(admin));
      return row ? decode(row) : null;
    },
    patch: write,
    manifest(id, season, episode) {
      const row = manifest.get(id, season, episode);
      return row ? decode(row) : null;
    },
    export: () => ({ items: titles.all().map(decode), playback: manifests.all().map(decode) }),
    import: (payload) => transaction(db, () => importCatalog(payload)),
    seed(payload) {
      transaction(db, () => {
        if (db.prepare("SELECT 1 FROM metadata WHERE key = 'seed'").get()) return;
        importCatalog(payload);
        db.prepare("INSERT INTO metadata VALUES ('seed', '1')").run();
      });
    },
    containsMagnet({ magnet, file, season, episode }) {
      // This hot path covers a single start request. Visibility is checked in SQL.
      const episodeIndex = episode === undefined ? null : episode - 1;
      const candidates = db
        .prepare(
          `
        SELECT playback.document FROM playback JOIN titles ON titles.id = playback.show_id
        WHERE titles.visible = 1
        AND (? IS NULL OR playback.season = ?) AND (? IS NULL OR playback.episode = ?)
      `,
        )
        .iterate(season ?? null, season ?? null, episodeIndex, episodeIndex);
      for (const row of candidates) {
        const media = decode(row);
        if (media.expiresAt && Date.parse(media.expiresAt) <= Date.now()) continue;
        if (
          media.sources.some(
            (source) =>
              source.type === 'application/x-bittorrent' &&
              source.src === magnet &&
              (source.file === undefined || source.file === file),
          )
        )
          return true;
      }
      return false;
    },
  };
}
