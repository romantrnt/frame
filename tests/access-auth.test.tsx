import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Access } from '../src/pages/Access';

const fake = vi.hoisted(() => ({
  api: vi.fn(),
  announce: vi.fn(),
  demo: false,
  session: {
    registrationEnabled: false,
    user: null as null | { id: string; username: string; admin: boolean },
  },
}));

vi.mock('../src/services/session', () => ({
  get demoMode() {
    return fake.demo;
  },
  request: fake.api,
  session: fake.session,
  announceSessionChange: fake.announce,
  saveBeforeLogout: vi.fn(),
}));

const password = 'a-test-password';
const code = 'frame-' + 'A'.repeat(43);
const replacement = 'frame-' + 'B'.repeat(43);

function page() {
  return render(
    <MemoryRouter>
      <Access />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fake.demo = false;
  fake.session.registrationEnabled = false;
  fake.session.user = null;
  fake.api.mockReset();
  fake.announce.mockReset();
});

describe('Self-service accounts', () => {
  it('offers a local profile in Pages without exposing server actions', () => {
    fake.demo = true;
    fake.session.registrationEnabled = true;
    page();
    expect(screen.getByRole('heading', { name: 'Просмотр на этом устройстве' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Профиль' })).toHaveAttribute('href', '/profile');
    expect(screen.queryByRole('button', { name: 'Войти' })).not.toBeInTheDocument();
    expect(fake.api).not.toHaveBeenCalled();
  });

  it('retains recovery when registration is disabled', () => {
    page();
    expect(screen.getByRole('button', { name: 'Войти' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Забыли пароль?' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Создать аккаунт' })).not.toBeInTheDocument();
  });

  it('validates registration and displays the issued code without persisting it', async () => {
    fake.session.registrationEnabled = true;
    fake.api.mockResolvedValue({ recoveryCode: code });
    const user = userEvent.setup();
    page();
    await user.click(screen.getByRole('button', { name: 'Создать аккаунт' }));
    await user.type(screen.getByRole('textbox', { name: 'Логин' }), 'viewer.qa');
    await user.type(screen.getByLabelText('Пароль', { exact: true }), 'short');
    await user.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    expect(screen.getByRole('alert')).toHaveTextContent('от 12 до 200 символов');
    expect(screen.getByLabelText('Пароль', { exact: true })).toHaveFocus();
    expect(screen.getByLabelText('Пароль', { exact: true })).toHaveAccessibleDescription(
      'Пароль должен содержать от 12 до 200 символов.',
    );
    expect(fake.api).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Пароль', { exact: true }));
    await user.type(screen.getByLabelText('Пароль', { exact: true }), password);
    await user.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    const dialog = await screen.findByRole('dialog', { name: 'Код восстановления' });
    expect(within(dialog).getByText(code)).toBeVisible();
    expect(within(dialog).getByRole('heading')).toHaveFocus();
    expect(screen.getByLabelText('Пароль', { exact: true })).toHaveValue('');
    expect(fake.api).toHaveBeenCalledExactlyOnceWith('/register', {
      username: 'viewer.qa',
      password,
    });
    expect(fake.announce).toHaveBeenCalledOnce();
    expect(Object.values(localStorage)).not.toContain(code);
    expect(Object.values(sessionStorage)).not.toContain(code);
  });

  it('trims surrounding whitespace and displays the replacement recovery code', async () => {
    fake.api.mockResolvedValue({ recoveryCode: replacement });
    const user = userEvent.setup();
    page();
    await user.click(screen.getByRole('button', { name: 'Забыли пароль?' }));
    await user.type(screen.getByLabelText('Код восстановления', { exact: true }), ` ${code} `);
    await user.type(screen.getByLabelText('Новый пароль', { exact: true }), password);
    await user.click(screen.getByRole('button', { name: 'Восстановить доступ' }));
    const dialog = await screen.findByRole('dialog', { name: 'Код восстановления' });
    expect(fake.api).toHaveBeenCalledExactlyOnceWith('/recover', { recoveryCode: code, password });
    expect(within(dialog).getByText(replacement)).toBeVisible();
    expect(within(dialog).queryByText(code)).not.toBeInTheDocument();
    expect(fake.announce).toHaveBeenCalledOnce();
  });

  it('focuses a server rejection and keeps the recovery form editable', async () => {
    fake.api.mockRejectedValue(new Error('Не удалось восстановить доступ.'));
    const user = userEvent.setup();
    page();
    await user.click(screen.getByRole('button', { name: 'Забыли пароль?' }));
    const field = screen.getByLabelText('Код восстановления', { exact: true });
    await user.type(field, code);
    await user.type(screen.getByLabelText('Новый пароль', { exact: true }), password);
    await user.click(screen.getByRole('button', { name: 'Восстановить доступ' }));
    expect(await screen.findByRole('alert')).toHaveFocus();
    expect(field).toHaveValue(code);
    await user.click(screen.getByRole('button', { name: 'Ко входу' }));
    expect(screen.getByRole('heading', { name: 'Вход в Frame' })).toHaveFocus();
    expect(field).not.toBeInTheDocument();
  });

  it('requires the current password to rotate and removes the code on completion', async () => {
    fake.session.user = { id: 'fixture-id', username: 'viewer', admin: false };
    fake.api.mockResolvedValue({ recoveryCode: replacement });
    const user = userEvent.setup();
    page();
    await user.click(screen.getByRole('button', { name: 'Сменить код восстановления' }));
    await user.type(screen.getByLabelText('Пароль', { exact: true }), password);
    await user.click(screen.getByRole('button', { name: 'Получить новый код' }));
    const dialog = await screen.findByRole('dialog', { name: 'Код восстановления' });
    expect(fake.api).toHaveBeenCalledExactlyOnceWith('/recovery-code', { password });
    expect(fake.announce).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Готово' }));
    expect(screen.queryByText(replacement)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'viewer' })).toBeVisible();
  });
});
