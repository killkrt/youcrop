import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Segment, SegmentList } from '../shared/segments.ts';
import { App } from './App.tsx';
import { fakeServer, movePlayhead, projectWith, readyCopy } from './testing.ts';

beforeEach(() => {
  window.history.replaceState(null, '', '/projects/p1');
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => void vi.restoreAllMocks());

/** The timeline is 500 pixels wide and the Source has 50 frames. */
const FRAME = 10;

/** Opens a Project. Returns what is saved, one item for each save. */
async function openProject(segments: Segment[], copy = readyCopy) {
  const saves: (readonly Segment[])[] = [];
  fakeServer({
    'GET /api/projects/p1': projectWith(copy, segments),
    'PUT /api/projects/p1/segments': (list: SegmentList) => {
      saves.push(list.segments);
      return list;
    },
  });
  render(<App />);
  await screen.findByLabelText('Source player');
  vi.spyOn(timeline(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 40));
  return saves;
}

const timeline = () => screen.getByRole('group', { name: 'Timeline' });
const mouse = (x: number, buttons = 1) => ({
  clientX: x,
  buttons,
  button: 0,
  isPrimary: true,
  pointerId: 1,
});
const press = (x: number, more = {}) =>
  fireEvent.pointerDown(timeline(), { ...mouse(x), ...more });
const moveTo = (x: number, buttons = 1) =>
  fireEvent.pointerMove(timeline(), { ...mouse(x, buttons), button: -1 });
/** The browser sends a click after every release on the timeline. */
const release = (x: number) => {
  fireEvent.pointerUp(timeline(), mouse(x, 0));
  fireEvent.lostPointerCapture(timeline(), mouse(x, 0));
  fireEvent.click(timeline(), mouse(x, 0));
};
const drag = (from: number, to: number) => {
  press(from);
  moveTo((from + to) / 2);
  moveTo(to);
  release(to);
};

const drawn = () => screen.queryAllByTitle(/^Segment/).map(({ title }) => title);
const times = () => screen.queryAllByRole<HTMLInputElement>('textbox').map(({ value }) => value);
const shownFrame = () => {
  const text = screen.getByText(/ \/ 0:02\.000$/).textContent;
  return Math.round(Number(/0:(\S+)/.exec(text)![1]) / 0.04);
};

test('dragging an edge moves it, shows the frame under it, and saves once, at the end', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);

  press(10 * FRAME);
  moveTo(13 * FRAME);
  expect(drawn()).toEqual(['Segment 1: 0:00.520 – 0:00.800']);
  expect(shownFrame()).toBe(13);
  moveTo(5 * FRAME);
  expect(drawn()).toEqual(['Segment 1: 0:00.200 – 0:00.800']);
  expect(shownFrame()).toBe(5);
  expect(saves).toEqual([]);
  release(5 * FRAME);

  expect(times()).toEqual(['0:00.200', '0:00.800']);
  // The click that ends a drag does not seek.
  expect(shownFrame()).toBe(5);
  await waitFor(() => expect(saves).toEqual([[{ start: 5, end: 20 }]]));
});

test('dragging an end shows the last frame that is kept', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);

  press(20 * FRAME);
  moveTo(30 * FRAME);
  expect(shownFrame()).toBe(29);
  release(30 * FRAME);

  await waitFor(() => expect(saves).toEqual([[{ start: 10, end: 30 }]]));
});

test('a slow player finishes showing a frame before it is asked for the latest one', async () => {
  await openProject([{ start: 10, end: 20 }]);
  const player = screen.getByLabelText<HTMLVideoElement>('Source player');
  const seeking = vi.spyOn(HTMLMediaElement.prototype, 'seeking', 'get').mockReturnValue(false);

  press(10 * FRAME);
  moveTo(9 * FRAME);
  seeking.mockReturnValue(true);
  for (const frame of [8, 7, 6]) moveTo(frame * FRAME);
  // Still on its way to the middle of frame 9; the page is already on 6.
  expect(player.currentTime).toBeCloseTo(0.38);
  expect(shownFrame()).toBe(6);

  seeking.mockReturnValue(false);
  fireEvent.seeked(player);
  expect(player.currentTime).toBeCloseTo(0.26);
  expect(shownFrame()).toBe(6);
});

test('an edge taken a little beside its line does not jump under the pointer', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);
  drag(10 * FRAME + 6, 15 * FRAME + 6);
  await waitFor(() => expect(saves).toEqual([[{ start: 15, end: 20 }]]));
});

test('a dragged edge stops at the neighbours and at the ends of the Source', async () => {
  const saves = await openProject([
    { start: 10, end: 20 },
    { start: 30, end: 40 },
  ]);

  drag(20 * FRAME, 35 * FRAME);
  expect(times()).toEqual(['0:00.400', '0:01.200', '0:01.200', '0:01.600']);
  drag(10 * FRAME, -100);
  drag(40 * FRAME, 900);
  expect(times()).toEqual(['0:00.000', '0:01.200', '0:01.200', '0:02.000']);
  await waitFor(() => expect(saves.at(-1)).toEqual([
    { start: 0, end: 30 },
    { start: 30, end: 50 },
  ]));
});

test('a Segment cannot be dragged shorter than one frame', async () => {
  await openProject([{ start: 10, end: 20 }]);
  drag(10 * FRAME, 45 * FRAME);
  expect(times()).toEqual(['0:00.760', '0:00.800']);
});

test('where two Segments touch, the direction of the drag picks the edge', async () => {
  await openProject([
    { start: 10, end: 20 },
    { start: 20, end: 30 },
  ]);

  drag(20 * FRAME, 25 * FRAME);
  expect(times()).toEqual(['0:00.400', '0:00.800', '0:01.000', '0:01.200']);

  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  drag(20 * FRAME, 15 * FRAME);
  expect(times()).toEqual(['0:00.400', '0:00.600', '0:00.800', '0:01.200']);
});

test('a Segment too thin to aim at grows on the side it is dragged to', async () => {
  // Two hours: a pixel is 360 frames.
  const long = { ...readyCopy, media: { duration: 7200, frameRate: 25, width: 320, height: 180, hasAudio: true } };
  const saves = await openProject([{ start: 90000, end: 90025 }], long as typeof readyCopy);

  drag(251, 300);
  await waitFor(() => expect(saves.at(-1)).toEqual([{ start: 90000, end: 107665 }]));
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  drag(251, 201);
  await waitFor(() => expect(saves.at(-1)).toEqual([{ start: 72000, end: 90025 }]));
});

test('a click on an edge, even a shaky one, only seeks', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);
  press(101);
  moveTo(103);
  release(103);
  expect(shownFrame()).toBe(10);
  expect(saves).toEqual([]);

  // And so does a click after a drag.
  drag(10 * FRAME, 5 * FRAME);
  press(400);
  release(400);
  expect(shownFrame()).toBe(40);
});

test.each([
  ['the browser takes the pointer', () => fireEvent.pointerCancel(timeline(), mouse(50, 0))],
  ['the pointer is lost', () => fireEvent.lostPointerCapture(timeline(), mouse(50, 0))],
  ['the button turns out to be up', () => moveTo(60, 0)],
])('a drag is dropped with no trace when %s', async (_case, interrupt) => {
  const saves = await openProject([{ start: 10, end: 20 }]);
  movePlayhead(1.2);
  press(10 * FRAME);
  moveTo(5 * FRAME);

  interrupt();

  expect(drawn()).toEqual(['Segment 1: 0:00.400 – 0:00.800']);
  expect(shownFrame()).toBe(30);
  moveTo(3 * FRAME);
  release(3 * FRAME);
  expect(times()).toEqual(['0:00.400', '0:00.800']);
  expect(saves).toEqual([]);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

  drag(10 * FRAME, 5 * FRAME);
  expect(times()).toEqual(['0:00.200', '0:00.800']);
});

test('undoing in the middle of a drag drops the drag', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);
  drag(20 * FRAME, 30 * FRAME);
  press(10 * FRAME);
  moveTo(5 * FRAME);

  await userEvent.keyboard('{Control>}z{/Control}');
  expect(drawn()).toEqual(['Segment 1: 0:00.400 – 0:00.800']);
  moveTo(4 * FRAME);
  release(4 * FRAME);

  expect(times()).toEqual(['0:00.400', '0:00.800']);
  await waitFor(() => expect(saves).toEqual([[{ start: 10, end: 30 }], [{ start: 10, end: 20 }]]));
  expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled();
});

test('a drag is one step to undo and redo', async () => {
  const saves = await openProject([{ start: 10, end: 20 }]);
  press(10 * FRAME);
  for (const frame of [9, 8, 7, 6, 5]) moveTo(frame * FRAME);
  release(5 * FRAME);

  await userEvent.keyboard('{Control>}z{/Control}');
  expect(times()).toEqual(['0:00.400', '0:00.800']);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await userEvent.keyboard('{Control>}y{/Control}');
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

test.each([
  ['another button', { button: 2, buttons: 2 }],
  ['Ctrl held, which opens the menu on a Mac', { ctrlKey: true }],
])('a press with %s takes no edge', async (_case, more) => {
  await openProject([{ start: 10, end: 20 }]);
  press(10 * FRAME, more);
  moveTo(5 * FRAME);
  expect(drawn()).toEqual(['Segment 1: 0:00.400 – 0:00.800']);
});
