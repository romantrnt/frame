import { it, expect } from 'vitest';
import { parseTimecode } from '../src/components/player/Timecode';
it('accepts absolute seconds and clock time up to hundredths, without overflowing minutes', () => {
  expect(parseTimecode('2:01.5')).toBe(121.5);
  expect(parseTimecode('1:02:03,25')).toBe(3723.25);
  expect(parseTimecode('75')).toBe(75);
  for (const invalid of ['1:60', '0:60:03', '1:', '01:12:03:23', '-2', 'NaN', ''])
    expect(parseTimecode(invalid)).toBeUndefined();
});
