import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import type { Export, ExportState, NewExport } from '../shared/exports.ts';
import type { Segment } from '../shared/segments.ts';
import { App } from './App.tsx';
import { failure, fakeServer, projectWith, readyCopy } from './testing.ts';

beforeEach(() => window.history.replaceState(null, '', '/projects/p1'));

const exportWith = (id: string, state: ExportState): Export => ({
  id,
  type: 'video',
  createdAt: '2026-12-30T10:00:00.000Z',
  state,
});

const ready: ExportState = { status: 'ready', duration: 12.345, size: 3_400_000 };

/** Opens a Project on a server that holds these Exports, for the test to change. */
async function openProject(
  exports: Export[],
  {
    segments = [{ start: 10, end: 20 }],
    answers = {},
  }: { segments?: Segment[]; answers?: Record<string, unknown> } = {},
) {
  const server = { exports, created: [] as NewExport[] };
  fakeServer({
    'GET /api/projects/p1': projectWith(readyCopy, segments),
    'GET /api/projects/p1/exports': () => server.exports,
    'POST /api/projects/p1/exports': (body: unknown) => {
      server.created.push(body as NewExport);
      const created = exportWith('new', { status: 'running', progress: null });
      server.exports = [created, ...server.exports];
      return Response.json(created, { status: 201 });
    },
    ...answers,
  });
  render(<App />);
  await screen.findByLabelText('Source player');
  return server;
}

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

const listed = () =>
  within(screen.getByRole('list', { name: 'Exports' })).queryAllByRole('listitem');

test('without Segments there is nothing to export', async () => {
  await openProject([], { segments: [] });

  expect(screen.getByRole('button', { name: 'Export as video' })).toBeDisabled();
});

test('an Export starts, shows its progress and ends with a file to download', async () => {
  const server = await openProject([]);

  await click('Export as video');

  expect(await screen.findByText('Exporting…')).toBeVisible();
  expect(screen.getByText(/You can close this page/)).toBeVisible();
  server.exports = [exportWith('new', { status: 'running', progress: 0.426 })];
  expect(await screen.findByText('Exporting: 42%', {}, { timeout: 2000 })).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'Export progress' })).toHaveValue(0.426);

  server.exports = [exportWith('new', ready)];
  const link = await screen.findByRole('link', { name: 'Download' }, { timeout: 2000 });
  expect(link).toHaveAttribute('href', '/api/projects/p1/exports/new/file');
  expect(link).toHaveAttribute('download');
  expect(listed()[0]).toHaveTextContent('Video (MP4) · 0:12.345 · 3.4 MB · Dec 30, 2026');
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
});

test('an Export right after a change uses the Segments on the page, saved or not', async () => {
  const saving = Promise.withResolvers<unknown>();
  const server = await openProject([], {
    segments: [
      { start: 0, end: 5 },
      { start: 10, end: 20 },
    ],
    answers: { 'PUT /api/projects/p1/segments': () => saving.promise },
  });

  await click('Delete Segment 1');
  await click('Export as video');

  await waitFor(() =>
    expect(server.created).toEqual([{ type: 'video', segments: [{ start: 10, end: 20 }] }]),
  );
  saving.resolve({ segments: [] });
});

test('when an Export cannot start, the user is told why', async () => {
  await openProject([], {
    answers: { 'POST /api/projects/p1/exports': failure(409, 'The Source is not here yet') },
  });

  await click('Export as video');

  expect(await screen.findByRole('alert')).toHaveTextContent('The Source is not here yet');
  expect(screen.getByRole('button', { name: 'Export as video' })).toBeEnabled();
});

test('a failed Export says why and can be retried', async () => {
  const failed = exportWith('e1', { status: 'failed', message: 'The disk of the server is full' });
  const server = await openProject([failed], {
    answers: {
      'POST /api/projects/p1/exports/e1/retry': () => {
        server.exports = [exportWith('e1', { status: 'running', progress: 0.1 })];
        return Response.json(server.exports[0], { status: 202 });
      },
    },
  });
  expect(await screen.findByText(/The disk of the server is full/)).toBeVisible();

  await click('Retry the Export');

  expect(await screen.findByText('Exporting: 10%')).toBeVisible();
  expect(screen.queryByText(/The disk of the server is full/)).not.toBeInTheDocument();
});

test('a waiting Export says so, then shows its progress', async () => {
  const server = await openProject([exportWith('e1', { status: 'waiting' })]);
  expect(await screen.findByText('Waiting for another Export to end…')).toBeVisible();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

  server.exports = [exportWith('e1', { status: 'running', progress: 0.1 })];

  expect(await screen.findByText('Exporting: 10%', {}, { timeout: 2000 })).toBeVisible();
});

test.each<ExportState>([{ status: 'waiting' }, { status: 'running', progress: 0.4 }])(
  'an Export can be cancelled while $status, and retried',
  async (state) => {
    const become = (state: ExportState) => () => {
      server.exports = [exportWith('e1', state)];
      return server.exports[0];
    };
    const server = await openProject([exportWith('e1', state)], {
      answers: {
        'POST /api/projects/p1/exports/e1/cancel': become({ status: 'cancelled' }),
        'POST /api/projects/p1/exports/e1/retry': become({ status: 'waiting' }),
      },
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel the Export' }));

    expect(await screen.findByText('The Export was cancelled.')).toBeVisible();
    await click('Retry the Export');
    expect(await screen.findByText('Waiting for another Export to end…')).toBeVisible();
  },
);

test('an Export is deleted only after a confirmation', async () => {
  const server = await openProject([exportWith('e2', ready), exportWith('e1', ready)], {
    answers: {
      'DELETE /api/projects/p1/exports/e2': () => {
        server.exports = server.exports.filter(({ id }) => id !== 'e2');
        return new Response(null, { status: 204 });
      },
    },
  });
  await waitFor(() => expect(listed()).toHaveLength(2));

  await userEvent.click(within(listed()[0]!).getByRole('button', { name: 'Delete' }));

  expect(screen.getByText('Delete this Export and its file?')).toBeVisible();
  expect(server.exports).toHaveLength(2);
  await click('Yes, delete');
  await waitFor(() => expect(listed()).toHaveLength(1));
  expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
    'href',
    '/api/projects/p1/exports/e1/file',
  );
});
