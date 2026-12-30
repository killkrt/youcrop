import { expect, test } from 'vitest';
import { frameAt, frameCount, frameMiddle, nearestFrameStart, timeOf } from './frames.ts';

const ntsc = { duration: 10.01, frameRate: 30000 / 1001 };

test('a Source has as many frames as fit in its duration', () => {
  expect(frameCount({ duration: 2, frameRate: 25 })).toBe(50);
  expect(frameCount(ntsc)).toBe(300);
  // The sound goes on a little after the last picture.
  expect(frameCount({ duration: 2.023, frameRate: 25 })).toBe(50);
  // The measured duration was cut to six decimals: 100 frames are 3.336666… seconds.
  expect(frameCount({ duration: 3.336666, frameRate: 30000 / 1001 })).toBe(100);
  expect(frameCount({ duration: 0.01, frameRate: 25 })).toBe(1);
});

test('a frame is on screen from its own time until the time of the next', () => {
  const media = { duration: 2, frameRate: 25 };
  expect(timeOf(media, 10)).toBe(0.4);
  expect(frameAt(media, 0.4)).toBe(10);
  expect(frameAt(media, 0.4399)).toBe(10);
  expect(frameAt(media, 0.44)).toBe(11);
});

test('a time outside the Source gives its first or last frame', () => {
  const media = { duration: 2, frameRate: 25 };
  expect(frameAt(media, -1)).toBe(0);
  expect(frameAt(media, 2)).toBe(49);
  expect(frameAt(media, 99)).toBe(49);
});

test('every frame is found again from its time, also when a player rounds it', () => {
  for (const frameRate of [24000 / 1001, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60]) {
    const media = { duration: 7200, frameRate };
    for (let frame = 0; frame < frameCount(media); frame += 997) {
      const roundedDown = Math.floor(timeOf(media, frame) * 1e6) / 1e6;
      expect(frameAt(media, timeOf(media, frame))).toBe(frame);
      expect(frameAt(media, roundedDown)).toBe(frame);
      expect(frameAt(media, frameMiddle(media, frame))).toBe(frame);
    }
  }
});

test('a time written to the millisecond leads back to its frame, also at the end of the Source', () => {
  expect(nearestFrameStart({ duration: 2, frameRate: 25 }, 0.41)).toBe(10);
  expect(nearestFrameStart({ duration: 2, frameRate: 25 }, 0.43)).toBe(11);
  expect(nearestFrameStart({ duration: 2, frameRate: 25 }, 2)).toBe(50);
  for (let frame = 0; frame <= frameCount(ntsc); frame++) {
    const written = Number(timeOf(ntsc, frame).toFixed(3));
    expect(nearestFrameStart(ntsc, written)).toBe(frame);
  }
});
