import test from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { openDatabase } from '../server/db.mjs';
test('offline restore preserves previous data, revokes sessions and refuses damaged input', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'frame-restore-'));
  const snapshot = join(folder, 'copy.sqlite');
  const run = (cmd, args, input) =>
    execFileSync(process.execPath, ['server/' + cmd + '.mjs', ...args], {
      env: { ...process.env, DATA_DIR: folder },
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  try {
    let db = openDatabase(folder);
    db.exec(
      `INSERT INTO users (username, password_hash, admin, account_id, recovery_hash)
       VALUES ('admin','hash',1,'12345678901234567890123456789012','old-hash');
       INSERT INTO sessions VALUES ('token','admin',12345)`,
    );
    db.close();
    run('backup', [snapshot]);
    db = openDatabase(folder);
    db.exec('UPDATE users SET state=\'{"library":["spring"]}\'');
    db.close();
    assert.throws(() => run('restore', ['-', '--offline'], Buffer.from('bad-file')));
    run('restore', ['-', '--offline'], await readFile(snapshot));
    db = openDatabase(folder);
    assert.equal(db.prepare('SELECT state FROM users').get().state, '{}');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
    const user = db.prepare('SELECT account_id, recovery_hash FROM users').get();
    assert.equal(user.account_id, '12345678901234567890123456789012');
    assert.equal(user.recovery_hash, null);
    db.close();
    assert.equal((await readdir(folder)).filter((name) => name.includes('.previous-')).length, 1);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
