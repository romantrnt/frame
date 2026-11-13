import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/data.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const data = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);

test('catalogue hides titles and applies metadata without changing the management source', () => {
  const previous = globalThis.localStorage;
  let saved = JSON.stringify({ rick: { title: 'Рик: личная версия', rating: 7.3, visible: false }, star: { title: 'Звёздная история', rating: 9.8, visible: true } });
  globalThis.localStorage = { getItem: () => saved };
  try {
    const catalog = data.getCatalog();
    assert.equal(catalog.length, data.shows.length - 1);
    assert.equal(catalog.some(show => show.id === 'rick'), false);
    assert.equal(catalog.find(show => show.id === 'star').title, 'Звёздная история');
    assert.equal(catalog.find(show => show.id === 'star').rating, 9.8);
    assert.equal(data.getShow('rick').title, 'Рик: личная версия');
    assert.equal(data.getShow('rick').rating, 7.3);
    assert.equal(data.shows.find(show => show.id === 'rick').title, 'Рик и Морти');
    saved = JSON.stringify(Object.fromEntries(data.shows.map(show => [show.id, { visible: false }])));
    assert.deepEqual(data.getCatalog(), []);
    saved = '{}';
    assert.equal(data.getCatalog().length, data.shows.length);
  } finally { globalThis.localStorage = previous; }
});

test('invalid catalogue storage recovers and out-of-range ratings are constrained', () => {
  const previous = globalThis.localStorage;
  let saved = '{broken';
  globalThis.localStorage = { getItem: () => saved };
  try {
    assert.equal(data.getCatalog().length, data.shows.length);
    saved = 'null';
    assert.equal(data.getCatalog().length, data.shows.length);
    saved = JSON.stringify({ rick: { title: '  ', rating: 200 } });
    assert.equal(data.getShow('rick').title, 'Рик и Морти');
    assert.equal(data.getShow('rick').rating, 10);
    assert.equal(data.getShow('does-not-exist'), undefined);
  } finally { globalThis.localStorage = previous; }
});
