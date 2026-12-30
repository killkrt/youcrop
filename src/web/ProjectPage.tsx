import { useEffect, useState } from 'react';
import type { Project } from '../shared/project.ts';
import { fetchProject, messageOf, retryDownload, ServerError } from './api.ts';
import { Player } from './Player.tsx';
import { SourceDownload } from './SourceDownload.tsx';

const REFRESH_MS = 1000;

export function ProjectPage({ id }: { id: string }) {
  const { project, setProject, error } = useProject(id);

  return (
    <>
      {project !== null && <h1>{project.title}</h1>}
      {error !== null && <p role="alert">{error}</p>}
      {project !== null && (
        <SourceView
          project={project}
          onRetry={async () => setProject(await retryDownload(project.id))}
        />
      )}
    </>
  );
}

function SourceView({ project, onRetry }: { project: Project; onRetry(): Promise<void> }) {
  const { copy } = project.source;
  if (copy.status === 'ready') return <Player projectId={project.id} />;
  return <SourceDownload copy={copy} onRetry={onRetry} />;
}

/** The Project as the server has it, read again and again while its Source downloads. */
function useProject(id: string) {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settled = project !== null && project.source.copy.status !== 'downloading';

  useEffect(() => {
    if (settled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = true;
    const read = async () => {
      let again = true;
      try {
        const project = await fetchProject(id);
        if (!current) return;
        setProject(project);
        setError(null);
      } catch (reason) {
        if (!current) return;
        setError(messageOf(reason));
        // The server's own answer will not change; a lost connection may come back.
        again = !(reason instanceof ServerError);
      }
      if (again) timer = setTimeout(read, REFRESH_MS);
    };
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id, settled]);

  return { project, setProject, error };
}
