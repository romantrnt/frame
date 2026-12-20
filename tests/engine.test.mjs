import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const wasmBytes = await readFile(new URL('../public/engine.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
const score = instance.exports.score_match;

test('the shipped Rust WebAssembly module exports the scoring ABI', () => {
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(wasmBytes)), []);
  assert.equal(typeof score, 'function');
  assert.equal(score(2, 1, 88, 0), 81);
  assert.equal(score(3, 1, 100, 6), 99);
  assert.equal(score(-1, 0, -1, 0), 30);
  assert.equal(score(0, 0, 80, -1), 52);
});

test('affinity rewards matching genres and favorites', () => {
  assert.ok(score(2, 0, 80, 2) > score(1, 0, 80, 2));
  assert.ok(score(1, 1, 80, 2) > score(1, 0, 80, 2));
});

const source = await readFile(new URL('../src/engine.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
let moduleNumber = 0;
const loadEngine = () =>
  import(
    `data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}#${moduleNumber++}`
  );

test('JavaScript fallback matches actual WASM across inputs and engine switches truthfully', async () => {
  const engine = await loadEngine();
  assert.equal(engine.engineStatus(), 'fallback');
  const scenarios = [];
  for (const overlap of [-5, 0, 1, 2, 3, 8]) {
    for (const favorite of [false, true]) {
      for (const rating of [-1, 0, 5.8, 8.8, 9.9, 15]) {
        for (const seed of [-31, -1, 0, 1, 16, 2_147_483_647]) {
          scenarios.push([overlap, favorite, rating, seed]);
          assert.equal(
            engine.recommendationScore(overlap, favorite, rating, seed),
            score(overlap, +favorite, Math.round(rating * 10), seed),
          );
        }
      }
    }
  }

  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (url) => {
    requests += 1;
    assert.equal(url, '/engine.wasm');
    return new Response(wasmBytes, { headers: { 'Content-Type': 'application/wasm' } });
  };
  try {
    assert.deepEqual(await Promise.all([engine.initEngine(), engine.initEngine()]), [true, true]);
    assert.equal(requests, 1);
    assert.equal(engine.engineStatus(), 'wasm');
    for (const args of scenarios) {
      assert.equal(
        engine.recommendationScore(...args),
        score(args[0], +args[1], Math.round(args[2] * 10), args[3]),
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('failed WASM load keeps the app working and never reports WASM', async () => {
  const engine = await loadEngine();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('missing', { status: 404 });
  try {
    assert.equal(await engine.initEngine(), false);
    assert.equal(engine.engineStatus(), 'fallback');
    assert.equal(engine.recommendationScore(2, true, 8.8), 81);
    assert.equal(engine.recommendationScore(Number.NaN, false, Number.NaN, Number.NaN), 30);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('an invalid module gracefully falls back without an unhandled rejection', async () => {
  const engine = await loadEngine();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>static hosting fallback</html>');
  try {
    assert.equal(await engine.initEngine(), false);
    assert.equal(engine.engineStatus(), 'fallback');
    assert.equal(engine.recommendationScore(1, false, 8, -1), 64);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
