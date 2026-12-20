import { randomBytes } from 'node:crypto';
import { chmod, link, open, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { databasePath } from './db.mjs';

const output = process.argv[2];
if (!output || process.argv.length !== 3) {
  throw new Error('Использование: node server/backup.mjs путь/к/копии.sqlite');
}
const destination = resolve(output);
const temporary = `${destination}.${randomBytes(8).toString('hex')}.tmp`;
const source = new DatabaseSync(databasePath(), { readOnly: true });
try {
  const file = await open(temporary, 'wx', 0o600);
  await file.close();
  try {
    await backup(source, temporary);
    await chmod(temporary, 0o600);
    await link(temporary, destination);
  } finally {
    await unlink(temporary);
  }
  console.log(`Резервная копия сохранена: ${destination}`);
} finally {
  source.close();
}
