import { execFile } from 'node:child_process';
import { access, mkdir, readdir, readFile, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { expect, test, vi } from 'vitest';
import type { Export, GifSize, NewExport } from '../shared/exports.ts';
import type { Segment } from '../shared/segments.ts';
import {
  createProject,
  createReadyProject,
  fakeDownloader,
  fakeProgram,
  tempDir,
  testApp,
} from './testing.ts';

const run = promisify(execFile);

type Kind = Omit<NewExport, 'segments'>;

function postExport(
  app: FastifyInstance,
  projectId: string,
  segments: Segment[],
  kind: Kind = { type: 'video' },
) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/exports`,
    payload: { ...kind, segments },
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
  const id = await createReadyProject(app);

  const started = await postExport(app, id, [
    { start: 5, end: 15 },
    { start: 30, end: 45 },
  ]);

  expect(started.statusCode).toBe(201);
  expect(started.json()).toEqual({
    id: expect.any(String),
    type: 'video',
    videoQuality: 'original',
    createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
    segments: [
      { start: 5, end: 15 },
      { start: 30, end: 45 },
    ],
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
  const id = await createReadyProject(app);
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
  const id = await createReadyProject(app);

  await postExport(app, id, [{ start: 0, end: 10 }]);

  const { streams } = await probeExport(app, id, (await exportEnds(app, id)).id);
  expect(streams).toMatchObject([{ width: 160, height: 90, pix_fmt: 'yuv420p' }]);
});

test.each<[string, number, number, string, number, number]>([
  ['a large Source', 1920, 1080, '60', 1280, 720],
  ['an upright Source', 1080, 1920, '30', 720, 1280],
  ['a small Source', 320, 180, '25', 320, 180],
])('a light Export of %s has at most 720p and 30 frames per second', async (...size) => {
  const [, width, height, rate, lightWidth, lightHeight] = size;
  const path = join(await tempDir(), 'sized.mp4');
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', `testsrc=s=${width}x${height}:r=${rate}:d=1`],
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path],
  ]);
  const app = await testApp({ downloader: downloaderOf(path) });
  const id = await createReadyProject(app);

  const kind: Kind = { type: 'video', videoQuality: 'light' };
  const started = await postExport(app, id, [{ start: 0, end: 20 }], kind);

  expect(started.json()).toMatchObject(kind);
  const { streams } = await probeExport(app, id, (await exportEnds(app, id)).id);
  const frameRate = `${Math.min(30, Number(rate))}/1`;
  expect(streams).toMatchObject([
    { width: lightWidth, height: lightHeight, avg_frame_rate: frameRate },
  ]);
});

test('a light Export at half the frame rate keeps picture and sound together', async () => {
  const video = await numberedVideo({ frameRate: '60', pictures: 40, sound: 40 });
  // Odd lengths, far enough from each other to be cut apart.
  const segments = [
    { start: 10, end: 31 },
    { start: 700, end: 701 },
    { start: 1400, end: 1433 },
    { start: 2100, end: 2145 },
  ];
  const app = await testApp({ downloader: downloaderOf(video) });
  const id = await createReadyProject(app);

  await postExport(app, id, segments, { type: 'video', videoQuality: 'light' });

  const made = await exportEnds(app, id);
  const { file } = await probeExport(app, id, made.id);
  const frames = framesOf(segments);
  expect(await numbersIn(file)).toEqual(frames.filter((_frame, index) => index % 2 === 0));
  for (const [index, time] of (await pictureTimes(file)).sort((a, b) => a - b).entries()) {
    expect(time).toBeCloseTo(index / 30, 3);
  }
  // At this bit rate a level can be read as the next one, but never 5 as 0: a shift would show.
  for (const [index, level] of (await levelsIn(file, frames.length, 60)).entries()) {
    expect(Math.abs(level - (frames[index]! % 6))).toBeLessThanOrEqual(1);
  }
});

test('a video for WhatsApp can last 15 minutes at most', async () => {
  const path = join(await tempDir(), 'long.mp4');
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'color=s=16x16:r=1:d=902'],
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path],
  ]);
  const app = await testApp({ downloader: downloaderOf(path) });
  const id = await createReadyProject(app);
  const post = (end: number) =>
    postExport(app, id, [{ start: 0, end }], { type: 'video', videoQuality: 'whatsapp' });

  const refused = await post(901);

  expect(refused.statusCode).toBe(400);
  expect(refused.json()).toMatchObject({
    message: 'A video for WhatsApp can last 15 minutes at most',
  });
  expect(await listExports(app, id)).toEqual([]);
  expect((await post(900)).statusCode).toBe(201);
  expect(await exportEnds(app, id)).toMatchObject({
    videoQuality: 'whatsapp',
    state: { status: 'ready' },
  });
});

test('an audio Export is one MP3 with only the sound of the Segments', async () => {
  const app = await testApp({ downloader: downloaderOf(await numberedVideo()) });
  const id = await createReadyProject(app);

  const started = await postExport(app, id, spread, { type: 'audio' });

  expect(started.statusCode).toBe(201);
  const made = await exportEnds(app, id);
  const { file, response, format, streams } = await probeExport(app, id, made.id);
  const frames = framesOf(spread);
  expect(made).toMatchObject({
    type: 'audio',
    state: { status: 'ready', duration: frames.length / 25, size: response.rawPayload.length },
  });
  expect(response.headers['content-type']).toBe('audio/mpeg');
  expect(response.headers['content-disposition']).toContain('.mp3"');
  expect(format.format_name).toBe('mp3');
  expect(streams).toMatchObject([{ codec_type: 'audio', codec_name: 'mp3' }]);
  expect(await levelsIn(file, frames.length)).toEqual(frames.map((frame) => frame % 6));
});

test('a Source without sound cannot be exported as audio, and the user is told why', async () => {
  const app = await testApp({ downloader: downloaderOf(await numberedVideo({ sound: null })) });
  const id = await createReadyProject(app);

  const response = await postExport(app, id, spread, { type: 'audio' });

  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({
    message: 'This Source has no sound, so it cannot be exported as audio',
  });
  expect(await listExports(app, id)).toEqual([]);
});

test.each<[GifSize, number, number]>([
  ['small', 320, 180],
  ['medium', 480, 270],
  ['large', 640, 360],
])('a %s GIF Export is %i pixels wide and has no sound', async (gifSize, width, height) => {
  const path = join(await tempDir(), 'wide.mp4');
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=960x540:rate=25:duration=2'],
    ...['-f', 'lavfi', '-i', 'sine=duration=2', '-pix_fmt', 'yuv420p', path],
  ]);
  const app = await testApp({ downloader: downloaderOf(path) });
  const id = await createReadyProject(app);

  const segments = [
    { start: 5, end: 15 },
    { start: 30, end: 45 },
  ];
  const started = await postExport(app, id, segments, { type: 'gif', gifSize });

  expect(started.statusCode).toBe(201);
  expect(started.json()).toMatchObject({ type: 'gif', gifSize });
  const made = await exportEnds(app, id);
  const { response, format, streams } = await probeExport(app, id, made.id);
  expect(made).toMatchObject({
    type: 'gif',
    gifSize,
    state: { status: 'ready', duration: 1, size: response.rawPayload.length },
  });
  expect(response.headers['content-type']).toBe('image/gif');
  expect(response.headers['content-disposition']).toContain('.gif"');
  expect(format).toMatchObject({ format_name: 'gif', duration: '1.000000' });
  expect(streams).toMatchObject([{ codec_name: 'gif', width, height }]);
});

/** When each picture of a file goes on screen, in seconds. */
async function pictureTimes(file: string): Promise<number[]> {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-select_streams', 'v:0', '-of', 'csv=p=0'],
    ...['-show_entries', 'packet=pts_time', file],
  ]);
  return stdout.trim().split('\n').map(Number);
}

/** Exports the Segments of a `numberedVideo` as a GIF and tells what is in the file. */
async function gifOfNumbered(video: string, segments: Segment[]) {
  const app = await testApp({ downloader: downloaderOf(video) });
  const id = await createReadyProject(app);
  await postExport(app, id, segments, { type: 'gif', gifSize: 'large' });
  const made = await exportEnds(app, id);
  expect(made.state).toMatchObject({ status: 'ready' });
  const { file, format, streams } = await probeExport(app, id, made.id);
  return {
    numbers: await numbersIn(file),
    times: await pictureTimes(file),
    duration: Number(format.duration),
    streams,
  };
}

test('a GIF Export takes every other frame of the Segments, across their joins too', async () => {
  // Some Segments of a single frame, far enough from each other to be cut apart.
  const segments = [
    { start: 10, end: 13 },
    { start: 270, end: 271 },
    { start: 530, end: 531 },
    { start: 790, end: 800 },
  ];

  const made = await gifOfNumbered(await numberedVideo({ pictures: 34, sound: null }), segments);

  expect(made.numbers).toEqual([10, 12, 530, 791, 793, 795, 797, 799]);
  expect(made.times).toEqual([0, 0.08, 0.16, 0.24, 0.32, 0.4, 0.48, 0.56]);
  // 15 frames: the last picture stays for one frame only.
  expect(made.duration).toBe(0.6);
  // A small Source is not enlarged.
  expect(made.streams).toMatchObject([{ width: 128, height: 16 }]);
});

test('a GIF Export keeps the right time at 29.97 frames per second', async () => {
  const video = await numberedVideo({ frameRate: '30000/1001', pictures: 21, sound: null });

  const { times, duration } = await gifOfNumbered(video, [{ start: 0, end: 601 }]);

  expect(times).toHaveLength(301);
  for (const [index, time] of times.entries()) {
    expect(Math.abs(time - (index * 2 * 1001) / 30000)).toBeLessThanOrEqual(0.005001);
  }
  expect(duration).toBe(20.05);
});

test('a GIF Export of a single frame is a file too', async () => {
  const made = await gifOfNumbered(await numberedVideo(), [{ start: 7, end: 8 }]);

  expect(made.numbers).toEqual([7]);
  expect(made.duration).toBe(0.04);
});

test('a GIF Export without a known size is refused', async () => {
  const app = await testApp();
  const id = await createReadyProject(app);

  const response = await postExport(app, id, [{ start: 0, end: 1 }], { type: 'gif' });

  expect(response.statusCode).toBe(400);
  expect(await listExports(app, id)).toEqual([]);
});

/**
 * An ffmpeg that waits, at one step of an Export, until the test lets it go.
 * The step is told by a word in its arguments: cutting the pictures, if not said.
 */
async function heldFfmpeg(step = 'pictures-') {
  const dir = await tempDir();
  const ffmpegPath = await fakeProgram(`
    case "$*" in *${step}*)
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
  const id = await createReadyProject(app);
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
  const id = await createReadyProject(before);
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

test('Exports saved by the first versions are still listed, and can be retried', async () => {
  const dataDir = await tempDir();
  const before = await testApp({ dataDir });
  const id = await createReadyProject(before);
  await before.close();
  const dataFile = join(dataDir, 'projects', id, 'project.json');
  const segments = [{ start: 0, end: 25 }];
  const old = { type: 'video', createdAt: '2026-12-30T10:00:00.000Z', segments };
  const saved = [
    { ...old, id: 'done', file: { name: 'done.mp4', duration: 1, size: 7 }, error: null },
    { ...old, id: 'failed', file: null, error: 'The disk of the server is full' },
  ];
  const project = JSON.parse(await readFile(dataFile, 'utf8'));
  await writeFile(dataFile, JSON.stringify({ ...project, exports: saved }));
  await mkdir(join(dataDir, 'projects', id, 'exports'));
  await writeFile(join(dataDir, 'projects', id, 'exports', 'done.mp4'), 'a video');

  const after = await testApp({ dataDir });

  expect(await listExports(after, id)).toMatchObject([
    { id: 'failed', type: 'video', videoQuality: 'original', state: { status: 'failed' } },
    { id: 'done', type: 'video', videoQuality: 'original', state: { status: 'ready', duration: 1, size: 7 } },
  ]);
  const file = await after.inject(fileUrl(id, 'done'));
  expect(file.payload).toBe('a video');
  expect(file.headers['content-disposition']).toContain('.mp4"');
  await after.inject({ method: 'POST', url: `/api/projects/${id}/exports/failed/retry` });
  expect(await exportEnds(after, id)).toMatchObject({ type: 'video', state: { status: 'ready' } });
});

test.each<[string, Segment[], string]>([
  ['no Segments', [], 'There are no Segments to export'],
  ['Segments outside the Source', [{ start: 40, end: 51 }], 'A Segment must stay inside the Source'],
])('%s cannot be exported', async (_case, segments, message) => {
  const app = await testApp();
  const id = await createReadyProject(app);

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
  const { id } = await createProject(app);

  expect((await postExport(app, id, [{ start: 0, end: 1 }])).statusCode).toBe(409);
});

test('an Export of an unknown type is refused', async () => {
  const app = await testApp();
  const id = await createReadyProject(app);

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
  const id = await createReadyProject(app);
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
  const id = await createReadyProject(before);
  await postExport(before, id, [{ start: 0, end: 25 }]);
  await started();
  await before.close();

  const after = await testApp({ dataDir });

  const [interrupted] = await listExports(after, id);
  expect(interrupted!.state).toEqual({ status: 'failed', message: 'The Export was interrupted' });
  await after.inject({ method: 'POST', url: `/api/projects/${id}/exports/${interrupted!.id}/retry` });
  expect((await exportEnds(after, id)).state).toMatchObject({ status: 'ready', duration: 1 });
});

const audio: Kind = { type: 'audio' };
const gif: Kind = { type: 'gif', gifSize: 'small' };

test.each<[string, Kind, string]>([
  ['an MP3 whose sound is being cut', audio, 'sound-'],
  ['an MP3 that is being written', audio, 'libmp3lame'],
  ['a GIF whose palette is being made', gif, 'palettegen'],
  ['a GIF that is being written', gif, 'paletteuse'],
])('%s can be cancelled, leaves nothing behind and is retried as it was', async (_case, kind, step) => {
  const dataDir = await tempDir();
  const { ffmpegPath, started, letGo } = await heldFfmpeg(step);
  const app = await testApp({ dataDir, ffmpegPath });
  const id = await createReadyProject(app);
  const first = (await postExport(app, id, [{ start: 0, end: 25 }], kind)).json<Export>();
  const second = (await postExport(app, id, [{ start: 0, end: 50 }], kind)).json<Export>();
  await started();
  expect(await listExports(app, id)).toMatchObject([
    { ...kind, state: { status: 'waiting' } },
    { ...kind, state: { status: 'running' } },
  ]);

  const post = (made: Export, action: string) =>
    app.inject({ method: 'POST', url: `/api/projects/${id}/exports/${made.id}/${action}` });
  for (const made of [second, first]) {
    const cancelled = await post(made, 'cancel');
    expect(cancelled.json()).toEqual({ ...made, state: { status: 'cancelled' } });
  }

  expect(await readdir(join(dataDir, 'projects', id))).not.toContain('exports');
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);

  await letGo();
  for (const made of [second, first]) expect((await post(made, 'retry')).json()).toMatchObject(kind);
  await vi.waitFor(
    async () =>
      expect(await listExports(app, id)).toMatchObject([
        { ...kind, id: second.id, state: { status: 'ready', duration: 2 } },
        { ...kind, id: first.id, state: { status: 'ready', duration: 1 } },
      ]),
    { timeout: 4000 },
  );
  const { format } = await probeExport(app, id, first.id);
  expect(format.format_name).toBe(kind.type === 'gif' ? 'gif' : 'mp3');
});

test.each<[string, Kind, string]>([
  ['MP3', audio, 'libmp3lame'],
  ['GIF', gif, 'palettegen'],
])('a %s cut short by a stop of the server is retried as it was', async (_case, kind, step) => {
  const dataDir = await tempDir();
  const { ffmpegPath, started } = await heldFfmpeg(step);
  const before = await testApp({ dataDir, ffmpegPath });
  const id = await createReadyProject(before);
  await postExport(before, id, [{ start: 0, end: 25 }], kind);
  await started();
  await before.close();

  const after = await testApp({ dataDir });

  const [interrupted] = await listExports(after, id);
  expect(interrupted).toMatchObject({ ...kind, state: { message: 'The Export was interrupted' } });
  await after.inject({ method: 'POST', url: `/api/projects/${id}/exports/${interrupted!.id}/retry` });
  expect(await exportEnds(after, id)).toMatchObject({
    ...kind,
    state: { status: 'ready', duration: 1 },
  });
});

test('deleting an Export removes its file and leaves the others', async () => {
  const dataDir = await tempDir();
  const app = await testApp({ dataDir });
  const id = await createReadyProject(app);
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

test('an Export whose end cannot be recorded leaves no file', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const dataDir = await tempDir();
  const { ffmpegPath, started, letGo } = await heldFfmpeg();
  const app = await testApp({ dataDir, ffmpegPath });
  const id = await createReadyProject(app);
  const { id: exportId } = (await postExport(app, id, [{ start: 0, end: 5 }])).json<Export>();
  await started();
  // In the way of the data file's next version.
  const inTheWay = join(dataDir, 'projects', id, 'project.json.new');
  await mkdir(inTheWay);
  await letGo();

  expect((await exportEnds(app, id)).state).toMatchObject({ status: 'failed' });

  const files = () => readdir(join(dataDir, 'projects', id, 'exports'));
  expect(await files()).toEqual([]);
  await rmdir(inTheWay);
  const url = `/api/projects/${id}/exports/${exportId}`;
  expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(204);
  expect(await files()).toEqual([]);
});

test('a file whose Export a killed server had not recorded yet is gone at the next start', async () => {
  const dataDir = await tempDir();
  const before = await testApp({ dataDir });
  const id = await createReadyProject(before);
  await postExport(before, id, [{ start: 0, end: 5 }]);
  const kept = await exportEnds(before, id);
  await postExport(before, id, [{ start: 0, end: 5 }]);
  const unrecorded = await exportEnds(before, id);
  await before.close();
  // The data file as it was a moment before the end of the second one.
  const dataFile = join(dataDir, 'projects', id, 'project.json');
  const project = JSON.parse(await readFile(dataFile, 'utf8'));
  project.exports[1].file = null;
  await writeFile(dataFile, JSON.stringify(project));
  const folder = join(dataDir, 'projects', id, 'exports');
  await writeFile(join(folder, 'notes.txt'), 'by the user');

  const after = await testApp({ dataDir });

  expect(await listExports(after, id)).toMatchObject([
    { id: unrecorded.id, state: { status: 'failed', message: 'The Export was interrupted' } },
    { id: kept.id, state: { status: 'ready' } },
  ]);
  expect((await readdir(folder)).sort()).toEqual([`${kept.id}.mp4`, 'notes.txt'].sort());
});

test.each([
  ['the Export', (id: string, exportId: string) => `/api/projects/${id}/exports/${exportId}`],
  ['its Project', (id: string) => `/api/projects/${id}`],
])('deleting %s stops the Export that is being made', async (_case, urlOf) => {
  const dataDir = await tempDir();
  const { ffmpegPath, started } = await heldFfmpeg();
  const app = await testApp({ dataDir, ffmpegPath });
  const id = await createReadyProject(app);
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
  const id = await createReadyProject(app);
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
