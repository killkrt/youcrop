import type { LinkedVideo, NewProject, Project } from '../shared/project.ts';
import type { ServerStatus } from '../shared/status.ts';

/** The server answered, with an error. The message is written for the user. */
export class ServerError extends Error {}

export function fetchStatus(): Promise<ServerStatus> {
  return request('GET', '/api/status');
}

export function lookUpLink(link: string): Promise<LinkedVideo> {
  return request('POST', '/api/links', { link });
}

export function createProject(project: NewProject): Promise<Project> {
  return request('POST', '/api/projects', project);
}

export function fetchProject(id: string): Promise<Project> {
  return request('GET', projectUrl(id));
}

export function retryDownload(id: string): Promise<Project> {
  return request('POST', `${projectUrl(id)}/download`);
}

/** Address of the Source copy, for the player. */
export function sourceUrl(id: string): string {
  return `${projectUrl(id)}/source`;
}

/** What to tell the user about a failed request. */
export function messageOf(error: unknown): string {
  return error instanceof ServerError ? error.message : 'Cannot reach the server';
}

function projectUrl(id: string): string {
  return `/api/projects/${encodeURIComponent(id)}`;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (response.ok) return response.json();
  // Something in front of the server may answer without its JSON.
  const { message } = await response.json().catch(() => ({}));
  if (typeof message !== 'string') throw new Error(`The server answered ${response.status}`);
  throw new ServerError(message);
}
