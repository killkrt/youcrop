import { useEffect, useState } from 'react';
import type { Project } from '../shared/project.ts';
import { cancelDownload, fetchProject, messageOf, retryDownload, ServerError } from './api.ts';
import { ProjectEditor } from './ProjectEditor.tsx';
import { segmentSaver } from './segment-saver.ts';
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
          onCancel={async () => setProject(await cancelDownload(project.id))}
          onRetry={async () => setProject(await retryDownload(project.id))}
        />
      )}
    </>
  );
}

interface SourceViewProps {
  project: Project;
  onCancel(): Promise<void>;
  onRetry(): Promise<void>;
}

function SourceView({ project, onCancel, onRetry }: SourceViewProps) {
  const { copy } = project.source;
  if (copy.status === 'ready') return <ProjectEditor project={project} media={copy.media} />;
  return <SourceDownload copy={copy} onCancel={onCancel} onRetry={onRetry} />;
}

/** The Project as the server has it, read again and again until its download ends. */
function useProject(id: string) {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settled =
    project !== null && !['waiting', 'downloading'].includes(project.source.copy.status);

  useEffect(() => {
    if (settled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = true;
    const read = async () => {
      let again = true;
      try {
        // Back on this page with a change on its way: let it arrive first. If it
        // could not be saved, the page still has it, and the server does not.
        const saver = segmentSaver(id);
        await saver.settled();
        const { unsaved } = saver;
        const project = await fetchProject(id);
        if (!current) return;
        setProject(unsaved === null ? project : { ...project, segments: unsaved });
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
