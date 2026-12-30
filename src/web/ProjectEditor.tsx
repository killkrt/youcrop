import { useState } from 'react';
import { frameCount } from '../shared/frames.ts';
import type { Media, Project } from '../shared/project.ts';
import {
  addSegment,
  carve,
  deleteSegment,
  type Segment,
  type SegmentEdit,
} from '../shared/segments.ts';
import { MarkControls } from './MarkControls.tsx';
import { Playback } from './playback.ts';
import { Player } from './Player.tsx';
import { SegmentsList } from './SegmentsList.tsx';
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

  return (
    <>
      <Player projectId={project.id} playback={playback} />
      <Timeline media={media} playback={playback} segments={segments} marks={marks} />
      <MarkControls
        media={media}
        marks={marks}
        onMarkStart={() => {
          setRefusal(null);
          markStart(playback.frame);
        }}
        onMarkEnd={() => {
          setRefusal(null);
          markEnd(playback.frame);
        }}
        onCreateSegment={
          range && (() => changeWithRange((segments) => addSegment(segments, range, frameCount(media))))
        }
        onCarve={
          range === null || 'refused' in carve(segments, range)
            ? null
            : () => changeWithRange((segments) => carve(segments, range))
        }
      />
      <UndoControls onUndo={withoutRefusal(undo)} onRedo={withoutRefusal(redo)} />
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
        segments={segments}
        onDelete={(index) => {
          setRefusal(change((segments) => deleteSegment(segments, index)));
        }}
      />
    </>
  );
}
