import { deviceKey } from '../services/session';
import { useSyncExternalStore } from 'react';
import { ui } from './ui';
import { account } from './account';
import { player } from './player';

export type Language = 'ru' | 'en' | 'zh';
const key = 'frame:lang';
const messages = { ...player, ...account, ...ui };
const read = (): Language => {
  try {
    const value = localStorage.getItem(deviceKey(key)) ?? localStorage.getItem(key);
    if (value === 'en' || value === 'zh') return value;
  } catch {
    /* Language is still changeable for this page. */
  }
  return 'ru';
};
let language = read();
const subscribers = new Set<() => void>();
const apply = (next: Language) => {
  language = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : next;
  subscribers.forEach((fn) => fn());
};
if (typeof window !== 'undefined') {
  apply(language);
  window.addEventListener('storage', (e) => {
    if (e.key === deviceKey(key) || !e.key) apply(read());
  });
}
export function loadAccountLanguage() {
  apply(read());
}
export function setLanguage(next: Language) {
  try {
    localStorage.setItem(deviceKey(key), next);
  } catch {
    /* Session only */
  }
  apply(next);
}
export const getLanguage = () => language;
const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
};
export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage);
export function t(text: string, params?: Record<string, string | number | undefined | null>) {
  const value =
    language === 'ru' || !Object.hasOwn(messages, text)
      ? text
      : (messages[text]?.[language === 'en' ? 0 : 1] ?? text);
  return params
    ? value.replace(/\{(\w+)\}/g, (match, key: string) => String(params[key] ?? match))
    : value;
}
export function LanguageSelect() {
  const current = useLanguage();
  return (
    <label className="language-select">
      <span>{t('Язык')}</span>
      <select value={current} onChange={(e) => setLanguage(e.target.value as Language)}>
        <option value="ru" lang="ru">
          Русский
        </option>
        <option value="en" lang="en">
          English
        </option>
        <option value="zh" lang="zh-CN">
          简体中文
        </option>
      </select>
    </label>
  );
}
