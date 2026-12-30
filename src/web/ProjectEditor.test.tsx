import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Segment, SegmentList } from '../shared/segments.ts';
import { App } from './App.tsx';
import { failure, fakeServer, movePlayhead, projectWith, readyCopy } from './testing.ts';

beforeEach(() => window.history.replaceState(null, '', '/projects/p1'));

/** Opens a Project of 50 frames on a server that keeps what is saved. */
async function openProject(segments: Segment[] = []) {
  const server = {
    segments: segments as readonly Segment[],
    /** What saving does, for the test to change. */
    save: async (list: SegmentList): Promise<unknown> => {
      server.segments = list.segments;
      return list;
    },
  };
  fakeServer({
    'GET /api/projects/p1': () => projectWith(readyCopy, [...server.segments]),
    'PUT /api/projects/p1/segments': (body: unknown) => server.save(body as SegmentList),
  });
  const page = render(<App />);
  await screen.findByLabelText('Source player');
  return { server, page };
}

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

async function mark(startSeconds: number, endSeconds: number) {
  movePlayhead(startSeconds);
  await click('Mark start');
  movePlayhead(endSeconds);
  await click('Mark end');
}

const listed = () =>
  within(screen.getByRole('list', { name: 'Segments' }))
    .queryAllByRole('listitem')
    .map((item) =>
      within(item)
        .getAllByRole<HTMLInputElement>('textbox')
        .map(({ value }) => value)
        .join(' – '),
    );

test('a new Project has no Segments, and there is nothing to create one from', async () => {
  await openProject();

  expect(screen.getByText(/No Segments yet/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Create Segment' })).toBeDisabled();
});

test('the marked range becomes a Segment, with the frames seen at both marks', async () => {
  const { server } = await openProject();

  await mark(0.4, 0.8);
  await click('Create Segment');

  // The frame seen at 0.8 is part of the Segment, which ends when that frame does.
  expect(listed()).toEqual(['0:00.400 – 0:00.840']);
  expect(screen.getByTitle('Segment 1: 0:00.400 – 0:00.840')).toBeInTheDocument();
  await waitFor(() => expect(server.segments).toEqual([{ start: 10, end: 21 }]));
  expect(screen.getByRole('button', { name: 'Create Segment' })).toBeDisabled();
});

test('marking start and end on the same frame gives a Segment of one frame', async () => {
  const { server } = await openProject();

  await mark(0.4, 0.4);
  await click('Create Segment');

  await waitFor(() => expect(server.segments).toEqual([{ start: 10, end: 11 }]));
});

test('a Segment can go from the start of the Source to its very end', async () => {
  const { server } = await openProject();

  await mark(0, 2);
  await click('Create Segment');

  await waitFor(() => expect(server.segments).toEqual([{ start: 0, end: 50 }]));
});

test('a mark on the wrong side of the other one takes its place', async () => {
  await openProject();
  await mark(0.4, 0.8);

  movePlayhead(1.2);
  await click('Mark start');

  expect(screen.getByText('Start 0:01.200')).toBeVisible();
  expect(screen.getByText('End not marked')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Create Segment' })).toBeDisabled();
});

test('a Segment that would overlap another is not created, and the user is told why', async () => {
  const { server } = await openProject([{ start: 10, end: 21 }]);
  const save = vi.spyOn(server, 'save');

  await mark(0.8, 1.2);
  await click('Create Segment');

  expect(screen.getByRole('alert')).toHaveTextContent('Segments cannot overlap');
  expect(listed()).toEqual(['0:00.400 – 0:00.840']);
  expect(save).not.toHaveBeenCalled();

  movePlayhead(0.84);
  await click('Mark start');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await click('Create Segment');
  expect(listed()).toEqual(['0:00.400 – 0:00.840', '0:00.840 – 0:01.240']);
});

test('a deleted Segment is gone, on the server too', async () => {
  const { server } = await openProject([
    { start: 0, end: 5 },
    { start: 10, end: 21 },
  ]);

  await click('Delete Segment 1');

  expect(listed()).toEqual(['0:00.400 – 0:00.840']);
  await waitFor(() => expect(server.segments).toEqual([{ start: 10, end: 21 }]));
});

test('a Carve removes the marked range from a Segment, and leaves nothing else', async () => {
  const { server } = await openProject([{ start: 0, end: 50 }]);
  expect(screen.getByRole('button', { name: 'Carve' })).toBeDisabled();

  await mark(0.4, 0.8);
  await click('Carve');

  expect(listed()).toEqual(['0:00.000 – 0:00.400', '0:00.840 – 0:02.000']);
  await waitFor(() =>
    expect(server.segments).toEqual([
      { start: 0, end: 10 },
      { start: 21, end: 50 },
    ]),
  );
  // On the timeline: the two Segments and the playhead.
  expect(screen.getByRole('group', { name: 'Timeline' }).children).toHaveLength(3);
  expect(screen.getByText('Start not marked')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Carve' })).toBeDisabled();
});

test('there is no Carve where the marked range has no Segment', async () => {
  await openProject([{ start: 0, end: 10 }]);

  await mark(0.4, 0.8);
  expect(screen.getByRole('button', { name: 'Carve' })).toBeDisabled();

  movePlayhead(0.36);
  await click('Mark start');
  expect(screen.getByRole('button', { name: 'Carve' })).toBeEnabled();
});

const undoButton = () => screen.getByRole('button', { name: 'Undo' });
const redoButton = () => screen.getByRole('button', { name: 'Redo' });

test('creating, carving and deleting are undone and redone, and saved each time', async () => {
  const { server } = await openProject();
  expect(undoButton()).toBeDisabled();
  expect(redoButton()).toBeDisabled();

  await mark(0, 2);
  await click('Create Segment');
  const created = [{ start: 0, end: 50 }];
  await mark(0.4, 0.8);
  await click('Carve');
  const carved = [
    { start: 0, end: 10 },
    { start: 21, end: 50 },
  ];
  await click('Delete Segment 1');
  const deleted = [{ start: 21, end: 50 }];
  await waitFor(() => expect(server.segments).toEqual(deleted));
  expect(redoButton()).toBeDisabled();

  await click('Undo');
  expect(listed()).toEqual(['0:00.000 – 0:00.400', '0:00.840 – 0:02.000']);
  await waitFor(() => expect(server.segments).toEqual(carved));
  await click('Undo');
  await waitFor(() => expect(server.segments).toEqual(created));
  await click('Undo');
  await waitFor(() => expect(server.segments).toEqual([]));
  expect(undoButton()).toBeDisabled();

  await click('Redo');
  await waitFor(() => expect(server.segments).toEqual(created));
  await click('Redo');
  await waitFor(() => expect(server.segments).toEqual(carved));
  await click('Redo');
  await waitFor(() => expect(server.segments).toEqual(deleted));
  expect(redoButton()).toBeDisabled();
});

test('the history is empty when the page is opened again', async () => {
  const { page } = await openProject([{ start: 0, end: 5 }]);
  await click('Delete Segment 1');
  expect(undoButton()).toBeEnabled();

  page.unmount();
  await openProject();

  expect(undoButton()).toBeDisabled();
  expect(redoButton()).toBeDisabled();
});

test.each([
  ['Ctrl+Z and Ctrl+Shift+Z', '{Control>}z{/Control}', '{Control>}{Shift>}Z{/Shift}{/Control}'],
  ['Cmd+Z and Cmd+Shift+Z', '{Meta>}z{/Meta}', '{Meta>}{Shift>}Z{/Shift}{/Meta}'],
  ['Ctrl+Z and Ctrl+Y', '{Control>}z{/Control}', '{Control>}y{/Control}'],
])('%s undo and redo', async (_keys, undoKeys, redoKeys) => {
  const { server } = await openProject([{ start: 0, end: 5 }]);
  await click('Delete Segment 1');

  await userEvent.keyboard(undoKeys);
  expect(listed()).toEqual(['0:00.000 – 0:00.200']);
  await waitFor(() => expect(server.segments).toEqual([{ start: 0, end: 5 }]));

  await userEvent.keyboard(redoKeys);
  expect(listed()).toEqual([]);
  await waitFor(() => expect(server.segments).toEqual([]));
});

test('keys that are not the shortcut do nothing', async () => {
  await openProject([{ start: 0, end: 5 }]);
  await click('Delete Segment 1');

  await userEvent.keyboard('z{Control>}{Alt>}z{/Alt}{/Control}');

  expect(listed()).toEqual([]);
});

test('while the user types in a field, the undo keys belong to the field', async () => {
  await openProject([{ start: 0, end: 5 }]);
  await click('Delete Segment 1');
  const field = document.body.appendChild(document.createElement('input'));

  field.focus();
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(listed()).toEqual([]);

  field.remove();
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(listed()).toEqual(['0:00.000 – 0:00.200']);
});

test('undoing clears the reason of a refusal', async () => {
  await openProject([
    { start: 0, end: 5 },
    { start: 10, end: 21 },
  ]);
  await click('Delete Segment 1');
  await mark(0.4, 0.8);
  await click('Create Segment');
  expect(screen.getByRole('alert')).toHaveTextContent('Segments cannot overlap');

  await click('Undo');

  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('the timeline follows the player, and clicking it seeks', async () => {
  await openProject();
  movePlayhead(1.2);
  expect(screen.getByText('0:01.200 / 0:02.000')).toBeVisible();

  const timeline = screen.getByRole('group', { name: 'Timeline' });
  vi.spyOn(timeline, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 500, 40));
  fireEvent.click(timeline, { clientX: 100 + 125 });

  // A quarter of 50 frames is frame 12, seen from 0.48 to 0.52: the player goes to its middle.
  expect(screen.getByText('0:00.480 / 0:02.000')).toBeVisible();
  expect(screen.getByLabelText<HTMLVideoElement>('Source player').currentTime).toBeCloseTo(0.5);
});

test('changes made while another is being saved are saved after it, the last one last', async () => {
  const { server } = await openProject([
    { start: 0, end: 5 },
    { start: 10, end: 15 },
    { start: 20, end: 25 },
  ]);
  const { save } = server;
  const first = Promise.withResolvers<void>();
  const saves: SegmentList[] = [];
  server.save = async (list) => {
    saves.push(list);
    if (saves.length === 1) await first.promise;
    return save(list);
  };

  await click('Delete Segment 1');
  await click('Delete Segment 1');
  await click('Delete Segment 1');
  expect(saves).toHaveLength(1);
  first.resolve();

  await waitFor(() => expect(server.segments).toEqual([]));
  expect(saves).toHaveLength(2);
});

test('leaving the page sends the change that was still waiting', async () => {
  const { server } = await openProject([
    { start: 0, end: 5 },
    { start: 10, end: 15 },
  ]);
  const first = Promise.withResolvers<void>();
  const saves: SegmentList[] = [];
  server.save = async (list) => {
    saves.push(list);
    if (saves.length === 1) await first.promise;
    return list;
  };
  await click('Delete Segment 1');
  await click('Delete Segment 1');

  fireEvent(window, new Event('pagehide'));

  expect(saves.map(({ segments }) => segments)).toEqual([[{ start: 10, end: 15 }], []]);
  first.resolve();
  await waitFor(() => expect(saves).toHaveLength(3));
});

test('a failed save is told, tried again, and guarded against leaving', async () => {
  const { server } = await openProject([{ start: 0, end: 5 }]);
  const { save } = server;
  server.save = async () => {
    throw new TypeError('Failed to fetch');
  };
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true });
    fireEvent(window, event);
    return event.defaultPrevented ? 'asks first' : 'leaves';
  };
  expect(leave()).toBe('leaves');

  await click('Delete Segment 1');

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Your last changes are not saved: Cannot reach the server',
  );
  expect(leave()).toBe('asks first');

  server.save = save;
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument(), {
    timeout: 4000,
  });
  expect(server.segments).toEqual([]);
  expect(leave()).toBe('leaves');
});

test('when the server refuses to save, the user can try again', async () => {
  const { server } = await openProject([{ start: 0, end: 5 }]);
  const { save } = server;
  server.save = async () => failure(500, 'The disk is full');
  await click('Delete Segment 1');
  expect(await screen.findByRole('alert')).toHaveTextContent('The disk is full');

  server.save = save;
  await click('Save again');

  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(server.segments).toEqual([]);
});

test('going home and back while a save is slow shows the last change', async () => {
  const { server } = await openProject([{ start: 0, end: 5 }]);
  const { save } = server;
  const slow = Promise.withResolvers<void>();
  server.save = async (list) => {
    await slow.promise;
    return save(list);
  };
  await click('Delete Segment 1');

  await userEvent.click(screen.getByRole('link', { name: 'youcrop' }));
  window.history.back();
  await waitFor(() => expect(window.location.pathname).toBe('/projects/p1'));
  slow.resolve();

  await screen.findByLabelText('Source player');
  expect(screen.getByText(/No Segments yet/)).toBeVisible();
});

test('going home and back after a failed save keeps the unsaved change', async () => {
  const { server } = await openProject([{ start: 0, end: 5 }]);
  const { save } = server;
  server.save = async () => failure(500, 'The disk is full');
  await click('Delete Segment 1');
  await screen.findByRole('alert');

  await userEvent.click(screen.getByRole('link', { name: 'youcrop' }));
  window.history.back();

  await screen.findByLabelText('Source player');
  expect(screen.getByText(/No Segments yet/)).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('The disk is full');

  server.save = save;
  await click('Save again');
  await waitFor(() => expect(server.segments).toEqual([]));
});

test('changes to a Project deleted in the meantime do not hold the user back', async () => {
  const { server } = await openProject([{ start: 0, end: 5 }]);
  server.save = async () => failure(404, 'This Project does not exist');

  await click('Delete Segment 1');

  expect(await screen.findByRole('alert')).toHaveTextContent('This Project does not exist');
  const leaving = new Event('beforeunload', { cancelable: true });
  fireEvent(window, leaving);
  expect(leaving.defaultPrevented).toBe(false);
});
