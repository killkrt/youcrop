import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import type { Project } from '../shared/project.ts';
import { fakeProgram, sampleVideo, tempDir, testApp } from './testing.ts';
import { ytDlpDownloader } from './yt-dlp.ts';

const link = 'https://videos.example/watch/1';

/** The app on a fake yt-dlp that runs `script`. */
async function appWith(script: string) {
  const downloader = ytDlpDownloader({
    ytDlpPath: await fakeProgram(script),
    ffmpegPath: 'ffmpeg',
  });
  return testApp({ downloader });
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
  ['a vertical video is measured across', [{ ...h264, width: 1080, height: 1920 }], [1080], 1080],
  ['only sizes above 1080p', [{ ...vp9, width: 3840, height: 2160 }], [2160], 2160],
  ['a plain file of unknown size', [{ ext: 'mp4' }], [null], null],
])('qualities of %s', async (_case, formats, qualities, defaultQuality) => {
  const app = await appWithVideo({ _type: 'video', title: 'Clip', formats });

  expect((await lookUp(app)).json()).toMatchObject({ link, qualities, defaultQuality });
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
  const downloader = ytDlpDownloader({ ytDlpPath: '/nonexistent/yt-dlp', ffmpegPath: 'ffmpeg' });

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
