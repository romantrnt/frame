import { chromium } from 'playwright';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createFrameServer } from '../server/index.mjs';
const shots = process.env.FRAME_SHOTS;
const dataDir = await mkdtemp(join(tmpdir(), 'frame-viewing-'));
const app = await createFrameServer({
  dataDir,
  staticDir: resolve(process.env.FRAME_TEST_DIST || 'dist'),
  password: randomBytes(24).toString('hex'),
  log: () => {},
});
app.server.listen(0, '127.0.0.1');
await once(app.server, 'listening');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const width of [1440, 390, 844, 320]) {
    const touch = width < 1000;
    const p = await browser.newPage({
      viewport: { width, height: width === 1440 ? 900 : width === 844 ? 390 : 844 },
      isMobile: touch,
      hasTouch: touch,
    });
    p.setDefaultTimeout(9000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const vid = p.locator('.fp-player > video');
    const go = async (time) => {
      await vid.evaluate((v, t) => {
        v.pause();
        v.currentTime = t;
      }, time);
      await p.waitForFunction(() => {
        const v = document.querySelector('.fp-player>video');
        return !v.seeking && v.readyState >= 2;
      });
    };
    const click = async (l) => (touch ? l.tap() : l.click());
    const button = (name) => p.getByRole('button', { name, exact: true });
    const settings = () => click(button('Настройки плеера'));
    const close = () => click(button('Закрыть настройки'));
    async function snap(name) {
      if (!shots) return;
      await p.evaluate(() => document.fonts.ready);
      if (name !== 'trim') await p.mouse.move(1, 1);
      await p.waitForTimeout(260);
      await p.screenshot({ path: shots + '/' + name + width + '.jpg', quality: 94 });
    }
    await p.goto('http://127.0.0.1:' + app.server.address().port + '/#/watch/spring?t=73');
    await p.waitForFunction(() => document.querySelector('.fp-player>video')?.currentTime > 73);
    await go(73.2);
    const rectBefore = await vid.boundingBox();
    await snap('watch');
    await settings();
    await snap('mixer');
    const panel = p.locator('#playback-settings');
    assert.ok(await panel.evaluate((el) => el.clientWidth >= el.scrollWidth - 1));
    assert.deepEqual(await vid.boundingBox(), rectBefore);
    if (width <= 390) {
      const bounds = await panel.boundingBox();
      const actions = await p.locator('.moment-actions').boundingBox();
      assert.ok(bounds.y >= rectBefore.y + rectBefore.height - 1);
      assert.ok(bounds.y + bounds.height <= actions.y + 1, 'menu must not cover moment actions');
    }
    await click(button('Скорость'));
    if (!touch) {
      await button('1×').focus();
      await p.keyboard.press('ArrowRight');
      await panel
        .getByRole('button', { name: '1.25×', pressed: true })
        .and(panel.locator(':focus'))
        .waitFor();
      assert.equal(await vid.evaluate((v) => v.playbackRate), 1.25);
      assert.ok(Math.abs((await vid.evaluate((v) => v.currentTime)) - 73.2) < 0.1);
    }
    await click(button('1.5×'));
    assert.equal(await vid.evaluate((v) => v.playbackRate), 1.5);
    await panel.getByRole('button', { name: '1.5×', pressed: true }).waitFor();
    await close();
    await p.reload();
    await p.waitForFunction(() => document.querySelector('.fp-player > video')?.currentTime > 73);
    await go(73.2);
    assert.equal(await vid.evaluate((v) => v.playbackRate), 1.5);
    await settings();
    await click(button('Скорость'));
    await click(button('1×'));
    await close();
    await click(p.locator('button.fp-time'));
    const field = p.locator('.fp-time-form input');
    await field.fill('1:78');
    assert.equal(await field.getAttribute('aria-invalid'), 'true');
    await field.fill('2:01.5');
    await field.press('Enter');
    await p.waitForFunction(
      () => Math.abs(document.querySelector('.fp-player>video').currentTime - 121.5) < 0.1,
    );
    await p.locator('.fp-player').focus();
    await p.keyboard.press('Space');
    await p.waitForFunction(() => document.querySelector('.fp-player>video').currentTime > 121.65);
    await p.keyboard.press('Space');
    assert.ok(await vid.evaluate((v) => v.paused));
    await go(73.2);
    if (!touch) {
      const bar = p.locator('.fp-seek input');
      const rect = await bar.boundingBox();
      const x = rect.x + rect.width / 2,
        y = rect.y + rect.height / 2;
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x, y - 70);
      await p.mouse.move(x + 100, y - 70);
      await snap('trim');
      await p.mouse.up();
      const delta = await vid.evaluate((v) => v.currentTime - v.duration / 2);
      assert.ok(delta > 0 && delta < 10, 'fine seeking');
      await go(73.2);
    }
    await click(button('На весь экран'));
    await p.waitForFunction(() => document.fullscreenElement !== null);
    await settings();
    await snap('fullscreen-settings');
    const fullMenu = await panel.boundingBox();
    const rail = await p.locator('.fp-theme-rail').boundingBox();
    assert.ok(fullMenu.y + fullMenu.height <= rail.y, 'fullscreen menu clears the timeline');
    await close();
    assert.ok(await p.evaluate(() => !!document.fullscreenElement));
    await click(button('Выйти из полного экрана'));
    await p.waitForFunction(() => !document.fullscreenElement);
    assert.deepEqual(errors, []);
    console.log(width, 'speed, stable video bounds, timecode, play/pause, fullscreen and panel OK');
    await p.close();
  }
} finally {
  await browser.close();
  await app.close();
  await rm(dataDir, { recursive: true, force: true });
}
