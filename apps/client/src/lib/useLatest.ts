import { useCallback, useRef } from 'react';

/**
 * Schützt vor veralteten Antworten: Wird eine neue Anfrage gestartet, bevor die
 * alte fertig ist (z. B. schneller Filterwechsel), wird die alte Antwort verworfen.
 */
export function useLatestRequest() {
  const counter = useRef(0);
  return useCallback(<T,>(promise: Promise<T>, onResult: (value: T) => void, onError?: (e: Error) => void) => {
    const id = ++counter.current;
    promise
      .then((v) => {
        if (id === counter.current) onResult(v);
      })
      .catch((e: Error) => {
        if (id === counter.current) onError?.(e);
      });
  }, []);
}
