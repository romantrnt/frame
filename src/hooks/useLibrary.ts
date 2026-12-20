import { useCallback, useEffect, useState } from 'react';
import { getLibrary, toggleLibrary as toggleSaved } from '../stores/library';

export const loadLibrary = getLibrary;
export function useLibrary(onError?: (message: string) => void) {
  const [library, setLibrary] = useState(getLibrary);
  useEffect(() => {
    const sync = () => setLibrary(getLibrary());
    window.addEventListener('storage', sync);
    window.addEventListener('frame:library-updated', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('frame:library-updated', sync);
    };
  }, []);
  const toggleLibrary = useCallback(
    (id: string) => {
      try {
        setLibrary(toggleSaved(id));
      } catch {
        onError?.('Не удалось сохранить коллекцию. Проверь доступ к хранилищу браузера.');
      }
    },
    [onError],
  );
  return { library, toggleLibrary };
}
