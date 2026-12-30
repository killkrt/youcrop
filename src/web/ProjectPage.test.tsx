import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import type { Project } from '../shared/project.ts';
import { App } from './App.tsx';
import { failure, fakeServer, projectWith, readyCopy } from './testing.ts';

beforeEach(() => window.history.replaceState(null, '', '/projects/p1'));

test('the page follows the download, then plays the server copy', async () => {
  let project: Project = projectWith({ status: 'downloading', progress: 0.42 });
  fakeServer({ 'GET /api/projects/p1': () => project });

  render(<App />);

  expect(await screen.findByText('Downloading the Source: 42%')).toBeVisible();
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '0.42');

  project = projectWith(readyCopy);

  const player = await screen.findByLabelText('Source player', undefined, { timeout: 3000 });
  expect(player).toHaveAttribute('src', '/api/projects/p1/source');
  expect(player).toHaveAttribute('controls');
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
});

test('a failed download shows the reason and can be retried', async () => {
  let project: Project = projectWith({ status: 'failed', message: 'Video unavailable' });
  fakeServer({
    'GET /api/projects/p1': () => project,
    'POST /api/projects/p1/download': () => {
      project = projectWith({ status: 'downloading', progress: null });
      return project;
    },
  });
  render(<App />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Video unavailable');

  await userEvent.click(screen.getByRole('button', { name: 'Retry the download' }));

  expect(await screen.findByText('Downloading the Source…')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a lost connection is told, and the page recovers on its own', async () => {
  let online = false;
  fakeServer({
    'GET /api/projects/p1': () => {
      if (!online) throw new TypeError('Failed to fetch');
      return projectWith(readyCopy);
    },
  });
  render(<App />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');

  online = true;

  expect(
    await screen.findByLabelText('Source player', undefined, { timeout: 3000 }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a Project that does not exist says so and leads home', async () => {
  fakeServer({ 'GET /api/projects/p1': failure(404, 'This Project does not exist') });
  render(<App />);
  expect(await screen.findByRole('alert')).toHaveTextContent('This Project does not exist');

  await userEvent.click(screen.getByRole('link', { name: 'youcrop' }));

  expect(screen.getByLabelText('Video link')).toBeVisible();
});
