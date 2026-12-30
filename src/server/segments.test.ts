import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import type { Project } from '../shared/project.ts';
import type { DownloadRequest } from './downloader.ts';
import { fakeDownloader, tempDir, testApp } from './testing.ts';

/** A Project whose Source is there: 2 seconds at 25 frames per second, 50 frames. */
async function readyProject(app: FastifyInstance): Promise<string> {
  const payload = { link: 'https://videos.example/watch/1', quality: 720 };
  const response = await app.inject({ method: 'POST', url: '/api/projects', payload });
  const { id } = response.json<Project>();
  await vi.waitFor(
    async () => expect((await readProject(app, id)).source.copy.status).toBe('ready'),
    { timeout: 4000 },
  );
  return id;
}

async function readProject(app: FastifyInstance, id: string): Promise<Project> {
  return (await app.inject(`/api/projects/${id}`)).json();
}

function putSegments(app: FastifyInstance, id: string, segments: unknown) {
  return app.inject({
    method: 'PUT',
    url: `/api/projects/${id}/segments`,
    payload: { segments },
  });
}

test('a new Project has no Segments', async () => {
  const app = await testApp();
  const id = await readyProject(app);

  expect((await readProject(app, id)).segments).toEqual([]);
});

test('saved Segments are still there after a restart', async () => {
  const dataDir = await tempDir();
  const before = await testApp({ dataDir });
  const id = await readyProject(before);
  const segments = [
    { start: 0, end: 10 },
    { start: 10, end: 50 },
  ];

  const response = await putSegments(before, id, segments);

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ segments });
  await before.close();
  const after = await testApp({ dataDir });
  expect(await readProject(after, id)).toMatchObject({
    title: 'Surfing at dawn',
    segments,
    source: { copy: { status: 'ready' } },
  });
});

test('saving replaces the Segments saved before', async () => {
  const app = await testApp();
  const id = await readyProject(app);
  await putSegments(app, id, [{ start: 0, end: 10 }]);

  await putSegments(app, id, []);

  expect((await readProject(app, id)).segments).toEqual([]);
});

test.each<[string, unknown, string]>([
  [
    'that overlap',
    [
      { start: 0, end: 10 },
      { start: 9, end: 20 },
    ],
    'Segments cannot overlap',
  ],
  ['outside the Source', [{ start: 40, end: 51 }], 'A Segment must stay inside the Source'],
  ['without a frame', [{ start: 5, end: 5 }], 'A Segment must be at least one frame long'],
])('Segments %s are refused with the reason', async (_case, segments, message) => {
  const app = await testApp();
  const id = await readyProject(app);
  await putSegments(app, id, [{ start: 1, end: 2 }]);

  const response = await putSegments(app, id, segments);

  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({ message });
  expect((await readProject(app, id)).segments).toEqual([{ start: 1, end: 2 }]);
});

test.each([
  ['nothing', undefined],
  ['no list', { start: 1, end: 2 }],
  ['a Segment without an end', [{ start: 1 }]],
  ['a time instead of a frame', [{ start: 0.4, end: 2 }]],
])('%s is not accepted as Segments', async (_case, segments) => {
  const app = await testApp();
  const id = await readyProject(app);

  expect((await putSegments(app, id, segments)).statusCode).toBe(400);
});

test('there are no Segments before there is a Source to mark them on', async () => {
  const neverEnds = ({ signal }: DownloadRequest) =>
    new Promise<never>((_resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason));
    });
  const app = await testApp({ downloader: fakeDownloader({ download: neverEnds }) });
  const payload = { link: 'https://videos.example/watch/1', quality: 720 };
  const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload })).json();

  expect((await putSegments(app, id, [{ start: 0, end: 1 }])).statusCode).toBe(409);
});

test('a Project that does not exist has no Segments to save', async () => {
  const app = await testApp();

  const response = await putSegments(app, '00000000-0000-4000-8000-000000000000', []);

  expect(response.statusCode).toBe(404);
});

test('a Project saved before there were Segments still opens, and takes them', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await readyProject(app);
  const file = join(dataDir, 'projects', id, 'project.json');
  const { segments: _none, ...old } = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify(old));

  expect((await readProject(app, id)).segments).toEqual([]);

  expect((await putSegments(app, id, [{ start: 3, end: 4 }])).statusCode).toBe(200);
  expect((await readProject(app, id)).segments).toEqual([{ start: 3, end: 4 }]);
});
