import { access, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import type { Project } from '../shared/project.ts';
import { fakeDownloader, tempDir, testApp } from './testing.ts';

const newProject = { link: 'https://videos.example/watch/1', quality: 720 };

async function createProject(app: FastifyInstance): Promise<string> {
  const response = await app.inject({ method: 'POST', url: '/api/projects', payload: newProject });
  expect(response.statusCode).toBe(201);
  return response.json<Project>().id;
}

async function createReadyProject(app: FastifyInstance): Promise<string> {
  const id = await createProject(app);
  await vi.waitFor(
    async () => {
      const { source } = (await app.inject(`/api/projects/${id}`)).json<Project>();
      expect(source.copy.status).toBe('ready');
    },
    { timeout: 4000 },
  );
  return id;
}

const deleteProject = (app: FastifyInstance, id: string) =>
  app.inject({ method: 'DELETE', url: `/api/projects/${id}` });

test('deleting a Project removes its whole folder and leaves the others', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const deleted = await createReadyProject(app);
  const kept = await createReadyProject(app);

  const response = await deleteProject(app, deleted);

  expect(response.statusCode).toBe(204);
  expect(await readdir(join(dataDir, 'projects'))).toEqual([kept]);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);
  expect((await app.inject(`/api/projects/${deleted}`)).statusCode).toBe(404);
  const list = (await app.inject('/api/projects')).json<Project[]>();
  expect(list.map((project) => project.id)).toEqual([kept]);
});

test('deleting a Project first stops its download and waits for its end', async () => {
  const dataDir = await tempDir();
  const events: string[] = [];
  const started = Promise.withResolvers<void>();
  const downloader = fakeDownloader({
    download: async ({ workDir, signal }) => {
      await writeFile(join(workDir, 'video.mp4.part'), 'half');
      started.resolve();
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      // A program takes a moment to stop; its Project must still be there.
      await new Promise((resolve) => setTimeout(resolve, 100));
      const [id] = await readdir(join(dataDir, 'projects'));
      await access(join(dataDir, 'projects', id!, 'project.json'));
      events.push('download ended');
      throw signal.reason;
    },
  });
  const app = await testApp({ dataDir, downloader });
  const id = await createProject(app);
  await started.promise;

  const response = await deleteProject(app, id);
  events.push('Project deleted');

  expect(response.statusCode).toBe(204);
  expect(events).toEqual(['download ended', 'Project deleted']);
  expect(await readdir(join(dataDir, 'projects'))).toEqual([]);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);
});

test('deleting a Project leaves the downloads of the others alone', async () => {
  const signals: AbortSignal[] = [];
  const downloader = fakeDownloader({
    download: ({ signal }) => {
      signals.push(signal);
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    },
  });
  const app = await testApp({ downloader });
  const running = await createProject(app);
  const waiting = await createProject(app);
  await createProject(app);
  await vi.waitFor(() => expect(signals).toHaveLength(1));

  expect((await deleteProject(app, waiting)).statusCode).toBe(204);
  expect(signals.map((signal) => signal.aborted)).toEqual([false]);

  // Then it is the turn of the one left: the deleted one never starts.
  await deleteProject(app, running);
  await vi.waitFor(() => expect(signals).toHaveLength(2));
  expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
});

test('a Project with a damaged data file can be deleted', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await createReadyProject(app);
  await writeFile(join(dataDir, 'projects', id, 'project.json'), '{');

  expect((await deleteProject(app, id)).statusCode).toBe(204);
  expect(await readdir(join(dataDir, 'projects'))).toEqual([]);
});

test.each([
  ['unknown', '00000000-0000-4000-8000-000000000000'],
  ['a path to another folder', '..%2F..%2Fsecret'],
  ['a parent folder', '%2e%2e'],
])('deleting a Project whose id is %s changes nothing', async (_case, id) => {
  const dataDir = join(await tempDir(), 'data');
  const app = await testApp({ dataDir });
  const kept = await createReadyProject(app);
  await writeFile(join(dataDir, '..', 'secret'), 'secret');

  expect((await deleteProject(app, id)).statusCode).toBe(404);

  await access(join(dataDir, '..', 'secret'));
  expect(await readdir(join(dataDir, 'projects'))).toEqual([kept]);
});
