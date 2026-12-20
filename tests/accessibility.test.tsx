import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axe from 'axe-core';
import App from '../src/App';
import { CatalogProvider } from '../src/hooks/useCatalog';

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CatalogProvider>
        <App />
      </CatalogProvider>
    </MemoryRouter>,
  );
}

async function audit() {
  const result = await axe.run(document, {
    // jsdom has no layout/color rendering. Keep all semantic and ARIA rules enabled.
    rules: { 'color-contrast': { enabled: false } },
  });
  const violations = result.violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    description: violation.help,
    nodes: violation.nodes.map((node) => ({
      selector: node.target,
      reason: node.failureSummary,
    })),
  }));
  expect.soft(violations).toEqual([]);
}

beforeEach(() => {
  // Match the actual HTML shell; React does not render <html> in these tests.
  document.documentElement.lang = 'ru';
  document.title = 'FRAME';
  sessionStorage.setItem('frame:intro-seen:v2', '1');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  // axe may probe canvas while detecting text; jsdom does not provide a renderer.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  sessionStorage.removeItem('frame:intro-seen:v2');
});

describe('rendered application accessibility', () => {
  it('restores focus to the trigger when escaping from a navigation menu', async () => {
    const user = userEvent.setup();
    renderApp('/');
    await screen.findByRole('heading', { level: 1 });
    for (const name of ['Меню профиля', 'Открыть навигацию']) {
      const trigger = screen.getByRole('button', { name });
      await user.click(trigger);
      await user.tab();
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(trigger).not.toHaveFocus();
      await user.keyboard('{Escape}');
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(trigger).toHaveFocus();
    }
  });

  it('labels catalog controls and expanded filters without ARIA violations', async () => {
    const user = userEvent.setup();
    renderApp('/catalog');
    await screen.findByRole('link', { name: 'Открыть Рик и Морти' });
    await user.click(screen.getByRole('button', { name: 'Фильтры', exact: true }));
    await audit();
  });

  it('keeps search results and the empty-result state accessible', async () => {
    const user = userEvent.setup();
    renderApp('/');
    await screen.findByRole('heading', { level: 1 });
    await user.click(screen.getByRole('button', { name: 'Поиск', exact: true }));
    const dialog = screen.getByRole('dialog', { name: 'Поиск по каталогу' });
    const search = within(dialog).getByRole('combobox', { name: 'Название, жанр или актёр' });
    expect(search).toHaveFocus();
    await user.type(search, 'Крэнстон');
    await waitFor(() => expect(within(dialog).getAllByRole('option')).toHaveLength(1));
    await audit();
    await user.clear(search);
    await user.type(search, 'Ненайденный тайтл 987654');
    await within(dialog).findByRole('heading', { name: 'Ничего не найдено' });
    await audit();
  });

  it('labels playback and interface preferences', async () => {
    const user = userEvent.setup();
    renderApp('/settings');
    await screen.findByRole('heading', { level: 1, name: 'Настройки' });
    await audit();
    await user.click(screen.getByRole('button', { name: 'Интерфейс', exact: true }));
    await audit();
  });

  it('gives the admin table and its editing dialog valid names and relationships', async () => {
    const user = userEvent.setup();
    renderApp('/admin');
    const edit = await screen.findByRole('button', { name: 'Изменить «Рик и Морти»' });
    await audit();
    await user.click(edit);
    await screen.findByRole('dialog');
    await audit();
  });

  it('exposes the title page and each content panel with valid tab semantics', async () => {
    const user = userEvent.setup();
    renderApp('/title/rick');
    await screen.findByRole('heading', { level: 1, name: 'Рик и Морти' });
    await audit();
    await user.click(screen.getByRole('tab', { name: 'О сериале' }));
    await audit();
    await user.click(screen.getByRole('tab', { name: 'Похожие' }));
    await audit();
  });
});
