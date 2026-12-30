# 03 — Project list, delete, and duplicate-link warning

Status: resolved
Blocked by: 02

Spec: `../spec.md` (stories 5–7)

## What to build

The home page lists the saved Projects and lets the user open or delete them. Pasting a link that already belongs to a Project warns the user before anything is downloaded.

## Acceptance criteria

- [x] The home page lists every Project with title, thumbnail, duration, and disk space used.
- [x] Clicking a Project opens it.
- [x] Deleting a Project asks for confirmation, then removes its whole folder.
- [x] Projects survive a container restart.
- [x] Pasting a link already used by a Project shows a warning with two choices: open the existing Project, or create a new one.

## Answer

Home page with the Project list, delete with confirmation, and the duplicate-link warning. The thumbnail is a frame of the Source copy, not the site's cover image. Merged in 6ed6815.
