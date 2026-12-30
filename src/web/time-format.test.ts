import { expect, test } from 'vitest';
import { formatTime, parseTime } from './time-format.ts';

test.each([
  [0, '0:00.000'],
  [0.04, '0:00.040'],
  [62.3456, '1:02.346'],
  [59.9996, '1:00.000'],
  [3662.5, '1:01:02.500'],
])('%d seconds are written %s', (seconds, text) => {
  expect(formatTime(seconds)).toBe(text);
});

test.each([
  ['0:00.400', 0.4],
  ['1:02.345', 62.345],
  ['1:01:02.5', 3662.5],
  [' 12.5 ', 12.5],
  ['12,5', 12.5],
  ['.5', 0.5],
  ['7', 7],
  ['90:00', 5400],
])('%j is read as %d seconds', (text, seconds) => {
  expect(parseTime(text)).toBeCloseTo(seconds, 6);
});

test.each(['', ' ', 'soon', '-1', '1:60', '1:75:00', '1::2', '1:', '1.2.3', '1e3', '.'])(
  '%j is not a time',
  (text) => {
    expect(parseTime(text)).toBeNull();
  },
);
