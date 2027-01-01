import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import type { Project, SourceCopy } from '../shared/project.ts';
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

test('a waiting download says so, then starts on its own', async () => {
  let project: Project = projectWith({ status: 'waiting' });
  fakeServer({ 'GET /api/projects/p1': () => project });
  render(<App />);
  expect(await screen.findByText('Waiting for another video to be ready…')).toBeVisible();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

  project = projectWith({ status: 'downloading', progress: 0.1 });

  expect(
    await screen.findByText('Downloading the Source: 10%', undefined, { timeout: 3000 }),
  ).toBeVisible();
});

test.each<SourceCopy>([{ status: 'waiting' }, { status: 'downloading', progress: 0.4 }])(
  'a download can be cancelled while $status, and retried',
  async (copy) => {
    let project: Project = projectWith(copy);
    fakeServer({
      'GET /api/projects/p1': () => project,
      'POST /api/projects/p1/download/cancel': () => {
        project = projectWith({ status: 'cancelled' });
        return project;
      },
      'POST /api/projects/p1/download': () => {
        project = projectWith({ status: 'waiting' });
        return project;
      },
    });
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel the download' }));

    expect(await screen.findByText('The download was cancelled.')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry the download' }));
    expect(await screen.findByText('Waiting for another video to be ready…')).toBeVisible();
  },
);

test('a download that cannot be cancelled says why', async () => {
  fakeServer({
    'GET /api/projects/p1': projectWith({ status: 'downloading', progress: null }),
    'POST /api/projects/p1/download/cancel': () => {
      throw new TypeError('Failed to fetch');
    },
  });
  render(<App />);

  await userEvent.click(await screen.findByRole('button', { name: 'Cancel the download' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');
  expect(screen.getByRole('button', { name: 'Cancel the download' })).toBeEnabled();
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

test('an uploaded video is prepared, not downloaded', async () => {
  const uploaded = (copy: SourceCopy): Project => {
    const project = projectWith(copy);
    return { ...project, source: { ...project.source, link: null, quality: null } };
  };
  let project = uploaded({ status: 'downloading', progress: 0.42 });
  fakeServer({
    'GET /api/projects/p1': () => project,
    'POST /api/projects/p1/download/cancel': () => {
      project = uploaded({ status: 'cancelled' });
      return project;
    },
  });
  render(<App />);
  expect(await screen.findByText('Preparing the video: 42%')).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: 'Cancel the preparation' }));

  expect(await screen.findByText('The preparation was cancelled.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Retry the preparation' })).toBeVisible();
});
