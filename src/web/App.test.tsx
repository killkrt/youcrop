import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { ServerStatus } from '../shared/status.ts';
import { App } from './App.tsx';
import { fakeServer } from './testing.ts';

function serverAnswers(status: ServerStatus) {
  fakeServer({ 'GET /api/status': status, 'GET /api/projects': [] });
}

test('the page shows the app name and the status of the server', async () => {
  serverAnswers({ ytDlpVersion: '2026.12.12', ffmpegVersion: '8.1.2', cookies: 'none' });

  render(<App />);

  expect(screen.getByRole('heading', { name: 'youcrop' })).toBeVisible();
  expect(await screen.findByText('Server connected')).toBeVisible();
  expect(screen.getByText('yt-dlp 2026.12.12')).toBeVisible();
  expect(screen.getByText('ffmpeg 8.1.2')).toBeVisible();
});

test('the page says which program is missing on the server', async () => {
  serverAnswers({ ytDlpVersion: null, ffmpegVersion: '8.1.2', cookies: 'none' });

  render(<App />);

  expect(await screen.findByText('yt-dlp not found')).toBeVisible();
  expect(screen.getByText('ffmpeg 8.1.2')).toBeVisible();
});

test.each([
  ['none', 'No cookies file'],
  ['loaded', 'Cookies file loaded'],
  ['unusable', 'Cookies file cannot be used'],
] as const)('the page tells about the cookies file: %s', async (cookies, text) => {
  serverAnswers({ ytDlpVersion: '2026.12.12', ffmpegVersion: '8.1.2', cookies });

  render(<App />);

  expect(await screen.findByText(text)).toBeVisible();
});

test.each([
  ['the network fails', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ['the server answers with an error', async () => new Response('Bad gateway', { status: 502 })],
])('the page says the server cannot be reached when %s', async (_case, answer) => {
  vi.stubGlobal('fetch', answer);

  render(<App />);

  expect(await screen.findByText('Cannot reach the server')).toBeVisible();
});
