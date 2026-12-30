/**
 * The rules of the Segments, the same for the page and the server. Pure:
 * every function returns new Segments and leaves the given ones alone.
 */

/**
 * A run of frames of the Source, numbered as in `frames.ts`. `start` is the
 * first frame in it and `end` is the first frame after it, so its length is
 * `end - start` and its times go from `timeOf(start)` to `timeOf(end)`.
 */
export interface FrameRange {
  start: number;
  end: number;
}

/**
 * A range to keep. A Project's Segments are always in time order and never
 * overlap; one may start on the frame where the one before ends.
 */
export type Segment = FrameRange;

/** Body and answer of `PUT /api/projects/:id/segments`. */
export interface SegmentList {
  segments: readonly Segment[];
}

/** What comes out of a change: the new Segments, or why it is not allowed. */
export type SegmentEdit = SegmentList | { refused: string };

/** Creates a Segment from a range, in a Source of `frameCount` frames. */
export function addSegment(
  segments: readonly Segment[],
  { start, end }: FrameRange,
  frameCount: number,
): SegmentEdit {
  return checked(
    [...segments, { start, end }].sort((a, b) => a.start - b.start),
    frameCount,
  );
}

/** Deletes the Segment at a position in the time order. */
export function deleteSegment(segments: readonly Segment[], index: number): SegmentEdit {
  return { segments: segments.toSpliced(index, 1) };
}

/** One of the two edges of the Segment at a position in the time order. */
export interface SegmentEdge {
  index: number;
  edge: 'start' | 'end';
}

/** Where to take an edge: the new value of the Segment's `start` or `end`. */
export interface EdgeMove extends SegmentEdge {
  frame: number;
}

/** Moves an edge exactly there, or refuses. */
export function moveEdge(
  segments: readonly Segment[],
  { index, edge, frame }: EdgeMove,
  frameCount: number,
): SegmentEdit {
  return checked(
    segments.map((segment, at) => (at === index ? { ...segment, [edge]: frame } : segment)),
    frameCount,
  );
}

/** The first and the last frame an edge can be moved to. */
export function edgeLimits(
  segments: readonly Segment[],
  { index, edge }: SegmentEdge,
  frameCount: number,
): { min: number; max: number } {
  const { start, end } = segments[index]!;
  return edge === 'start'
    ? { min: segments[index - 1]?.end ?? 0, max: end - 1 }
    : { min: start + 1, max: segments[index + 1]?.start ?? frameCount };
}

/** The first broken rule, in words for the user, or null when all is well. */
export function checkSegments(segments: readonly Segment[], frameCount: number): string | null {
  let previous: Segment | undefined;
  for (const segment of segments) {
    const { start, end } = segment;
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      return 'A Segment must start and end on whole frames';
    }
    if (end <= start) return 'A Segment must be at least one frame long';
    if (start < 0 || end > frameCount) return 'A Segment must stay inside the Source';
    if (previous !== undefined) {
      if (end <= previous.start) return 'Segments must be in time order';
      if (start < previous.end) return 'Segments cannot overlap';
    }
    previous = segment;
  }
  return null;
}

/** Every change ends here, so none can leave Segments that break a rule. */
function checked(segments: readonly Segment[], frameCount: number): SegmentEdit {
  const refused = checkSegments(segments, frameCount);
  return refused === null ? { segments } : { refused };
}
