import type { Segment } from '../shared/segments.ts';
import { messageOf, saveSegments, ServerError } from './api.ts';

const RETRY_MS = 2000;

/**
 * Saves one Project's Segments in the background. Changes are sent one at a
 * time, always the latest, so an older one never ends up over a newer one. It
 * lives longer than the Project page: what is not saved yet survives going to
 * another page of the app and back.
 */
export class SegmentSaver {
  readonly #projectId: string;
  readonly #listeners = new Set<() => void>();
  #unsaved: readonly Segment[] | null = null;
  /** The ones on their way to the server. */
  #sending: readonly Segment[] | null = null;
  #run: Promise<void> | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #error: string | null = null;

  constructor(projectId: string) {
    this.#projectId = projectId;
  }

  /** The latest Segments, while the server does not have them. */
  get unsaved(): readonly Segment[] | null {
    return this.#unsaved;
  }

  /** Why the last save failed, or null. */
  get error(): string | null {
    return this.#error;
  }

  /** Calls back when `error` changes. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  save(segments: readonly Segment[]): void {
    this.#unsaved = segments;
    window.addEventListener('pagehide', this.#onPageHide);
    window.addEventListener('beforeunload', this.#onBeforeUnload);
    this.saveNow();
  }

  /** Tries again at once after a failure. */
  readonly saveNow = (): void => {
    clearTimeout(this.#retry);
    this.#run ??= this.#sendAll().finally(() => void (this.#run = null));
  };

  /** Resolves when nothing is on its way: all is saved, or the last save failed. */
  async settled(): Promise<void> {
    await this.#run;
  }

  async #sendAll(): Promise<void> {
    while (this.#unsaved !== null) {
      const segments = this.#unsaved;
      this.#sending = segments;
      try {
        await saveSegments(this.#projectId, segments);
        if (this.#unsaved === segments) this.#nothingLeft();
        this.#setError(null);
      } catch (reason) {
        // A newer change may do better.
        if (this.#unsaved !== segments) continue;
        // The Project was deleted: there is nowhere left to save to.
        if (reason instanceof ServerError && reason.statusCode === 404) this.#nothingLeft();
        this.#setError(messageOf(reason));
        // The server's own answer will not change; a lost connection may come back.
        if (!(reason instanceof ServerError)) this.#retry = setTimeout(this.saveNow, RETRY_MS);
        return;
      } finally {
        this.#sending = null;
      }
    }
  }

  #nothingLeft(): void {
    this.#unsaved = null;
    window.removeEventListener('pagehide', this.#onPageHide);
    window.removeEventListener('beforeunload', this.#onBeforeUnload);
  }

  /** The page is going away: what still waits for its turn must leave now. */
  readonly #onPageHide = () => {
    if (this.#unsaved === null || this.#unsaved === this.#sending) return;
    saveSegments(this.#projectId, this.#unsaved).catch(() => {});
  };

  /** Lets the browser ask before leaving, when leaving would lose changes. */
  readonly #onBeforeUnload = (event: Event) => {
    if (this.#error !== null) event.preventDefault();
  };

  #setError(error: string | null): void {
    this.#error = error;
    for (const listener of this.#listeners) listener();
  }
}

const savers = new Map<string, SegmentSaver>();

/** The one saver of a Project. */
export function segmentSaver(projectId: string): SegmentSaver {
  let saver = savers.get(projectId);
  if (saver === undefined) {
    saver = new SegmentSaver(projectId);
    savers.set(projectId, saver);
  }
  return saver;
}
