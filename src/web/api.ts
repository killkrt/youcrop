import type { Export, NewExport } from '../shared/exports.ts';
import type { LinkAnswer, ListedProject, NewProject, Project } from '../shared/project.ts';
import type { Segment, SegmentList } from '../shared/segments.ts';
import type { ServerStatus } from '../shared/status.ts';

/** After this long without an answer, a save counts as failed. */
const SAVE_TIMEOUT_MS = 15_000;

/** The server answered, with an error. The message is written for the user. */
export class ServerError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function fetchStatus(): Promise<ServerStatus> {
  return request('GET', '/api/status');
}

export function lookUpLink(link: string): Promise<LinkAnswer> {
  return request('POST', '/api/links', { link });
}

export function fetchProjects(): Promise<ListedProject[]> {
  return request('GET', '/api/projects');
}

export function createProject(project: NewProject): Promise<Project> {
  return request('POST', '/api/projects', project);
}

export function fetchProject(id: string): Promise<Project> {
  return request('GET', projectUrl(id));
}

export function deleteProject(id: string): Promise<void> {
  return request('DELETE', projectUrl(id));
}

export function retryDownload(id: string): Promise<Project> {
  return request('POST', `${projectUrl(id)}/download`);
}

export function cancelDownload(id: string): Promise<Project> {
  return request('POST', `${projectUrl(id)}/download/cancel`);
}

/** Goes through even if the page is left meanwhile. */
export function saveSegments(id: string, segments: readonly Segment[]): Promise<SegmentList> {
  const list: SegmentList = { segments };
  return request('PUT', `${projectUrl(id)}/segments`, list, {
    // Browsers refuse to keep more than 64 KiB alive, over all requests.
    keepalive: segments.length < 500,
    signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
  });
}

export function fetchExports(projectId: string): Promise<Export[]> {
  return request('GET', exportsUrl(projectId));
}

export function createExport(projectId: string, newExport: NewExport): Promise<Export> {
  return request('POST', exportsUrl(projectId), newExport);
}

export function retryExport(projectId: string, exportId: string): Promise<Export> {
  return request('POST', `${exportsUrl(projectId)}/${exportId}/retry`);
}

export function cancelExport(projectId: string, exportId: string): Promise<Export> {
  return request('POST', `${exportsUrl(projectId)}/${exportId}/cancel`);
}

export function deleteExport(projectId: string, exportId: string): Promise<void> {
  return request('DELETE', `${exportsUrl(projectId)}/${exportId}`);
}

/** Address of a finished Export. Opening it saves the file. */
export function exportFileUrl(projectId: string, exportId: string): string {
  return `${exportsUrl(projectId)}/${exportId}/file`;
}

/** Address of the Source copy, for the player. */
export function sourceUrl(id: string): string {
  return `${projectUrl(id)}/source`;
}

export function thumbnailUrl(id: string): string {
  return `${projectUrl(id)}/thumbnail`;
}

/** What to tell the user about a failed request. */
export function messageOf(error: unknown): string {
  return error instanceof ServerError ? error.message : 'Cannot reach the server';
}

function projectUrl(id: string): string {
  return `/api/projects/${encodeURIComponent(id)}`;
}

function exportsUrl(projectId: string): string {
  return `${projectUrl(projectId)}/exports`;
}

async function request<T>(
  method: string,
  url: string,
  body?: unknown,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  // 204: done, with nothing to say.
  if (response.status === 204) return undefined as T;
  if (response.ok) return response.json();
  // Something in front of the server may answer without its JSON.
  const { message } = await response.json().catch(() => ({}));
  if (typeof message !== 'string') throw new Error(`The server answered ${response.status}`);
  throw new ServerError(response.status, message);
}
