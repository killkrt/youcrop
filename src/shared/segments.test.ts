import { expect, test } from 'vitest';
import {
  addSegment,
  checkSegments,
  deleteSegment,
  edgeLimits,
  type EdgeMove,
  moveEdge,
  type Segment,
} from './segments.ts';

/** A Source of 100 frames. */
const FRAMES = 100;

const early: Segment = { start: 10, end: 20 };
const late: Segment = { start: 50, end: 60 };

test('the first Segment is created from a range', () => {
  expect(addSegment([], early, FRAMES)).toEqual({ segments: [early] });
});

test('Segments stay in time order, whatever the order they are created in', () => {
  expect(addSegment([late], early, FRAMES)).toEqual({ segments: [early, late] });
  expect(addSegment([early], late, FRAMES)).toEqual({ segments: [early, late] });
});

test('creating and deleting leave the given Segments as they were', () => {
  const segments = [early];
  addSegment(segments, late, FRAMES);
  deleteSegment(segments, 0);
  expect(segments).toEqual([{ start: 10, end: 20 }]);
});

test.each<[string, Segment]>([
  ['covers the end of another', { start: 15, end: 30 }],
  ['covers the start of another', { start: 5, end: 11 }],
  ['is inside another', { start: 12, end: 13 }],
  ['goes across another', { start: 5, end: 30 }],
  ['is the same as another', { start: 10, end: 20 }],
  ['goes across two others', { start: 0, end: 100 }],
])('a Segment that %s is refused', (_case, range) => {
  expect(addSegment([early, late], range, FRAMES)).toEqual({
    refused: 'Segments cannot overlap',
  });
});

test('a Segment may start on the frame where another ends, and end where another starts', () => {
  expect(addSegment([early, late], { start: 20, end: 50 }, FRAMES)).toEqual({
    segments: [early, { start: 20, end: 50 }, late],
  });
});

test('a Segment can be one frame long, and not shorter', () => {
  expect(addSegment([], { start: 7, end: 8 }, FRAMES)).toEqual({
    segments: [{ start: 7, end: 8 }],
  });
  const refused = 'A Segment must be at least one frame long';
  expect(addSegment([], { start: 7, end: 7 }, FRAMES)).toEqual({ refused });
  expect(addSegment([], { start: 8, end: 7 }, FRAMES)).toEqual({ refused });
});

test('a Segment can cover the whole Source, and not go outside it', () => {
  expect(addSegment([], { start: 0, end: 100 }, FRAMES)).toEqual({
    segments: [{ start: 0, end: 100 }],
  });
  const refused = 'A Segment must stay inside the Source';
  expect(addSegment([], { start: -1, end: 10 }, FRAMES)).toEqual({ refused });
  expect(addSegment([], { start: 90, end: 101 }, FRAMES)).toEqual({ refused });
});

test('deleting a Segment leaves the others', () => {
  expect(deleteSegment([early, late], 0)).toEqual({ segments: [late] });
  expect(deleteSegment([early, late], 1)).toEqual({ segments: [early] });
});

test('moving an edge changes that Segment only, and leaves the given ones as they were', () => {
  const segments = [early, late];
  expect(moveEdge(segments, { index: 0, edge: 'end', frame: 25 }, FRAMES)).toEqual({
    segments: [{ start: 10, end: 25 }, late],
  });
  expect(moveEdge(segments, { index: 1, edge: 'start', frame: 20 }, FRAMES)).toEqual({
    segments: [early, { start: 20, end: 60 }],
  });
  expect(segments).toEqual([
    { start: 10, end: 20 },
    { start: 50, end: 60 },
  ]);
});

test.each<[string, EdgeMove, string]>([
  ['into the next Segment', { index: 0, edge: 'end', frame: 51 }, 'Segments cannot overlap'],
  ['past the next Segment', { index: 0, edge: 'end', frame: 70 }, 'Segments cannot overlap'],
  ['into the one before', { index: 1, edge: 'start', frame: 19 }, 'Segments cannot overlap'],
  ['past the one before', { index: 1, edge: 'start', frame: 5 }, 'Segments cannot overlap'],
  [
    'to its other edge',
    { index: 0, edge: 'end', frame: 10 },
    'A Segment must be at least one frame long',
  ],
  [
    'out of the Source',
    { index: 1, edge: 'end', frame: 101 },
    'A Segment must stay inside the Source',
  ],
])('an edge cannot be moved %s', (_case, move, refused) => {
  expect(moveEdge([early, late], move, FRAMES)).toEqual({ refused });
});

test('an edge can go as far as its neighbours, the ends of the Source, and one frame of length', () => {
  const segments = [early, late];
  const limits = (index: number, edge: 'start' | 'end') =>
    edgeLimits(segments, { index, edge }, FRAMES);
  expect(limits(0, 'start')).toEqual({ min: 0, max: 19 });
  expect(limits(0, 'end')).toEqual({ min: 11, max: 50 });
  expect(limits(1, 'start')).toEqual({ min: 20, max: 59 });
  expect(limits(1, 'end')).toEqual({ min: 51, max: 100 });
});

test('Segments that follow every rule pass the check', () => {
  expect(checkSegments([], FRAMES)).toBeNull();
  expect(checkSegments([early, { start: 20, end: 50 }, late], FRAMES)).toBeNull();
});

test.each<[string, Segment[], string]>([
  ['overlapping', [early, { start: 19, end: 30 }], 'Segments cannot overlap'],
  ['out of order', [late, early], 'Segments must be in time order'],
  ['empty', [early, { start: 30, end: 30 }], 'A Segment must be at least one frame long'],
  ['too long', [{ start: 90, end: 101 }], 'A Segment must stay inside the Source'],
  ['between two frames', [{ start: 1.5, end: 3 }], 'A Segment must start and end on whole frames'],
  ['not a number', [{ start: 1, end: NaN }], 'A Segment must start and end on whole frames'],
])('Segments that are %s do not pass the check', (_case, segments, reason) => {
  expect(checkSegments(segments, FRAMES)).toBe(reason);
});
