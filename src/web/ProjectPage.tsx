import { isInProgress, type Project } from '../shared/project.ts';
import { cancelDownload, fetchProject, retryDownload } from './api.ts';
import { ProjectEditor } from './ProjectEditor.tsx';
import { segmentSaver } from './segment-saver.ts';
import { SourceDownload } from './SourceDownload.tsx';
import { type Followed, usePolling } from './use-polling.ts';

export function ProjectPage({ id }: { id: string }) {
  const { value: project, error, reload } = usePolling(PROJECT, id);

  return (
    <>
      {project !== null && <h1 className="project-title">{project.title}</h1>}
      {error !== null && <p role="alert">{error}</p>}
      {project !== null && (
        <SourceView
          project={project}
          onCancel={async () => reload(await cancelDownload(project.id))}
          onRetry={async () => reload(await retryDownload(project.id))}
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
  const { copy, link } = project.source;
  if (copy.status === 'ready') return <ProjectEditor project={project} media={copy.media} />;
  return <SourceDownload copy={copy} link={link} onCancel={onCancel} onRetry={onRetry} />;
}

const PROJECT: Followed<Project> = {
  read: readProject,
  isMoving: ({ source }) => isInProgress(source.copy),
  refreshMs: 1000,
};

async function readProject(id: string): Promise<Project> {
  // Back on this page with a change on its way: let it arrive first. If it
  // could not be saved, the page still has it, and the server does not.
  const saver = segmentSaver(id);
  await saver.settled();
  const { unsaved } = saver;
  const project = await fetchProject(id);
  return unsaved === null ? project : { ...project, segments: unsaved };
}
