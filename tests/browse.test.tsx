import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { CatalogProvider } from '../src/hooks/useCatalog';
import * as api from '../src/services/api';
import { shows } from '../src/data';
import { getLibrary } from '../src/stores/library';

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CatalogProvider>
        <App />
        <LocationProbe />
      </CatalogProvider>
    </MemoryRouter>,
  );
}

function locationParams() {
  return new URL(screen.getByTestId('location').textContent!, 'https://frame.test').searchParams;
}

function visibleTitles() {
  return within(screen.getByRole('main'))
    .queryAllByRole('link', { name: /^Открыть / })
    .map((link) => link.getAttribute('aria-label')?.replace(/^Открыть /, ''));
}

beforeEach(() => {
  // The WebGL intro has its own lifecycle; these tests exercise normal browsing.
  sessionStorage.setItem('frame:intro-seen:v2', '1');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  sessionStorage.removeItem('frame:intro-seen:v2');
});

describe('catalog URL state', () => {
  it('restores combined URL filters, keeps them when changing one, and resets empty results', async () => {
    const user = userEvent.setup();
    renderApp('/catalog?type=movie&genre=Фантастика&rating=8.5&year=2010&sort=new&page=3');
    await screen.findByRole('link', { name: 'Открыть Интерстеллар' });
    expect(visibleTitles()).toEqual(['Человек-паук: Паутина вселенных', 'Интерстеллар']);
    expect(screen.getByRole('button', { name: 'Фильмы', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Фантастика', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('combobox', { name: 'Сортировка' })).toHaveValue('new');

    await user.click(screen.getByRole('button', { name: /Фильтры/ }));
    expect(screen.getByRole('combobox', { name: 'Рейтинг' })).toHaveValue('8.5');
    expect(screen.getByRole('combobox', { name: 'Год выхода' })).toHaveValue('2010');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Рейтинг' }), '8');
    expect(visibleTitles()).toEqual(['Человек-паук: Паутина вселенных', 'Дюна', 'Интерстеллар']);
    expect(Object.fromEntries(locationParams())).toEqual({
      type: 'movie',
      genre: 'Фантастика',
      rating: '8',
      year: '2010',
      sort: 'new',
    });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Год выхода' }), '2020');
    expect(visibleTitles()).toEqual(['Человек-паук: Паутина вселенных', 'Дюна']);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Рейтинг' }), '9');
    expect(screen.getByRole('heading', { name: 'Ничего не найдено' })).toBeVisible();
    expect(visibleTitles()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры', exact: true }));
    expect(visibleTitles()).toHaveLength(10);
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/catalog$/);
  });

  it('searches actors and original titles without losing the content type or sort', async () => {
    const user = userEvent.setup();
    renderApp('/catalog?type=series&sort=name&page=2');
    await screen.findByRole('link', { name: 'Открыть Рик и Морти' });
    const search = screen.getByRole('searchbox', { name: 'Поиск в каталоге' });
    await user.type(search, 'брАйАн крЭнСтОн');
    await waitFor(() => expect(visibleTitles()).toEqual(['Во все тяжкие']));
    expect(Object.fromEntries(locationParams())).toEqual({
      type: 'series',
      sort: 'name',
      q: 'брАйАн крЭнСтОн',
    });
    await user.clear(search);
    await user.type(search, 'rIcK AnD mOrTy');
    await waitFor(() => expect(visibleTitles()).toEqual(['Рик и Морти']));
    await user.click(screen.getByRole('button', { name: 'Очистить поиск в каталоге' }));
    await waitFor(() => expect(visibleTitles()).toHaveLength(7));
    expect(Object.fromEntries(locationParams())).toEqual({ type: 'series', sort: 'name' });
  });

  it('sorts the actual cards and records the selected order in the URL', async () => {
    const user = userEvent.setup();
    renderApp('/catalog?type=movie');
    await screen.findByRole('link', { name: 'Открыть Дюна' });
    expect(visibleTitles()).toEqual(['Интерстеллар', 'Человек-паук: Паутина вселенных', 'Дюна']);
    const sort = screen.getByRole('combobox', { name: 'Сортировка' });
    await user.selectOptions(sort, 'new');
    expect(visibleTitles()).toEqual(['Человек-паук: Паутина вселенных', 'Дюна', 'Интерстеллар']);
    expect(locationParams().get('sort')).toBe('new');
    await user.selectOptions(sort, 'name');
    expect(visibleTitles()).toEqual(['Дюна', 'Интерстеллар', 'Человек-паук: Паутина вселенных']);
    expect(locationParams().get('sort')).toBe('name');
    expect(locationParams().get('type')).toBe('movie');
  });
});

describe('catalog failure and empty states', () => {
  it('shows a retryable failure instead of claiming the catalog is empty', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'listCatalog').mockRejectedValueOnce(
      new api.ApiError('FORBIDDEN', 'Forbidden', 403),
    );
    renderApp('/catalog');
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить каталог');
    expect(screen.queryByRole('heading', { name: 'Ничего не найдено' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByRole('link', { name: 'Открыть Рик и Морти' });
    expect(visibleTitles()).toHaveLength(10);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('survives removing every visible title and restores a valid movie hero after an admin update', async () => {
    renderApp('/');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Рик и Морти' }),
    ).toBeInTheDocument();
    await act(async () => {
      for (const show of shows) await api.updateCatalogEntry(show.id, { visible: false });
    });
    expect(await screen.findByRole('heading', { name: 'В каталоге пока пусто' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Смотреть', exact: true })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Не удалось открыть страницу' }),
    ).not.toBeInTheDocument();
    await act(async () => {
      await api.updateCatalogEntry('dune', { visible: true });
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Дюна' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Смотреть', exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'О фильме' })).toHaveAttribute('href', '/title/dune');
    expect(
      screen.queryByRole('heading', { name: 'В каталоге пока пусто' }),
    ).not.toBeInTheDocument();
  });
});

describe('library through the app', () => {
  it('persists a card action across navigation and remount, then removes the saved title', async () => {
    const user = userEvent.setup();
    const app = renderApp('/catalog?q=Рик');
    const add = await screen.findByRole('button', { name: 'Добавить Рик и Морти в коллекцию' });
    expect(document.documentElement).toHaveClass('spoiler-safe');
    await user.click(add);
    expect(getLibrary()).toEqual(['rick']);
    expect(screen.getByRole('button', { name: 'Убрать Рик и Морти из коллекции' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(
      within(screen.getByRole('banner')).getByRole('link', { name: 'Моя коллекция' }),
    );
    expect(await screen.findByRole('heading', { name: 'Моя коллекция' })).toBeVisible();
    expect(visibleTitles()).toEqual(['Рик и Морти']);
    app.unmount();

    renderApp('/library');
    await screen.findByRole('button', { name: 'Убрать Рик и Морти из коллекции' });
    expect(visibleTitles()).toEqual(['Рик и Морти']);
    await user.click(screen.getByRole('button', { name: 'Убрать Рик и Морти из коллекции' }));
    expect(getLibrary()).toEqual([]);
    expect(screen.getByRole('heading', { name: 'Собери свою коллекцию' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Открыть Рик и Морти' })).not.toBeInTheDocument();
  });

  it('reports a rejected storage write without falsely selecting the card and allows a retry', async () => {
    const user = userEvent.setup();
    renderApp('/catalog?q=Рик');
    const add = await screen.findByRole('button', { name: 'Добавить Рик и Морти в коллекцию' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    await user.click(add);
    expect(
      await screen.findByText(
        'Не удалось сохранить коллекцию. Проверь доступ к хранилищу браузера.',
      ),
    ).toBeVisible();
    expect(getLibrary()).toEqual([]);
    expect(add).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.queryByRole('button', { name: 'Убрать Рик и Морти из коллекции' }),
    ).not.toBeInTheDocument();
    await user.click(add);
    expect(getLibrary()).toEqual(['rick']);
    expect(screen.getByRole('button', { name: 'Убрать Рик и Морти из коллекции' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
