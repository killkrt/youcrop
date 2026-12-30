import { type HTMLAttributes, type PointerEvent, useRef, useState } from 'react';
import { type FrameGrid, frameCount } from '../shared/frames.ts';
import {
  edgeLimits,
  type EdgeMove,
  moveEdge,
  type Segment,
  type SegmentEdge,
} from '../shared/segments.ts';
import type { Playback } from './playback.ts';

/** How far from an edge, in pixels, it can be taken. */
export const EDGE_REACH = 6;
/** A press that moves less than this, in pixels, is a click. */
const CLICK_SLACK = 3;
/** Edges closer than this, in pixels, cannot be told apart by aiming. */
const SAME_PLACE = 4;

export interface EdgeDragOptions {
  media: FrameGrid;
  playback: Playback;
  segments: readonly Segment[];
  /** Called once per drag, when it ends well. */
  onMoveEdge(move: EdgeMove): void;
}

export interface EdgeDrag {
  /** The Segments to draw: with the dragged edge where the pointer has it. */
  shown: readonly Segment[];
  /** Whether an edge is being dragged now. */
  dragging: boolean;
  /** For the element that is as wide as the whole Source. */
  handlers: Pick<
    HTMLAttributes<HTMLElement>,
    'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'
  >;
  /** Whether the click being handled is only the end of a drag. */
  endedDrag(): boolean;
}

/** An edge near the pointer when it was pressed. */
interface NearEdge extends SegmentEdge {
  frame: number;
  /** In pixels. */
  distance: number;
}

/** From the press of the pointer to its release. */
interface Press {
  pointerId: number;
  x: number;
  /** The Segments it is about: if they change in the meantime, it is over. */
  segments: readonly Segment[];
  near: NearEdge[];
  /** Null while it may still be a click. */
  taken: { edge: NearEdge; playheadBefore: number; move: EdgeMove | null } | null;
}

/**
 * Drags the edges of the Segments. Nothing is changed until the pointer is
 * released: a drag that ends in any other way leaves everything as it was.
 */
export function useEdgeDrag({ media, playback, segments, onMoveEdge }: EdgeDragOptions): EdgeDrag {
  const frames = frameCount(media);
  const press = useRef<Press | null>(null);
  const dragged = useRef(false);
  /** Where the dragged edge is, in the Segments the drag began with. */
  const [draft, setDraft] = useState<{ segments: readonly Segment[]; move: EdgeMove } | null>(null);
  const current = draft?.segments === segments ? draft : null;

  /** Ends the press without changing anything. */
  const drop = () => {
    const taken = press.current?.taken;
    press.current = null;
    setDraft(null);
    if (taken) playback.seek(taken.playheadBefore);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (press.current !== null) return;
    dragged.current = false;
    // On a Mac, Ctrl and a click open the menu.
    if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const near = edgesOf(segments)
      .map((edge) => ({
        ...edge,
        distance: Math.abs(left + (edge.frame / frames) * width - event.clientX),
      }))
      .filter(({ distance }) => distance <= EDGE_REACH);
    if (near.length === 0) return;
    const { pointerId, clientX: x } = event;
    press.current = { pointerId, x, segments, near, taken: null };
    event.currentTarget.setPointerCapture(pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const pressed = press.current;
    if (pressed === null || event.pointerId !== pressed.pointerId) return;
    // The release was missed, or the Segments are no longer the same.
    if (event.buttons === 0 || pressed.segments !== segments) return drop();

    const distance = event.clientX - pressed.x;
    if (pressed.taken === null) {
      if (Math.abs(distance) < CLICK_SLACK) return;
      const edge = edgeToMove(pressed.near, segments, Math.sign(distance), frames);
      if (edge === null) return;
      pressed.taken = { edge, playheadBefore: playback.frame, move: null };
      dragged.current = true;
      playback.video?.pause();
    }

    const { index, edge, frame: from } = pressed.taken.edge;
    const { width } = event.currentTarget.getBoundingClientRect();
    const { min, max } = edgeLimits(segments, { index, edge }, frames);
    const wanted = from + Math.round((distance / width) * frames);
    const frame = Math.min(Math.max(wanted, min), max);
    if (frame === pressed.taken.move?.frame) return;
    const move = { index, edge, frame };
    // Kept here too: the release may come before the page is drawn again.
    pressed.taken.move = move;
    setDraft({ segments, move });
    // The end is the first frame left out: the last one kept is before it.
    playback.seek(edge === 'end' ? frame - 1 : frame);
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const pressed = press.current;
    if (pressed === null || event.pointerId !== pressed.pointerId) return;
    if (pressed.segments !== segments) return drop();
    press.current = null;
    setDraft(null);
    if (pressed.taken?.move) onMoveEdge(pressed.taken.move);
  };

  const onInterrupted = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerId === press.current?.pointerId) drop();
  };

  const moved = current && moveEdge(segments, current.move, frames);
  return {
    shown: moved !== null && 'segments' in moved ? moved.segments : segments,
    dragging: current !== null,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onInterrupted,
      // Also comes after every release, when there is nothing left to drop.
      onLostPointerCapture: onInterrupted,
    },
    endedDrag: () => dragged.current,
  };
}

function edgesOf(segments: readonly Segment[]): (SegmentEdge & { frame: number })[] {
  return segments.flatMap(({ start, end }, index) => [
    { index, edge: 'start' as const, frame: start },
    { index, edge: 'end' as const, frame: end },
  ]);
}

/**
 * The edge a drag to the left (-1) or to the right (1) is about: the nearest
 * one, but among edges in the same place the one with more room on that side.
 * So where two Segments touch, each side takes the edge that can go there, and
 * a very thin Segment grows.
 */
function edgeToMove(
  near: readonly NearEdge[],
  segments: readonly Segment[],
  direction: number,
  frames: number,
): NearEdge | null {
  const movable = near
    .map((edge) => {
      const { min, max } = edgeLimits(segments, edge, frames);
      return { edge, room: direction < 0 ? edge.frame - min : max - edge.frame };
    })
    .filter(({ room }) => room > 0);
  const nearest = Math.min(...movable.map(({ edge }) => edge.distance));
  return (
    movable
      .filter(({ edge }) => edge.distance - nearest < SAME_PLACE)
      .sort((a, b) => b.room - a.room)[0]?.edge ?? null
  );
}
