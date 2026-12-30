import { useEffect, useState } from 'react';
import type { Export } from '../shared/exports.ts';
import { fetchExports, messageOf, ServerError } from './api.ts';

const REFRESH_MS = 1000;

/** The Project's Exports as the server has them, read again while one runs or waits, or the server is away. */
export function useExports(projectId: string) {
  const [exports, setExports] = useState<Export[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An answer asked before a change must not undo it on the page.
    let current = true;
    const read = async () => {
      let again: boolean;
      try {
        const exports = await fetchExports(projectId);
        if (!current) return;
        setExports(exports);
        setError(null);
        again = exports.some(({ state }) => ['waiting', 'running'].includes(state.status));
      } catch (reason) {
        if (!current) return;
        setError(messageOf(reason));
        again = !(reason instanceof ServerError);
      }
      if (again) timer = setTimeout(read, REFRESH_MS);
    };
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [projectId, version]);

  return { exports, error, reload: () => setVersion((version) => version + 1) };
}
