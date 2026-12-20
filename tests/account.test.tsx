import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPage, ProfilePage, SettingsPage } from '../src/pages/AccountPages';
import { loadProfile } from '../src/stores/profile';
import { loadPreferences } from '../src/stores/preferences';
import { getAdminCatalog, updateCatalogEntry } from '../src/services/api';
import { shows } from '../src/data';

vi.mock('../src/services/api', () => ({ getAdminCatalog: vi.fn(), updateCatalogEntry: vi.fn() }));
const notify = vi.fn();

beforeEach(() => {
  vi.restoreAllMocks();
  notify.mockClear();
  vi.mocked(getAdminCatalog).mockReset().mockResolvedValue(shows);
  vi.mocked(updateCatalogEntry).mockReset();
});

function renderProfile() {
  return render(
    <MemoryRouter initialEntries={['/profile']}>
      <Routes>
        <Route path="/profile" element={<ProfilePage notify={notify} />} />
        <Route path="/library" element={<h1>Коллекция открыта</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('profile editing', () => {
  it('validates whitespace names, focuses the error, and persists a corrected profile', async () => {
    const user = userEvent.setup();
    renderProfile();
    const name = screen.getByRole('textbox', { name: 'Имя' });
    await user.clear(name);
    await user.type(name, '   ');
    await user.click(screen.getByRole('button', { name: 'Сохранить', exact: true }));
    expect(screen.getByText('Введи имя профиля')).toBeVisible();
    expect(name).toHaveFocus();
    expect(loadProfile().name).toBe('Киноман');
    expect(notify).not.toHaveBeenCalled();
    await user.clear(name);
    await user.type(name, 'Марина');
    await user.click(screen.getByRole('radio', { name: 'Леди Баг' }));
    await user.click(screen.getByRole('button', { name: 'Сохранить', exact: true }));
    await waitFor(() => expect(loadProfile()).toMatchObject({ name: 'Марина', avatar: 'ladybug' }));
    expect(notify).toHaveBeenCalledWith('Профиль сохранён');
    expect(screen.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled();
  });

  it('does not claim success or lose edits when storage rejects a save', async () => {
    const user = userEvent.setup();
    renderProfile();
    const name = screen.getByRole('textbox', { name: 'Имя' });
    await user.clear(name);
    await user.type(name, 'Новое имя');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    await user.click(screen.getByRole('button', { name: 'Сохранить', exact: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('не сохранены');
    expect(name).toHaveValue('Новое имя');
    expect(loadProfile().name).toBe('Киноман');
    expect(notify).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  });

  it('protects dirty edits on internal navigation with an accessible confirmation', async () => {
    const user = userEvent.setup();
    renderProfile();
    await user.type(screen.getByRole('textbox', { name: 'Имя' }), ' 2');
    await user.click(screen.getByRole('link', { name: 'Коллекция' }));
    const dialog = screen.getByRole('dialog', { name: 'Выйти без сохранения?' });
    expect(dialog).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Отмена', exact: true }));
    expect(screen.getByRole('textbox', { name: 'Имя' })).toHaveValue('Киноман 2');
    await user.click(screen.getByRole('link', { name: 'Коллекция' }));
    await user.click(screen.getByRole('button', { name: 'Выйти без сохранения', exact: true }));
    expect(screen.getByRole('heading', { name: 'Коллекция открыта' })).toBeVisible();
    expect(loadProfile().name).toBe('Киноман');
  });
});

describe('playback preferences', () => {
  it('applies preference edits only on Save and resets them after confirmation', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SettingsPage notify={notify} />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Я кое-кого ищу.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: /Субтитры по умолчанию/ }));
    expect(screen.getByText('Я кое-кого ищу.')).toBeVisible();
    fireEvent.change(screen.getByRole('slider', { name: 'Громкость по умолчанию' }), {
      target: { value: '40' },
    });
    expect(loadPreferences()).toMatchObject({ subtitles: false, volume: 75 });
    await user.click(screen.getByRole('button', { name: 'Сохранить', exact: true }));
    await waitFor(() => expect(loadPreferences()).toMatchObject({ subtitles: true, volume: 40 }));
    expect(screen.getByRole('button', { name: 'Плеер', exact: true })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Данные', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Сбросить', exact: true }));
    const dialog = screen.getByRole('dialog', { name: 'Сбросить настройки?' });
    await user.click(
      within(dialog).getByRole('button', { name: 'Сбросить настройки', exact: true }),
    );
    await waitFor(() => expect(loadPreferences()).toMatchObject({ subtitles: false, volume: 75 }));
    expect(screen.queryByText('Я кое-кого ищу.')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('catalog administration', () => {
  it('retries a failed request and filters actual entries with the URL query', async () => {
    const user = userEvent.setup();
    vi.mocked(getAdminCatalog)
      .mockRejectedValueOnce(new Error('Network failed'))
      .mockResolvedValue(shows);
    render(
      <MemoryRouter initialEntries={['/admin?q=Рик']}>
        <AdminPage notify={notify} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Каталог не загрузился');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('link', { name: 'Рик и Морти' })).toBeVisible();
    expect(within(table).queryByRole('link', { name: 'Во все тяжкие' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Очистить поиск' }));
    expect(within(table).getByRole('link', { name: 'Во все тяжкие' })).toBeVisible();
  });

  it('keeps an edited record open when the API rejects the change', async () => {
    const user = userEvent.setup();
    vi.mocked(updateCatalogEntry).mockRejectedValueOnce({ status: 403 });
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AdminPage notify={notify} />
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole('button', { name: 'Изменить «Рик и Морти»' }));
    const dialog = screen.getByRole('dialog', { name: 'Изменить запись' });
    const rating = within(dialog).getByRole('spinbutton', { name: 'Рейтинг' });
    fireEvent.change(rating, { target: { value: '11' } });
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить изменения' }));
    expect(within(dialog).getByText('Введи рейтинг от 0 до 10')).toBeVisible();
    expect(updateCatalogEntry).not.toHaveBeenCalled();
    fireEvent.change(rating, { target: { value: '8.7' } });
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить изменения' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Нет доступа');
    expect(rating).toHaveValue(8.7);
    expect(dialog).toBeVisible();
    expect(notify).not.toHaveBeenCalled();
  });
});
