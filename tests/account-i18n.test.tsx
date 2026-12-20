import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { setLanguage, useLanguage } from '../src/i18n';
import { ProfilePage, SettingsPage } from '../src/pages/AccountPages';

function LocalizedSettings() {
  useLanguage();
  return <SettingsPage notify={vi.fn()} />;
}

afterEach(() => {
  setLanguage('ru');
  localStorage.removeItem('frame:lang');
});

describe('Account localization', () => {
  it('changes the settings interface without discarding a draft', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <LocalizedSettings />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Настройки' })).toBeVisible();

    await user.click(screen.getByRole('switch', { name: /Субтитры по умолчанию/ }));
    await user.selectOptions(screen.getByLabelText('Язык'), 'en');

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(screen.getByRole('switch', { name: /Subtitles by default/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
    expect(localStorage.getItem('frame:lang')).toBe('en');

    await user.selectOptions(screen.getByLabelText('Language'), 'zh');
    expect(screen.getByRole('heading', { name: '设置' })).toBeVisible();
    expect(screen.getByRole('switch', { name: /默认开启字幕/ })).toBeChecked();
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('keeps a viewer’s original display name in a translated form', () => {
    localStorage.setItem(
      'frame:profile',
      JSON.stringify({ name: 'Марина Zhang', bio: '', avatar: 'star' }),
    );
    setLanguage('zh');
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <ProfilePage notify={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('Марина Zhang');
    expect(screen.getByRole('radio', { name: '星星' })).toBeChecked();
    localStorage.removeItem('frame:profile');
  });
});
