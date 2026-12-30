import { useEffect, useState } from 'react';
import type { ListedProject } from '../shared/project.ts';
import { deleteProject, fetchProjects, messageOf, ServerError, thumbnailUrl } from './api.ts';
import { DeleteButton } from './DeleteButton.tsx';
import { Link } from './navigation.tsx';
import { formatSize } from './size-format.ts';

const REFRESH_MS = 2000;

/** The saved Projects, to open or delete. */
export function ProjectList() {
  const { projects, error, reload } = useProjects();

  return (
    <section>
      <h2>Projects</h2>
      {error !== null && <p role="alert">The Projects cannot be shown: {error}</p>}
      {projects?.length === 0 && <p>No Projects yet</p>}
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
                {sourceLabel(project)} · {formatSize(project.diskSpace)}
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

/** The list as the server has it, read again while a Source downloads or waits, or the server is away. */
function useProjects() {
  const [projects, setProjects] = useState<ListedProject[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An answer asked before a deletion must not bring the Project back.
    let current = true;
    const read = async () => {
      let again: boolean;
      try {
        const projects = await fetchProjects();
        if (!current) return;
        setProjects(projects);
        setError(null);
        again = projects.some(({ source }) =>
          ['waiting', 'downloading'].includes(source.copy.status),
        );
      } catch (reason) {
        if (!current) return;
        setError(messageOf(reason));
        again = !(reason instanceof ServerError);
      }
      if (again) timer = setTimeout(read, REFRESH_MS);
    };
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [version]);

  return { projects, error, reload: () => setVersion((version) => version + 1) };
}

/** The duration of the Source, or why there is none yet. */
function sourceLabel({ source: { copy } }: ListedProject): string {
  if (copy.status === 'ready') return formatDuration(copy.media.duration);
  if (copy.status === 'failed') return 'Download failed';
  if (copy.status === 'cancelled') return 'Download cancelled';
  if (copy.status === 'waiting') return 'Waiting to download';
  return copy.progress === null
    ? 'Downloading…'
    : `Downloading: ${Math.floor(copy.progress * 100)}%`;
}

/** As in "1:02:05" or "0:02". */
function formatDuration(duration: number): string {
  const total = Math.floor(duration);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const twoDigits = (number: number) => String(number).padStart(2, '0');
  const tail = twoDigits(total % 60);
  return hours > 0 ? `${hours}:${twoDigits(minutes)}:${tail}` : `${minutes}:${tail}`;
}
