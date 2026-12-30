# 06 — Carve and undo/redo

Status: resolved
Blocked by: 04

Spec: `../spec.md` (stories 13, 15)

## What to build

Carve: the user marks a range inside a Segment and removes it, which splits the Segment. Undo and redo cover every Segment change.

## Acceptance criteria

- [x] With a range marked inside a Segment, Carve removes that range and leaves two Segments.
- [x] A Carve that reaches one edge of the Segment leaves one shorter Segment; one that covers the whole Segment leaves none.
- [x] Carve is unavailable when the marked range touches no Segment.
- [x] A Carve leaves no object of its own on the timeline.
- [x] Undo and redo work for create, delete, edge moves, typed times, and Carve, by buttons and by the usual keyboard shortcuts.
- [x] Undone and redone states are saved automatically like any other change.
- [x] The history is per page visit and is empty after a reload.
- [x] The Segment rules module has unit tests for every Carve case and for undo/redo.

## Answer

Carve, undo and redo. Decided with the user: Carve removes the marked range from every Segment it reaches; the spec was updated. Merged in 520c7c4.
