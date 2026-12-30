import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Segment } from '../shared/segments.ts';
import { App } from './App.tsx';
import { fakePlaying, fakeServer, movePlayhead, playTo, projectWith, readyCopy } from './testing.ts';

beforeEach(() => {
  window.history.replaceState(null, '', '/projects/p1');
  fakePlaying();
});
afterEach(() => vi.restoreAllMocks());

/** Opens a Project of 50 frames, 0.04 seconds each. */
async function openProject(segments: Segment[]) {
  fakeServer({
    'GET /api/projects/p1': projectWith(readyCopy, segments),
    'PUT /api/projects/p1/segments': (list: unknown) => list,
  });
  render(<App />);
  await screen.findByLabelText('Source player');
}

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const press = (keys: string) => userEvent.keyboard(keys);
const player = () => screen.getByLabelText<HTMLVideoElement>('Source player');
/** Drags the pointer on the timeline, from a frame to another. */
function drag(from: number, to: number) {
  const timeline = screen.getByRole('group', { name: 'Timeline' });
  vi.spyOn(timeline, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 40));
  const at = (frame: number, buttons = 1) => {
    return { clientX: frame * 10, buttons, button: 0, isPrimary: true, pointerId: 1 };
  };
  fireEvent.pointerDown(timeline, at(from));
  fireEvent.pointerMove(timeline, at(to));
  fireEvent.pointerUp(timeline, at(to, 0));
  fireEvent.click(timeline, at(to, 0));
}
/** The frame on screen, and whether it moves. */
const shown = () =>
  `${player().paused ? 'paused' : 'playing'} at ${Math.floor(player().currentTime / 0.04 + 0.001)}`;

test('a Preview plays the Segments one after the other, and stops on the last frame', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 30, end: 40 },
  ]);

  await click('Preview');
  expect(shown()).toBe('playing at 10');
  playTo(0.565);
  expect(shown()).toBe('playing at 14');
  // Too close to the end: the frame after it must not be seen.
  playTo(0.59);
  expect(shown()).toBe('playing at 30');
  playTo(1.61);
  expect(shown()).toBe('paused at 39');
});

test('Preview is unavailable while there are no Segments', async () => {
  await openProject([]);

  expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled();
});

test('the page tells that Preview is on, and the user can leave it at any time', async () => {
  await openProject([{ start: 10, end: 15 }]);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();

  await click('Preview');
  expect(screen.getByRole('status')).toHaveTextContent('Preview is on');
  playTo(0.5);
  await click('Stop Preview');

  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(shown()).toBe('paused at 12');
  await player().play();
  playTo(1);
  expect(shown()).toBe('playing at 25');
});

test('Segments that touch play as one, without a seek', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 15, end: 20 },
  ]);
  await click('Preview');

  playTo(0.61);
  expect(player().currentTime).toBe(0.61);
  playTo(0.81);
  expect(shown()).toBe('paused at 19');
});

test('a player seen too late does not make the Preview miss a Segment', async () => {
  await openProject([
    { start: 10, end: 13 },
    { start: 14, end: 17 },
    { start: 30, end: 33 },
  ]);
  await click('Preview');

  playTo(1);
  expect(shown()).toBe('playing at 14');
  playTo(1);
  expect(shown()).toBe('playing at 30');
  playTo(1.5);
  expect(shown()).toBe('paused at 32');
});

test('a Segment at the end of the Source ends with it', async () => {
  await openProject([{ start: 45, end: 50 }]);
  await click('Preview');

  playTo(2);
  expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
  player().pause();
  fireEvent.ended(player());

  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(shown()).toBe('paused at 49');
});

test('while a Preview is paused the user can look anywhere, and playing goes on from there', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 30, end: 40 },
  ]);
  await click('Preview');
  player().pause();

  movePlayhead(0.8);
  expect(shown()).toBe('paused at 20');
  expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
  await player().play();
  expect(shown()).toBe('playing at 30');
  movePlayhead(0.5);
  expect(shown()).toBe('playing at 12');
  playTo(0.61);
  expect(shown()).toBe('playing at 30');
});

test('a seek past the last Segment ends the Preview', async () => {
  await openProject([{ start: 10, end: 15 }]);
  await click('Preview');

  movePlayhead(1);

  expect(shown()).toBe('paused at 14');
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

test('a Preview follows the changes made to the Segments', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 20, end: 25 },
    { start: 30, end: 40 },
  ]);
  await click('Preview');

  await click('Delete Segment 2');
  playTo(0.61);
  expect(shown()).toBe('playing at 30');
  await click('Delete Segment 2');
  expect(shown()).toBe('paused at 14');
});

test('deleting the last Segment left ends the Preview', async () => {
  await openProject([{ start: 10, end: 15 }]);
  await click('Preview');

  await click('Delete Segment 1');

  expect(player().paused).toBe(true);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

test('undo, redo and Carve change what a Preview plays', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 20, end: 25 },
    { start: 30, end: 40 },
  ]);
  await click('Delete Segment 2');
  await click('Preview');

  await press('{Control>}z{/Control}');
  playTo(0.61);
  expect(shown()).toBe('playing at 20');
  await press('{Control>}y{/Control}');
  expect(shown()).toBe('playing at 30');

  await press('i');
  playTo(1.285);
  await press('o');
  await click('Carve');
  expect(shown()).toBe('playing at 33');
});

test('a time typed during a Preview is where it stops', async () => {
  await openProject([{ start: 10, end: 40 }]);
  await click('Preview');

  const end = screen.getByLabelText('End of Segment 1');
  await userEvent.clear(end);
  await userEvent.type(end, '0:00.600{Enter}');
  playTo(0.61);

  expect(shown()).toBe('paused at 14');
});

test('an end brought to the frame on screen is where a Preview goes on from', async () => {
  await openProject([
    { start: 10, end: 20 },
    { start: 30, end: 40 },
  ]);
  await click('Preview');
  playTo(0.485);

  await click('Set end of Segment 1 to the frame on screen');
  expect(shown()).toBe('playing at 12');
  playTo(0.5);

  // Too close to the new end.
  expect(shown()).toBe('playing at 30');
});

test('Space pauses a Preview and goes on with it, stepping only pauses it', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 30, end: 40 },
  ]);
  await click('Preview');

  await press(' ');
  expect(shown()).toBe('paused at 10');
  await press(' ');
  expect(shown()).toBe('playing at 10');
  playTo(0.565);
  await press('{ArrowRight}');
  expect(shown()).toBe('paused at 15');
  expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
  await press(' ');
  expect(shown()).toBe('playing at 30');
});

test('an edge dragged during a Preview pauses it, and it goes on with the new Segment', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 30, end: 40 },
  ]);
  await click('Preview');

  drag(15, 25);
  expect(shown()).toBe('paused at 24');
  expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
  movePlayhead(0.7);
  await press(' ');
  playTo(0.9);
  expect(shown()).toBe('playing at 22');
});

test('what a player still draws outside the Segments during a skip is not seen nor heard', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 30, end: 40 },
  ]);
  const covered = () => [player().muted, player().style.filter !== ''];
  /** Lets the player draw a frame. */
  let draw = (_frame: number) => {};
  Object.assign(player(), {
    requestVideoFrameCallback(callback: VideoFrameRequestCallback) {
      draw = (frame) => callback(0, { mediaTime: frame * 0.04 } as VideoFrameCallbackMetadata);
      return 1;
    },
    cancelVideoFrameCallback: () => {},
  });
  const seeking = vi.spyOn(player(), 'seeking', 'get').mockReturnValue(false);
  await click('Preview');
  playTo(0.61);
  expect(player().currentTime).toBeCloseTo(1.22);

  seeking.mockReturnValue(true);
  draw(14);
  expect(covered()).toEqual([false, false]);
  draw(15);
  expect(covered()).toEqual([true, true]);
  seeking.mockReturnValue(false);
  fireEvent.seeked(player());
  expect(covered()).toEqual([false, false]);

  seeking.mockReturnValue(true);
  draw(20);
  await click('Stop Preview');
  expect(covered()).toEqual([false, false]);
});

test('a single Segment can be played, and it stops on its last frame', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 15, end: 20 },
    { start: 30, end: 40 },
  ]);

  await click('Play Segment 2');
  expect(shown()).toBe('playing at 15');
  expect(screen.getByRole('status')).toHaveTextContent('only one Segment');
  playTo(0.79);

  expect(shown()).toBe('paused at 19');
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

test('playing a Segment takes the place of what a Preview was playing', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 30, end: 40 },
  ]);

  await click('Preview');
  await click('Play Segment 2');
  expect(shown()).toBe('playing at 30');
  await click('Play Segment 1');
  expect(shown()).toBe('playing at 10');
  playTo(0.59);
  expect(shown()).toBe('paused at 14');

  await click('Preview');
  playTo(0.59);
  expect(shown()).toBe('playing at 30');
});

test('a Segment played alone ends when it is deleted', async () => {
  await openProject([
    { start: 10, end: 15 },
    { start: 30, end: 40 },
  ]);

  await click('Play Segment 1');
  await click('Delete Segment 1');

  expect(player().paused).toBe(true);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
