# 07 — Preview the result

Status: resolved
Blocked by: 04

Spec: `../spec.md` (story 18)

## What to build

A Preview mode in the player that plays only the Segments, in time order, skipping everything else, so the user can check the joins before an Export.

## Acceptance criteria

- [x] Starting a Preview plays from the first Segment and jumps to the next Segment when one ends.
- [x] The Preview stops at the end of the last Segment.
- [x] The page shows clearly when Preview is on, and the user can leave it at any time.
- [x] Preview is unavailable while the Project has no Segments.
- [x] Editing Segments during a Preview either updates what is played or ends the Preview; it never plays a stale set.

## Answer

Preview plays only the Segments and follows every change at once. Known limit: a frame outside the Segments can show briefly at a join in Chromium. Merged in 4d34ce6.
