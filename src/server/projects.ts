import type { FastifyInstance } from 'fastify';
import type { ListedProject, NewProject, Project } from '../shared/project.ts';
import { HttpError } from './http-error.ts';
import { type LinkLookup, linkSchema } from './links.ts';
import type { ProjectStore, StoredProject } from './project-store.ts';
import type { SourceDownloads } from './source-downloads.ts';

export interface ProjectRoutesOptions {
  downloads: SourceDownloads;
  links: LinkLookup;
  projects: ProjectStore;
}

export function projectRoutes(app: FastifyInstance, options: ProjectRoutesOptions): void {
  const { downloads, links, projects } = options;

  const toProject = (stored: StoredProject): Project => ({
    ...stored,
    source: {
      link: stored.source.link,
      quality: stored.source.quality,
      copy: downloads.stateOf(stored),
    },
  });

  const body = {
    type: 'object',
    required: ['link', 'quality'],
    properties: { link: linkSchema, quality: { type: ['integer', 'null'] } },
  };

  app.post<{ Body: NewProject }>(
    '/api/projects',
    { schema: { body } },
    async (request, reply): Promise<Project> => {
      const { quality } = request.body;
      const { title, link, qualities } = await links.recall(request.body.link);
      if (!qualities.includes(quality)) {
        throw new HttpError(400, 'The video is not available in this quality');
      }
      const project = await projects.create({ title, link, quality });
      downloads.start(project);
      reply.code(201);
      return toProject(project);
    },
  );

  app.get('/api/projects', async (): Promise<ListedProject[]> => {
    const list = await projects.list();
    return Promise.all(
      list.map(async (stored) => ({
        ...toProject(stored),
        ...(await projects.contents(stored.id)),
      })),
    );
  });

  app.get<{ Params: { id: string } }>(
    '/api/projects/:id',
    async (request): Promise<Project> => toProject(await projects.read(request.params.id)),
  );

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const { id } = request.params;
    await downloads.stop(id);
    await projects.delete(id);
    // A retry asked in the meantime may have started a new one, now without a Project.
    await downloads.stop(id);
    reply.code(204);
  });

  /** Retries a failed download. */
  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/download',
    async (request, reply): Promise<Project> => {
      const { id } = request.params;
      const { source } = await projects.read(id);
      if (source.media !== null) throw new HttpError(409, 'The Source is already here');
      // Forget the old reason: if the server stops now, it is no longer the right one.
      const project = await projects.setDownloadError(id, null);
      if (!downloads.start(project)) throw new HttpError(409, 'The download is already running');
      reply.code(202);
      return toProject(project);
    },
  );

  app.get<{ Params: { id: string } }>('/api/projects/:id/source', (request, reply) => {
    const { folder, file } = projects.sourceCopy(request.params.id);
    return reply.sendFile(file, folder);
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/thumbnail', (request, reply) => {
    const { folder, file } = projects.thumbnail(request.params.id);
    return reply.sendFile(file, folder);
  });
}
