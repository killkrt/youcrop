# 11 — Keep YouTube downloads working

Status: resolved
Blocked by: 02

Spec: `../spec.md` (stories 28, 29)

## What to build

Two defences against the usual YouTube breakages: an optional cookies file for when YouTube asks for a sign-in, and a downloader that updates itself when the container starts.

## Acceptance criteria

- [x] An optional cookies file can be given to the container by configuration; when present, downloads use it.
- [x] The cookies file is never shown, served, or logged by the app.
- [x] Without a cookies file the app works as before.
- [x] The downloader updates itself at container start; if the update fails (for example, no network) the app still starts with the bundled version.
- [x] The status shown on the page reports the downloader version in use and whether a cookies file is loaded.
- [x] When a download fails because the site asks for a sign-in, the message says so and points to the cookies option.
- [x] `docs/` explains how to provide the cookies file and how to keep it safe.

## Answer

Optional cookies file (`docs/cookies.md`) and yt-dlp update at container start, nightly channel by default. Not tried with real cookies or a real sign-in request. Merged in 26ab7e5.
