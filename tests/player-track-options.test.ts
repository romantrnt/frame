import { describe, expect, it } from 'vitest';
import { selectTrack, trackIdentity, trackLanguage } from '../src/components/player/trackOptions';

const options = [
  { id: '0', language: 'en-US', label: 'English', default: true },
  { id: '1', language: 'ru', label: 'Russian' },
  { id: '2', language: 'ru-RU', label: 'Commentary' },
];

describe('track preference selection', () => {
  it('prefers a saved track over interface language and reuses its language when its label changes', () => {
    expect(selectTrack(options, { language: 'rus', label: 'Commentary' }, 'en').chosen?.id).toBe(
      '2',
    );
    expect(selectTrack(options, { language: 'ru', label: 'Earlier label' }, 'en').chosen?.id).toBe(
      '1',
    );
  });

  it('uses the UI language before the manifest default and identifies a fallback', () => {
    expect(selectTrack(options, undefined, 'ru').chosen?.id).toBe('1');
    expect(selectTrack(options, { language: 'pt' }, 'zh-CN')).toMatchObject({
      chosen: { id: '0' },
      fallback: true,
    });
  });

  it('does not match a saved label attached to a different language or save an ordinal', () => {
    expect(selectTrack(options, { language: 'ru', label: 'English' }, 'en').chosen?.id).toBe('1');
    expect(trackIdentity({ id: '2', label: '', language: 'und' })).toBeUndefined();
    expect(trackLanguage('zho_CN')).toBe('zh-cn');
  });

  it('prefers full subtitles over forced dialogue in the same language', () => {
    const choices = [
      { id: '1', language: 'en', label: 'Forced', forced: true, default: true },
      { id: '2', language: 'en', label: 'English' },
    ];
    expect(selectTrack(choices, undefined, 'en').chosen?.id).toBe('2');
  });
});
