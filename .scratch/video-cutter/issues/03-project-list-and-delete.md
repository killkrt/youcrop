# 03 — Project list, delete, and duplicate-link warning

Status: ready-for-agent
Blocked by: 02

Spec: `../spec.md` (stories 5–7)

## What to build

The home page lists the saved Projects and lets the user open or delete them. Pasting a link that already belongs to a Project warns the user before anything is downloaded.

## Acceptance criteria

- [ ] The home page lists every Project with title, thumbnail, duration, and disk space used.
- [ ] Clicking a Project opens it.
- [ ] Deleting a Project asks for confirmation, then removes its whole folder.
- [ ] Projects survive a container restart.
- [ ] Pasting a link already used by a Project shows a warning with two choices: open the existing Project, or create a new one.
