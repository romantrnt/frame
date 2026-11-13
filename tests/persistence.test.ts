import { describe, it, expect, vi } from 'vitest';
import { loadProfile, saveProfile } from '../src/stores/profile';
import { loadPreferences, savePreferences } from '../src/stores/preferences';
import {
  getHistory,
  getResumePosition,
  saveHistoryProgress,
  clearHistory,
} from '../src/stores/history';
import { getLibrary, saveLibrary } from '../src/stores/library';
import { readStorage } from '../src/data';

describe('versioned viewer persistence', () => {
  it('reads legacy profile/preferences, versions the next save, and keeps compatibility reads', async () => {
    localStorage.setItem(
      'frame:profile',
      JSON.stringify({ name: 'Даша', avatar: 'star', bio: 'Кино' }),
    );
    expect(loadProfile().name).toBe('Даша');
    const listener = vi.fn();
    window.addEventListener('frame:profile-updated', listener, { once: true });
    await saveProfile({ ...loadProfile(), name: 'Ника' });
    expect(JSON.parse(localStorage.getItem('frame:profile')!)).toMatchObject({
      version: 2,
      data: { name: 'Ника' },
    });
    expect(readStorage<{ name: string }>('frame:profile', { name: '' }).name).toBe('Ника');
    expect(listener).toHaveBeenCalledTimes(1);
    localStorage.setItem(
      'frame:settings',
      JSON.stringify({ volume: 40, autoplay: false, quality: 'fake-4K' }),
    );
    expect(loadPreferences()).toMatchObject({ volume: 40, autoplay: false, subtitles: false });
    expect(loadPreferences()).not.toHaveProperty('quality');
  });
  it('validates before writes and refuses to claim failed storage writes succeeded', async () => {
    await expect(saveProfile({ ...loadProfile(), name: ' ' })).rejects.toThrow();
    await expect(savePreferences({ ...loadPreferences(), volume: 101 })).rejects.toThrow();
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    await expect(saveProfile({ ...loadProfile(), name: 'Ника' })).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
    });
    spy.mockRestore();
  });
  it('recovers corrupt and unknown-version state without trusting arbitrary values', () => {
    localStorage.setItem('frame:settings', '{broken');
    expect(loadPreferences().volume).toBe(75);
    localStorage.setItem(
      'frame:profile',
      JSON.stringify({ version: 900, data: { name: 'wrong' } }),
    );
    expect(loadProfile().name).toBe('Киноман');
    localStorage.setItem('frame:library', JSON.stringify(['rick', 42]));
    expect(getLibrary()).toEqual([]);
    expect(saveLibrary(['rick', 'star', 'rick'])).toEqual(['rick', 'star']);
    expect(getLibrary()).toEqual(['rick', 'star']);
  });
  it('migrates percentage-only history on actual playback and resumes exact episode seconds', () => {
    localStorage.setItem(
      'frame:history',
      JSON.stringify([
        { showId: 'rick', season: 1, episode: 2, progress: 25, updatedAt: 1 },
        { bad: true },
      ]),
    );
    expect(getHistory()).toHaveLength(1);
    expect(getResumePosition('rick', 1, 2, 80)).toBe(20);
    expect(getResumePosition('rick', 1, 1, 80)).toBe(0);
    expect(getResumePosition('star', 1, 2, 80)).toBe(0);
    saveHistoryProgress({ showId: 'rick', season: 1, episode: 2, currentTime: 30, duration: 60 });
    expect(getHistory()[0]).toMatchObject({
      currentTime: 30,
      duration: 60,
      progress: 50,
      completed: false,
    });
    expect(getResumePosition('rick', 1, 2, 90)).toBe(30);
    expect(getResumePosition('rick', 1, 2, 20)).toBe(0);
    expect(JSON.parse(localStorage.getItem('frame:history')!).version).toBe(2);
    saveHistoryProgress({ showId: 'rick', season: 1, episode: 2, currentTime: 99, duration: 60 });
    expect(getHistory()[0]).toMatchObject({
      currentTime: 60,
      duration: 60,
      progress: 100,
      completed: true,
    });
    expect(getResumePosition('rick', 1, 2, 60)).toBe(0);
    clearHistory();
    expect(getHistory()).toEqual([]);
  });
  it('ignores invalid media measurements without overwriting saved progress', () => {
    saveHistoryProgress({ showId: 'star', season: 1, episode: 0, currentTime: 10, duration: 52 });
    saveHistoryProgress({ showId: 'star', season: 1, episode: 0, currentTime: NaN, duration: 0 });
    expect(getHistory()[0].currentTime).toBe(10);
  });
});
