import { publicPath } from '../publicPath.ts';
import type { Show } from '../data';
const frames: Record<string, number[]> = {
  spring: [229, 28, 73, 138, 184],
  sintel: [92, 167, 229, 326, 470],
  charge: [73, 155, 187],
  'big-buck-bunny': [61, 133, 180, 282, 312],
  'cosmos-laundromat': [100, 160, 214, 312, 410],
  'tears-of-steel': [60, 120, 151, 210, 307],
  'elephants-dream': [51, 174, 209, 370],
};

export function sceneTimes(show: Show) {
  return show.backdrop === publicPath('films/') + show.id + '-backdrop.webp'
    ? frames[show.id]
    : undefined;
}
