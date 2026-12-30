import { expect, test, vi } from 'vitest';
import { DownloadError, type Downloader } from './downloader.ts';
import { fakeDownloader, testApp } from './testing.ts';

test('a link shows the video it leads to and the qualities to choose from', async () => {
  const app = await testApp();

  const response = await app.inject({
    method: 'POST',
    url: '/api/links',
    payload: { link: 'https://videos.example/short/1' },
  });

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({
    link: 'https://videos.example/watch/1',
    title: 'Surfing at dawn',
    qualities: [1440, 1080, 720],
    defaultQuality: 1080,
    existingProjectId: null,
  });
});

test('a link to the video of a Project names that Project, however it is written', async () => {
  const app = await testApp();
  const post = async (url: string, payload: object) =>
    (await app.inject({ method: 'POST', url, payload })).json();
  const lookUp = () => post('/api/links', { link: 'https://videos.example/short/1' });
  const create = () =>
    post('/api/projects', { link: 'https://videos.example/watch/1?from=mail', quality: 720 });

  const { id } = await create();
  expect(await lookUp()).toMatchObject({ existingProjectId: id });

  // The newest one, when there are more.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const { id: newer } = await create();
  expect(await lookUp()).toMatchObject({ existingProjectId: newer });
});

test('a link to another video than those of the Projects names none', async () => {
  const inspect: Downloader['inspect'] = async (link, options) => ({
    ...(await fakeDownloader().inspect(link, options)),
    link,
  });
  const app = await testApp({ downloader: fakeDownloader({ inspect }) });
  const payload = { link: 'https://videos.example/watch/1', quality: 720 };
  await app.inject({ method: 'POST', url: '/api/projects', payload });

  const response = await app.inject({
    method: 'POST',
    url: '/api/links',
    payload: { link: 'https://videos.example/watch/2' },
  });

  expect(response.json()).toMatchObject({ existingProjectId: null });
});

test.each([
  ['an option of the downloader', '--exec=touch /tmp/owned'],
  ['a file on the server', 'file:///etc/passwd'],
  ['plain text', 'surfing'],
  ['nothing', undefined],
])('%s is refused before it reaches the downloader', async (_case, link) => {
  const inspect = vi.fn(fakeDownloader().inspect);
  const app = await testApp({ downloader: fakeDownloader({ inspect }) });

  const response = await app.inject({ method: 'POST', url: '/api/links', payload: { link } });

  expect(response.statusCode).toBe(400);
  expect(inspect).not.toHaveBeenCalled();
});

test('a link without a usable video is answered with the reason', async () => {
  const inspect = async () => {
    throw new DownloadError('Video unavailable');
  };
  const app = await testApp({ downloader: fakeDownloader({ inspect }) });

  const response = await app.inject({
    method: 'POST',
    url: '/api/links',
    payload: { link: 'https://videos.example/watch/gone' },
  });

  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ message: 'Video unavailable' });
});
