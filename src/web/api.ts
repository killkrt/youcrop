import type { ServerStatus } from '../shared/status.ts';

export async function fetchStatus(): Promise<ServerStatus> {
  const response = await fetch('/api/status');
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  return response.json();
}
