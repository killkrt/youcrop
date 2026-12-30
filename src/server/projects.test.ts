import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import type { Project } from '../shared/project.ts';
import { DownloadError, type DownloadRequest } from './downloader.ts';
import { fakeDownloader, sampleVideo, tempDir, testApp } from './testing.ts';

const newProject = { link: 'https://videos.example/watch/1', quality: 720 };

async function createProject(app: FastifyInstance): Promise<Project> {
  const response = await app.inject({ method: 'POST', url: '/api/projects', payload: newProject });
  expect(response.statusCode).toBe(201);
  return response.json();
}

async function readProject(app: FastifyInstance, id: string): Promise<Project> {
  const response = await app.inject(`/api/projects/${id}`);
  expect(response.statusCode).toBe(200);
  return response.json();
}

function copyBecomes(app: FastifyInstance, id: string, copy: object): Promise<Project> {
  return vi.waitFor(
    async () => {
      const project = await readProject(app, id);
      expect(project.source.copy).toMatchObject(copy);
      return project;
    },
    { timeout: 4000 },
  );
}

/** A downloader whose one download waits for the test. */
function heldDownloader() {
  const started = Promise.withResolvers<DownloadRequest>();
  const finish = Promise.withResolvers<void>();
  const plain = fakeDownloader();
  const downloader = fakeDownloader({
    download: async (request) => {
      const { signal } = request;
      const stopped = new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
      started.resolve(request);
      await Promise.race([finish.promise, stopped]);
      return plain.download(request);
    },
  });
  return { downloader, started: started.promise, finish: finish.resolve };
}

test('a new Project is named after the video and downloads its Source', async () => {
  const { downloader, started, finish } = heldDownloader();
  const app = await testApp({ downloader });

  const { id } = await createProject(app);

  expect(await readProject(app, id)).toEqual({
    id,
    title: 'Surfing at dawn',
    createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
    source: {
      link: 'https://videos.example/watch/1',
      quality: 720,
      copy: { status: 'downloading', progress: null },
    },
    segments: [],
  });

  const request = await started;
  expect(request).toMatchObject(newProject);
  request.onProgress(0.4);
  await copyBecomes(app, id, { status: 'downloading', progress: 0.4 });

  finish();
  await copyBecomes(app, id, {
    status: 'ready',
    media: { duration: 2, frameRate: 25, width: 320, height: 180, hasAudio: true },
  });
});

test('a Project is one folder with its data file, the Source copy and a thumbnail', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });

  const { id } = await createProject(app);
  await copyBecomes(app, id, { status: 'ready' });

  const folder = join(dataDir, 'projects', id);
  expect((await readdir(folder)).sort()).toEqual([
    'project.json',
    'source.mp4',
    'thumbnail.jpg',
  ]);
  expect(await readFile(join(folder, 'source.mp4'))).toEqual(await sampleVideo());
  expect(await readFile(join(folder, 'project.json'), 'utf8')).toContain('Surfing at dawn');
});

test('the Source copy is served whole or in the parts a player asks for', async () => {
  const app = await testApp();
  const { id } = await createProject(app);
  await copyBecomes(app, id, { status: 'ready' });
  const video = await sampleVideo();

  const whole = await app.inject(`/api/projects/${id}/source`);
  const part = await app.inject({
    url: `/api/projects/${id}/source`,
    headers: { range: 'bytes=100-199' },
  });

  expect(whole.statusCode).toBe(200);
  expect(whole.headers).toMatchObject({ 'content-type': 'video/mp4', 'accept-ranges': 'bytes' });
  expect(whole.rawPayload).toEqual(video);
  expect(part.statusCode).toBe(206);
  expect(part.headers['content-range']).toBe(`bytes 100-199/${video.length}`);
  expect(part.rawPayload).toEqual(video.subarray(100, 200));
});

test('there is no Source to play before the download ends', async () => {
  const { downloader, started } = heldDownloader();
  const app = await testApp({ downloader });
  const { id } = await createProject(app);
  await started;

  expect((await app.inject(`/api/projects/${id}/source`)).statusCode).toBe(404);
});

test('a failed download gives the reason and can be retried', async () => {
  const plain = fakeDownloader();
  let blocked = true;
  const dataDir = await tempDir();
  const download = async (request: DownloadRequest) => {
    await writeFile(join(request.workDir, 'video.mp4.part'), 'half');
    if (blocked) throw new DownloadError('Video unavailable');
    return plain.download(request);
  };
  const app = await testApp({ dataDir, downloader: fakeDownloader({ download }) });
  const { id } = await createProject(app);
  await copyBecomes(app, id, { status: 'failed', message: 'Video unavailable' });
  expect(await readdir(join(dataDir, 'projects', id))).toEqual(['project.json']);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);

  blocked = false;
  const retry = await app.inject({ method: 'POST', url: `/api/projects/${id}/download` });

  expect(retry.statusCode).toBe(202);
  expect(retry.json()).toMatchObject({ id, source: { copy: { status: 'downloading' } } });
  await copyBecomes(app, id, { status: 'ready' });
});

test('a download that finds the disk full says so', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const download = async () => {
    // As Node says it.
    throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
  };
  const app = await testApp({ downloader: fakeDownloader({ download }) });

  const { id } = await createProject(app);

  await copyBecomes(app, id, { status: 'failed', message: 'The disk of the server is full' });
});

test('a file that browsers cannot play counts as a failed download', async () => {
  const download = async ({ workDir }: DownloadRequest) => {
    const path = join(workDir, 'video.mp4');
    await writeFile(path, await sampleVideo('mpeg4'));
    return path;
  };
  const app = await testApp({ downloader: fakeDownloader({ download }) });

  const { id } = await createProject(app);

  await copyBecomes(app, id, {
    status: 'failed',
    message: 'Browsers cannot play this video (its format is mpeg4)',
  });
});

test('a download that is running or done is not started again', async () => {
  const { downloader, started, finish } = heldDownloader();
  const app = await testApp({ downloader });
  const { id } = await createProject(app);
  const retry = () => app.inject({ method: 'POST', url: `/api/projects/${id}/download` });

  await started;
  expect((await retry()).statusCode).toBe(409);

  finish();
  await copyBecomes(app, id, { status: 'ready' });
  expect((await retry()).statusCode).toBe(409);
});

test('a download cut off by a server stop is shown as failed', async () => {
  const dataDir = await tempDir();
  const { downloader, started } = heldDownloader();
  const before = await testApp({ dataDir, downloader });
  const { id } = await createProject(before);
  await started;
  await before.close();

  const after = await testApp({ dataDir });

  const { copy } = (await readProject(after, id)).source;
  expect(copy).toEqual({ status: 'failed', message: 'The download was interrupted' });
});

test('a quality that the video does not have is refused', async () => {
  const app = await testApp();

  const response = await app.inject({
    method: 'POST',
    url: '/api/projects',
    payload: { ...newProject, quality: 4320 },
  });

  expect(response.statusCode).toBe(400);
});

test.each([
  ['unknown', '00000000-0000-4000-8000-000000000000'],
  ['a path to another folder', '..%2F..%2Fsecret'],
  ['a parent folder', '%2e%2e'],
])('a Project id that is %s is not found', async (_case, id) => {
  const dataDir = join(await tempDir(), 'data');
  const secret = join(dataDir, '..', 'secret');
  await mkdir(secret, { recursive: true });
  await writeFile(join(secret, 'project.json'), '{}');
  await writeFile(join(secret, 'source.mp4'), 'secret');
  const app = await testApp({ dataDir });

  expect((await app.inject(`/api/projects/${id}`)).statusCode).toBe(404);
  expect((await app.inject(`/api/projects/${id}/source`)).statusCode).toBe(404);
  const retry = await app.inject({ method: 'POST', url: `/api/projects/${id}/download` });
  expect(retry.statusCode).toBe(404);
});

test('creating a Project from a link just looked up does not ask the site again', async () => {
  const inspect = vi.fn(fakeDownloader().inspect);
  const app = await testApp({ downloader: fakeDownloader({ inspect }) });
  const { link } = newProject;

  await app.inject({ method: 'POST', url: '/api/links', payload: { link } });
  await createProject(app);

  expect(inspect).toHaveBeenCalledTimes(1);
});
