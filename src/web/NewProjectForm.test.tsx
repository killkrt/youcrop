import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from './App.tsx';
import { failure, fakeServer, projectWith, readyCopy } from './testing.ts';

const link = 'https://videos.example/watch/1';
const video = {
  link,
  title: 'Surfing at dawn',
  qualities: [1440, 1080, 720],
  defaultQuality: 1080,
  existingProjectId: null,
};
const status = { ytDlpVersion: '2026.12.12', ffmpegVersion: '8.1.2' };

beforeEach(() => window.history.replaceState(null, '', '/'));

async function pasteLink(text: string) {
  render(<App />);
  await userEvent.click(screen.getByLabelText('Video link'));
  await userEvent.paste(text);
}

test('pasting a link shows its qualities, with the best up to 1080p chosen', async () => {
  fakeServer({ 'GET /api/status': status, 'POST /api/links': video });

  await pasteLink(link);

  expect(await screen.findByText('Surfing at dawn')).toBeVisible();
  const quality = screen.getByLabelText('Source quality');
  expect(quality).toHaveDisplayValue('1080p');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    '1440p',
    '1080p',
    '720p',
  ]);
});

test('creating the Project opens its page, which shows the download', async () => {
  const create = vi.fn(() => projectWith({ status: 'downloading', progress: null }));
  fakeServer({
    'GET /api/status': status,
    'POST /api/links': video,
    'POST /api/projects': create,
    'GET /api/projects/p1': projectWith({ status: 'downloading', progress: 0.42 }),
  });
  await pasteLink(link);

  await userEvent.selectOptions(await screen.findByLabelText('Source quality'), '720p');
  await userEvent.click(screen.getByRole('button', { name: 'Create Project' }));

  expect(await screen.findByRole('heading', { name: 'Surfing at dawn' })).toBeVisible();
  expect(await screen.findByText('Downloading the Source: 42%')).toBeVisible();
  expect(create).toHaveBeenCalledWith({ link, quality: 720 });
  expect(window.location.pathname).toBe('/projects/p1');
});

test('a video of unknown size offers its only quality', async () => {
  const create = vi.fn(() => projectWith({ status: 'downloading', progress: null }));
  fakeServer({
    'POST /api/links': { ...video, qualities: [null], defaultQuality: null },
    'POST /api/projects': create,
  });
  await pasteLink(link);

  expect(await screen.findByLabelText('Source quality')).toHaveDisplayValue('Original');
  await userEvent.click(screen.getByRole('button', { name: 'Create Project' }));

  await vi.waitFor(() => expect(create).toHaveBeenCalledWith({ link, quality: null }));
});

test('a link that cannot be used shows the reason', async () => {
  fakeServer({ 'GET /api/status': status, 'POST /api/links': failure(422, 'Video unavailable') });

  await pasteLink(link);

  expect(await screen.findByText('Video unavailable')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Create Project' })).not.toBeInTheDocument();
});

test('text that is not a link is not looked up', async () => {
  fakeServer({ 'GET /api/status': status, 'POST /api/links': video });

  await pasteLink('surfing');

  expect(screen.getByText('Paste a link that starts with http:// or https://')).toBeVisible();
});

test('a link that belongs to a Project warns, and can open that Project', async () => {
  fakeServer({
    'POST /api/links': { ...video, existingProjectId: 'p1' },
    'GET /api/projects/p1': projectWith(readyCopy),
  });
  await pasteLink(link);
  expect(await screen.findByText('This video already has a Project')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Create Project' })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Open the existing Project' }));

  expect(await screen.findByLabelText('Source player')).toBeInTheDocument();
  expect(window.location.pathname).toBe('/projects/p1');
});

test('a link that belongs to a Project can still make a new one', async () => {
  const create = vi.fn(() => projectWith({ status: 'downloading', progress: null }));
  fakeServer({
    'POST /api/links': { ...video, existingProjectId: 'p0' },
    'POST /api/projects': create,
  });
  await pasteLink(link);

  await userEvent.click(await screen.findByRole('button', { name: 'Create a new Project' }));
  expect(create).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Create Project' }));

  await vi.waitFor(() => expect(window.location.pathname).toBe('/projects/p1'));
  expect(create).toHaveBeenCalledWith({ link, quality: 1080 });
});
