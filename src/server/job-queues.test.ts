import { access, cp, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import type { Export, ExportState } from '../shared/exports.ts';
import type { Project, SourceCopy } from '../shared/project.ts';
import { DownloadError } from './downloader.ts';
import { fakeDownloader, fakeProgram, tempDir, testApp } from './testing.ts';

const linkOf = (name: string) => `https://videos.example/watch/${name}`;

async function createProject(app: FastifyInstance, name: string): Promise<Project> {
  const payload = { link: linkOf(name), quality: 720 };
  const response = await app.inject({ method: 'POST', url: '/api/projects', payload });
  expect(response.statusCode).toBe(201);
  return response.json();
}

async function copyOf(app: FastifyInstance, id: string): Promise<SourceCopy> {
  return (await app.inject(`/api/projects/${id}`)).json<Project>().source.copy;
}

const copyBecomes = (app: FastifyInstance, id: string, copy: Partial<SourceCopy>) =>
  vi.waitFor(async () => expect(await copyOf(app, id)).toMatchObject(copy), { timeout: 4000 });

/** A downloader with a video for each name, whose downloads wait for the test. */
function heldDownloader() {
  const plain = fakeDownloader();
  /** The names of the videos, in the order in which their downloads started. */
  const started: string[] = [];
  const held = new Map<string, PromiseWithResolvers<void>>();
  const downloader = fakeDownloader({
    inspect: async (link) => ({
      link,
      title: link.split('/').at(-1)!,
      qualities: [720],
      defaultQuality: 720,
    }),
    download: async (request) => {
      const { link, signal, workDir } = request;
      const name = link.split('/').at(-1)!;
      signal.throwIfAborted();
      const hold = Promise.withResolvers<void>();
      signal.addEventListener('abort', () => hold.reject(signal.reason));
      hold.promise.catch(() => {});
      held.set(name, hold);
      await writeFile(join(workDir, 'video.mp4.part'), 'half');
      started.push(name);
      await hold.promise;
      return plain.download(request);
    },
  });
  return {
    downloader,
    started,
    finish: (name: string) => held.get(name)!.resolve(),
    fail: (name: string) => held.get(name)!.reject(new DownloadError('Video unavailable')),
  };
}

test('one download runs at a time, the others wait and run in order of arrival', async () => {
  const { downloader, started, finish } = heldDownloader();
  const app = await testApp({ downloader });

  const a = await createProject(app, 'a');
  const b = await createProject(app, 'b');
  const c = await createProject(app, 'c');

  expect(a.source.copy).toEqual({ status: 'downloading', progress: null });
  expect(b.source.copy).toEqual({ status: 'waiting' });
  expect(await copyOf(app, c.id)).toEqual({ status: 'waiting' });
  await vi.waitFor(() => expect(started).toEqual(['a']));

  finish('a');
  await copyBecomes(app, a.id, { status: 'ready' });
  await vi.waitFor(() => expect(started).toEqual(['a', 'b']));
  expect(await copyOf(app, b.id)).toMatchObject({ status: 'downloading' });
  expect(await copyOf(app, c.id)).toEqual({ status: 'waiting' });

  finish('b');
  await vi.waitFor(() => expect(started).toEqual(['a', 'b', 'c']));
  finish('c');
  await copyBecomes(app, c.id, { status: 'ready' });
});

async function readyProject(app: FastifyInstance, name = 'a'): Promise<string> {
  const { id } = await createProject(app, name);
  await copyBecomes(app, id, { status: 'ready' });
  return id;
}

/** Asks for an Export of the first frames of the Source. */
async function createExport(app: FastifyInstance, projectId: string, frames = 5): Promise<Export> {
  const url = `/api/projects/${projectId}/exports`;
  const payload = { type: 'video', segments: [{ start: 0, end: frames }] };
  const response = await app.inject({ method: 'POST', url, payload });
  expect(response.statusCode).toBe(201);
  return response.json();
}

/** The states of a Project's Exports, oldest first. */
async function exportStates(app: FastifyInstance, projectId: string): Promise<ExportState[]> {
  const list = (await app.inject(`/api/projects/${projectId}/exports`)).json<Export[]>();
  return list.map(({ state }) => state).reverse();
}

const exportsBecome = (app: FastifyInstance, projectId: string, ...statuses: string[]) =>
  vi.waitFor(
    async () => {
      const states = await exportStates(app, projectId);
      expect(states.map(({ status }) => status)).toEqual(statuses);
    },
    { timeout: 4000 },
  );

/** An ffmpeg that waits, in each Export, until the test lets that Export go on or fail. */
async function heldFfmpeg() {
  const dir = await tempDir();
  const ffmpegPath = await fakeProgram(`
    case "$*" in *pictures-*)
      n=$(($(ls '${dir}' | grep -c started) + 1))
      touch '${dir}/started-'$n
      while [ ! -f '${dir}/go-'$n ]; do
        [ -f '${dir}/fail-'$n ] && exit 1
        sleep 0.02
      done
    esac
    exec ffmpeg "$@"`);
  return {
    ffmpegPath,
    /** Resolves when the nth Export to run has started. */
    started: (n: number) =>
      vi.waitFor(() => access(join(dir, `started-${n}`)), { timeout: 4000 }),
    startedCount: async () => (await readdir(dir)).filter((name) => /started/.test(name)).length,
    finish: (n: number) => writeFile(join(dir, `go-${n}`), ''),
    fail: (n: number) => writeFile(join(dir, `fail-${n}`), ''),
  };
}

test('one Export runs at a time, also across Projects, the others wait in order of arrival', async () => {
  const { ffmpegPath, started, startedCount, finish } = await heldFfmpeg();
  const app = await testApp({ ffmpegPath });
  const one = await readyProject(app);
  const two = await readyProject(app);

  const first = await createExport(app, one);
  const second = await createExport(app, two);
  await createExport(app, one);

  expect(first.state).toEqual({ status: 'running', progress: null });
  expect(second.state).toEqual({ status: 'waiting' });
  await started(1);
  expect(await exportStates(app, one)).toMatchObject([{ status: 'running' }, { status: 'waiting' }]);
  expect(await startedCount()).toBe(1);

  await finish(1);
  await started(2);
  await exportsBecome(app, one, 'ready', 'waiting');
  await exportsBecome(app, two, 'running');

  await finish(2);
  await started(3);
  await exportsBecome(app, two, 'ready');
  await finish(3);
  await exportsBecome(app, one, 'ready', 'ready');
});

const post = (app: FastifyInstance, url: string) => app.inject({ method: 'POST', url });
const cancelDownload = (app: FastifyInstance, id: string) =>
  post(app, `/api/projects/${id}/download/cancel`);
const retryDownload = (app: FastifyInstance, id: string) =>
  post(app, `/api/projects/${id}/download`);

test('a running or waiting download can be cancelled, and the queue goes on', async () => {
  const dataDir = await tempDir();
  const { downloader, started, finish } = heldDownloader();
  const app = await testApp({ dataDir, downloader });
  const a = await createProject(app, 'a');
  const b = await createProject(app, 'b');
  const c = await createProject(app, 'c');
  await vi.waitFor(() => expect(started).toEqual(['a']));

  const waiting = await cancelDownload(app, b.id);

  expect(waiting.statusCode).toBe(200);
  expect(waiting.json()).toEqual({ ...b, source: { ...b.source, copy: { status: 'cancelled' } } });
  expect(await copyOf(app, a.id)).toMatchObject({ status: 'downloading' });

  const running = await cancelDownload(app, a.id);

  expect(running.json<Project>().source.copy).toEqual({ status: 'cancelled' });
  expect(await copyOf(app, a.id)).toEqual({ status: 'cancelled' });
  expect(await readdir(join(dataDir, 'projects', a.id))).toEqual(['project.json']);
  await vi.waitFor(() => expect(started).toEqual(['a', 'c']));
  // Only the one of the download that runs now.
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toHaveLength(1);
  finish('c');
  await copyBecomes(app, c.id, { status: 'ready' });
});

test('a cancelled download that is retried goes to the end of the queue', async () => {
  const { downloader, started, finish } = heldDownloader();
  const app = await testApp({ downloader });
  await createProject(app, 'a');
  const b = await createProject(app, 'b');
  await createProject(app, 'c');
  await vi.waitFor(() => expect(started).toEqual(['a']));
  await cancelDownload(app, b.id);

  const retried = await retryDownload(app, b.id);

  expect(retried.statusCode).toBe(202);
  expect(retried.json<Project>().source.copy).toEqual({ status: 'waiting' });
  // Asked twice, it is not queued twice, and stays in the queue.
  expect((await retryDownload(app, b.id)).statusCode).toBe(409);
  expect(await copyOf(app, b.id)).toEqual({ status: 'waiting' });
  finish('a');
  await vi.waitFor(() => expect(started).toEqual(['a', 'c']));
  finish('c');
  await vi.waitFor(() => expect(started).toEqual(['a', 'c', 'b']));
  finish('b');
  await copyBecomes(app, b.id, { status: 'ready' });
});

test('a failed download does not block the ones that wait', async () => {
  const { downloader, started, fail } = heldDownloader();
  const app = await testApp({ downloader });
  const a = await createProject(app, 'a');
  await createProject(app, 'b');
  await vi.waitFor(() => expect(started).toEqual(['a']));

  fail('a');

  await vi.waitFor(() => expect(started).toEqual(['a', 'b']));
  expect(await copyOf(app, a.id)).toEqual({ status: 'failed', message: 'Video unavailable' });
});

test('cancelling a download that has already ended changes nothing', async () => {
  const { downloader, started, finish, fail } = heldDownloader();
  const app = await testApp({ downloader });
  const a = await createProject(app, 'a');
  const b = await createProject(app, 'b');
  await vi.waitFor(() => expect(started).toEqual(['a']));
  finish('a');
  await vi.waitFor(() => expect(started).toEqual(['a', 'b']));
  fail('b');
  await copyBecomes(app, b.id, { status: 'failed' });

  const ready = await cancelDownload(app, a.id);
  const failed = await cancelDownload(app, b.id);

  expect(ready.statusCode).toBe(200);
  expect(ready.json<Project>().source.copy).toMatchObject({ status: 'ready' });
  expect(failed.json<Project>().source.copy).toMatchObject({ message: 'Video unavailable' });
  const nobody = '00000000-0000-4000-8000-000000000000';
  expect((await cancelDownload(app, nobody)).statusCode).toBe(404);
});

test('looking up a link does not wait for the downloads', async () => {
  const { downloader } = heldDownloader();
  const app = await testApp({ downloader });
  await createProject(app, 'a');
  await createProject(app, 'b');

  const payload = { link: linkOf('c') };
  const answer = await app.inject({ method: 'POST', url: '/api/links', payload });

  expect(answer.json()).toMatchObject({ title: 'c', qualities: [720] });
});

const cancelExport = (app: FastifyInstance, projectId: string, { id }: Export) =>
  post(app, `/api/projects/${projectId}/exports/${id}/cancel`);
const retryExport = (app: FastifyInstance, projectId: string, { id }: Export) =>
  post(app, `/api/projects/${projectId}/exports/${id}/retry`);

test('a running or waiting Export can be cancelled, and retried at the end of the queue', async () => {
  const dataDir = await tempDir();
  const { ffmpegPath, started, finish } = await heldFfmpeg();
  const app = await testApp({ dataDir, ffmpegPath });
  const id = await readyProject(app);
  const first = await createExport(app, id, 5);
  const second = await createExport(app, id, 10);
  await createExport(app, id, 15);
  await started(1);

  const waiting = await cancelExport(app, id, second);
  expect(waiting.statusCode).toBe(200);
  expect(waiting.json()).toEqual({ ...second, state: { status: 'cancelled' } });
  await exportsBecome(app, id, 'running', 'cancelled', 'waiting');

  const running = await cancelExport(app, id, first);
  expect(running.json()).toEqual({ ...first, state: { status: 'cancelled' } });
  await started(2);
  await exportsBecome(app, id, 'cancelled', 'cancelled', 'running');
  expect(await readdir(join(dataDir, 'projects', id))).not.toContain('exports');
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toHaveLength(1);

  const retried = await retryExport(app, id, second);
  expect(retried.statusCode).toBe(202);
  expect(retried.json()).toEqual({ ...second, state: { status: 'waiting' } });
  expect((await retryExport(app, id, second)).statusCode).toBe(409);
  await finish(2);
  await started(3);
  await finish(3);
  await exportsBecome(app, id, 'cancelled', 'ready', 'ready');
  // Each has the Segments it was asked with.
  expect(await exportStates(app, id)).toMatchObject([{}, { duration: 0.4 }, { duration: 0.6 }]);

  const late = await cancelExport(app, id, second);
  expect(late.json<Export>().state).toMatchObject({ status: 'ready' });
});

test('a download and an Export run together', async () => {
  const { downloader, started: downloads, finish: finishDownload } = heldDownloader();
  const { ffmpegPath, started } = await heldFfmpeg();
  const app = await testApp({ downloader, ffmpegPath });
  const a = await createProject(app, 'a');
  await vi.waitFor(() => expect(downloads).toEqual(['a']));
  finishDownload('a');
  await copyBecomes(app, a.id, { status: 'ready' });

  const b = await createProject(app, 'b');
  const running = await createExport(app, a.id);

  expect(b.source.copy).toMatchObject({ status: 'downloading' });
  expect(running.state).toMatchObject({ status: 'running' });
  await started(1);
  await vi.waitFor(() => expect(downloads).toEqual(['a', 'b']));
});

test.each([
  ['stopped', async (app: FastifyInstance, dataDir: string) => {
    await app.close();
    return dataDir;
  }],
  // What a killed server leaves is its data folder as it was at that moment.
  ['killed', async (_app: FastifyInstance, dataDir: string) => {
    const copy = join(await tempDir(), 'data');
    await cp(dataDir, copy, { recursive: true });
    return copy;
  }],
])('after a server is %s, its running and waiting jobs are failed and can be retried', async (_case, end) => {
  const dataDir = await tempDir();
  const { downloader, started: downloads, finish } = heldDownloader();
  const { ffmpegPath, started } = await heldFfmpeg();
  const before = await testApp({ dataDir, downloader, ffmpegPath });
  const { id: ready } = await createProject(before, 'a');
  await vi.waitFor(() => expect(downloads).toEqual(['a']));
  finish('a');
  await copyBecomes(before, ready, { status: 'ready' });
  const runningDownload = await createProject(before, 'b');
  const waitingDownload = await createProject(before, 'c');
  const cancelledDownload = await createProject(before, 'd');
  await cancelDownload(before, cancelledDownload.id);
  const runningExport = await createExport(before, ready, 5);
  const waitingExport = await createExport(before, ready, 10);
  const cancelledExport = await createExport(before, ready, 15);
  await cancelExport(before, ready, cancelledExport);
  await started(1);
  await vi.waitFor(() => expect(downloads).toEqual(['a', 'b']));

  const leftDir = await end(before, dataDir);
  const after = await testApp({ dataDir: leftDir });

  const cutDownload = { status: 'failed', message: 'The download was interrupted' };
  expect(await copyOf(after, runningDownload.id)).toEqual(cutDownload);
  expect(await copyOf(after, waitingDownload.id)).toEqual(cutDownload);
  expect(await copyOf(after, cancelledDownload.id)).toEqual({ status: 'cancelled' });
  const cutExport = { status: 'failed', message: 'The Export was interrupted' };
  expect(await exportStates(after, ready)).toEqual([cutExport, cutExport, { status: 'cancelled' }]);
  expect(await readdir(join(leftDir, '.youcrop-tmp')).catch(() => [])).toEqual([]);
  expect(await readdir(join(leftDir, 'projects', runningDownload.id))).toEqual(['project.json']);
  // Nothing started on its own when the server stopped.
  expect(downloads).toEqual(['a', 'b']);
  // Cancelling what no longer runs does not hide that it was interrupted.
  await cancelDownload(after, runningDownload.id);
  expect(await copyOf(after, runningDownload.id)).toEqual(cutDownload);

  await retryDownload(after, runningDownload.id);
  await retryDownload(after, waitingDownload.id);
  await retryExport(after, ready, runningExport);
  await retryExport(after, ready, waitingExport);
  await copyBecomes(after, runningDownload.id, { status: 'ready' });
  await copyBecomes(after, waitingDownload.id, { status: 'ready' });
  await exportsBecome(after, ready, 'ready', 'ready', 'cancelled');
});

test('deleting an Export or a Project takes its waiting Exports out of the queue', async () => {
  const { ffmpegPath, started, startedCount, finish } = await heldFfmpeg();
  const app = await testApp({ ffmpegPath });
  const kept = await readyProject(app);
  const deleted = await readyProject(app);
  await createExport(app, kept);
  await createExport(app, deleted);
  const export_ = await createExport(app, kept);
  await createExport(app, deleted);
  await createExport(app, kept);
  await started(1);

  const urls = [`/api/projects/${kept}/exports/${export_.id}`, `/api/projects/${deleted}`];
  for (const url of urls) {
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
  }

  await exportsBecome(app, kept, 'running', 'waiting');
  await finish(1);
  await started(2);
  await finish(2);
  await exportsBecome(app, kept, 'ready', 'ready');
  expect(await startedCount()).toBe(2);
});

test('a failed Export does not block the ones that wait', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { ffmpegPath, started, finish, fail } = await heldFfmpeg();
  const app = await testApp({ ffmpegPath });
  const id = await readyProject(app);
  await createExport(app, id);
  await createExport(app, id);
  await started(1);

  await fail(1);
  await started(2);
  await finish(2);

  await exportsBecome(app, id, 'failed', 'ready');
});

test('an Export cancelled at any moment ends whole or not at all', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await readyProject(app);

  // From just started to already done: an Export this short takes about 200 ms.
  for (let delay = 0; delay <= 400; delay += 50) {
    const made = await createExport(app, id);
    await new Promise((resolve) => setTimeout(resolve, delay));
    const { state } = (await cancelExport(app, id, made)).json<Export>();
    expect(['cancelled', 'ready']).toContain(state.status);
    const file = await app.inject(`/api/projects/${id}/exports/${made.id}/file`);
    expect(file.statusCode).toBe(state.status === 'ready' ? 200 : 404);
  }

  const ready = (await exportStates(app, id)).filter(({ status }) => status === 'ready');
  const files = await readdir(join(dataDir, 'projects', id, 'exports')).catch(() => []);
  expect(files).toHaveLength(ready.length);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);
}, 20_000);
