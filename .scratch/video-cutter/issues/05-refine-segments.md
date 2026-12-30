# 05 — Refine Segments precisely

Status: ready-for-agent
Blocked by: 04

Spec: `../spec.md` (stories 11, 17)

## What to build

Ways to move a Segment's start and end exactly where the user wants, plus keyboard shortcuts for the marking workflow.

## Acceptance criteria

- [ ] Dragging a Segment edge moves it; the player shows the frame under the edge while dragging.
- [ ] A dragged edge stops at the neighbouring Segment and at the Source's start and end.
- [ ] The user can type a start or end time; an invalid or overlapping value is refused with a reason.
- [ ] The user can step the playhead one frame back or forward.
- [ ] Keyboard shortcuts exist for play/pause, mark start, mark end, and frame stepping, and are listed somewhere visible in the page.
- [ ] Shortcuts do not fire while the user types in a field.
