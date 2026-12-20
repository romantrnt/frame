// This suite owns a disposable database, a loopback port and the account it creates.
import { strict as assert } from 'node:assert';
import { mkdtemp, rm, mkdir, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { createFrameServer } from '../server/index.mjs';
const dir = await mkdtemp(join(tmpdir(), 'frame-test-'));
const password = randomBytes(22).toString('hex');
let app,
  port = 0,
  browser;
const errors = [];
const screens = process.env.FRAME_SHOTS;
const shot = async (p, id) => {
  if (screens) {
    await mkdir(screens, { recursive: true });
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(async () => {
      const intro = document.querySelector('.lettering');
      if (intro)
        await Promise.allSettled(intro.getAnimations({ subtree: true }).map((a) => a.finished));
    });
    await p.screenshot({ path: join(screens, id + '.jpg'), quality: 90 });
  }
};
async function launch() {
  app = await createFrameServer({ dataDir: dir, username: 'admin', password, log: () => {} });
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');
  port = app.server.address().port;
}
function pageCheck(p) {
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
}
const button = (p, name) => p.getByRole('button', { name, exact: true });
const link = (p, name) => p.getByRole('link', { name, exact: true }).first();
const seek = async (p, ratio) => {
  const progress = p.getByLabel('Позиция воспроизведения');
  const box = await progress.boundingBox();
  await progress.click({ position: { x: box.width * ratio, y: box.height / 2 } });
  await p.waitForFunction((r) => {
    const v = document.querySelector('video');
    return !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime / v.duration - r) < 0.035;
  }, ratio);
};
try {
  await mkdir(join(dir, 'media'));
  await copyFile('public/films/spring.mp4', join(dir, 'media', 'fixture.mp4'));
  await launch();
  const base = 'http://127.0.0.1:' + port + '/';
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = pageCheck(await context.newPage());
  await p.goto(base);
  await link(p, 'Смотреть').waitFor();
  await shot(p, 'home');
  await p.keyboard.press('ArrowRight');
  await p.locator('.screening-focus h1').filter({ hasText: 'Синтел' }).waitFor();
  await p.keyboard.press('ArrowLeft');
  await p.locator('.screening-focus h1').filter({ hasText: 'Весна' }).waitFor();
  await p.keyboard.press('Shift+Slash');
  await p.locator('html.key-tips .random-pick[data-key=R]').waitFor();
  assert.equal(await p.locator('.open-keys').count(), 0);
  await shot(p, 'shortcuts');
  await p.keyboard.press('Escape');
  await button(p, 'Выбрать случайный фильм').click();
  assert.notEqual(await p.locator('.screening-focus h1').innerText(), 'Весна');
  await button(p, 'Показать Весна').click();
  await button(p, 'Ночной режим').click();
  await p.reload();
  await p.locator('html.night .screening-room').waitFor();
  await shot(p, 'night');
  await button(p, 'Ночной режим').click();
  console.log('quick actions, keyboard, random selection and persistent theme OK');

  await button(p, 'Меню профиля').click();
  await link(p, 'Войти').click();
  await p.getByLabel('Логин').fill('admin');
  await p.getByLabel('Пароль').fill(password);
  await button(p, 'Показать символы').click();
  assert.equal(await p.getByLabel('Пароль').getAttribute('type'), 'text');
  await button(p, 'Скрыть символы').click();
  await button(p, 'Войти').click();
  await p.locator('.account-form').waitFor();
  await p.keyboard.press('Control+k');
  await p.getByRole('combobox').first().fill('Spring');
  await p.getByRole('option').first().waitFor();
  await shot(p, 'search');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await button(p, 'Сохранить в список').click();
  for (const label of ['Смотреть позже', 'Избранное']) {
    await button(p, label).click();
    assert.equal(await button(p, label).getAttribute('aria-pressed'), 'true');
  }
  await p.keyboard.press('Escape');
  await button(p, 'Развернуть кадр').click();
  await p.keyboard.press('ArrowRight');
  await p.getByText('2 / 6', { exact: true }).waitFor();
  await p.keyboard.press('Escape');
  await shot(p, 'title');
  await link(p, 'Энди Горачек').click();
  await link(p, 'Открыть Весна').click();
  const started = Date.now();
  await link(p, 'Смотреть').click();
  await p.waitForFunction(() => document.querySelector('video')?.currentTime > 0.1);
  console.log('click to decoded playback <=', Date.now() - started, 'ms');
  const t = Date.now();
  await seek(p, 0.64);
  console.log('seek', Date.now() - t, 'ms');
  await p.keyboard.press('Tab');
  await p.locator('.fp-play-control').click();
  await p.waitForFunction(() => document.querySelector('video').paused);
  await shot(p, 'player');
  let saved = false;
  for (let i = 0; i < 35 && !saved; i++) {
    const { state } = await (await p.request.get(base + 'api/v1/session')).json();
    saved =
      state.history?.[0]?.currentTime > 280 &&
      state.library?.includes('spring') &&
      state.watchlist?.includes('spring');
    if (!saved) await new Promise((r) => setTimeout(r, 120));
  }
  assert.ok(saved, 'position and lists should persist to SQLite');
  const cookies = await context.cookies();
  await browser.close();
  await app.close();
  await launch();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const c2 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await c2.addCookies(cookies);
  const q = pageCheck(await c2.newPage());
  await q.goto(base);
  await q.locator('.btn-watch .play-label small').waitFor();
  await shot(q, 'resume');
  await q.setViewportSize({ width: 360, height: 800 });
  await shot(q, 'resume360');
  assert.equal(await q.evaluate(() => document.documentElement.scrollWidth), 360);
  await q.setViewportSize({ width: 1366, height: 768 });
  await q.locator('.btn-watch').click();
  await q.waitForFunction(() => document.querySelector('video')?.currentTime > 280);
  console.log(
    'resume after closing browser and restarting server',
    await q
      .locator('video')
      .first()
      .evaluate((v) => v.currentTime),
  );
  await q.goto(base + '#/admin');
  await q.getByRole('table').waitFor();
  await shot(q, 'admin');
  await q.setViewportSize({ width: 360, height: 800 });
  assert.equal(await q.evaluate(() => document.documentElement.scrollWidth), 360);
  await q.setViewportSize({ width: 1366, height: 768 });
  await button(q, 'Пользователи').click();
  await q.getByLabel('Логин').fill('viewer');
  await q.getByLabel('Пароль').fill(password);
  await button(q, 'Создать аккаунт').click();
  await q.locator('.source-entry').filter({ hasText: 'viewer' }).waitFor();
  await button(q, 'Карточки и источники').click();
  await button(q, 'Создать карточку').click();
  await shot(q, 'import');
  await q.locator('#title-edit input[name=title]').fill('Новая картина');
  await q.locator('[name=src]').fill('/media/fixture.mp4');
  await button(q, 'Прикрепить источник').click();
  await button(q, 'Сохранить карточку и источники').click();
  await q.getByText('Каталог сохранён', { exact: true }).waitFor();
  const items = (await (await q.request.get(base + 'api/v1/catalog')).json()).items;
  const movie = items.find((i) => i.title === 'Новая картина');
  assert.equal(movie.episodes[0].availability, 'available');
  await q.goto(base + '#/title/' + movie.id);
  await link(q, 'Смотреть').click();
  await q.waitForFunction(() => document.querySelector('video')?.currentTime > 0.15);
  const absent = {
    ...movie,
    id: 'missing',
    title: 'Без копии',
    episodes: movie.episodes.map((e) => ({
      ...e,
      id: 'missing-episode',
      showId: 'missing',
      availability: 'unavailable',
    })),
  };
  const added = await q.request.post(base + 'api/v1/admin/import', {
    data: { items: [absent], playback: [] },
  });
  assert.equal(added.ok(), true);
  const invalid = await q.request.get(base + 'api/v1/titles/missing/playback?season=1&episode=0');
  assert.equal(invalid.status(), 409);
  console.log('admin user creation and manual media import OK');
  const mobile = pageCheck(
    await browser.newPage({
      viewport: { width: 360, height: 800 },
      hasTouch: true,
      isMobile: true,
    }),
  );
  await mobile.goto(base);
  await mobile.locator('.screening-room').waitFor();
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 360);
  await button(mobile, 'Показать Каминандес').tap();
  await link(mobile, 'Смотреть').tap();
  await mobile.waitForFunction(() => document.querySelector('video')?.currentTime > 0.15);
  await button(mobile, 'Следующая серия').tap();
  await mobile.waitForURL('**episode=1**');
  await button(mobile, 'Предыдущая').tap();
  await mobile.waitForURL('**episode=0**');
  await mobile.goto(base);
  console.log('touch episode navigation OK');

  await button(mobile, 'Открыть навигацию').tap();
  await mobile.locator('#mobile-navigation').getByText('Каталог').tap();
  await mobile.getByLabel('С видео', { exact: true }).tap();
  await mobile.waitForURL('**play=1');
  await mobile.locator('.playable-toggle input:checked').waitFor();
  assert.equal(
    await mobile.locator('.poster-card').count(),
    items.filter((s) => s.episodes.some((e) => e.availability === 'available')).length,
  );
  await mobile.getByRole('searchbox').fill('Весна');
  await link(mobile, 'Открыть Весна').tap();
  await link(mobile, 'Смотреть').tap();
  await mobile.waitForFunction(() => document.querySelector('video')?.currentTime > 0.15);
  await mobile.locator('.fp-play-control').tap();
  await shot(mobile, 'touch');
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 360);
  console.log('mobile menu, filter, search, play and pause OK');
  await mobile.goto(base + '#/title/missing');
  await mobile.getByText('Видео недоступно', { exact: true }).waitFor();
  assert.equal(await mobile.locator('.title-hero a[href*="/watch/"]').count(), 0);
  await mobile.route('**/media/fixture.mp4', (r) => r.fulfill({ status: 404 }));
  await mobile.goto(base + '#/title/' + movie.id);
  await link(mobile, 'Смотреть').tap();
  await mobile.locator('.fp-error').waitFor({ timeout: 30000 });
  await shot(mobile, 'failure');
  console.log('missing media shows actionable error');
  await mobile.route('**/films/spring.mp4', (r) => r.fulfill({ status: 404 }));
  await mobile.goto(base + '#/title/spring');
  await mobile.locator('.title-actions a.btn-world').tap();
  await mobile.locator('.fp-error').waitFor();
  const alternative = mobile.getByLabel('Другой источник');
  await alternative.waitFor();
  assert.ok(
    await alternative.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === el;
    }),
  );
  console.log('alternate source selector reachable after error');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await app?.close();
  await rm(dir, { recursive: true, force: true });
}
