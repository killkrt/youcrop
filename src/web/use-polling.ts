import { useEffect, useState } from 'react';
import { messageOf, ServerError } from './api.ts';

/** Something of the server that the page follows. Keep it outside of components: a new one starts over. */
export interface Followed<T> {
  /** Asks the server. The id is the one given to `usePolling`. */
  read(id: string): Promise<T>;
  /** Whether it will change by itself, so that it must be read again. */
  isMoving(value: T): boolean;
  refreshMs: number;
}

export interface Polling<T> {
  /** The latest answer, or null before the first one. */
  value: T | null;
  /** Why the last reading failed, or null. */
  error: string | null;
  /** Reads again at once, after a change. `known` is what to show in the meantime. */
  reload(known?: T): void;
}

/** What the server has, read again and again while it moves or the server is away. */
export function usePolling<T>(followed: Followed<T>, id = ''): Polling<T> {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An answer asked before a change must not undo it on the page.
    let current = true;
    const read = async () => {
      let again: boolean;
      try {
        const value = await followed.read(id);
        if (!current) return;
        setValue(value);
        setError(null);
        again = followed.isMoving(value);
      } catch (reason) {
        if (!current) return;
        setError(messageOf(reason));
        // The server's own answer will not change; a lost connection may come back.
        again = !(reason instanceof ServerError);
      }
      if (again) timer = setTimeout(read, followed.refreshMs);
    };
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [followed, id, version]);

  const reload = (known?: T) => {
    if (known !== undefined) setValue(known);
    setVersion((version) => version + 1);
  };
  return { value, error, reload };
}
