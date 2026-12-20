import { writeFileSync } from 'node:fs';
import { shows } from '../src/data.ts';
import { films, filmPlayback } from '../src/films.ts';
import { catalogResponseSchema, playbackSchema } from '../src/services/contracts.ts';
const { items } = catalogResponseSchema.parse({ items: [...films, ...shows] });
writeFileSync(
  new URL('../server/seed.json', import.meta.url),
  JSON.stringify({ items, playback: filmPlayback.map((p) => playbackSchema.parse(p)) }, null, 2) +
    '\n',
);
