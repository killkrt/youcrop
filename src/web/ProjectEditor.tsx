import { useState } from 'react';
import { frameCount } from '../shared/frames.ts';
import type { Media, Project } from '../shared/project.ts';
import {
  addSegment,
  carve,
  deleteSegment,
  type EdgeMove,
  moveEdge,
  type Segment,
  type SegmentEdit,
} from '../shared/segments.ts';
import { Exports } from './Exports.tsx';
import { MarkControls } from './MarkControls.tsx';
import { Playback } from './playback.ts';
import { Player } from './Player.tsx';
import { PreviewControls } from './PreviewControls.tsx';
import { SegmentsList } from './SegmentsList.tsx';
import { type Shortcut, ShortcutList, useShortcuts } from './shortcuts.tsx';
import { StepControls } from './StepControls.tsx';
import { Timeline } from './Timeline.tsx';
import { UndoControls } from './UndoControls.tsx';
import { useMarks } from './use-marks.ts';
import { useSegments } from './use-segments.ts';

/** Where the user cuts: the player, the timeline and the Segments. */
export function ProjectEditor({ project, media }: { project: Project; media: Media }) {
  const [playback] = useState(() => new Playback(media));
  const { segments, change, undo, redo, saveError, saveAgain } = useSegments(project);
  const { marks, range, markStart, markEnd, clear } = useMarks();
  /** Why the last thing the user tried is not allowed. */
  const [refusal, setRefusal] = useState<string | null>(null);

  /** A range is marked for one change: once that is done, the marks go. */
  const changeWithRange = (edit: (segments: readonly Segment[]) => SegmentEdit) => {
    const refused = change(edit);
    setRefusal(refused);
    if (refused === null) clear();
  };
  /** Undoing also takes away the reason of a refusal: it was about other Segments. */
  const withoutRefusal = (step: (() => void) | null) =>
    step &&
    (() => {
      setRefusal(null);
      step();
    });
  const undoStep = withoutRefusal(undo);
  const redoStep = withoutRefusal(redo);

  const onMarkStart = () => {
    setRefusal(null);
    markStart(playback.frame);
  };
  const onMarkEnd = () => {
    setRefusal(null);
    markEnd(playback.frame);
  };
  const onMoveEdge = (move: EdgeMove) => {
    setRefusal(null);
    return change((segments) => moveEdge(segments, move, frameCount(media)));
  };

  /** Every shortcut of the page, in the order they are listed. */
  const shortcuts: Shortcut[] = [
    { keys: ['Space'], does: 'Play or pause', run: () => playback.togglePlay() },
    { keys: ['ArrowLeft'], does: 'One frame back', run: () => playback.step(-1), repeats: true },
    { keys: ['ArrowRight'], does: 'One frame forward', run: () => playback.step(1), repeats: true },
    { keys: ['I'], does: 'Mark start', run: onMarkStart },
    { keys: ['O'], does: 'Mark end', run: onMarkEnd },
    { keys: ['Mod+Z'], does: 'Undo', run: () => undoStep?.(), repeats: true },
    { keys: ['Mod+Shift+Z', 'Ctrl+Y'], does: 'Redo', run: () => redoStep?.(), repeats: true },
  ];
  useShortcuts(shortcuts);

  return (
    <>
      <Player projectId={project.id} playback={playback} />
      <PreviewControls playback={playback} segments={segments} />
      <Timeline
        media={media}
        playback={playback}
        segments={segments}
        marks={marks}
        onMoveEdge={onMoveEdge}
      />
      <StepControls playback={playback} />
      <MarkControls
        media={media}
        marks={marks}
        onMarkStart={onMarkStart}
        onMarkEnd={onMarkEnd}
        onCreateSegment={
          range && (() => changeWithRange((segments) => addSegment(segments, range, frameCount(media))))
        }
        onCarve={
          range === null || 'refused' in carve(segments, range)
            ? null
            : () => changeWithRange((segments) => carve(segments, range))
        }
      />
      <UndoControls onUndo={undoStep} onRedo={redoStep} />
      {refusal !== null && <p role="alert">{refusal}</p>}
      {saveError !== null && (
        <p role="alert">
          Your last changes are not saved: {saveError}{' '}
          <button type="button" onClick={saveAgain}>
            Save again
          </button>
        </p>
      )}
      <SegmentsList
        media={media}
        playback={playback}
        segments={segments}
        onDelete={(index) => {
          setRefusal(change((segments) => deleteSegment(segments, index)));
        }}
        onMoveEdge={onMoveEdge}
      />
      <Exports projectId={project.id} media={media} segments={segments} />
      <ShortcutList shortcuts={shortcuts} />
    </>
  );
}
