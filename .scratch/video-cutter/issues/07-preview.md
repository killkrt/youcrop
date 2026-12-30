# 07 — Preview the result

Status: ready-for-agent
Blocked by: 04

Spec: `../spec.md` (story 18)

## What to build

A Preview mode in the player that plays only the Segments, in time order, skipping everything else, so the user can check the joins before an Export.

## Acceptance criteria

- [ ] Starting a Preview plays from the first Segment and jumps to the next Segment when one ends.
- [ ] The Preview stops at the end of the last Segment.
- [ ] The page shows clearly when Preview is on, and the user can leave it at any time.
- [ ] Preview is unavailable while the Project has no Segments.
- [ ] Editing Segments during a Preview either updates what is played or ends the Preview; it never plays a stale set.
