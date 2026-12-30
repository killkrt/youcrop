import { fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';
import type { Project, SourceCopy } from '../shared/project.ts';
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

/** A Source copy of 50 frames: each lasts 0.04 seconds. */
export const readyCopy: SourceCopy = {
  status: 'ready',
  media: { duration: 2, frameRate: 25, width: 320, height: 180, hasAudio: true },
};

/** Brings the player to a time in seconds, as its own controls do. */
export function movePlayhead(seconds: number): void {
  const player = screen.getByLabelText<HTMLVideoElement>('Source player');
  player.currentTime = seconds;
  fireEvent.timeUpdate(player);
}
