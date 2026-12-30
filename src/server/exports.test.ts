import { execFile } from 'node:child_process';
import { access, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import type { Export } from '../shared/exports.ts';
import type { Project } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { fakeDownloader, fakeProgram, tempDir, testApp } from './testing.ts';

const run = promisify(execFile);

async function createProject(app: FastifyInstance): Promise<string> {
  const payload = { link: 'https://videos.example/watch/1', quality: 720 };
  const response = await app.inject({ method: 'POST', url: '/api/projects', payload });
  return response.json<Project>().id;
}

/** A Project whose Source is there. Without a downloader: 2 seconds, 50 frames, with sound. */
async function readyProject(app: FastifyInstance): Promise<string> {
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

function postExport(app: FastifyInstance, projectId: string, segments: Segment[]) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/exports`,
    payload: { type: 'video', segments },
  });
}

async function listExports(app: FastifyInstance, projectId: string): Promise<Export[]> {
  const response = await app.inject(`/api/projects/${projectId}/exports`);
  expect(response.statusCode).toBe(200);
  return response.json();
}

/** Waits until the Project's newest Export is no longer running. */
function exportEnds(app: FastifyInstance, projectId: string): Promise<Export> {
  return vi.waitFor(
    async () => {
      const [newest] = await listExports(app, projectId);
      expect(newest?.state.status).not.toBe('running');
      return newest!;
    },
    { timeout: 4000 },
  );
}

const fileUrl = (projectId: string, exportId: string) =>
  `/api/projects/${projectId}/exports/${exportId}/file`;

/** Downloads an Export and measures it. */
async function probeExport(app: FastifyInstance, projectId: string, exportId: string) {
  const response = await app.inject(fileUrl(projectId, exportId));
  expect(response.statusCode).toBe(200);
  const file = join(await tempDir(), 'export.mp4');
  await writeFile(file, response.rawPayload);
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-of', 'json', '-show_format', '-show_streams', file],
  ]);
  const { format, streams } = JSON.parse(stdout);
  return { file, response, format, streams: streams as Record<string, unknown>[] };
}

test('a video Export is one MP4 with only the Segments', async () => {
  const app = await testApp();
  const id = await readyProject(app);

  const started = await postExport(app, id, [
    { start: 5, end: 15 },
    { start: 30, end: 45 },
  ]);

  expect(started.statusCode).toBe(201);
  expect(started.json()).toEqual({
    id: expect.any(String),
    type: 'video',
    createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
    state: { status: 'running', progress: null },
  });
  const made = await exportEnds(app, id);
  const { response, format, streams } = await probeExport(app, id, made.id);
  expect(made).toEqual({
    ...started.json<Export>(),
    state: { status: 'ready', duration: 1, size: response.rawPayload.length },
  });
  expect(response.headers['content-type']).toBe('video/mp4');
  expect(Number(format.duration)).toBeCloseTo(1, 2);
  expect(streams).toMatchObject([
    { codec_name: 'h264', pix_fmt: 'yuv420p', width: 320, height: 180, nb_frames: '25' },
    { codec_name: 'aac' },
  ]);
});

/**
 * A Source whose pictures and sound tell their own frame: each picture shows
 * its number in black and white bars, and the sound changes level at each frame.
 */
async function numberedVideo(
  options: { frameRate?: string; pictures?: number; sound?: number | null; keep?: string } = {},
): Promise<string> {
  const { frameRate = '25', pictures = 4, sound = 4, keep } = options;
  const path = join(await tempDir(), 'numbered.mp4');
  const bars = `geq=lum='if(mod(floor(N/pow(2,floor(X/8))),2),235,16)':cb=128:cr=128`;
  const color = `color=black:s=128x16:r=${frameRate}:d=${pictures},format=yuv420p,${bars}`;
  const level = `0.1+0.15*mod(floor(t*${frameRate}+0.001),6)`;
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', keep ? `${color},select='${keep}'` : color],
    ...(sound === null
      ? []
      : ['-f', 'lavfi', '-i', `aevalsrc='(${level})*sin(2*PI*2000*t)':s=48000:d=${sound}`]),
    ...['-c:v', 'libx264', '-g', '100', '-fps_mode', 'vfr', '-c:a', 'aac', '-b:a', '192k', path],
  ]);
  return path;
}

/** The numbers on the pictures of a file made from a `numberedVideo`. */
async function numbersIn(file: string): Promise<number[]> {
  const { stdout } = await run(
    'ffmpeg',
    [
      ...['-v', 'error', '-i', file, '-map', 'v:0', '-fps_mode', 'passthrough'],
      ...['-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
    ],
    { encoding: 'buffer', maxBuffer: 2 ** 28 },
  );
  const size = 128 * 16;
  return Array.from({ length: stdout.length / size }, (_, picture) => {
    const middle = picture * size + 8 * 128;
    let number = 0;
    for (let bar = 0; bar < 16; bar += 1) {
      if (stdout[middle + bar * 8 + 4]! > 125) number += 2 ** bar;
    }
    return number;
  });
}

/** The level of the sound in the middle of each frame, from 0 to 5; -1 is silence. */
async function levelsIn(file: string, frames: number, frameRate = 25): Promise<number[]> {
  const { stdout } = await run(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-map', 'a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'],
    { encoding: 'buffer', maxBuffer: 2 ** 28 },
  );
  return Array.from({ length: frames }, (_, frame) => {
    const middle = Math.round(((frame + 0.5) / frameRate) * 48_000);
    let peak = 0;
    for (let sample = middle - 240; sample < middle + 240; sample += 1) {
      peak = Math.max(peak, Math.abs(stdout.readInt16LE(sample * 2)));
    }
    return Math.round((peak / 32768 - 0.1) / 0.15) || 0;
  });
}

const downloaderOf = (path: string) => fakeDownloader({ download: async () => path });

const framesOf = (segments: Segment[]) =>
  segments.flatMap(({ start, end }) => Array.from({ length: end - start }, (_, i) => start + i));

/** Exports the Segments of a `numberedVideo` and tells what is in the file. */
async function exportNumbered(video: string, segments: Segment[], frameRate = 25) {
  const app = await testApp({ downloader: downloaderOf(video) });
  const id = await readyProject(app);
  await postExport(app, id, segments);
  const made = await exportEnds(app, id);
  expect(made.state).toMatchObject({ status: 'ready' });
  const { file, format, streams } = await probeExport(app, id, made.id);
  const frames = framesOf(segments).length;
  expect(Math.abs(Number(format.duration) - frames / frameRate)).toBeLessThan(0.5 / frameRate);
  return {
    numbers: await numbersIn(file),
    streams,
    levels: () => levelsIn(file, frames, frameRate),
  };
}

const spread = [
  { start: 0, end: 3 },
  { start: 7, end: 8 },
  { start: 8, end: 20 },
  { start: 61, end: 62 },
  { start: 88, end: 100 },
];

test('an Export has exactly the frames of the Segments, each with its own sound', async () => {
  const made = await exportNumbered(await numberedVideo(), spread);

  expect(made.numbers).toEqual(framesOf(spread));
  expect(await made.levels()).toEqual(framesOf(spread).map((frame) => frame % 6));
});

test('frames are exact also at 29.97 per second and across a long gap', async () => {
  const segments = [
    { start: 10, end: 40 },
    { start: 401, end: 431 },
  ];
  const video = await numberedVideo({ frameRate: '30000/1001', pictures: 15, sound: 15 });

  const made = await exportNumbered(video, segments, 30000 / 1001);

  expect(made.numbers).toEqual(framesOf(segments));
  expect(await made.levels()).toEqual(framesOf(segments).map((frame) => frame % 6));
});

test('picture and sound stay together over a hundred and more joins', async () => {
  const segments = Array.from({ length: 125 }, (_, i) => ({ start: i * 2, end: i * 2 + 1 }));

  const made = await exportNumbered(await numberedVideo({ pictures: 10, sound: 10 }), segments);

  expect(made.numbers).toEqual(framesOf(segments));
  expect(await made.levels()).toEqual(framesOf(segments).map((frame) => frame % 6));
});

test('where the sound outlasts the pictures, the last picture stays on', async () => {
  const segments = [
    { start: 40, end: 60 },
    { start: 90, end: 100 },
  ];

  const made = await exportNumbered(await numberedVideo({ pictures: 2 }), segments);

  expect(made.numbers).toEqual(framesOf(segments).map((frame) => Math.min(frame, 49)));
  expect(await made.levels()).toEqual(framesOf(segments).map((frame) => frame % 6));
});

test('where the pictures outlast the sound, there is silence', async () => {
  const segments = [
    { start: 40, end: 60 },
    { start: 90, end: 100 },
  ];

  const made = await exportNumbered(await numberedVideo({ sound: 2 }), segments);

  expect(made.numbers).toEqual(framesOf(segments));
  expect(await made.levels()).toEqual(
    framesOf(segments).map((frame) => (frame < 50 ? frame % 6 : -1)),
  );
});

test('a Source without sound gives an Export without sound', async () => {
  const made = await exportNumbered(await numberedVideo({ sound: null }), spread);

  expect(made.numbers).toEqual(framesOf(spread));
  expect(made.streams.map((stream) => stream.codec_type)).toEqual(['video']);
});

test('with a variable frame rate, each frame shows the picture that the player shows', async () => {
  // One picture in five during the first two seconds, then all.
  const video = await numberedVideo({ keep: 'gte(n,50)+not(mod(n,5))' });
  const segments = [
    { start: 1, end: 12 },
    { start: 28, end: 40 },
  ];

  // As ffprobe measures it.
  const frameRate = 125 / 9;

  const made = await exportNumbered(video, segments, frameRate);

  // The middle of frame 1 is at 0.108 seconds, when picture 0 is still on; of frame 2, at 0.18.
  expect(made.numbers.slice(0, 2)).toEqual([0, 0]);
  const seen = framesOf(segments).map((frame) => {
    const picture = Math.floor(((frame + 0.5) / frameRate) * 25);
    return picture < 50 ? picture - (picture % 5) : picture;
  });
  expect(made.numbers).toEqual(seen);
});

test('a Source with odd sizes gives an Export that plays everywhere', async () => {
  const path = join(await tempDir(), 'odd.mp4');
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=161x91:rate=25:duration=1'],
    ...['-pix_fmt', 'yuv444p', '-c:v', 'libvpx-vp9', path],
  ]);
  const app = await testApp({ downloader: downloaderOf(path) });
  const id = await readyProject(app);

  await postExport(app, id, [{ start: 0, end: 10 }]);

  const { streams } = await probeExport(app, id, (await exportEnds(app, id)).id);
  expect(streams).toMatchObject([{ width: 160, height: 90, pix_fmt: 'yuv420p' }]);
});

/** An ffmpeg that waits, while it cuts the pictures of an Export, until the test lets it go. */
async function heldFfmpeg() {
  const dir = await tempDir();
  const ffmpegPath = await fakeProgram(`
    case "$*" in *pictures-*)
      echo out_time_us=200000
      touch '${dir}/started'
      while [ ! -f '${dir}/go' ]; do sleep 0.02; done
    esac
    exec ffmpeg "$@"`);
  return {
    ffmpegPath,
    started: () => vi.waitFor(() => access(join(dir, 'started')), { timeout: 4000 }),
    letGo: () => writeFile(join(dir, 'go'), ''),
  };
}

test('an Export shows its progress, and later changes to the Segments do not touch it', async () => {
  const { ffmpegPath, started, letGo } = await heldFfmpeg();
  const app = await testApp({ ffmpegPath });
  const id = await readyProject(app);
  await postExport(app, id, [{ start: 0, end: 25 }]);
  await started();

  const [running] = await listExports(app, id);
  await app.inject({
    method: 'PUT',
    url: `/api/projects/${id}/segments`,
    payload: { segments: [{ start: 0, end: 1 }] },
  });
  await letGo();

  expect(running!.state).toEqual({ status: 'running', progress: expect.any(Number) });
  expect((running!.state as { progress: number }).progress).toBeCloseTo(0.24, 1);
  expect((await exportEnds(app, id)).state).toMatchObject({ status: 'ready', duration: 1 });
});

test('a Project keeps all its Exports, newest first, after a restart too', async () => {
  const dataDir = await tempDir();
  const before = await testApp({ dataDir });
  const id = await readyProject(before);
  await postExport(before, id, [{ start: 0, end: 5 }]);
  const first = await exportEnds(before, id);
  await postExport(before, id, [{ start: 0, end: 10 }]);
  const second = await exportEnds(before, id);
  await before.close();

  const after = await testApp({ dataDir });

  expect(await listExports(after, id)).toEqual([second, first]);
  await probeExport(after, id, first.id);
  const again = await probeExport(after, id, first.id);
  const [listed] = (await after.inject('/api/projects')).json();
  expect(listed.diskSpace).toBeGreaterThan(again.response.rawPayload.length);
});

test.each<[string, Segment[], string]>([
  ['no Segments', [], 'There are no Segments to export'],
  ['Segments outside the Source', [{ start: 40, end: 51 }], 'A Segment must stay inside the Source'],
])('%s cannot be exported', async (_case, segments, message) => {
  const app = await testApp();
  const id = await readyProject(app);

  const response = await postExport(app, id, segments);

  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({ message });
  expect(await listExports(app, id)).toEqual([]);
});

test('there is nothing to export before the Source is there', async () => {
  const download = ({ signal }: { signal: AbortSignal }) =>
    new Promise<never>((_resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason));
    });
  const app = await testApp({ downloader: fakeDownloader({ download }) });
  const id = await createProject(app);

  expect((await postExport(app, id, [{ start: 0, end: 1 }])).statusCode).toBe(409);
});

test('an Export of an unknown type is refused', async () => {
  const app = await testApp();
  const id = await readyProject(app);

  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${id}/exports`,
    payload: { type: 'hologram', segments: [{ start: 0, end: 1 }] },
  });

  expect(response.statusCode).toBe(400);
});

test('a failed Export says so, leaves nothing behind, and can be retried', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const dataDir = await tempDir();
  const repaired = join(await tempDir(), 'repaired');
  const ffmpegPath = await fakeProgram(
    `[ -f '${repaired}' ] && exec ffmpeg "$@"; echo 'No space left on device' >&2; exit 1`,
  );
  const app = await testApp({ dataDir, ffmpegPath });
  const id = await readyProject(app);
  await postExport(app, id, [{ start: 0, end: 25 }]);

  const failed = await exportEnds(app, id);

  expect(failed.state).toEqual({ status: 'failed', message: 'The disk of the server is full' });
  expect((await app.inject(fileUrl(id, failed.id))).statusCode).toBe(404);
  expect(await readdir(join(dataDir, 'projects', id))).toEqual(['project.json', 'source.mp4']);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);

  await writeFile(repaired, '');
  const url = `/api/projects/${id}/exports/${failed.id}/retry`;
  const retried = await app.inject({ method: 'POST', url });
  expect(retried.statusCode).toBe(202);
  expect(retried.json()).toEqual({ ...failed, state: { status: 'running', progress: null } });
  expect(await exportEnds(app, id)).toMatchObject({
    id: failed.id,
    state: { status: 'ready', duration: 1 },
  });
  expect((await app.inject({ method: 'POST', url })).statusCode).toBe(409);
});

test('an Export cut short by a stop of the server is shown as failed and can be retried', async () => {
  const dataDir = await tempDir();
  const { ffmpegPath, started } = await heldFfmpeg();
  const before = await testApp({ dataDir, ffmpegPath });
  const id = await readyProject(before);
  await postExport(before, id, [{ start: 0, end: 25 }]);
  await started();
  await before.close();

  const after = await testApp({ dataDir });

  const [cut] = await listExports(after, id);
  expect(cut!.state).toEqual({ status: 'failed', message: 'The Export was interrupted' });
  await after.inject({ method: 'POST', url: `/api/projects/${id}/exports/${cut!.id}/retry` });
  expect((await exportEnds(after, id)).state).toMatchObject({ status: 'ready', duration: 1 });
});

test('deleting an Export removes its file and leaves the others', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await readyProject(app);
  await postExport(app, id, [{ start: 0, end: 5 }]);
  const deleted = await exportEnds(app, id);
  await postExport(app, id, [{ start: 0, end: 5 }]);
  const kept = await exportEnds(app, id);
  const url = `/api/projects/${id}/exports/${deleted.id}`;

  expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);

  expect(await listExports(app, id)).toEqual([kept]);
  expect(await readdir(join(dataDir, 'projects', id, 'exports'))).toEqual([`${kept.id}.mp4`]);
  expect((await app.inject(`${url}/file`)).statusCode).toBe(404);
  expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(404);
});

test.each([
  ['the Export', (id: string, exportId: string) => `/api/projects/${id}/exports/${exportId}`],
  ['its Project', (id: string) => `/api/projects/${id}`],
])('deleting %s stops the Export that is being made', async (_case, urlOf) => {
  const dataDir = await tempDir();
  const { ffmpegPath, started } = await heldFfmpeg();
  const app = await testApp({ dataDir, ffmpegPath });
  const id = await readyProject(app);
  const { id: exportId } = (await postExport(app, id, [{ start: 0, end: 5 }])).json<Export>();
  await started();

  const response = await app.inject({ method: 'DELETE', url: urlOf(id, exportId) });

  expect(response.statusCode).toBe(204);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);
  const left = await app.inject(`/api/projects/${id}/exports`);
  expect(left.statusCode === 404 || left.json().length === 0).toBe(true);
});

test.each([
  ['Surfing at dawn', 'Surfing at dawn.mp4'],
  ['Perché no? 日本語 🏄', 'Perché no 日本語 🏄.mp4'],
  ['../../etc/passwd', 'etc passwd.mp4'],
  ['AC/DC: "Live"\r\nSet-Cookie: a=b', 'AC DC Live Set-Cookie a=b.mp4'],
  ['txt.\u202e4pm.exe', 'txt. 4pm.exe.mp4'],
  ['half a pair \ud83c', 'half a pair \ufffd.mp4'],
  ['...', 'Export.mp4'],
  ['Nul', '_Nul.mp4'],
  ['é'.repeat(300), `${'é'.repeat(100)}.mp4`],
])('the downloaded file of %j has a safe name', async (title, expected) => {
  const video = { link: 'https://videos.example/watch/1', qualities: [720], defaultQuality: 720 };
  const app = await testApp({
    downloader: fakeDownloader({ inspect: async () => ({ ...video, title }) }),
  });
  const id = await readyProject(app);
  await postExport(app, id, [{ start: 0, end: 1 }]);
  const { id: exportId } = await exportEnds(app, id);

  const { headers } = await app.inject(fileUrl(id, exportId));

  const disposition = String(headers['content-disposition']);
  const [, plain, encoded] = /^attachment; filename="([^"]+)"; filename\*=UTF-8''(\S+)$/.exec(
    disposition,
  )!;
  expect(decodeURIComponent(encoded!)).toBe(expected);
  expect(plain).toMatch(/^[\x20-\x7e]+\.mp4$/);
});
