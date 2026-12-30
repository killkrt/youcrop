export interface JobContext {
  /** Aborts when the job must stop. */
  signal: AbortSignal;
  /** From 0 to 1, or null while it is not known. */
  onProgress(progress: number | null): void;
}

interface RunningJob {
  progress: number | null;
  stop: AbortController;
  ended: Promise<void>;
}

/**
 * Long work that goes on after the request that started it was answered.
 * Only what is running is known here, and only in memory: a job records its
 * own result, good or bad, in the Project it works for.
 */
export class Jobs {
  readonly #running = new Map<string, RunningJob>();

  /** Starts a job, unless one with the same key is running. */
  start(key: string, work: (context: JobContext) => Promise<void>): boolean {
    if (this.#running.has(key)) return false;
    const stop = new AbortController();
    const job: RunningJob = { progress: null, stop, ended: Promise.resolve() };
    this.#running.set(key, job);
    const onProgress = (progress: number | null) => void (job.progress = progress);
    job.ended = work({ signal: stop.signal, onProgress })
      .catch((error: unknown) => console.error(`Job ${key} failed:`, error))
      .finally(() => void this.#running.delete(key));
    return true;
  }

  /** The running job with this key, or undefined. */
  get(key: string): { progress: number | null } | undefined {
    return this.#running.get(key);
  }

  /** Stops the job with this key, if it is running, and waits until it has ended. */
  async stop(key: string): Promise<void> {
    const job = this.#running.get(key);
    job?.stop.abort();
    await job?.ended;
  }

  /** Stops every job and waits until they have ended. */
  async stopAll(): Promise<void> {
    await Promise.all([...this.#running.keys()].map((key) => this.stop(key)));
  }
}
