import { isInProgress, type ListedProject } from '../shared/project.ts';
import { deleteProject, fetchProjects, thumbnailUrl } from './api.ts';
import { DeleteButton } from './DeleteButton.tsx';
import { Icon } from './Icon.tsx';
import { Link } from './navigation.tsx';
import { formatSize } from './size-format.ts';
import { formatDuration } from './time-format.ts';
import { type Followed, usePolling } from './use-polling.ts';

/** The saved Projects, to open or delete. */
export function ProjectList() {
  const { value: projects, error, reload } = usePolling(PROJECTS);

  return (
    <section className="panel">
      <h2 className="panel-title">
        <Icon name="folder" />
        Projects
      </h2>
      {error !== null && <p role="alert">The Projects cannot be shown: {error}</p>}
      {projects?.length === 0 && <p className="empty">No Projects yet</p>}
      <ul className="projects">
        {projects?.map((project) => (
          <li key={project.id}>
            <Link to={`/projects/${project.id}`}>
              {project.hasThumbnail ? (
                // The title is right beside it.
                <img className="thumbnail" src={thumbnailUrl(project.id)} alt="" loading="lazy" />
              ) : (
                <span className="thumbnail" />
              )}
              <span>
                <strong>{project.title}</strong>
                <br />
                <span className="project-meta">
                  {sourceLabel(project)} · {formatSize(project.diskSpace)}
                </span>
              </span>
            </Link>
            <DeleteButton
              question="Delete this Project and all its files?"
              onDelete={async () => {
                await deleteProject(project.id);
                reload();
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

const PROJECTS: Followed<ListedProject[]> = {
  read: fetchProjects,
  isMoving: (projects) => projects.some(({ source }) => isInProgress(source.copy)),
  refreshMs: 2000,
};

/** The duration of the Source, or why there is none yet. */
function sourceLabel({ source: { copy, link } }: ListedProject): string {
  // Nothing to download when the user uploaded the file.
  const uploaded = link === null;
  if (copy.status === 'ready') return formatDuration(copy.media.duration);
  if (copy.status === 'failed') return uploaded ? 'Preparation failed' : 'Download failed';
  if (copy.status === 'cancelled') return uploaded ? 'Preparation cancelled' : 'Download cancelled';
  if (copy.status === 'waiting') return uploaded ? 'Waiting to be prepared' : 'Waiting to download';
  const label = uploaded ? 'Preparing' : 'Downloading';
  return copy.progress === null ? `${label}…` : `${label}: ${Math.floor(copy.progress * 100)}%`;
}
