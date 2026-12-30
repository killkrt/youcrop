import type { FastifyInstance } from 'fastify';
import { frameCount } from '../shared/frames.ts';
import { checkSegments, type Segment, type SegmentList } from '../shared/segments.ts';
import { HttpError } from './http-error.ts';
import type { ProjectStore, StoredProject } from './project-store.ts';

const frame = { type: 'integer' };

/** What a list of Segments looks like in the body of a request. */
export const segmentsSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['start', 'end'],
    additionalProperties: false,
    properties: { start: frame, end: frame },
  },
};

/** Throws, with the reason, when the Project cannot have these Segments. */
export function acceptSegments({ source }: StoredProject, segments: readonly Segment[]): void {
  if (source.media === null) throw new HttpError(409, 'The Source is not here yet');
  const refused = checkSegments(segments, frameCount(source.media));
  if (refused !== null) throw new HttpError(400, refused);
}

const body = {
  type: 'object',
  required: ['segments'],
  properties: { segments: segmentsSchema },
};

export function segmentRoutes(app: FastifyInstance, projects: ProjectStore): void {
  /** Saves the Project's Segments in place of the ones it had. */
  app.put<{ Params: { id: string }; Body: SegmentList }>(
    '/api/projects/:id/segments',
    { schema: { body } },
    async (request): Promise<SegmentList> => {
      const { segments } = request.body;
      const saved = await projects.update(request.params.id, (project) => {
        acceptSegments(project, segments);
        return { ...project, segments };
      });
      return { segments: saved.segments };
    },
  );
}
