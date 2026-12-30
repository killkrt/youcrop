import type { Export } from '../shared/exports.ts';
import { isInProgress } from '../shared/project.ts';
import { fetchExports } from './api.ts';
import { type Followed, usePolling } from './use-polling.ts';

const EXPORTS: Followed<Export[]> = {
  read: fetchExports,
  isMoving: (exports) => exports.some(({ state }) => isInProgress(state)),
  refreshMs: 1000,
};

/** The Project's Exports as the server has them. */
export function useExports(projectId: string) {
  const { value, error, reload } = usePolling(EXPORTS, projectId);
  return { exports: value ?? [], error, reload: () => reload() };
}
