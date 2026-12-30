import { expect, test, vi } from 'vitest';
import { DownloadError } from './downloader.ts';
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
  });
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
