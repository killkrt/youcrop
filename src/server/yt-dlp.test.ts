import { access, chmod, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import type { Project } from '../shared/project.ts';
import { fakeProgram, sampleVideo, tempDir, testApp } from './testing.ts';
import { ytDlpDownloader } from './yt-dlp.ts';

const link = 'https://videos.example/watch/1';

/** The app on a fake yt-dlp that runs `script`. */
async function appWith(script: string, options: { cookiesFile?: string; dataDir?: string } = {}) {
  const { cookiesFile = null, dataDir = await tempDir() } = options;
  const downloader = ytDlpDownloader({
    ytDlpPath: await fakeProgram(script),
    ffmpegPath: 'ffmpeg',
    cookiesFile,
  });
  return testApp({ downloader, cookiesFile, dataDir });
}

/** The app on a fake yt-dlp that answers a lookup with `info`. */
async function appWithVideo(info: object, script = '') {
  const path = join(await tempDir(), 'info.json');
  await writeFile(path, JSON.stringify(info));
  return appWith(`case " $* " in *" -J "*) cat '${path}'; exit;; esac\n${script}`);
}

async function lookUp(app: Awaited<ReturnType<typeof testApp>>) {
  return app.inject({ method: 'POST', url: '/api/links', payload: { link } });
}

const h264 = { vcodec: 'avc1.640028', acodec: 'none' };
const vp9 = { vcodec: 'vp9', acodec: 'none' };
const av1 = { vcodec: 'av01.0.16M.08', acodec: 'none' };

test('the qualities are the picture sizes that browsers can play, best first', async () => {
  const app = await appWithVideo({
    _type: 'video',
    title: 'Surfing at dawn',
    webpage_url: 'https://videos.example/canonical',
    formats: [
      { vcodec: 'none', acodec: 'none', width: 320, height: 180, ext: 'mhtml' },
      { vcodec: null, acodec: null },
      { vcodec: 'none', acodec: 'mp4a.40.2' },
      { ...h264, width: 1280, height: 720 },
      { ...vp9, width: 1280, height: 720 },
      { ...h264, width: 1920, height: 1080 },
      { ...vp9, width: 2560, height: 1440 },
      { ...av1, width: 7680, height: 4320 },
    ],
  });

  expect((await lookUp(app)).json()).toEqual({
    link: 'https://videos.example/canonical',
    title: 'Surfing at dawn',
    qualities: [1440, 1080, 720],
    defaultQuality: 1080,
    existingProjectId: null,
  });
});

test.each([
  ['a vertical video', [{ ...h264, width: 1080, height: 1920 }], [1080], 1080],
  ['a 4:3 video', [{ ...h264, width: 1440, height: 1080 }], [1080], 1080],
  // The real sizes of https://www.youtube.com/watch?v=eRsGyueVLvQ.
  ['a wide video', [256, 426, 640, 854, 1280, 1920, 2048].map((width, index) => ({ ...vp9, width, height: [128, 182, 272, 364, 546, 818, 872][index] })), [1152, 1080, 720, 480, 360, 240, 144], 1080],
  ['a wide video larger than 1080p', [{ ...vp9, width: 2560, height: 1072 }, { ...h264, width: 1920, height: 804 }], [1440, 1080], 1080],
  ['a video of unknown width', [{ ...h264, height: 720 }], [720], 720],
  ['only sizes above 1080p', [{ ...vp9, width: 3840, height: 2160 }], [2160], 2160],
  ['a plain file of unknown size', [{ ext: 'mp4' }], [null], null],
])('qualities of %s', async (_case, formats, qualities, defaultQuality) => {
  const app = await appWithVideo({ _type: 'video', title: 'Clip', formats });

  expect((await lookUp(app)).json()).toMatchObject({ link, qualities, defaultQuality });
});

/** Whether yt-dlp would take a format with a filter such as `bv*[height=720][width<=?1280]`. */
function passes(format: Record<string, unknown>, filter: string): boolean {
  return [...filter.matchAll(/\[(\w+)(<=|>=|<|>|=|~=)(\?)?([^\]]+)\]/g)].every(
    ([, field, operator, orUnknown, value]) => {
      const actual = format[field!];
      if (actual === undefined) return orUnknown !== undefined;
      if (operator === '~=') return new RegExp(value!.slice(1, -1)).test(String(actual));
      const difference = Number(actual) - Number(value);
      if (operator === '=') return difference === 0;
      return (operator!.includes('=') && difference === 0) || (operator![0] === '<' ? difference < 0 : difference > 0);
    },
  );
}

/** The name of a size, then its width and height. */
const sizes: [number, number | undefined, number][] = [
  [1440, 2560, 1072],
  [1152, 2048, 872],
  [1080, 1920, 818],
  [720, 1280, 546],
  [480, 854, 364],
  [144, 256, 128],
  [1080, 1920, 1080],
  [720, 1280, 720],
  [480, 854, 480],
  [1080, 1440, 1080],
  [480, 640, 480],
  [1080, 1080, 1080],
  [1080, 1080, 1920],
  [480, 480, 854],
  [1080, 818, 1920],
  [360, undefined, 360],
];

test.each(sizes)('of the quality %i, as in %s x %i, the download takes all formats and no other', async (name, width, height) => {
  const seen = join(await tempDir(), 'selector');
  const app = await appWithVideo(
    { _type: 'video', title: 'Clip', formats: [{ ...h264, width, height }] },
    `while [ $# -gt 0 ]; do [ "$1" = -f ] && printf %s "$2" > '${seen}.new'; shift; done
    mv '${seen}.new' '${seen}'; exit 1`,
  );
  const { qualities } = (await lookUp(app)).json();
  expect(qualities).toEqual([name]);

  await app.inject({ method: 'POST', url: '/api/projects', payload: { link, quality: name } });

  const selector = await vi.waitFor(() => readFile(seen, 'utf8'));
  const taken = sizes.filter(([, width, height]) =>
    selector.split('/').some((filter) => passes({ ...h264, width, height }, filter)),
  );
  expect(taken).toEqual(sizes.filter(([other]) => other === name));
});

test.each([
  ['a playlist', { _type: 'playlist' }, 'This link is a playlist; paste the link of one video'],
  ['a live video', { _type: 'video', live_status: 'is_live' }, 'This video is live; try again once the broadcast is over'],
  ['a video without playable formats', { _type: 'video', formats: [{ ...av1, width: 7680, height: 4320 }] }, 'This video has no format that browsers can play'],
])('%s is refused with the reason', async (_case, info, message) => {
  const response = await lookUp(await appWithVideo({ title: 'Clip', ...info }));

  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ message });
});

test('the reason yt-dlp gives is shown without its technical parts', async () => {
  const app = await appWith(`
    echo 'WARNING: [youtube] something harmless' >&2
    echo 'ERROR: [youtube] abc123: Private video. Please sign in. Use --cookies-from-browser or --cookies for the authentication. See  https://github.com/x' >&2
    echo null
    exit 1`);

  const response = await lookUp(app);

  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ message: 'Private video. Please sign in.' });
});

test('a missing yt-dlp is reported as such', async () => {
  const downloader = ytDlpDownloader({ ytDlpPath: '/nonexistent/yt-dlp', ffmpegPath: 'ffmpeg', cookiesFile: null });

  const response = await lookUp(await testApp({ downloader }));

  expect(response.json()).toMatchObject({ message: 'yt-dlp cannot be run on the server' });
});

const twoFormats = {
  _type: 'video',
  title: 'Surfing at dawn',
  formats: [{ ...h264, width: 1280, height: 720 }],
};

/** Shell lines that find the folder yt-dlp was told to write to. */
const findFolder = `
  while [ $# -gt 0 ]; do [ "$1" = -P ] && dir="$2"; last="$1"; shift; done`;

async function createProject(app: Awaited<ReturnType<typeof testApp>>): Promise<Project> {
  const payload = { link, quality: 720 };
  return (await app.inject({ method: 'POST', url: '/api/projects', payload })).json();
}

async function copyOf(app: Awaited<ReturnType<typeof testApp>>, { id }: Project) {
  return (await app.inject(`/api/projects/${id}`)).json<Project>().source.copy;
}

test('a download counts picture and sound as one progress, then hands over the file', async () => {
  const dir = await tempDir();
  await writeFile(join(dir, 'sample.mp4'), await sampleVideo());
  // Picture 300 bytes, sound 100: half of the sound done is 350 of 400.
  const app = await appWithVideo(
    twoFormats,
    `${findFolder}
    echo 'PLAN [{"format_id":"136","filesize":300},{"format_id":"140","filesize":100}]'
    echo 'DL {"downloaded_bytes":300,"total_bytes":300} "136"'
    echo 'DL {"downloaded_bytes":50,"total_bytes":100} "140"'
    until [ -e '${dir}/go' ]; do sleep 0.02; done
    [ "$last" = '${link}' ] && cp '${dir}/sample.mp4' "$dir/source.mp4"
    echo "FILE \\"$dir/source.mp4\\""`,
  );

  const project = await createProject(app);

  await vi.waitFor(async () =>
    expect(await copyOf(app, project)).toEqual({ status: 'downloading', progress: 0.875 }),
  );
  await writeFile(join(dir, 'go'), '');
  await vi.waitFor(async () =>
    expect(await copyOf(app, project)).toMatchObject({ status: 'ready', media: { duration: 2 } }),
  );
});

test('a download in fragments of unknown size still shows progress', async () => {
  const app = await appWithVideo(
    twoFormats,
    `echo 'PLAN NA'
    echo 'DL {"downloaded_bytes":900,"total_bytes_estimate":1000,"fragment_index":1,"fragment_count":4} "hls"'
    sleep 5`,
  );

  const project = await createProject(app);

  await vi.waitFor(async () =>
    expect(await copyOf(app, project)).toEqual({ status: 'downloading', progress: 0.25 }),
  );
});

test('stopping the server stops yt-dlp and the programs it started', async () => {
  const dir = await tempDir();
  const app = await appWithVideo(
    twoFormats,
    `sh -c 'echo $$ > "${dir}/pid"; while :; do sleep 0.05; done' &
    wait`,
  );
  await createProject(app);
  await vi.waitFor(() => access(join(dir, 'pid')));
  const pid = Number(await vi.waitFor(() => readFile(join(dir, 'pid'), 'utf8')));

  await app.close();

  await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow('ESRCH'));
});

test.each([
  ['downloading', `echo 'ERROR: unable to write data: [Errno 28] No space left on device' >&2`],
  ['joining picture and sound', `echo 'ERROR: Postprocessing: Error opening output files: No space left on device' >&2`],
  ['saving the cookies', `echo 'OSError: [Errno 28] No space left on device' >&2`],
])('a disk that fills up while yt-dlp is %s is told as such', async (_case, script) => {
  const app = await appWithVideo(twoFormats, `${script}; exit 1`);

  const project = await createProject(app);

  await vi.waitFor(async () =>
    expect(await copyOf(app, project)).toEqual({
      status: 'failed',
      message: 'The disk of the server is full',
    }),
  );
});

const cookies = `# Netscape HTTP Cookie File
.videos.example\tTRUE\t/\tTRUE\t0\tsession\tmade-up-secret
`;

/** A cookies file that, like the one mounted in the container, cannot be written. */
async function cookiesFileWith(content: string): Promise<string> {
  const path = join(await tempDir(), 'cookies.txt');
  await writeFile(path, content);
  await chmod(path, 0o444);
  return path;
}

/** Shell lines that find the cookies file yt-dlp was told to use, if any. */
const findCookies = `
  for arg; do [ "$previous" = --cookies ] && cookies="$arg"; previous="$arg"; done`;

test('yt-dlp works on a private copy of the cookies file, gone when it ends', async () => {
  const seen = await tempDir();
  const dataDir = await tempDir();
  const cookiesFile = await cookiesFileWith(cookies);
  // yt-dlp writes the file again when it ends.
  const app = await appWith(
    `${findCookies}
    cp "$cookies" '${seen}/content'
    ls -l "$cookies" | cut -c1-10 > '${seen}/mode'
    echo rewritten > "$cookies" || exit 1
    echo '{"_type":"video","title":"Clip","formats":[{"ext":"mp4"}]}'`,
    { cookiesFile, dataDir },
  );

  expect((await lookUp(app)).statusCode).toBe(200);

  expect(await readFile(join(seen, 'content'), 'utf8')).toBe(cookies);
  expect(await readFile(join(seen, 'mode'), 'utf8')).toBe('-rw-------\n');
  expect(await readFile(cookiesFile, 'utf8')).toBe(cookies);
  expect(await readdir(join(dataDir, '.youcrop-tmp'))).toEqual([]);
});

test.each([
  ['there is none', async () => undefined],
  ['its place is taken by an empty device', async () => '/dev/null'],
  ['the configured path is empty', async () => join(await tempDir(), 'missing.txt')],
  ['it is not a cookies file', () => cookiesFileWith('{"session":"made-up-secret"}')],
])('yt-dlp runs without cookies when %s', async (_case, cookiesFile) => {
  const app = await appWith(
    `case " $* " in *" --cookies "*) exit 1;; esac
    echo '{"_type":"video","title":"Clip","formats":[{"ext":"mp4"}]}'`,
    { cookiesFile: await cookiesFile() },
  );

  expect((await lookUp(app)).statusCode).toBe(200);
});

const hint = 'Use --cookies-from-browser or --cookies for the authentication. See  https://github.com/x';
const noCookies =
  'To download it, give youcrop a cookies file: set YOUCROP_COOKIES as explained in docs/cookies.md';

test.each([
  ['proof of not being a bot', `Sign in to confirm you’re not a bot. ${hint}`, `The site asks for a sign-in, to check that you are not a bot. ${noCookies}`],
  ['an age check', `Sign in to confirm your age. This video may be inappropriate for some users. ${hint}`, `The site asks for a sign-in, to check your age. ${noCookies}`],
  ['an account', `This video is only available for registered users. ${hint}`, `The site asks for a sign-in. ${noCookies}`],
])('a site that wants %s points to the cookies file', async (_case, error, message) => {
  const app = await appWith(`echo 'ERROR: [youtube] abc123: ${error}' >&2; exit 1`);

  expect((await lookUp(app)).json()).toMatchObject({ message });
});

test.each([
  ['has been loaded', cookies, 'The site asks for a sign-in, to check your age. The cookies file did not help: its cookies may have expired, so export them again as explained in docs/cookies.md'],
  ['cannot be used', 'not cookies', 'The site asks for a sign-in, to check your age. The cookies file cannot be used: see docs/cookies.md for what it must look like'],
])('a sign-in asked when the cookies file %s says so', async (_case, content, message) => {
  const app = await appWith(
    `echo 'ERROR: [youtube] abc123: Sign in to confirm your age. ${hint}' >&2; exit 1`,
    { cookiesFile: await cookiesFileWith(content) },
  );

  expect((await lookUp(app)).json()).toMatchObject({ message });
});

test('a cookie that yt-dlp complains about is neither shown nor logged', async () => {
  const log = (['log', 'info', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
  const app = await appWith(
    `echo "WARNING: skipping cookie file entry due to invalid length 1: 'made-up-secret'" >&2
    exit 1`,
    { cookiesFile: await cookiesFileWith(cookies) },
  );

  const response = await lookUp(app);

  expect(response.statusCode).toBe(422);
  expect(response.body).not.toContain('made-up-secret');
  expect(JSON.stringify(log.map((spy) => spy.mock.calls))).not.toContain('made-up-secret');
});
