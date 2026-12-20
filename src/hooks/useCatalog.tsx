import { demoMode } from '../services/session';
import { catalogIndex } from '../i18n/search';
import { useLanguage } from '../i18n';
import { localizeShow } from '../i18n/catalog';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiMode,
  listCatalog,
  getTitle,
  getAdminCatalog,
  ApiError,
  type Show,
} from '../services/api';
const Context = createContext<{
  catalog: Show[];
  allCatalog: Show[];
  index: ReturnType<typeof catalogIndex>;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
} | null>(null);
const catalogKey = ['frame', 'catalog', apiMode()] as const;
function CatalogData({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const lang = useLanguage();
  const query = useQuery({
    queryKey: catalogKey,
    queryFn: async ({ signal }) => {
      const catalog = await listCatalog(signal);
      const allCatalog =
        apiMode() === 'local' && !demoMode ? await getAdminCatalog(signal) : catalog;
      return { catalog, allCatalog };
    },
  });
  useEffect(() => {
    const invalidate = () => {
      void client.invalidateQueries({ queryKey: ['frame'] });
    };
    const storage = (event: StorageEvent) => {
      if (event.key === 'frame:admin:catalog' || event.key === null) invalidate();
    };
    window.addEventListener('frame:catalog-updated', invalidate);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('frame:catalog-updated', invalidate);
      window.removeEventListener('storage', storage);
    };
  }, [client]);
  const index = useMemo(() => catalogIndex(query.data?.catalog ?? []), [query.data?.catalog]);
  const value = useMemo(
    () => ({
      catalog: query.data?.catalog.map((show) => localizeShow(show, lang)) ?? [],
      index,
      allCatalog: query.data?.allCatalog ?? [],
      loading: query.isPending,
      error: query.error,
      refresh: async () => {
        await client.invalidateQueries({ queryKey: ['frame'] });
      },
    }),
    [query.data, query.isPending, query.error, client, lang, index],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function CatalogProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60000,
            gcTime: 300000,
            refetchOnWindowFocus: false,
            retry: (count, error) =>
              count < 1 &&
              !(
                error instanceof ApiError &&
                [
                  'AUTH_REQUIRED',
                  'FORBIDDEN',
                  'NOT_FOUND',
                  'INVALID_REQUEST',
                  'INVALID_RESPONSE',
                ].includes(error.code)
              ),
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <CatalogData>{children}</CatalogData>
    </QueryClientProvider>
  );
}
export function useCatalog() {
  const value = useContext(Context);
  if (!value) throw new Error('useCatalog must be used inside CatalogProvider');
  return value;
}
export function useTitle(id: string | undefined): {
  show: Show | undefined;
  loading: boolean;
  error: Error | null;
} {
  const lang = useLanguage();
  const query = useQuery({
    queryKey: ['frame', 'title', apiMode(), id],
    queryFn: ({ signal }) => getTitle(id!, signal),
    enabled: Boolean(id),
  });
  const show = useMemo(() => query.data && localizeShow(query.data, lang), [query.data, lang]);
  return { show, loading: Boolean(id) && query.isPending, error: query.error };
}
