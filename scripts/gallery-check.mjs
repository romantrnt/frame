import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base = process.env.FRAME_URL || 'http://127.0.0.1:3000';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const errors = [];
try {
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const goto = async (route) => page.goto(new URL('/#/' + route, base).href);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const swipe = async (selector) => {
    const rect = await page.locator(selector).boundingBox();
    const cdp = await page.context().newCDPSession(page);
    try {
      const x = rect.x + 0.75 * rect.width,
        y = rect.y + rect.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: x - 14 * i, y }],
        });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
      // Allow Chromium to finish the gesture before the next independent tap.
      await page.waitForTimeout(380);
    }
  };
  await goto('');
  await page.locator('.screening-room').waitFor();
  const title = await page.locator('.screening-room').getAttribute('aria-label');
  await swipe('.screening-room');
  assert.notEqual(await page.locator('.screening-room').getAttribute('aria-label'), title);
  assert.ok(page.url().endsWith('#/'));
  console.log('touch home film change OK');
  await goto('library');
  await page.locator('.pick-preview').waitFor();
  const initial = await page.locator('.pick-tools strong').innerText();
  await swipe('.pick-preview');
  await page.waitForFunction(
    (before) => document.querySelector('.pick-tools strong')?.textContent !== before,
    initial,
  );
  assert.ok(page.url().endsWith('/library'));
  await button('Предыдущая рекомендация').tap();
  await page.locator('.pick-tools strong').filter({ hasText: initial }).waitFor();
  assert.equal(await page.locator('.pick-tools strong').innerText(), initial);
  await page.locator('.pick-save').tap();
  await page.locator('.programme-results .poster-card').waitFor();
  await page.locator('.programme-menu button').nth(1).tap();
  await button('Следующая рекомендация').tap();
  await page.waitForFunction(
    (before) => document.querySelector('.pick-tools strong')?.textContent !== before,
    initial,
  );
  await page.locator('.pick-save').tap();
  await page.locator('.programme-results .poster-card').waitFor();
  await page.locator('.programme-results .save-small').tap();
  await page.locator('.pick-preview').waitFor();
  console.log('touch stack, independent lists and removal OK');
  await goto('title/spring');
  await page.locator('.still-main').waitFor();
  await swipe('.still-main');
  await page.locator('.strip button:nth-child(2)[aria-pressed=true]').waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await button('Развернуть кадр').tap();
  await swipe('.lightbox-view');
  await page.getByText('3 / 6', { exact: true }).waitFor();
  await button('Закрыть кадры').tap();
  await page.locator('.strip button:nth-child(3)[aria-pressed=true]').waitFor();
  console.log('touch gallery and lightbox OK');
  await goto('catalog');
  await button('Сетка постеров').tap();
  await page.locator('.catalog-grid').waitFor();
  await page.reload();
  await page.locator('.catalog-grid').waitFor();
  await button('Список с кадрами').tap();
  await page.locator('.register-line').first().waitFor();
  await button('Кинолента · Заряд').tap();
  await page.locator('.credits-type').tap();
  await page.waitForURL('**/title/charge');
  await page.locator('.still-main').waitFor();
  await button('Наверх').tap();
  await page.waitForFunction(() => window.scrollY === 0);
  console.log('grid URL, film strip and top OK');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await goto('');
  await page.locator('.lettering').waitFor();
  assert.equal(
    await page
      .locator('.letter-word>span')
      .first()
      .evaluate((e) => getComputedStyle(e).animationName),
    'none',
  );
  await page.route('**/films/sintel-backdrop.webp', (route) => route.fulfill({ status: 404 }));
  await goto('title/sintel');
  await page.locator('.strip button[aria-pressed=true] img[src$="fallback.svg"]').waitFor();
  await button('Кадр 2').tap();
  await page.locator('.strip button[aria-pressed=true] img[src*="scenes"]').waitFor();
  console.log('reduced motion and artwork recovery OK');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
