import type { FastifyInstance } from 'fastify';
import type { ListedProject, NewProject, Project } from '../shared/project.ts';
import { HttpError } from './http-error.ts';
import { type LinkLookup, linkSchema } from './links.ts';
import type { ProjectStore, StoredProject } from './project-store.ts';
import type { ExportJobs } from './export-jobs.ts';
import type { SourceDownloads } from './source-downloads.ts';
import type { Uploads } from './uploads.ts';

export interface ProjectRoutesOptions {
  downloads: SourceDownloads;
  exportJobs: ExportJobs;
  links: LinkLookup;
  projects: ProjectStore;
  uploads: Uploads;
}

export function projectRoutes(app: FastifyInstance, options: ProjectRoutesOptions): void {
  const { downloads, exportJobs, links, projects, uploads } = options;

  // The Exports have their own route: a page asks for them over and over while one runs.
  const toProject = (
    { exports: _exports, ...stored }: StoredProject,
    before?: ReturnType<SourceDownloads['states']>,
  ): Project => ({
    ...stored,
    source: {
      link: stored.source.link,
      quality: stored.source.quality,
      copy: downloads.stateOf(stored, before),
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

  // In a scope of its own: only this route takes a file, and nothing else.
  app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    // Left unread: the file goes to the disk as it comes, and never has to fit in memory.
    scope.addContentTypeParser('application/octet-stream', (_request, _content, done) => done(null));
    const querystring = {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string', maxLength: 1024 } },
    };

    /** The body is the file itself, `name` the one it has on the user's computer. */
    scope.post<{ Querystring: { name: string } }>(
      '/api/projects/upload',
      { schema: { querystring } },
      async (request, reply): Promise<Project> => {
        const project = await uploads.receive(request.query.name, request.raw);
        downloads.start(project);
        reply.code(201);
        return toProject(project);
      },
    );
  });

  app.get('/api/projects', async (): Promise<ListedProject[]> => {
    const before = downloads.states();
    const list = await projects.list();
    return Promise.all(
      list.map(async (stored) => ({
        ...toProject(stored, before),
        ...(await projects.contents(stored.id)),
      })),
    );
  });

  app.get<{ Params: { id: string } }>(
    '/api/projects/:id',
    async (request): Promise<Project> => {
      const before = downloads.states();
      return toProject(await projects.read(request.params.id), before);
    },
  );

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const { id } = request.params;
    const stopJobs = () => Promise.all([downloads.stop(id), exportJobs.stopAllOf(id)]);
    await stopJobs();
    await projects.delete(id);
    // What was asked in the meantime may have started a new job, now without a Project.
    await stopJobs();
    reply.code(204);
  });

  /** Retries a failed or cancelled download. */
  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/download',
    async (request, reply): Promise<Project> => {
      const project = await downloads.retry(request.params.id);
      reply.code(202);
      return toProject(project);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/download/cancel',
    async (request): Promise<Project> => toProject(await downloads.cancel(request.params.id)),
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
