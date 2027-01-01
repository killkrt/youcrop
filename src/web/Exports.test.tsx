import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Export, ExportSettings, ExportState, NewExport } from '../shared/exports.ts';
import type { Media } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';
import { App } from './App.tsx';
import { failure, fakePlaying, fakeServer, projectWith, sampleMedia } from './testing.ts';

beforeEach(() => window.history.replaceState(null, '', '/projects/p1'));
afterEach(() => void vi.restoreAllMocks());

const exportWith = (
  id: string,
  state: ExportState,
  kind: ExportSettings = { type: 'video', videoQuality: 'original' },
  segments: Segment[] = [{ start: 10, end: 20 }],
): Export => ({ id, ...kind, createdAt: '2026-12-30T10:00:00.000Z', segments, state });

const ready: ExportState = { status: 'ready', duration: 12.345, size: 3_400_000 };

/** Opens a Project on a server that holds these Exports, for the test to change. */
async function openProject(
  exports: Export[],
  {
    segments = [{ start: 10, end: 20 }],
    answers = {},
    media = {},
  }: { segments?: Segment[]; answers?: Record<string, unknown>; media?: Partial<Media> } = {},
) {
  const server = { exports, created: [] as NewExport[] };
  fakeServer({
    'GET /api/projects/p1': projectWith(
      { status: 'ready', media: { ...sampleMedia, ...media } },
      segments,
    ),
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

  expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
});

test('an Export starts, shows its progress and ends with a file to download', async () => {
  const server = await openProject([]);

  await click('Export');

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

const choose = (label: string, option: string) =>
  userEvent.selectOptions(screen.getByLabelText(label), option);

test('the user chooses the type of the Export, and for a GIF its size', async () => {
  const server = await openProject([], { media: { width: 1920, height: 1080 } });
  expect(screen.getByLabelText('Export as')).toHaveDisplayValue('Video (MP4)');
  expect(screen.queryByLabelText('Size')).not.toBeInTheDocument();
  const segments = [{ start: 10, end: 20 }];

  await choose('Export as', 'Audio (MP3)');
  await click('Export');
  await choose('Export as', 'GIF');
  expect(screen.getByLabelText('Size')).toHaveDisplayValue('Medium (480 pixels wide)');
  await click('Export');
  await choose('Size', 'Large (640 pixels wide)');
  await click('Export');

  await waitFor(() =>
    expect(server.created).toEqual([
      { type: 'audio', segments },
      { type: 'gif', gifSize: 'medium', segments },
      { type: 'gif', gifSize: 'large', segments },
    ]),
  );
});

test('the sizes of a GIF are the ones it will have, also when the Source is small', async () => {
  await openProject([], { media: { width: 400, height: 300 } });

  await choose('Export as', 'GIF');

  const sizes = within(screen.getByLabelText('Size')).getAllByRole('option');
  expect(sizes.map((option) => option.textContent)).toEqual([
    'Small (320 pixels wide)',
    'Medium (400 pixels wide)',
    'Large (400 pixels wide)',
  ]);
});

test('the list tells what each Export is', async () => {
  await openProject([
    exportWith('e4', ready, { type: 'gif', gifSize: 'small' }),
    exportWith('e3', { status: 'waiting' }, { type: 'gif', gifSize: 'large' }),
    exportWith('e2', ready, { type: 'audio' }),
    exportWith('e1', ready, { type: 'video', videoQuality: 'whatsapp' }),
    exportWith('e0', ready),
  ]);

  await waitFor(() => expect(listed()).toHaveLength(5));
  const names = [
    'GIF (small)',
    'GIF (large)',
    'Audio (MP3)',
    'Video (MP4), WhatsApp',
    'Video (MP4)',
  ];
  for (const [index, name] of names.entries()) {
    expect(listed()[index]).toHaveTextContent(new RegExp(`^${RegExp.escape(name)} ·`));
  }
});

test('the user chooses the quality of a video', async () => {
  const server = await openProject([]);
  const segments = [{ start: 10, end: 20 }];
  const quality = screen.getByLabelText('Quality');
  expect(quality).toHaveDisplayValue('Original (as the Source)');

  await choose('Quality', 'Light (up to 720p, 30 FPS)');
  await click('Export');
  await choose('Quality', 'WhatsApp (up to 16 MB)');
  await click('Export');

  await waitFor(() =>
    expect(server.created).toEqual([
      { type: 'video', videoQuality: 'light', segments },
      { type: 'video', videoQuality: 'whatsapp', segments },
    ]),
  );
  await choose('Export as', 'GIF');
  expect(screen.queryByLabelText('Quality')).not.toBeInTheDocument();
});

test('a long video for WhatsApp comes with a warning, and above 15 minutes it is refused', async () => {
  // 25 frames per second: the first Segment lasts 200 seconds, both last 920.
  await openProject([], {
    segments: [
      { start: 0, end: 5000 },
      { start: 6000, end: 24_000 },
    ],
    media: { duration: 1000 },
  });
  expect(screen.queryByText(/for WhatsApp can last/)).not.toBeInTheDocument();

  await choose('Quality', 'WhatsApp (up to 16 MB)');

  expect(screen.getByText(/for WhatsApp can last 15 minutes at most/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  await click('Delete Segment 2');
  expect(screen.queryByText(/for WhatsApp can last/)).not.toBeInTheDocument();
  expect(screen.getByText(/it may look less sharp/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
});

test('a GIF longer than 30 seconds comes with a warning, and can be made all the same', async () => {
  // 25 frames per second: the first Segment lasts 20 seconds, both last 30.04.
  const segments = [
    { start: 0, end: 500 },
    { start: 600, end: 851 },
  ];
  const server = await openProject([], {
    segments,
    media: { duration: 60, width: 1920, height: 1080 },
  });
  const warning = () => screen.queryByText(/it will last/);
  expect(warning()).not.toBeInTheDocument();

  await choose('Export as', 'GIF');

  // 376 frames of 480 x 270 pixels.
  expect(warning()).toHaveTextContent('Long GIF: it will last 0:30.040 and take about 19 MB.');
  expect(warning()).toHaveTextContent(/rough guess.*twice as much.*much less/);
  await choose('Size', 'Large (640 pixels wide)');
  expect(warning()).toHaveTextContent('about 35 MB');
  await click('Export');
  await waitFor(() => expect(server.created).toHaveLength(1));

  await click('Delete Segment 2');
  expect(warning()).not.toBeInTheDocument();
});

test('30 seconds of GIF come without a warning', async () => {
  await openProject([], { segments: [{ start: 0, end: 750 }], media: { duration: 60 } });

  await choose('Export as', 'GIF');

  expect(screen.queryByText(/it will last/)).not.toBeInTheDocument();
});

test('from a Source without sound there is no audio to export, and the page says so', async () => {
  await openProject([], { media: { hasAudio: false } });
  const reason = 'This Source has no sound, so there is no audio to export.';
  expect(screen.queryByText(reason)).not.toBeInTheDocument();

  await choose('Export as', 'Audio (MP3)');

  expect(screen.getByText(reason)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  await choose('Export as', 'GIF');
  expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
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
  await click('Export');

  await waitFor(() =>
    expect(server.created).toEqual([
      { type: 'video', videoQuality: 'original', segments: [{ start: 10, end: 20 }] },
    ]),
  );
  saving.resolve({ segments: [] });
});

test('when an Export cannot start, the user is told why', async () => {
  await openProject([], {
    answers: { 'POST /api/projects/p1/exports': failure(409, 'The Source is not here yet') },
  });

  await click('Export');

  expect(await screen.findByRole('alert')).toHaveTextContent('The Source is not here yet');
  expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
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

test('an Export gives back its Segments, type and size, and Undo the Segments of before', async () => {
  const saved: unknown[] = [];
  const old = [
    { start: 0, end: 5 },
    { start: 30, end: 40 },
  ];
  const server = await openProject(
    [exportWith('e1', ready, { type: 'gif', gifSize: 'large' }, old)],
    {
      answers: {
        'PUT /api/projects/p1/segments': (body: unknown) => {
          saved.push(body);
          return body;
        },
      },
    },
  );

  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));

  expect(screen.getByLabelText('Export as')).toHaveDisplayValue('GIF');
  expect(screen.getByLabelText('Size')).toHaveDisplayValue(/^Large/);
  await waitFor(() => expect(saved).toEqual([{ segments: old }]));
  expect(screen.getByRole('button', { name: 'In use' })).toBeDisabled();
  await click('Export');
  await waitFor(() =>
    expect(server.created).toEqual([{ type: 'gif', gifSize: 'large', segments: old }]),
  );

  await click('Undo');
  await waitFor(() => expect(saved.at(-1)).toEqual({ segments: [{ start: 10, end: 20 }] }));
});

test('an Export with other settings can be restored even when the Segments are the same', async () => {
  await openProject([exportWith('e2', ready, { type: 'audio' }), exportWith('e1', ready)]);
  await waitFor(() => expect(listed()).toHaveLength(2));
  expect(within(listed()[1]!).getByRole('button', { name: 'In use' })).toBeDisabled();

  await userEvent.click(within(listed()[0]!).getByRole('button', { name: 'Restore' }));

  expect(screen.getByLabelText('Export as')).toHaveDisplayValue('Audio (MP3)');
  expect(within(listed()[0]!).getByRole('button', { name: 'In use' })).toBeDisabled();
  expect(within(listed()[1]!).getByRole('button', { name: 'Restore' })).toBeEnabled();
});

test('an Export gives back the quality of its video', async () => {
  await openProject([exportWith('e1', ready, { type: 'video', videoQuality: 'light' })]);

  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));

  expect(screen.getByLabelText('Quality')).toHaveDisplayValue(/^Light/);
  expect(screen.getByRole('button', { name: 'In use' })).toBeDisabled();
});

test('a finished Export can be played on the page, one at a time', async () => {
  await openProject([
    exportWith('e3', { status: 'waiting' }),
    exportWith('e2', ready, { type: 'gif', gifSize: 'small' }),
    exportWith('e1', ready),
  ]);
  await waitFor(() => expect(listed()).toHaveLength(3));
  const play = (index: number) =>
    userEvent.click(within(listed()[index]!).getByRole('button', { name: 'Play' }));
  expect(within(listed()[0]!).queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();

  await play(2);
  expect(screen.getByLabelText('Export player')).toHaveAttribute(
    'src',
    '/api/projects/p1/exports/e1/file',
  );
  expect(screen.getByLabelText('Export player')).toHaveFocus();

  await play(1);
  expect(screen.queryByLabelText('Export player')).not.toBeInTheDocument();
  expect(screen.getByAltText('The exported GIF')).toHaveAttribute(
    'src',
    '/api/projects/p1/exports/e2/file',
  );

  await click('Close');
  expect(screen.queryByAltText('The exported GIF')).not.toBeInTheDocument();
});

test('an Export and the Source never play together, and Space is for the one with the focus', async () => {
  fakePlaying();
  await openProject([exportWith('e1', ready)]);
  const source = screen.getByLabelText<HTMLVideoElement>('Source player');
  await userEvent.keyboard(' ');
  expect(source.paused).toBe(false);

  await userEvent.click(await screen.findByRole('button', { name: 'Play' }));
  const player = screen.getByLabelText<HTMLVideoElement>('Export player');
  await player.play();
  expect(source.paused).toBe(true);

  await userEvent.keyboard(' ');
  expect(source.paused).toBe(true);

  await source.play();
  expect(player.paused).toBe(true);
});
