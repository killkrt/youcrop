import { chmod, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { expect, onTestFinished, test, vi } from 'vitest';
import type { ListedProject, Project } from '../shared/project.ts';
import { fakeProgram, tempDir, testApp } from './testing.ts';

const newProject = { link: 'https://videos.example/watch/1', quality: 720 };

async function createProject(app: FastifyInstance): Promise<string> {
  const response = await app.inject({ method: 'POST', url: '/api/projects', payload: newProject });
  expect(response.statusCode).toBe(201);
  return response.json<Project>().id;
}

async function listProjects(app: FastifyInstance): Promise<ListedProject[]> {
  const response = await app.inject('/api/projects');
  expect(response.statusCode).toBe(200);
  return response.json();
}

/** Creates a Project and waits until its Source copy is there. */
async function createReadyProject(app: FastifyInstance): Promise<string> {
  const id = await createProject(app);
  await vi.waitFor(
    async () => {
      const project = (await listProjects(app)).find((project) => project.id === id);
      expect(project?.source.copy.status).toBe('ready');
    },
    { timeout: 4000 },
  );
  return id;
}

test('without Projects the list is empty', async () => {
  expect(await listProjects(await testApp())).toEqual([]);
});

test('the list has each Project with its title, duration and disk space, newest first', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const first = await createReadyProject(app);
  const second = await createReadyProject(app);

  const list = await listProjects(app);

  expect(list.map((project) => project.id)).toEqual([second, first]);
  expect(list[1]).toMatchObject({
    title: 'Surfing at dawn',
    source: { copy: { status: 'ready', media: { duration: 2 } } },
  });
  const folder = join(dataDir, 'projects', first);
  const files = await Promise.all((await readdir(folder)).map((name) => stat(join(folder, name))));
  expect(list[1]?.diskSpace).toBe(files.reduce((total, file) => total + file.size, 0));
});

test('the disk space counts the files in subfolders too', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await createReadyProject(app);
  const before = (await listProjects(app))[0]!.diskSpace;

  await mkdir(join(dataDir, 'projects', id, 'exports'));
  await writeFile(join(dataDir, 'projects', id, 'exports', 'one.mp4'), Buffer.alloc(1000));

  expect((await listProjects(app))[0]!.diskSpace).toBe(before + 1000);
});

test('Projects are still listed after the server restarts', async () => {
  const dataDir = await tempDir();
  const before = await testApp({ dataDir });
  const id = await createReadyProject(before);
  const list = await listProjects(before);
  await before.close();

  const after = await testApp({ dataDir });

  expect(await listProjects(after)).toEqual(list);
  expect((await after.inject(`/api/projects/${id}/source`)).statusCode).toBe(200);
});

test.each([
  ['not JSON', '{"id": "'],
  ['empty', '{}'],
  ['without the facts about the video', '{"title": "Half", "source": {}}'],
])('a Project whose data file is %s does not break the list', async (_case, content) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await createReadyProject(app);
  const broken = join(dataDir, 'projects', '00000000-0000-4000-8000-000000000000');
  await mkdir(broken);
  await writeFile(join(broken, 'project.json'), content);

  expect((await listProjects(app)).map((project) => project.id)).toEqual([id]);
});

test('files and folders that are not Projects are left out of the list', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await createReadyProject(app);
  await writeFile(join(dataDir, 'projects', '.DS_Store'), '');
  await mkdir(join(dataDir, 'projects', `${id} copy`));
  await mkdir(join(dataDir, 'projects', '00000000-0000-4000-8000-000000000000'));

  expect((await listProjects(app)).map((project) => project.id)).toEqual([id]);
});

test('a Project gets a thumbnail, stored in its folder and served by the server', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });

  const id = await createReadyProject(app);

  expect((await listProjects(app))[0]).toMatchObject({ hasThumbnail: true });
  const response = await app.inject(`/api/projects/${id}/thumbnail`);
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toBe('image/jpeg');
  // Every JPEG starts with these bytes.
  expect(response.rawPayload.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  const stored = await readFile(join(dataDir, 'projects', id, 'thumbnail.jpg'));
  expect(response.rawPayload).toEqual(stored);
});

test.each([
  ['fails', 'exit 1'],
  ['makes no picture', 'exit 0'],
])('a Project is as good as the others when ffmpeg %s', async (_case, script) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const app = await testApp({ ffmpegPath: await fakeProgram(script) });

  const id = await createReadyProject(app);

  expect((await listProjects(app))[0]).toMatchObject({ id, hasThumbnail: false });
  expect((await app.inject(`/api/projects/${id}/thumbnail`)).statusCode).toBe(404);
});

test.each([
  ['Project folder', '.', 1],
  ['folder inside a Project', 'exports', 2],
])('a %s without read permission does not break the list', async (_case, name, listed) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  await createReadyProject(app);
  const id = await createReadyProject(app);
  const locked = join(dataDir, 'projects', id, name);
  await mkdir(locked, { recursive: true });
  await chmod(locked, 0o000);
  onTestFinished(() => chmod(locked, 0o755));

  expect(await listProjects(app)).toHaveLength(listed);
});
