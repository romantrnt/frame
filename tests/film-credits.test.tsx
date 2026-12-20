import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { FilmCredits, FilmCreditLink } from '../src/pages/FilmCredits';
import { setLanguage } from '../src/i18n';
import { films } from '../src/films';

afterEach(() => setLanguage('ru'));

describe('open film credits', () => {
  it('provides each starter film with attribution, its license and original sources', () => {
    render(
      <MemoryRouter>
        <FilmCredits />
      </MemoryRouter>,
    );
    for (const film of films) {
      const block = document.getElementById(`film-credit-${film.id}`)!;
      expect(block, film.id).not.toBeNull();
      expect(block.textContent).toContain('© Blender Foundation');
      expect(within(block).getByRole('link', { name: /^CC BY/ })).toHaveAttribute(
        'href',
        expect.stringMatching(/^https:\/\//),
      );
      expect(within(block).getByRole('link', { name: 'Авторы и проект' })).toHaveAttribute(
        'href',
        expect.stringMatching(/^https:\/\//),
      );
    }
    const caminandes = document.getElementById('film-credit-caminandes')!;
    for (const episode of ['Llama Drama', 'Gran Dillama', 'Llamigos']) {
      expect(
        within(caminandes).getByRole('link', { name: `${episode} · источник` }),
      ).toHaveAttribute('href', expect.stringContaining('/projects/api/assets/'));
    }
    const elephants = document.getElementById('film-credit-elephants-dream')!;
    expect(elephants.textContent).toContain('Netherlands Media Art Institute');
    expect(within(elephants).getByRole('link', { name: 'CC BY 2.5' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/2.5/',
    );
  });

  it('selects and focuses the requested film without a second hash fragment', async () => {
    render(
      <MemoryRouter initialEntries={['/credits?film=sintel']}>
        <FilmCredits />
      </MemoryRouter>,
    );
    const selected = document.getElementById('film-credit-sintel')!;
    expect(selected).toHaveAttribute('data-selected', 'true');
    expect(document.querySelectorAll('.film-credit[data-selected="true"]')).toHaveLength(1);
    await waitFor(() => expect(selected).toHaveFocus());
    expect(screen.getByRole('link', { name: 'Синтел', exact: true })).toHaveAttribute(
      'href',
      '/credits?film=sintel',
    );
  });

  it('ignores unknown selectors and translates the complete page in place', () => {
    const view = render(
      <MemoryRouter initialEntries={['/credits?film=unknown']}>
        <FilmCredits />
      </MemoryRouter>,
    );
    expect(document.querySelectorAll('.film-credit[data-selected="true"]')).toHaveLength(0);
    for (const [language, heading] of [
      ['en', 'Creators and licenses'],
      ['zh', '创作者与许可'],
    ] as const) {
      act(() => setLanguage(language));
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(heading);
      expect(view.container.textContent).not.toMatch(/[А-Яа-яЁё]/);
      expect(view.container.textContent).toContain('192');
      expect(view.container.textContent).toContain('WebP');
    }
  });

  it('only adds credit links for the covered films and preserves an edited display title', () => {
    const show = { ...films[0], title: 'Моё название' };
    const view = render(
      <MemoryRouter>
        <FilmCreditLink show={show} />
        <FilmCreditLink show={{ ...show, id: 'custom-film' }} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/credits?film=spring');
    act(() => setLanguage('en'));
    expect(screen.getByRole('link')).toHaveAccessibleName(
      'Credits, sources and license: Моё название',
    );
    expect(view.container.textContent).toContain('Credits, sources and license');
    expect(show.title).toBe('Моё название');
  });
});
