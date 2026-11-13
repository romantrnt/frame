type ScoreFunction = (
  overlap: number,
  favorite: number,
  ratingTenths: number,
  seed: number,
) => number;

let wasmScore: ScoreFunction | null = null;
let initialization: Promise<boolean> | null = null;

/** Loads the optional Rust module once. The app remains usable if loading fails. */
export function initEngine(): Promise<boolean> {
  if (initialization) return initialization;
  initialization = (async () => {
    try {
      const meta = import.meta as ImportMeta & { env?: { BASE_URL?: string } };
      const base = meta.env?.BASE_URL ?? '/';
      const response = await fetch(`${base}engine.wasm`);
      if (!response.ok) return false;
      const bytes = await response.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const candidate = instance.exports.score_match;
      if (typeof candidate !== 'function') return false;
      const score = candidate as ScoreFunction;
      if (score(2, 1, 88, 0) !== 81) return false;
      wasmScore = score;
      return true;
    } catch {
      return false;
    }
  })();
  return initialization;
}

/** Reports the engine that is actually ready, rather than its intended status. */
export function engineStatus(): 'wasm' | 'fallback' {
  return wasmScore ? 'wasm' : 'fallback';
}

function finiteInteger(value: number, minimum: number, maximum: number): number {
  return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.trunc(value))) : minimum;
}

/** Rating uses the familiar 0–10 scale; overlap is the number of shared genres. */
export function recommendationScore(
  overlap: number,
  favorite: boolean,
  rating: number,
  seed = 0,
): number {
  const genres = finiteInteger(overlap, 0, 3);
  const ratingTenths = finiteInteger(Math.round(rating * 10), 0, 100);
  const stableSeed = Number.isFinite(seed) ? Math.trunc(seed) | 0 : 0;
  if (wasmScore) return wasmScore(genres, favorite ? 1 : 0, ratingTenths, stableSeed);
  const discovery = ((stableSeed % 7) + 7) % 7;
  return Math.min(
    99,
    30 + genres * 12 + (favorite ? 10 : 0) + Math.floor(ratingTenths / 5) + discovery,
  );
}
