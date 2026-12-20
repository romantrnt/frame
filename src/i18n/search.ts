import type { Show } from '../data';
import { localizeShow } from './catalog';

function normalize(value: string) {
  return value
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Search all official titles and keep filter/person URLs stable when the locale changes. */
export function catalogIndex(items: Show[]) {
  const genres = new Map<string, string>();
  const people = new Map<string, string>();
  const terms = new Map<string, string>();
  for (const original of items) {
    const words = new Set<string>([original.originalTitle]);
    for (const lang of ['ru', 'en', 'zh'] as const) {
      const show = localizeShow(original, lang);
      words.add(show.title);
      for (const key of ['genres', 'cast', 'directors'] as const) {
        show[key]?.forEach((value, i) => {
          words.add(value);
          const raw = original[key]?.[i];
          if (raw) (key === 'genres' ? genres : people).set(value, raw);
        });
      }
    }
    terms.set(original.id, normalize([...words].join(' ')));
  }
  return {
    genres,
    people,
    find(query: string) {
      const tokens = normalize(query).split(/\s+/).filter(Boolean);
      return (show: Show) => tokens.every((word) => terms.get(show.id)?.includes(word));
    },
  };
}
