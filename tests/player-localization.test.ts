import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage, t } from '../src/i18n';
import { player } from '../src/i18n/player';
import { playbackChoiceLabel } from '../src/components/player/useMediaPlayback';
import { sourceLabel } from '../src/components/player/SourcePanel';

afterEach(() => setLanguage('ru'));

describe('player language changes', () => {
  it('updates existing generated choices while retaining source metadata verbatim', () => {
    const generated = { id: 'text:0', label: '', labelKey: 'Субтитры {number}', labelNumber: 1 };
    const authored = { id: 'text:1', label: 'Субтитры 1' };
    const source = { src: '/movie.mp4', type: 'video/mp4' as const, label: 'Прямой поток' };
    for (const [language, expected] of [
      ['en', 'Subtitles 1'],
      ['zh', '字幕 1'],
      ['ru', 'Субтитры 1'],
    ] as const) {
      setLanguage(language);
      expect(playbackChoiceLabel(generated)).toBe(expected);
      expect(playbackChoiceLabel(authored)).toBe('Субтитры 1');
      expect(sourceLabel(source, 0)).toBe('Прямой поток');
    }
  });

  it('updates an existing error key and preserves dynamic values', () => {
    const error = 'Соединение с видео прервалось.';
    setLanguage('en');
    expect(t(error)).toBe('The video connection was interrupted.');
    expect(t('Видеоплеер: {title}', { title: 'Заряд' })).toBe('Video player: Заряд');
    setLanguage('zh');
    expect(t(error)).toBe('视频连接已中断。');
    expect(t('Видеоплеер: {title}', { title: 'Заряд' })).toBe('视频播放器：Заряд');
    expect(t('Следующая серия через {countdown} с', { countdown: 5 })).toBe('5 秒后播放下一集');
  });

  it('has both complete translations and matching interpolation parameters', () => {
    const parameters = (text: string) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const [key, translations] of Object.entries(player)) {
      expect(translations).toHaveLength(2);
      for (const value of translations) {
        expect(value.trim(), key).not.toBe('');
        expect(value, key).not.toMatch(/[А-Яа-яЁё]|TODO|Lorem ipsum/);
        expect(parameters(value), key).toEqual(parameters(key));
      }
    }
  });
});
