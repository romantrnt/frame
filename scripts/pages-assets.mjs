import { cp, writeFile } from 'node:fs/promises';
for (const name of [
  'films',
  'engine.wasm',
  'favicon.svg',
  'assets/fallback.svg',
  'assets/manrope-OFL.txt',
  'assets/manrope-latin.woff2',
  'assets/manrope-cyrillic.woff2',
]) {
  await cp('public/' + name, 'dist-pages/' + name, { recursive: true });
}
await writeFile('dist-pages/.nojekyll', '');
