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
const player = () => screen.getByLabelText<HTMLVideoElement>('Source player');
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
  playTo(0.59);
  expect(shown()).toBe('playing at 14');
  playTo(0.61);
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
    { start: 10, end: 11 },
    { start: 12, end: 13 },
    { start: 30, end: 31 },
  ]);
  await click('Preview');

  playTo(1);
  expect(shown()).toBe('playing at 12');
  playTo(1);
  expect(shown()).toBe('playing at 30');
  playTo(1.3);
  expect(shown()).toBe('paused at 30');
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
  playTo(1.3);
  expect(shown()).toBe('paused at 14');
});

test('deleting the last Segment left ends the Preview', async () => {
  await openProject([{ start: 10, end: 15 }]);
  await click('Preview');

  await click('Delete Segment 1');

  expect(player().paused).toBe(true);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
