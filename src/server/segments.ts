import type { FastifyInstance } from 'fastify';
import { frameCount } from '../shared/frames.ts';
import { checkSegments, type SegmentList } from '../shared/segments.ts';
import { HttpError } from './http-error.ts';
import type { ProjectStore } from './project-store.ts';

const frame = { type: 'integer' };

const body = {
  type: 'object',
  required: ['segments'],
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        required: ['start', 'end'],
        additionalProperties: false,
        properties: { start: frame, end: frame },
      },
    },
  },
};

export function segmentRoutes(app: FastifyInstance, projects: ProjectStore): void {
  /** Saves the Project's Segments in place of the ones it had. */
  app.put<{ Params: { id: string }; Body: SegmentList }>(
    '/api/projects/:id/segments',
    { schema: { body } },
    async (request): Promise<SegmentList> => {
      const { segments } = request.body;
      const saved = await projects.update(request.params.id, (project) => {
        const { media } = project.source;
        if (media === null) throw new HttpError(409, 'The Source is not here yet');
        const refused = checkSegments(segments, frameCount(media));
        if (refused !== null) throw new HttpError(400, refused);
        return { ...project, segments };
      });
      return { segments: saved.segments };
    },
  );
}
