import type { FastifyInstance } from 'fastify';
import type { Export, NewExport } from '../shared/exports.ts';
import { downloadAs } from './download-name.ts';
import type { ExportJobs } from './export-jobs.ts';
import { segmentsSchema } from './segments.ts';

interface ProjectParams {
  id: string;
}

interface ExportParams extends ProjectParams {
  exportId: string;
}

const body = {
  type: 'object',
  required: ['type', 'segments'],
  properties: {
    type: { enum: ['video', 'audio', 'gif'] },
    gifSize: { enum: ['small', 'medium', 'large'] },
    videoQuality: { enum: ['original', 'light', 'whatsapp'] },
    segments: segmentsSchema,
  },
  if: { properties: { type: { const: 'gif' } } },
  then: { required: ['gifSize'] },
};

export function exportRoutes(app: FastifyInstance, exportJobs: ExportJobs): void {
  app.get<{ Params: ProjectParams }>(
    '/api/projects/:id/exports',
    (request): Promise<Export[]> => exportJobs.list(request.params.id),
  );

  app.post<{ Params: ProjectParams; Body: NewExport }>(
    '/api/projects/:id/exports',
    { schema: { body } },
    async (request, reply): Promise<Export> => {
      const created = await exportJobs.create(request.params.id, request.body);
      reply.code(201);
      return created;
    },
  );

  app.post<{ Params: ExportParams }>(
    '/api/projects/:id/exports/:exportId/cancel',
    (request): Promise<Export> =>
      exportJobs.cancel(request.params.id, request.params.exportId),
  );

  /** Makes a failed or cancelled Export again. */
  app.post<{ Params: ExportParams }>(
    '/api/projects/:id/exports/:exportId/retry',
    async (request, reply): Promise<Export> => {
      const { id, exportId } = request.params;
      const retried = await exportJobs.retry(id, exportId);
      reply.code(202);
      return retried;
    },
  );

  app.delete<{ Params: ExportParams }>(
    '/api/projects/:id/exports/:exportId',
    async (request, reply) => {
      const { id, exportId } = request.params;
      await exportJobs.delete(id, exportId);
      reply.code(204);
    },
  );

  app.get<{ Params: ExportParams }>(
    '/api/projects/:id/exports/:exportId/file',
    async (request, reply) => {
      const { id, exportId } = request.params;
      const { folder, file, title, extension } = await exportJobs.file(id, exportId);
      reply.header('content-disposition', downloadAs(title, extension));
      return reply.sendFile(file, folder);
    },
  );
}
