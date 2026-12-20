import { preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const server = process.env.PAGES_URL
  ? null
  : await preview({
      mode: 'pages',
      preview: { host: '127.0.0.1', port: 0, open: false },
    });
const root =
  process.env.PAGES_URL || 'http://127.0.0.1:' + server.httpServer.address().port + '/frame/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const shots = process.env.FRAME_SHOTS;
const errors = [];
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390,
      hasTouch: width === 390,
    });
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (
        url.origin === new URL(root).origin &&
        (!url.pathname.startsWith('/frame/') || url.pathname.includes('/api/'))
      )
        errors.push(url.pathname);
    });
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status());
    });
    const open = (path) => page.goto(root + '#/' + path);
    async function check(label) {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [...document.images]
            .filter((i) => i.complete && i.naturalWidth > 0)
            .map((i) => i.decode().catch(() => {})),
        );
      });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, label);
      assert.equal(
        await page.locator('a[href="#/access"],a[href="#/admin"],input[type=password]').count(),
        0,
      );
      if (shots)
        await page.evaluate(() =>
          Promise.allSettled(
            [...document.querySelectorAll('.lettering')]
              .flatMap((el) => el.getAnimations({ subtree: true }))
              .filter((a) => a.effect.getTiming().iterations !== Infinity)
              .map((a) => a.finished),
          ),
        );
      if (shots)
        await page.screenshot({
          path: shots + '/pages-' + label + '-' + width + '.jpg',
          quality: 90,
        });
    }
    await open('');
    await page.locator('.screening-room').waitFor();
    await page.locator('.demo-note').waitFor();
    await check('home');
    await page.keyboard.press('s');
    await page.goto(root + '#/library');
    await page.reload();
    await page.locator('main a[href="#/title/spring"]').first().waitFor();
    await check('library');
    await open('catalog');
    await page.locator('.register-line').first().waitFor();
    assert.equal(await page.locator('.register-line').count(), 8);
    await check('catalog');
    await open('title/spring');
    await page.locator('.scene-play').waitFor();
    await check('spring');
    await open('watch/spring?t=73');
    await page.waitForFunction(() => {
      const v = document.querySelector('.fp-player > video');
      return v?.currentTime >= 73 && v.readyState >= 2;
    });
    await check('player');
    await open('profile');
    await page.locator('main h1').first().waitFor();
    await check('profile');
    await open('settings');
    await page.locator('main h1').first().waitFor();
    await check('settings');
    for (const path of ['access', 'admin']) {
      await open(path);
      await page.locator('main h1').first().waitFor();
      await check(path);
    }
    console.log(root, width, 'catalog, device library, playback at 73s and guest-only UI OK');
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  if (server) await server.close();
}
