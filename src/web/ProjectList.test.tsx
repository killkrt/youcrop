import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import type { ListedProject } from '../shared/project.ts';
import { App } from './App.tsx';
import { failure, fakeServer, projectWith, readyCopy } from './testing.ts';

beforeEach(() => window.history.replaceState(null, '', '/'));

function listed(changes: Partial<ListedProject> = {}): ListedProject {
  return { ...projectWith(readyCopy), diskSpace: 1000, hasThumbnail: true, ...changes };
}

/** The entry of the list with this title. */
async function entry(title: string): Promise<HTMLElement> {
  const link = await screen.findByRole('link', { name: new RegExp(title) });
  return link.closest('li')!;
}

test('the home page lists the Projects with thumbnail, duration and disk space', async () => {
  const media = { duration: 3725.4, frameRate: 25, width: 320, height: 180, hasAudio: true };
  const { source } = projectWith({ status: 'ready', media });
  fakeServer({
    'GET /api/projects': [
      listed({ diskSpace: 340_000 }),
      listed({ id: 'p2', title: 'Night ride', source, diskSpace: 1_234_000_000 }),
    ],
  });

  render(<App />);

  const first = await entry('Surfing at dawn');
  expect(first).toHaveTextContent('0:02');
  expect(first).toHaveTextContent('340 kB');
  expect(first.querySelector('img')).toHaveAttribute('src', '/api/projects/p1/thumbnail');
  const second = await entry('Night ride');
  expect(second).toHaveTextContent('1:02:05');
  expect(second).toHaveTextContent('1.2 GB');
});

test('without Projects the page says so', async () => {
  fakeServer({ 'GET /api/projects': [] });

  render(<App />);

  expect(await screen.findByText('No Projects yet')).toBeVisible();
});

test('clicking a Project opens it', async () => {
  fakeServer({
    'GET /api/projects': [listed()],
    'GET /api/projects/p1': projectWith(readyCopy),
  });
  render(<App />);

  await userEvent.click(await screen.findByRole('link', { name: /Surfing at dawn/ }));

  expect(await screen.findByLabelText('Source player')).toBeInTheDocument();
  expect(window.location.pathname).toBe('/projects/p1');
});

test('a Project without a Source copy tells why, and has no thumbnail', async () => {
  const none = { diskSpace: 300, hasThumbnail: false };
  const { source: downloading } = projectWith({ status: 'downloading', progress: 0.42 });
  const { source: failed } = projectWith({ status: 'failed', message: 'Video unavailable' });
  let projects = [
    listed({ ...none, source: downloading }),
    listed({ ...none, id: 'p2', title: 'Night ride', source: failed }),
  ];
  fakeServer({ 'GET /api/projects': () => projects });

  render(<App />);

  const first = await entry('Surfing at dawn');
  expect(first).toHaveTextContent('Downloading: 42% · 0.3 kB');
  expect(first.querySelector('img')).toBeNull();
  expect(await entry('Night ride')).toHaveTextContent('Download failed');

  // The list follows the download to its end.
  projects = [listed()];
  await waitFor(async () => expect(await entry('Surfing at dawn')).toHaveTextContent('0:02'), {
    timeout: 3000,
  });
});

test('the list tells which downloads wait and which were cancelled, and follows them', async () => {
  const none = { diskSpace: 300, hasThumbnail: false };
  const { source: waiting } = projectWith({ status: 'waiting' });
  const { source: cancelled } = projectWith({ status: 'cancelled' });
  let projects = [
    listed({ ...none, source: waiting }),
    listed({ ...none, id: 'p2', title: 'Night ride', source: cancelled }),
  ];
  fakeServer({ 'GET /api/projects': () => projects });

  render(<App />);

  expect(await entry('Surfing at dawn')).toHaveTextContent('Waiting to download');
  expect(await entry('Night ride')).toHaveTextContent('Download cancelled');

  projects = [listed()];
  await waitFor(async () => expect(await entry('Surfing at dawn')).toHaveTextContent('0:02'), {
    timeout: 3000,
  });
});

test('a Project is deleted only after a confirmation', async () => {
  let projects = [listed(), listed({ id: 'p2', title: 'Night ride' })];
  const remove = vi.fn(() => {
    projects = projects.filter((project) => project.id !== 'p1');
    return new Response(null, { status: 204 });
  });
  fakeServer({ 'GET /api/projects': () => projects, 'DELETE /api/projects/p1': remove });
  render(<App />);
  const project = within(await entry('Surfing at dawn'));

  await userEvent.click(project.getByRole('button', { name: 'Delete' }));
  await userEvent.click(project.getByRole('button', { name: 'Cancel' }));
  expect(remove).not.toHaveBeenCalled();

  await userEvent.click(project.getByRole('button', { name: 'Delete' }));
  expect(project.getByText('Delete this Project and all its files?')).toBeVisible();
  expect(remove).not.toHaveBeenCalled();
  await userEvent.click(project.getByRole('button', { name: 'Yes, delete' }));

  await waitFor(() => expect(screen.queryByText('Surfing at dawn')).not.toBeInTheDocument());
  expect(remove).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Night ride')).toBeVisible();
});

test('a Project that could not be deleted stays, with the reason', async () => {
  fakeServer({
    'GET /api/projects': [listed()],
    'DELETE /api/projects/p1': failure(500, 'The disk is read-only'),
  });
  render(<App />);
  const project = within(await entry('Surfing at dawn'));

  await userEvent.click(project.getByRole('button', { name: 'Delete' }));
  await userEvent.click(project.getByRole('button', { name: 'Yes, delete' }));

  expect(await project.findByRole('alert')).toHaveTextContent('The disk is read-only');
  expect(screen.getByText('Surfing at dawn')).toBeVisible();
});

test('a list that cannot be read says so and leaves the form usable', async () => {
  fakeServer({ 'GET /api/projects': failure(500, 'The disk is gone') });

  render(<App />);

  expect(await screen.findByText('The Projects cannot be shown: The disk is gone')).toBeVisible();
  expect(screen.getByLabelText('Video link')).toBeVisible();
});
