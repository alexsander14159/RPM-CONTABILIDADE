import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api';

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/**
 * Carrega um recurso da API mantendo loading/erro/reload.
 * O loader é mantido em ref para não reiniciar a cada render.
 */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[], enabled = true): AsyncState<T> {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>({
    data: null,
    loading: enabled,
    error: null,
  });

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, loading: false, error: null });
      return;
    }

    let cancelled = false;
    setState((current) => ({ data: current.data, loading: true, error: null }));

    loaderRef
      .current()
      .then((data) => {
        if (!cancelled) setState({ data, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ data: null, loading: false, error: errorMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, tick, ...deps]);

  return {
    ...state,
    reload: () => setTick((value) => value + 1),
  };
}
