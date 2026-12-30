# 05 — Refine Segments precisely

Status: resolved
Blocked by: 04

Spec: `../spec.md` (stories 11, 17)

## What to build

Ways to move a Segment's start and end exactly where the user wants, plus keyboard shortcuts for the marking workflow.

## Acceptance criteria

- [x] Dragging a Segment edge moves it; the player shows the frame under the edge while dragging.
- [x] A dragged edge stops at the neighbouring Segment and at the Source's start and end.
- [x] The user can type a start or end time; an invalid or overlapping value is refused with a reason.
- [x] The user can step the playhead one frame back or forward.
- [x] Keyboard shortcuts exist for play/pause, mark start, mark end, and frame stepping, and are listed somewhere visible in the page.
- [x] Shortcuts do not fire while the user types in a field.

## Answer

Edge dragging, typed times, frame stepping and shortcuts. After the code review, each Segment also has "Set start" and "Set end", which bring an edge to the frame on screen (spec story 11). Merged in a45cdde.
