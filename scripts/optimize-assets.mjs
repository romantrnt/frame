import sharp from 'sharp';
import { readdir, mkdir, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const assets = join(root, 'public/assets');
const out = join(assets, 'optimized');
await mkdir(out, { recursive: true });
await mkdir(join(root, 'src/generated'), { recursive: true });
const names = (await readdir(assets)).filter((name) =>
  /-(poster|backdrop|episode-\d+)\.jpg$/.test(name),
);
const manifest = {};
let originalBytes = 0;
let largestBytes = 0;
for (const name of names) {
  const input = join(assets, name);
  const { width, height } = await sharp(input).metadata();
  const widths = [
    ...new Set(
      [320, 640, 960, 1440, 1920].filter((size) => size < width).concat(Math.min(width, 1920)),
    ),
  ];
  const variants = [];
  for (const size of widths) {
    const file = `${name.replace('.jpg', '')}-${size}.webp`;
    await sharp(input)
      .resize({ width: size, withoutEnlargement: true })
      .webp({ quality: 82, effort: 5 })
      .toFile(join(out, file));
    variants.push({ src: `/assets/optimized/${file}`, width: size });
  }
  manifest[`/assets/${name}`] = { width, height, variants };
  originalBytes += (await stat(input)).size;
  largestBytes += (await stat(join(root, 'public', variants.at(-1).src))).size;
}
await writeFile(join(root, 'src/generated/artwork.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(
  JSON.stringify({
    images: names.length,
    originalBytes,
    optimizedLargestBytes: largestBytes,
    reductionPercent: Math.round((1 - largestBytes / originalBytes) * 100),
  }),
);
