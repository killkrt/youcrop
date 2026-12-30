import { expect, test } from 'vitest';
import { formatTime } from './time-format.ts';

test.each([
  [0, '0:00.000'],
  [0.04, '0:00.040'],
  [62.3456, '1:02.346'],
  [59.9996, '1:00.000'],
  [3662.5, '1:01:02.500'],
])('%d seconds are written %s', (seconds, text) => {
  expect(formatTime(seconds)).toBe(text);
});
