import { useState } from 'react';
import { frameCount } from '../shared/frames.ts';
import type { Media, Project } from '../shared/project.ts';
import {
  addSegment,
  carve,
  deleteSegment,
  type EdgeMove,
  moveEdge,
  replaceSegments,
  type Segment,
  type SegmentEdit,
} from '../shared/segments.ts';
import { EditControls } from './EditControls.tsx';
import { Exports } from './Exports.tsx';
import { MarkControls } from './MarkControls.tsx';
import { Playback } from './playback.ts';
import { Player } from './Player.tsx';
import { usePreview } from './preview.ts';
import { PreviewControls } from './PreviewControls.tsx';
import { SegmentsList } from './SegmentsList.tsx';
import { type Shortcut, ShortcutList, useShortcuts } from './shortcuts.tsx';
import { StepControls } from './StepControls.tsx';
import { Timeline } from './Timeline.tsx';
import { useMarks } from './use-marks.ts';
import { useSegments } from './use-segments.ts';

/** Where the user cuts: the player, the timeline and the Segments. */
export function ProjectEditor({ project, media }: { project: Project; media: Media }) {
  const [playback] = useState(() => new Playback(media));
  const { segments, change, undo, redo, saveError, saveAgain } = useSegments(project);
  const preview = usePreview(playback, segments);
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
      <Timeline
        media={media}
        playback={playback}
        segments={segments}
        marks={marks}
        onMoveEdge={onMoveEdge}
      >
        <PreviewControls preview={preview} available={segments.length > 0} />
      </Timeline>
      <div className="panel toolbar">
        <StepControls playback={playback} />
        <MarkControls
          media={media}
          marks={marks}
          onMarkStart={onMarkStart}
          onMarkEnd={onMarkEnd}
        />
        <EditControls
          onCreateSegment={
            range &&
            (() => changeWithRange((segments) => addSegment(segments, range, frameCount(media))))
          }
          onCarve={
            range === null || 'refused' in carve(segments, range)
              ? null
              : () => changeWithRange((segments) => carve(segments, range))
          }
          onUndo={undoStep}
          onRedo={redoStep}
        />
      </div>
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
        onPlay={preview.startOne}
        onMoveEdge={onMoveEdge}
      />
      <div className="columns">
        <Exports
          projectId={project.id}
          media={media}
          playback={playback}
          segments={segments}
          onRestoreSegments={(restored) => {
            setRefusal(change(() => replaceSegments(restored, frameCount(media))));
          }}
        />
        <ShortcutList shortcuts={shortcuts} />
      </div>
    </>
  );
}
