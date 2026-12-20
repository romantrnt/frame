import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createFrameServer } from '../server/index.mjs';

const dataDir = await mkdtemp(join(tmpdir(), 'frame-perf-'));
const app = await createFrameServer({ dataDir, password: randomUUID(), log: () => {} });
let browser;
try {
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = 'http://127.0.0.1:' + app.server.address().port + '/';
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  p.setDefaultTimeout(30000);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 100,
    downloadThroughput: 600000,
    uploadThroughput: 150000,
  });
  const t0 = Date.now();
  await p.goto(base, { waitUntil: 'domcontentloaded' });
  await p.locator('.btn-watch').waitFor();
  console.log('4x CPU, 4.8 Mbps, 100 ms. Watch link visible ms', Date.now() - t0);
  const click = Date.now();
  await p.locator('.btn-watch').click();
  await p.waitForFunction(() => document.querySelector('video')?.currentTime > 0.06);
  console.log('click to playback ms', Date.now() - click);
  const before = await p
    .locator('video')
    .first()
    .evaluate((v) => v.buffered.end(0));
  assert.ok(before < 350);
  const seek = Date.now();
  await p
    .locator('video')
    .first()
    .evaluate((v) => (v.currentTime = 350));
  await p.waitForFunction(() => document.querySelector('video')?.currentTime > 350.1);
  console.log('seek to 350 s ms', Date.now() - seek, 'pre-buffer seconds', before);
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const until = Number(process.env.PLAY_SECONDS || 90) + 350;
  await p.waitForFunction((s) => document.querySelector('video')?.currentTime >= s, until, {
    timeout: (until - 350 + 30) * 1000,
  });
  console.log('continuous playback seconds', until - 350);
  const memory = [];
  for (let i = 0; i <= 12; i++) {
    await p.goto(base + '#/');
    await p.locator('.btn-watch').waitFor();
    assert.equal(await p.locator('video').count(), 0);
    if (!(i % 4)) {
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize } = await cdp.send('Runtime.getHeapUsage');
      const { documents, nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
      memory.push({
        iteration: i,
        heapMiB: (usedSize / 1048576).toFixed(2),
        documents,
        nodes,
        jsEventListeners,
      });
    }
    if (i === 12) break;
    if (i % 2 === 0) {
      await p.goto(base + '#/title/sintel');
      await p.getByRole('button', { name: 'Трейлер' }).click();
    } else await p.locator('.btn-watch').click();
    await p.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
  }
  console.log(JSON.stringify(memory));
} finally {
  await browser?.close();
  await app.close();
  await rm(dataDir, { recursive: true, force: true });
}
