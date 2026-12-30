export interface JobContext {
  /** Aborts when the job must stop. */
  signal: AbortSignal;
  /** From 0 to 1, or null while it is not known. */
  onProgress(progress: number | null): void;
}

export type JobState =
  | { status: 'waiting' }
  | {
      status: 'running';
      /** From 0 to 1, or null while it is not known. */
      progress: number | null;
    };

interface Job {
  work(context: JobContext): Promise<void>;
  state: JobState;
  stop: AbortController;
  ended: Promise<void>;
}

/**
 * A queue of long work that goes on after the request that asked for it was
 * answered. One job runs at a time, in order of arrival. Only what is running
 * or waiting is known here, and only in memory: a job records its own result,
 * good or bad, in the Project it works for.
 */
export class Jobs {
  /** In order of arrival: the first one runs, the others wait. */
  readonly #jobs = new Map<string, Job>();

  /** Puts a job at the end of the queue, unless one with the same key is there already. */
  start(key: string, work: Job['work']): boolean {
    if (this.#jobs.has(key)) return false;
    this.#jobs.set(key, {
      work,
      state: { status: 'waiting' },
      stop: new AbortController(),
      ended: Promise.resolve(),
    });
    if (this.#jobs.size === 1) this.#runFirst();
    return true;
  }

  /** Where the job with this key stands, or undefined when it is not in the queue. */
  get(key: string): JobState | undefined {
    return this.#jobs.get(key)?.state;
  }

  /** Where every job of the queue stands now, by key. */
  states(): ReadonlyMap<string, JobState> {
    return new Map([...this.#jobs].map(([key, { state }]) => [key, state]));
  }

  /** Takes the job with this key out of the queue. If it is running, waits until it has ended. */
  async stop(key: string): Promise<void> {
    const job = this.#jobs.get(key);
    if (job?.state.status === 'waiting') {
      this.#jobs.delete(key);
      return;
    }
    job?.stop.abort();
    await job?.ended;
  }

  /** Stops the jobs whose key starts like this, or all of them, and waits until they have ended. */
  async stopAll(keyStart = ''): Promise<void> {
    const keys = [...this.#jobs.keys()].filter((key) => key.startsWith(keyStart));
    // All at once: none of them may start because another one has ended.
    await Promise.all(keys.map((key) => this.stop(key)));
  }

  #runFirst(): void {
    const [first] = this.#jobs;
    if (first === undefined) return;
    const [key, job] = first;
    const onProgress = (progress: number | null) =>
      void (job.state = { status: 'running', progress });
    onProgress(null);
    job.ended = job
      .work({ signal: job.stop.signal, onProgress })
      .catch((error: unknown) => console.error(`Job ${key} failed:`, error))
      .finally(() => {
        this.#jobs.delete(key);
        this.#runFirst();
      });
  }
}
