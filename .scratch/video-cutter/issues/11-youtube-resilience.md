# 11 — Keep YouTube downloads working

Status: ready-for-agent
Blocked by: 02

Spec: `../spec.md` (stories 28, 29)

## What to build

Two defences against the usual YouTube breakages: an optional cookies file for when YouTube asks for a sign-in, and a downloader that updates itself when the container starts.

## Acceptance criteria

- [ ] An optional cookies file can be given to the container by configuration; when present, downloads use it.
- [ ] The cookies file is never shown, served, or logged by the app.
- [ ] Without a cookies file the app works as before.
- [ ] The downloader updates itself at container start; if the update fails (for example, no network) the app still starts with the bundled version.
- [ ] The status shown on the page reports the downloader version in use and whether a cookies file is loaded.
- [ ] When a download fails because the site asks for a sign-in, the message says so and points to the cookies option.
- [ ] `docs/` explains how to provide the cookies file and how to keep it safe.
