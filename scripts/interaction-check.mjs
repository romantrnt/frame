import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const base = process.env.FRAME_URL || 'http://127.0.0.1:3000';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const shots = process.env.FRAME_SHOTS;
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const goto = (path) => page.goto(new URL('/#/' + path, base).href);
  async function shot(name) {
    if (!shots) return;
    await mkdir(shots, { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: shots + '/' + name + '.jpg', quality: 91 });
  }
  const choose = async (lang) => {
    if (!(await page.locator('.profile-menu').count()))
      await page.locator('.avatar-button').click();
    await page.locator('.profile-menu select').selectOption(lang);
    await page.keyboard.press('Escape');
  };
  await goto('');
  const poster = page.locator('.cinema-grid .poster-art a').first();
  await poster.hover({ position: { x: 15, y: 45 } });
  const still = poster.locator('.poster-scan img');
  await still.waitFor();
  const initial = await still.getAttribute('src');
  await poster.hover({ position: { x: 300, y: 45 } });
  assert.notEqual(initial, await still.getAttribute('src'));
  await page.locator('footer button').filter({ hasText: 'Заставка' }).click();
  const clock = page.locator('.leader-dial span');
  await clock.waitFor();
  const mark = await clock.innerText();
  await page.waitForFunction(
    (prev) => document.querySelector('.leader-dial span')?.textContent !== prev,
    mark,
  );
  await page.waitForTimeout(340);
  await shot('intro');
  await page.keyboard.press('Escape');
  await page.locator('.cinema-intro').waitFor({ state: 'detached' });
  console.log('Poster scrub, intro clock and Escape OK');
  await goto('catalog');
  await page.locator('.register-line').first().waitFor();
  await page.keyboard.press('Control+k');
  const field = page.getByRole('searchbox');
  assert.ok(await field.evaluate((e) => e === document.activeElement));
  await field.fill('春');
  await page.locator('.register-title').filter({ hasText: 'Весна' }).first().waitFor();
  await field.press('Escape');
  await page.getByRole('button', { name: 'Фэнтези', exact: true }).click();
  const filterURL = page.url();
  await choose('en');
  await page.locator('.chip.selected').filter({ hasText: 'Fantasy' }).waitFor();
  assert.equal(page.url(), filterURL);
  await field.fill('Весна');
  await page.locator('.register-title').filter({ hasText: 'Spring' }).waitFor();
  await choose('zh');
  await page.locator('.register-title').filter({ hasText: '春' }).waitFor();
  await page.reload();
  await page.locator('.register-title').filter({ hasText: '春' }).waitFor();
  await page.locator('.register-line a').first().click();
  await page.locator('.title-cast a').first().click();
  await page.locator('.person-page .poster-card').first().waitFor();
  await choose('ru');
  await page.locator('.person-page .poster-card').first().waitFor();
  console.log('Cross-language search, genre, person, reload OK');
  await goto('title/spring');
  await page.getByRole('button', { name: 'Кадр 3', exact: true }).click();
  await page.locator('.scene-play').click();
  const video = page.locator('.fp-player > video');
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return v?.readyState >= 2 && v.currentTime >= 73 && v.currentTime < 80;
  });
  await video.evaluate((v) => v.pause());
  await page.keyboard.press('b');
  await page.locator('.moment-strip img').waitFor();
  await page.keyboard.press('b');
  assert.equal(await page.locator('.moment-strip>div').count(), 1);
  await page.locator('.moment-actions button').last().click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(url, /episode=0&t=7[3-9]$/);
  await video.evaluate((v) => (v.currentTime = 160));
  await page.locator('.moment-strip button').first().click();
  await page.waitForFunction(() => Math.abs(document.querySelector('video').currentTime - 73) < 4);
  await page.waitForFunction(
    () =>
      !document.querySelector('video').seeking && document.querySelector('video').readyState >= 2,
  );
  await shot('moments');
  await page.goto(url);
  await page.reload();
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return v?.readyState >= 2 && v.currentTime >= 73 && v.currentTime < 80;
  });
  await page.locator('.moment-strip button').last().click();
  assert.equal(await page.locator('.moment-strip').count(), 0);
  console.log('Scene deep link, bookmark, duplicate, revisit, clipboard, reload, remove OK');
  await page.locator('.fp-settings-host>button').click();
  await page.locator('.fp-diagnostics summary').click();
  await page.locator('.fp-diagnostics dd').first().waitFor();
  await shot('controls');
  await page.keyboard.press('Escape');
  await goto('catalog');
  await page.locator('.register-line').last().waitFor();
  for (const width of [
    320, 360, 390, 540, 640, 641, 700, 768, 850, 851, 900, 930, 960, 980, 1024, 1150, 1151, 1250,
    1366, 1440, 1920, 2560,
  ]) {
    await page.setViewportSize({ width, height: 830 });
    const issues = await page.evaluate(() => {
      const failures = [];
      if (document.documentElement.scrollWidth > innerWidth) failures.push('scroll');
      const search = document.querySelector('.catalog-search').getBoundingClientRect();
      const nav = document.querySelector('.desktop-nav').getBoundingClientRect();
      if (search.left < nav.right) failures.push('nav overlap');
      for (const b of document.querySelectorAll(
        '.brand,.avatar-button,.light-switch,.mobile-menu-button,.pick-tools button,.shelf-link:not(:has(span))',
      )) {
        if (!b.closest('header')) continue;
        if (b.offsetWidth !== b.offsetHeight) failures.push(b.className);
      }
      for (const n of document.querySelectorAll('.register-line'))
        if (n.offsetHeight > 200) failures.push(n.innerText);
      return failures;
    });
    assert.deepEqual(issues, [], String(width) + 'px: ' + issues);
  }
  assert.deepEqual(errors, []);
  console.log('22 viewport sizes, header controls and full catalog OK');
} finally {
  await browser.close();
}
