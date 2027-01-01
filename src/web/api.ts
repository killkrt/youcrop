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

/**
 * Creates a Project from a file of the user. Not with `fetch`, which does not
 * tell how much it has sent. Progress goes from 0 to 1.
 */
export function uploadVideo(
  file: File,
  { signal, onProgress }: { signal: AbortSignal; onProgress(progress: number): void },
): Promise<Project> {
  return new Promise((resolve, reject) => {
    const sending = new XMLHttpRequest();
    sending.open('POST', `/api/projects/upload?name=${encodeURIComponent(file.name)}`);
    sending.setRequestHeader('content-type', 'application/octet-stream');
    sending.upload.onprogress = ({ loaded, total }) => total > 0 && onProgress(loaded / total);
    sending.onload = () => {
      const { status, responseText } = sending;
      if (status === 201) resolve(JSON.parse(responseText));
      // youcrop has no limit: this comes from a proxy in front of it.
      else if (status === 413) reject(new ServerError(status, 'A proxy refuses files this large'));
      else reject(errorFrom(status, parseJson(responseText)));
    };
    sending.onerror = () => reject(new Error('The upload was cut off'));
    sending.onabort = () => reject(signal.reason);
    signal.addEventListener('abort', () => sending.abort());
    sending.send(file);
  });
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
  throw errorFrom(response.status, parseJson(await response.text()));
}

function errorFrom(status: number, answer: { message?: unknown } | null): Error {
  // Something in front of the server may answer without its JSON.
  if (typeof answer?.message !== 'string') return new Error(`The server answered ${status}`);
  return new ServerError(status, answer.message);
}

function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
