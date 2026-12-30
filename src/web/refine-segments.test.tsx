import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Segment, SegmentList } from '../shared/segments.ts';
import { App } from './App.tsx';
import { fakeServer, movePlayhead, projectWith, readyCopy } from './testing.ts';

beforeEach(() => {
  window.history.replaceState(null, '', '/projects/p1');
  // jsdom does not play: stand in for the part of a player the page relies on.
  let playing = false;
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(() => !playing);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => {
    playing = true;
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {
    playing = false;
  });
});
afterEach(() => void vi.restoreAllMocks());

/** Opens a Project of 50 frames, 0.04 seconds each. Returns what is saved, one item for each save. */
async function openProject(segments: Segment[] = []) {
  const saves: (readonly Segment[])[] = [];
  fakeServer({
    'GET /api/projects/p1': projectWith(readyCopy, segments),
    'PUT /api/projects/p1/segments': (list: SegmentList) => {
      saves.push(list.segments);
      return list;
    },
  });
  render(<App />);
  await screen.findByLabelText('Source player');
  return saves;
}

const player = () => screen.getByLabelText<HTMLVideoElement>('Source player');
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const times = () => screen.queryAllByRole<HTMLInputElement>('textbox').map(({ value }) => value);

/** The frame on screen, from the time shown under the timeline. */
const shownFrame = () => {
  const text = screen.getByText(/ \/ 0:02\.000$/).textContent;
  return Math.round(Number(/0:(\S+)/.exec(text)![1]) / 0.04);
};

async function type(name: string, text: string) {
  await userEvent.clear(field(name));
  await userEvent.type(field(name), text);
}

test('the arrow keys go one frame back or forward, and stop at the ends of the Source', async () => {
  await openProject();
  movePlayhead(0.04);

  await userEvent.keyboard('{ArrowRight}{ArrowRight}');
  expect(shownFrame()).toBe(3);
  await userEvent.keyboard('{ArrowLeft}');
  expect(shownFrame()).toBe(2);
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
  expect(shownFrame()).toBe(0);

  movePlayhead(2);
  await userEvent.keyboard('{ArrowRight}');
  expect(shownFrame()).toBe(49);
  await userEvent.keyboard('{ArrowLeft}');
  expect(shownFrame()).toBe(48);
});

test('there are buttons to step too, and stepping pauses the player', async () => {
  await openProject();
  movePlayhead(0.4);
  await userEvent.keyboard(' ');
  expect(player().paused).toBe(false);

  await userEvent.click(screen.getByRole('button', { name: 'Next frame' }));
  expect(player().paused).toBe(true);
  expect(shownFrame()).toBe(11);
  await userEvent.click(screen.getByRole('button', { name: 'Previous frame' }));
  expect(shownFrame()).toBe(10);
});

test('Space plays and pauses', async () => {
  await openProject();
  await userEvent.keyboard(' ');
  expect(player().paused).toBe(false);
  await userEvent.keyboard(' ');
  expect(player().paused).toBe(true);
});

test('I and O mark the start and the end at the playhead', async () => {
  await openProject();
  movePlayhead(0.4);
  await userEvent.keyboard('i');
  movePlayhead(0.8);
  await userEvent.keyboard('o');

  expect(screen.getByText('Start 0:00.400')).toBeVisible();
  expect(screen.getByText('End 0:00.840')).toBeVisible();
});

test('the page lists every shortcut', async () => {
  await openProject();
  expect(screen.getAllByRole('term').map((item) => item.textContent)).toEqual([
    'Play or pause',
    'One frame back',
    'One frame forward',
    'Mark start',
    'Mark end',
    'Undo',
    'Redo',
  ]);
});

test('typing in a time field runs no shortcut', async () => {
  await openProject([{ start: 10, end: 20 }]);
  movePlayhead(0.4);

  await userEvent.type(field('Start of Segment 1'), ' io{ArrowLeft}');

  expect(shownFrame()).toBe(10);
  expect(player().paused).toBe(true);
  expect(screen.getByText('Start not marked')).toBeVisible();
});

test('a typed time moves the edge to the nearest frame, once confirmed', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);

  await type('Start of Segment 1', '0:00.21');
  expect(saves).toEqual([]);
  await userEvent.keyboard('{Enter}');
  expect(times()).toEqual(['0:00.200', '0:00.800']);

  await type('End of Segment 1', '2');
  await userEvent.tab();
  expect(times()).toEqual(['0:00.200', '0:02.000']);
  await waitFor(() =>
    expect(saves).toEqual([[{ start: 5, end: 20 }], [{ start: 5, end: 50 }]]),
  );
});

test.each([
  ['Start of Segment 2', 'soon', 'Type a time such as 1:02.345'],
  ['Start of Segment 2', '0.7', 'Segments cannot overlap'],
  ['Start of Segment 2', '0.1', 'Segments cannot overlap'],
  ['Start of Segment 2', '1.6', 'A Segment must be at least one frame long'],
  ['End of Segment 2', '2.1', 'A Segment must stay inside the Source'],
])('%s refuses %s and says why', async (name, text, reason) => {
  const saves = await openProject([
    { start: 10, end: 20 },
    { start: 30, end: 40 },
  ]);

  await type(name, text);
  await userEvent.keyboard('{Enter}');

  expect(screen.getByRole('alert')).toHaveTextContent(reason);
  expect(field(name)).toBeInvalid();
  expect(field(name)).toHaveValue(text);
  // Still there, to be corrected.
  expect(field(name)).toHaveFocus();
  expect(saves).toEqual([]);

  // Escape gives up: the real time is back.
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(times()).toEqual(['0:00.400', '0:00.800', '0:01.200', '0:01.600']);
});

test('a refused time does not pass on to another Segment', async () => {
  await openProject([
    { start: 10, end: 20 },
    { start: 30, end: 40 },
  ]);
  await type('Start of Segment 1', 'soon');
  await userEvent.click(screen.getByRole('button', { name: 'Delete Segment 1' }));

  expect(times()).toEqual(['0:01.200', '0:01.600']);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Enter leaves the field, also when nothing was typed: the shortcuts work at once', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);

  await userEvent.click(field('End of Segment 1'));
  await userEvent.keyboard('{Enter} ');
  expect(player().paused).toBe(false);

  await type('End of Segment 1', '1');
  await userEvent.keyboard('{Enter} ');
  expect(player().paused).toBe(true);
  await waitFor(() => expect(saves).toEqual([[{ start: 10, end: 25 }]]));
});

test('a typed time is one step to undo and redo', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);
  await type('Start of Segment 1', '0.2');
  await userEvent.keyboard('{Enter}');

  await userEvent.keyboard('{Control>}z{/Control}');
  expect(times()).toEqual(['0:00.400', '0:00.800']);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  expect(times()).toEqual(['0:00.200', '0:00.800']);
  expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
  await waitFor(() =>
    expect(saves).toEqual([
      [{ start: 5, end: 20 }],
      [{ start: 10, end: 20 }],
      [{ start: 5, end: 20 }],
    ]),
  );
});

const setEdge = (edge: string, segment: number) =>
  userEvent.click(
    screen.getByRole('button', { name: `Set ${edge} of Segment ${segment} to the frame on screen` }),
  );

test('an edge can be brought to the frame on screen, found frame by frame', async () => {
  const saves = await openProject([
    { start: 5, end: 8 },
    { start: 10, end: 20 },
  ]);
  movePlayhead(0.48);

  await userEvent.keyboard('{ArrowRight}');
  await setEdge('start', 2);
  // Frame 13 is the first one kept.
  expect(times()).toEqual(['0:00.200', '0:00.320', '0:00.520', '0:00.800']);

  await userEvent.keyboard('{ArrowRight}{ArrowRight}');
  await setEdge('end', 2);
  // Frame 15 is the last one kept: the end is the time when it goes away.
  expect(times()).toEqual(['0:00.200', '0:00.320', '0:00.520', '0:00.640']);
  expect(shownFrame()).toBe(15);
  await waitFor(() =>
    expect(saves.at(-1)).toEqual([
      { start: 5, end: 8 },
      { start: 13, end: 16 },
    ]),
  );

  // Each one is a step of its own.
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(times()).toEqual(['0:00.200', '0:00.320', '0:00.520', '0:00.800']);
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(times()).toEqual(['0:00.200', '0:00.320', '0:00.400', '0:00.800']);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test.each([
  ['the start', 'over the Segment before', 'start', 15, 'Segments cannot overlap'],
  ['the start', 'after the end', 'start', 40, 'A Segment must be at least one frame long'],
  ['the end', 'over the Segment after', 'end', 45, 'Segments cannot overlap'],
  ['the end', 'before the start', 'end', 29, 'A Segment must be at least one frame long'],
])('%s cannot be brought %s, and its Segment says why', async (_what, _where, edge, frame, reason) => {
  const saves = await openProject([
    { start: 10, end: 20 },
    { start: 30, end: 40 },
    { start: 42, end: 48 },
  ]);
  movePlayhead(frame * 0.04);

  await setEdge(edge, 2);

  const row = screen.getAllByRole('listitem').find((item) => item.contains(field('Start of Segment 2')))!;
  expect(within(row).getByRole('alert')).toHaveTextContent(reason);
  expect(saves).toEqual([]);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // The reason goes away with the next change.
  movePlayhead(1.4);
  await setEdge(edge, 2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await waitFor(() => expect(saves).toHaveLength(1));
});
