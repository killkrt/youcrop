# 02 — Create a Project from a link and play its Source

Status: resolved
Blocked by: 01

Spec: `../spec.md` (stories 1–4, 8)

## What to build

The user pastes a link, picks a Source quality (best up to 1080p preselected), and creates a Project. The server downloads the Source as a job with progress, stores it in the Project's folder, and the Project page plays the server copy in a player.

## Acceptance criteria

- [x] Pasting a link shows the qualities available for that video, with the best up to 1080p preselected.
- [x] Creating the Project starts a download whose progress is visible on the page.
- [x] The download continues if the page is closed, and the page shows the current state when reopened.
- [x] When the download ends, the player plays the server copy with play, pause, and seek.
- [x] A failed download shows a clear message and a retry button.
- [x] The Project is one folder in the data volume holding its data file and the Source copy; its name is the video title.
- [x] Server tests use a fake downloader with a small generated video; no test reaches an external site.

## Answer

Projects are created from a link, downloaded as a job and played from the server copy. Checked with real YouTube videos at 1080p and 1440p. Merged in 40b56ba.
