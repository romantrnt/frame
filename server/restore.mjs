// Offline restore. Caller must stop the web process before replacing its database.
import { DatabaseSync, backup } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { existsSync, chmodSync, renameSync, unlinkSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { resolve } from 'node:path';
import { databasePath, openDatabase } from './db.mjs';
if (process.argv.length !== 4 || process.argv[3] !== '--offline')
  throw new Error('Остановите Frame. Использование: node server/restore.mjs путь.sqlite --offline');
process.umask(0o077);
const file = databasePath();
const fromPipe = process.argv[2] === '-';
const source = fromPipe
  ? file + '.incoming-' + randomBytes(10).toString('hex')
  : resolve(process.argv[2]);
if (source === file) throw new Error('Нельзя восстановить базу из неё самой.');
const nonce = Date.now() + '-' + randomBytes(5).toString('hex');
const temp = file + '.restore-' + nonce;
const previous = file + '.previous-' + nonce;
function verify(db) {
  if (
    db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw new Error('Ошибка целостности.');
  for (const table of ['titles', 'users', 'sessions', 'playback', 'metadata'])
    db.prepare('SELECT 1 FROM ' + table).get();
  if (!db.prepare('SELECT 1 FROM users WHERE admin=1').get())
    throw new Error('В копии нет администратора.');
}
try {
  if (fromPipe)
    await pipeline(process.stdin, createWriteStream(source, { flags: 'wx', mode: 0o600 }));
  const copy = new DatabaseSync(source, { readOnly: true });
  try {
    verify(copy);
    await backup(copy, temp);
  } finally {
    copy.close();
  }
  chmodSync(temp, 0o600);
  const fresh = new DatabaseSync(temp);
  const version = fresh.prepare('PRAGMA user_version').get().user_version;
  try {
    fresh.exec('PRAGMA journal_mode=DELETE; DELETE FROM sessions;');
    // Consuming a recovery code after a snapshot must not make it usable again on restore.
    if (
      fresh.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'recovery_hash'").get()
    ) {
      fresh.exec('UPDATE users SET recovery_hash = NULL;');
    }
    verify(fresh);
  } finally {
    fresh.close();
  }
  const hadDb = existsSync(file);
  const live = openDatabase(process.env.DATA_DIR || 'var');
  try {
    if (live.prepare('PRAGMA user_version').get().user_version < version)
      throw new Error('Нужна более новая версия Frame.');
    live.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;');
    if (hadDb) {
      await backup(live, previous);
      chmodSync(previous, 0o600);
    }
  } finally {
    live.close();
  }
  if (existsSync(file + '-wal') || existsSync(file + '-shm'))
    throw new Error('Файлы WAL ещё используются. Проверьте остановку сервиса.');
  renameSync(temp, file);
  console.log(hadDb ? 'База восстановлена. Старая копия ' + previous : 'База восстановлена.');
} finally {
  if (existsSync(temp)) unlinkSync(temp);
  if (fromPipe && existsSync(source)) unlinkSync(source);
}
