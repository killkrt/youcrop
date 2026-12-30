# Build, run, and test

## Run with Docker

Needs Docker with Compose. From the repo root:

```sh
docker compose build    # build the image
docker compose up -d    # run it, then open http://localhost:3000
```

`docker compose down` stops the app and keeps the data.

The page has no login: anyone who can reach the port can use the app.

### Choose the data folder and the port

These settings belong to the machine, not to the project. Copy `.env.example` to `.env` (ignored by git) and edit it:

| Setting | Meaning | Default |
| --- | --- | --- |
| `YOUCROP_DATA` | Host folder that holds the app's data, as an absolute path | a Docker volume named `youcrop_data` |
| `YOUCROP_PORT` | Port of the page on the host | `3000` |

The app runs as user id 1000 inside the container. On a Linux host, that user must be able to write to the folder (`sudo chown 1000:1000 /path/to/folder`). If the folder is not writable the container stops at once and `docker compose logs` says why.

### Without Compose

```sh
docker build -t youcrop .
docker run -d --name youcrop -p 3000:3000 -v /path/to/folder:/data youcrop
```

## Run for development

Needs Node 26, plus yt-dlp and ffmpeg on the `PATH` (the page says which one is missing).

```sh
npm install
npm run dev:server    # API on http://127.0.0.1:3000, restarts on changes
npm run dev:web       # page with live reload, in a second terminal
```

## Server settings

The server reads these environment variables. The image already sets the first three.

| Variable | Meaning | Default | In the image |
| --- | --- | --- | --- |
| `HOST` | Address to listen on | `127.0.0.1` | `0.0.0.0` |
| `PORT` | Port to listen on | `3000` | `3000` |
| `DATA_DIR` | Data folder, created if missing | `./data` | `/data` |
| `YTDLP_PATH` | yt-dlp program | `yt-dlp` | |
| `FFMPEG_PATH` | ffmpeg program | `ffmpeg` | |

## Test

```sh
npm test              # server and interface tests
npm run typecheck
```

- Server tests (`src/server`) go through the HTTP interface. External programs are replaced by small fake executables: see `fakeProgram` in `src/server/testing.ts`.
- Interface tests (`src/web`) act on the page as the user does, with a fake `fetch`.
- No test reaches an external site.

## Code layout

- `src/server`: the Node server. Node runs the TypeScript files directly, so there is no server build; imports need the `.ts` extension.
- `src/web`: the React page, built by Vite into `dist/web`.
- `src/shared`: code used by both. It is type-checked without Node or browser types, so it stays pure.

Packages used only by the page go in `devDependencies`: Vite bundles them, and the image installs only `dependencies`.

## yt-dlp in the image

The image holds the standalone yt-dlp build for its architecture (arm64 or amd64). It lives in `/opt/yt-dlp`, owned by the app's user, so `yt-dlp -U` can update it in place. YouTube also needs a JavaScript runtime: `/etc/yt-dlp.conf` tells yt-dlp to use the image's Node.

To bundle another version, change `YTDLP_VERSION` in the `Dockerfile`.
