import { render, screen, waitFor, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { CatalogProvider, useCatalog, useTitle } from '../src/hooks/useCatalog';
import { updateCatalogEntry } from '../src/services/api';
function Consumer() {
  const { catalog, allCatalog, loading, error } = useCatalog();
  const title = useTitle('rick');
  return (
    <div>
      <span data-testid="state">{loading ? 'loading' : error ? 'error' : 'ready'}</span>
      <span data-testid="count">
        {catalog.length}/{allCatalog.length}
      </span>
      <span data-testid="title">{title.show?.title ?? 'loading'}</span>
    </div>
  );
}
describe('catalog query integration', () => {
  it('loads asynchronous data and invalidates both catalog and title after a local mutation', async () => {
    render(
      <CatalogProvider>
        <Consumer />
      </CatalogProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    expect(screen.getByTestId('count')).toHaveTextContent('10/10');
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent('Рик и Морти'));
    await act(async () => {
      await updateCatalogEntry('rick', { title: 'Обновлённый тайтл', visible: false });
    });
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('9/10'));
    await waitFor(() => expect(screen.getByTestId('title')).toHaveTextContent('Обновлённый тайтл'));
  });
});
