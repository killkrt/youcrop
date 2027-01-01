import { execFile } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import { isInProgress, type Project, type SourceCopy } from '../shared/project.ts';
import { createProject, fakeProgram, sampleVideo, tempDir, testApp } from './testing.ts';

const run = promisify(execFile);

/** Two seconds of moving picture and of sound, written by ffmpeg in the way that `args` say. */
async function makeVideo(extension: string, ...args: string[]): Promise<Buffer> {
  const path = join(await tempDir(), `made.${extension}`);
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=2'],
    ...['-f', 'lavfi', '-i', 'sine=duration=2', '-pix_fmt', 'yuv420p', ...args, path],
  ]);
  return readFile(path);
}

const upload = (app: FastifyInstance, name: string, payload: Buffer) =>
  app.inject({
    method: 'POST',
    url: '/api/projects/upload',
    query: { name },
    headers: { 'content-type': 'application/octet-stream' },
    payload,
  });

async function uploadProject(app: FastifyInstance, name: string, file: Buffer): Promise<Project> {
  const response = await upload(app, name, file);
  expect(response.statusCode, response.body).toBe(201);
  return response.json();
}

/** Waits until the Source copy is no longer on its way, then checks it. */
async function copyBecomes(app: FastifyInstance, id: string, expected: Partial<SourceCopy>) {
  const copy = await vi.waitFor(
    async () => {
      const { source } = (await app.inject(`/api/projects/${id}`)).json<Project>();
      if (isInProgress(source.copy)) throw new Error('The Source is still on its way');
      return source.copy;
    },
    { timeout: 4500 },
  );
  expect(copy).toMatchObject(expected);
}

/** What ffprobe says of the streams of a Source copy. */
async function streamsOf(dataDir: string, id: string) {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-of', 'json', '-show_entries', 'stream=codec_name,pix_fmt,channels'],
    join(dataDir, 'projects', id, 'source.mp4'),
  ]);
  return JSON.parse(stdout).streams;
}

test('an uploaded video becomes a Project named after the file', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });

  const project = await uploadProject(app, 'Estate.2026 al mare.mp4', await sampleVideo());

  expect(project).toMatchObject({
    title: 'Estate.2026 al mare',
    source: { link: null, quality: null, copy: { status: 'downloading' } },
    segments: [],
  });
  await copyBecomes(app, project.id, {
    status: 'ready',
    media: { duration: 2, frameRate: 25, width: 320, height: 180, hasAudio: true },
  });
  const folder = join(dataDir, 'projects', project.id);
  // The uploaded file is gone: it would take the space twice.
  await vi.waitFor(async () =>
    expect((await readdir(folder)).sort()).toEqual(['project.json', 'source.mp4', 'thumbnail.jpg']),
  );
  const [listed] = (await app.inject('/api/projects')).json<Project[]>();
  expect(listed).toMatchObject({ id: project.id, title: 'Estate.2026 al mare' });
});

test.each([
  ['MKV', 'mkv', ['-c:v', 'libx264', '-c:a', 'aac']],
  ['MOV', 'mov', ['-c:v', 'libx264', '-c:a', 'pcm_s16le']],
  ['WebM', 'webm', ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-c:a', 'libopus']],
  ['MPEG-TS', 'ts', ['-c:v', 'libx264', '-c:a', 'aac']],
])('the pictures of an %s that browsers can play are copied as they are', async (_case, extension, args) => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const file = await makeVideo(extension, ...args);
  const original = join(await tempDir(), `original.${extension}`);
  await writeFile(original, file);

  const { id } = await uploadProject(app, `film.${extension}`, file);

  await copyBecomes(app, id, { status: 'ready' });
  const [, sound] = await streamsOf(dataDir, id);
  expect(sound).toMatchObject({ codec_name: 'aac' });
  const frames = async (path: string) =>
    (await run('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v:0', '-f', 'md5', '-'])).stdout;
  expect(await frames(join(dataDir, 'projects', id, 'source.mp4'))).toBe(await frames(original));
});

test.each([
  ['HEVC, as from an iPhone', 'mov', ['-c:v', 'libx265', '-x265-params', 'log-level=none', '-tag:v', 'hvc1', '-c:a', 'aac']],
  ['H.264 with 10 bits', 'mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p10le', '-c:a', 'aac']],
  ['an old AVI', 'avi', ['-c:v', 'mpeg4', '-c:a', 'libmp3lame']],
  ['a video with odd sizes', 'mkv', ['-vf', 'crop=319:179:0:0:exact=1', '-pix_fmt', 'yuv444p', '-c:v', 'libx264', '-c:a', 'ac3']],
])('%s is converted to what browsers can play', async (_case, extension, args) => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });

  const { id } = await uploadProject(app, `film.${extension}`, await makeVideo(extension, ...args));

  await copyBecomes(app, id, { status: 'ready' });
  expect(await streamsOf(dataDir, id)).toMatchObject([
    { codec_name: 'h264', pix_fmt: 'yuv420p' },
    { codec_name: 'aac' },
  ]);
});

test('a video without sound stays without', async () => {
  const app = await testApp();

  const { id } = await uploadProject(app, 'mute.mkv', await makeVideo('mkv', '-map', '0:v', '-c:v', 'libx264'));

  await copyBecomes(app, id, { status: 'ready', media: expect.objectContaining({ hasAudio: false }) });
});

test.each([['h264', 'libx264'], ['mpeg4', 'mpeg4']])(
  'a video filmed upright has the size that it is shown with (%s)',
  async (_case, codec) => {
    const dir = await tempDir();
    await writeFile(join(dir, 'flat.mp4'), await sampleVideo(codec));
    await run('ffmpeg', [
      ...['-v', 'error', '-display_rotation', '90', '-i', join(dir, 'flat.mp4')],
      ...['-c', 'copy', join(dir, 'upright.mov')],
    ]);
    const app = await testApp();

    const { id } = await uploadProject(app, 'upright.mov', await readFile(join(dir, 'upright.mov')));

    await copyBecomes(app, id, {
      status: 'ready',
      media: expect.objectContaining({ width: 180, height: 320 }),
    });
  },
);

test.each([
  ['text', async () => Buffer.from('not a video'), 'This file is not a video that youcrop can read'],
  ['empty', async () => Buffer.alloc(0), 'This file is not a video that youcrop can read'],
  [
    'a playlist that leads to other files',
    async () => Buffer.from('#EXTM3U\n#EXTINF:2,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n'),
    'This file is not a video that youcrop can read',
  ],
  ['only sound', () => makeVideo('m4a', '-map', '1:a', '-c:a', 'aac'), 'This file has no video in it'],
])('a file that is %s is refused and leaves nothing behind', async (_case, make, message) => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });

  const response = await upload(app, 'file.mp4', await make());

  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ message });
  expect((await app.inject('/api/projects')).json()).toEqual([]);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);
});

test('only a file with a name is taken', async () => {
  const app = await testApp();
  const url = '/api/projects/upload';

  const noName = await app.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/octet-stream' },
    payload: await sampleVideo(),
  });
  const json = await app.inject({ method: 'POST', url, query: { name: 'a.mp4' }, payload: {} });

  expect(noName.statusCode).toBe(400);
  expect(json.statusCode).toBe(415);
});

test('a failed preparation can be retried without uploading again', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const dataDir = await tempDir();
  const gate = join(await tempDir(), 'works');
  const ffmpegPath = await fakeProgram(
    `[ -f '${gate}' ] || { echo 'bad data' >&2; exit 1; }\nexec ffmpeg "$@"`,
  );
  const app = await testApp({ dataDir, ffmpegPath });
  const { id } = await uploadProject(app, 'film.mp4', await sampleVideo());
  await copyBecomes(app, id, {
    status: 'failed',
    message: 'The file could not be converted: it may be damaged',
  });
  expect(log).toHaveBeenCalled();

  await writeFile(gate, '');
  const retry = await app.inject({ method: 'POST', url: `/api/projects/${id}/download` });

  expect(retry.statusCode).toBe(202);
  await copyBecomes(app, id, { status: 'ready' });
});

test('a preparation can be cancelled, or cut off by a server stop, and then retried', async () => {
  const dataDir = await tempDir();
  const ffmpegPath = await fakeProgram('sleep 60');
  const before = await testApp({ dataDir, ffmpegPath });
  const { id } = await uploadProject(before, 'film.mp4', await sampleVideo());
  const waiting = await createProject(before);
  expect(waiting.source.copy).toEqual({ status: 'waiting' });

  await before.inject({ method: 'POST', url: `/api/projects/${id}/download/cancel` });
  await copyBecomes(before, id, { status: 'cancelled' });
  await before.inject({ method: 'POST', url: `/api/projects/${id}/download` });
  await before.close();

  const after = await testApp({ dataDir });
  await copyBecomes(after, id, { status: 'failed', message: 'The preparation was interrupted' });
  await after.inject({ method: 'POST', url: `/api/projects/${id}/download` });
  await copyBecomes(after, id, { status: 'ready' });
});

test('an uploaded file left beside its Source copy goes at the next start', async () => {
  const dataDir = await tempDir();
  const before = await testApp({ dataDir });
  const { id } = await uploadProject(before, 'film.mp4', await sampleVideo());
  await copyBecomes(before, id, { status: 'ready' });
  await before.close();
  const folder = join(dataDir, 'projects', id);
  await writeFile(join(folder, 'upload'), 'left');

  await (await testApp({ dataDir })).ready();

  expect(await readdir(folder)).not.toContain('upload');
});

test('an upload cut off half way leaves nothing behind', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  const sending = request({
    ...{ host: '127.0.0.1', port, method: 'POST', path: '/api/projects/upload?name=film.mp4' },
    headers: { 'content-type': 'application/octet-stream', 'content-length': 5_000_000 },
  });
  sending.on('error', () => {});
  sending.write(Buffer.alloc(1_000_000));
  const temporary = () => readdir(join(dataDir, '.youcrop-tmp')).catch((): string[] => []);
  await vi.waitFor(async () => expect(await temporary()).toHaveLength(1));

  sending.destroy();

  await vi.waitFor(async () => expect(await temporary()).toEqual([]));
  expect((await app.inject('/api/projects')).json()).toEqual([]);
});
