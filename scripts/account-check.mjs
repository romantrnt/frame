// Full production UI against disposable SQLite. Never print recovery codes or passwords.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createFrameServer } from '../server/index.mjs';

const dataDir = await mkdtemp(join(tmpdir(), 'frame-accounts-'));
const secret = () => randomBytes(24).toString('hex');
const shots = process.env.FRAME_SHOTS;
let browser, app;
try {
  app = await createFrameServer({
    dataDir,
    registrationEnabled: true,
    password: secret(),
    log: () => {},
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = 'http://127.0.0.1:' + app.server.address().port;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  if (shots) await mkdir(shots, { recursive: true });
  for (const width of [1440, 360]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 360 ? 800 : 900 },
      hasTouch: width === 360,
      isMobile: width === 360,
    });
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.setDefaultTimeout(10000);
    const open = (route) => p.goto(base + '/#/' + route);
    const click = (name) => p.getByRole('button', { name, exact: true }).click();
    const username = 'viewer' + width;
    const password = secret(),
      changed = secret();
    async function shot(name) {
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      if (shots) await p.screenshot({ path: shots + '/' + name + width + '.jpg', quality: 91 });
    }
    async function logout() {
      await open('access');
      await click('Выйти из аккаунта');
      await p.locator('.screening-room').waitFor();
    }
    async function login(name, pass) {
      await open('access');
      await p.fill('[name=username]', name);
      await p.fill('[name=password]', pass);
      await click('Войти');
      await p.locator('input[name=name]').waitFor();
    }
    async function receipt() {
      const field = p.locator('.recovery-secret');
      await field.waitFor();
      const code = await field.innerText();
      assert.ok(/^frame-[\w-]{43}$/.test(code));
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await click('Готово');
      await p.locator('input[name=name]').waitFor();
      return code;
    }
    await open('access');
    await click('Создать аккаунт');
    await p.locator('input[name=username]').waitFor();
    await shot('register');
    await p.fill('[name=username]', username);
    await p.fill('[name=password]', password);
    await click('Зарегистрироваться');
    const code = await receipt();
    await p.fill('input[name=name]', 'Frame ' + width);
    const saved = p.waitForResponse(
      (r) => r.url() === base + '/api/v1/state' && r.status() === 200,
    );
    await click('Сохранить');
    await saved;
    await open('settings');
    const savedPref = p.waitForResponse(
      (r) => r.url() === base + '/api/v1/state' && r.status() === 200,
    );
    await p.locator('[name=subtitles]').press('Space');
    await click('Сохранить');
    await savedPref;
    await open('watch/spring?t=45');
    await p.waitForFunction(() => {
      const v = document.querySelector('.fp-player > video');
      return v?.currentTime >= 45 && v.readyState >= 2 && !v.seeking;
    });
    await p
      .locator('video')
      .first()
      .evaluate((v) => v.pause());
    await p.keyboard.press('b');
    await p.locator('.moment-strip img').waitFor();
    await click('Добавить в коллекцию');
    const other = await context.newPage();
    await other.goto(base + '/#/profile');
    await other.locator('[name=name]').waitFor();
    assert.equal(await other.inputValue('[name=name]'), 'Frame ' + width);
    await logout();
    await other.waitForFunction(() => document.querySelector('[name=name]')?.value === 'Киноман');
    await other.close();
    await open('watch/spring?t=45');
    await p.locator('.moment-actions').waitFor();
    assert.equal(await p.locator('.moment-strip img').count(), 0);
    await open('access');
    await click('Забыли пароль?');
    await p.locator('[name=recoveryCode]').waitFor();
    await shot('recover');
    await p.fill('[name=recoveryCode]', code);
    await p.fill('[name=password]', changed);
    await click('Восстановить доступ');
    const replacement = await receipt();
    assert.ok(code !== replacement);
    assert.equal(await p.inputValue('input[name=name]'), 'Frame ' + width);
    await open('settings');
    await p.locator('[name=subtitles]').waitFor({ state: 'attached' });
    assert.ok(await p.isChecked('[name=subtitles]'));
    await open('watch/spring');
    await p.locator('.moment-strip img').waitFor();
    await p.waitForFunction(() => document.querySelector('.fp-player > video')?.currentTime >= 44);
    await p.getByRole('button', { name: 'Убрать из коллекции', exact: true }).waitFor();
    await logout();
    await login(username, changed);
    assert.equal(await p.inputValue('input[name=name]'), 'Frame ' + width);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      width,
      'signup, profile, preference, bookmark, list, logout in two tabs, guest isolation, recovery, resume and login OK',
    );
  }
} finally {
  await browser?.close();
  await app?.close();
  await rm(dataDir, { recursive: true, force: true });
}
