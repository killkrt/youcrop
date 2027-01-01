import { act, fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';
import type { Media, Project, SourceCopy } from '../shared/project.ts';
import type { Segment } from '../shared/segments.ts';

type Answer = unknown | ((body: unknown) => unknown);

/**
 * Stands in for the server. Keys are like "GET /api/status"; an answer is the
 * JSON to send, a Response, or a function from the request's body to those.
 */
export function fakeServer(answers: Record<string, Answer>): void {
  // Every Project page asks for its Exports: tests about something else need not say so.
  const all: Record<string, Answer> = { 'GET /api/projects/p1/exports': [], ...answers };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const answer = all[`${init.method ?? 'GET'} ${url}`];
    if (answer === undefined) return failure(404, 'Not found');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    const result = await (typeof answer === 'function' ? answer(body) : answer);
    return result instanceof Response ? result : Response.json(result);
  });
}

/** Stands in for the server while a file is uploaded: the test decides how it goes. */
export function fakeUpload() {
  const uploads: FakeRequest[] = [];
  class FakeRequest {
    upload: { onprogress?: (event: { loaded: number; total: number }) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    status = 0;
    responseText = '';
    url = '';
    sent: unknown;
    aborted = false;
    open(method: string, url: string) {
      this.url = `${method} ${url}`;
    }
    setRequestHeader() {}
    send(body: unknown) {
      this.sent = body;
      uploads.push(this);
    }
    abort() {
      this.aborted = true;
      this.onabort?.();
    }
  }
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  const latest = () => uploads.at(-1)!;
  return {
    latest,
    progress: (share: number) =>
      act(() => latest().upload.onprogress?.({ loaded: share * 1000, total: 1000 })),
    answer: (status: number, body: string) =>
      act(async () => {
        Object.assign(latest(), { status, responseText: body });
        latest().onload?.();
      }),
    cutOff: () => act(async () => latest().onerror?.()),
  };
}

/** An error as the server sends it. */
export function failure(statusCode: number, message: string): Response {
  return Response.json({ statusCode, message }, { status: statusCode });
}

export function projectWith(copy: SourceCopy, segments: Segment[] = []): Project {
  return {
    id: 'p1',
    title: 'Surfing at dawn',
    createdAt: '2026-12-30T10:00:00.000Z',
    source: { link: 'https://videos.example/watch/1', quality: 720, copy },
    segments,
  };
}

/** 50 frames: each lasts 0.04 seconds. */
export const sampleMedia: Media = {
  duration: 2,
  frameRate: 25,
  width: 320,
  height: 180,
  hasAudio: true,
};

export const readyCopy: SourceCopy = { status: 'ready', media: sampleMedia };

/** Brings the player to a time in seconds, as its own controls do. */
export function movePlayhead(seconds: number): void {
  const player = screen.getByLabelText<HTMLVideoElement>('Source player');
  player.currentTime = seconds;
  fireEvent.seeking(player);
  fireEvent.timeUpdate(player);
  fireEvent.seeked(player);
}

/**
 * Makes the player play and pause, which jsdom does not: call it before the
 * page opens. Time does not run by itself: see `playTo`.
 */
export function fakePlaying(): void {
  const media = HTMLMediaElement.prototype;
  const playing = new WeakSet<HTMLMediaElement>();
  vi.spyOn(media, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
    return !playing.has(this);
  });
  vi.spyOn(media, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    playing.add(this);
    fireEvent.play(this);
  });
  vi.spyOn(media, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    if (playing.delete(this)) fireEvent.pause(this);
  });
}

/** Lets the player play on to a time in seconds. */
export function playTo(seconds: number): void {
  const player = screen.getByLabelText<HTMLVideoElement>('Source player');
  if (player.paused) throw new Error('The player is not playing');
  player.currentTime = seconds;
  fireEvent.timeUpdate(player);
}
