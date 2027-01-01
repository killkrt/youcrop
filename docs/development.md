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
| `YOUCROP_COOKIES` | Cookies file for sites that ask for a sign-in, as an absolute path: see [cookies.md](cookies.md) | none |
| `YOUCROP_YTDLP_UPDATE` | Where yt-dlp updates itself from at start: `nightly`, `stable` or `off` | `nightly` |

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

The server reads these environment variables. The last column is what the image sets.

| Variable | Meaning | Default | In the image |
| --- | --- | --- | --- |
| `HOST` | Address to listen on | `127.0.0.1` | `0.0.0.0` |
| `PORT` | Port to listen on | `3000` | `3000` |
| `DATA_DIR` | Data folder, created if missing | `./data` | `/data` |
| `YTDLP_PATH` | yt-dlp program | `yt-dlp` | `/opt/yt-dlp/yt-dlp` |
| `YTDLP_UPDATE` | Channel to update yt-dlp from at start: `nightly`, `stable` or `off`. Needs `YTDLP_PATH` to be a path, not just a name | `off` | `nightly` |
| `COOKIES_FILE` | Cookies file, used if it is there | | `/config/cookies.txt` |
| `FFMPEG_PATH` | ffmpeg program | `ffmpeg` | |
| `FFPROBE_PATH` | ffprobe program, part of ffmpeg | `ffprobe` | |

## Test

```sh
npm test              # server and interface tests
npm run typecheck
```

- Server tests (`src/server`) go through the HTTP interface: start with `testApp` in `src/server/testing.ts`, and with `createReadyProject` when the test needs a Project to work on. The one exception is the update of yt-dlp, which runs before the app exists: `yt-dlp-update.test.ts` calls `updateYtDlp`. Sites are replaced by `fakeDownloader`, yt-dlp by small fake executables (`fakeProgram`).
- Server tests need the real ffmpeg and ffprobe on the `PATH`: they generate a two-second video and measure it.
- Interface tests (`src/web`) act on the page as the user does, with a fake server: see `fakeServer` in `src/web/testing.ts`.
- No test reaches an external site.

## Code layout

- `src/server`: the Node server. Node runs the TypeScript files directly, so there is no server build; imports need the `.ts` extension.
- `src/web`: the React page, built by Vite into `dist/web`.
- `src/shared`: code used by both. It is type-checked without Node or browser types, so it stays pure.

Packages used only by the page go in `devDependencies`: Vite bundles them, and the image installs only `dependencies`.

## Frames and Segments

- Segments are stored as frame numbers, not seconds. `start` is the first frame kept and `end` is the first frame after it, so the end is exclusive. `src/shared/frames.ts` turns frames into times and back.
- Marking an end keeps the frame on screen: the stored `end` is the next frame.
- `src/shared/segments.ts` holds the rules. The page uses them for every change, and the server checks what it receives with the same rules.
- In the page, `playback.ts` is the only way to read or move the playhead, and `change` in `use-segments.ts` the only way to change the Segments. `segment-saver.ts` saves each change.
- A seek waits for the one before to end, and only the latest one waiting is done. Without this, Chrome shows no picture while an edge of a large Source is dragged.
- `use-edge-drag.ts` drags the edges of the Segments. It calls `change` once, when the pointer is released. A drag that ends in any other way, or whose Segments change in the meantime (an undo), leaves no trace.
- "Set start" and "Set end" on a Segment bring that edge to the frame on screen, so stepping frame by frame can adjust it. They follow the same rules as a typed time, and "Set end" keeps the frame on screen, as marking an end does.
- Every `change` can be undone. The history is in `use-segments.ts`, lives as long as the Project page is open, and follows the rules in `segments.ts`. Undoing and redoing save like any other change.
- A Carve removes the marked range from every Segment it reaches, so one range can shorten two Segments and remove those between them.
- `preview.ts` plays the Preview by seeking over what is outside the Segments. It acts only while the player plays, and leaves a Segment about two repaints early, so that the first frame outside is not seen. A player that goes on drawing frames outside while a seek waits for the Source (WebKit does) is made black and silent until it gets there. It follows every change of the Segments at once.
- The play button of a Segment is a Preview of that Segment alone. If the Segments change meanwhile, it plays what is left of that Segment, and ends when nothing is.

## Look of the page

- The page is always dark. Its colours are variables at the top of `src/web/styles.css`: use those, not new values.
- Icons are in `src/web/Icon.tsx`, drawn by hand on a square of 24, so no icon package is needed. They are hidden from screen readers: a button with only an icon needs an `aria-label` and a `title`.
- The icon of the browser tab is `src/web/public/favicon.svg`. `favicon.png` (48 pixels) is for browsers that do not read SVG, and `apple-touch-icon.png` (180 pixels, square corners) for the Home Screen of iPhone and iPad. They are drawn from the SVG: change all three together.
- The bar under the video is the browser's own, so it looks different in Chrome and Safari.

## Keyboard shortcuts

The table `shortcuts` in `ProjectEditor.tsx` holds every shortcut of the page: add a line there, and it works and is listed. `shortcuts.tsx` runs them.

- They are silent while a field has the focus. Enter in a time field leaves the field, unless the time is refused.
- Space on a focused button only presses the button.
- The player of an Export has the focus as soon as it opens, and keeps Space and the arrows for itself (`data-own-keys`).
- A focused menu keeps the keys that choose from it: Space, the arrows and the letters its options begin with. After such a letter it keeps every letter for one second, so a name can be typed whole.

## Exports

- An Export keeps its own copy of the Segments, sent by the page when the user asks for it. Later changes do not touch it, and a retry uses the same ones.
- "Restore" puts the Segments, the type and the GIF size or video quality of an Export back on the page, in place of the ones there. It is one `change`, so Undo brings back the Segments of before. The button says "In use" while the page already matches that Export.
- "Play" shows the finished file itself, under its line in the list (`src/web/ExportPlayer.tsx`). It is not a Preview, which plays the Source. One Export is open at a time, and it never plays together with the Source.
- `src/server/export-jobs.ts` runs the jobs and `src/server/cut.ts` calls ffmpeg. A new type of Export needs an `ExportFormat` in `src/server/formats.ts`, its name in `ExportType` and in the schema of `src/server/exports.ts`, and its place in the page (`src/web/NewExportForm.tsx`).
- An original video has one picture for each frame of the Segments: the one the player shows in the middle of that frame. A Source with a variable frame rate therefore gives an Export with a steady one, the Source's average.
- ffmpeg runs several times: Segments close to each other are cut together into a piece, pictures and sound apart, and a last run joins the pieces. Long gaps are jumped over, not decoded.
- Sound is always stereo at 48 kHz. The comments in `cut.ts` name the ffmpeg 9.1 bugs it works around: try the tests again after an ffmpeg upgrade.
- The tests in `exports.test.ts` use a video whose pictures show their own number and whose sound changes level at each frame, so they check exactly what is kept.

| Type | File |
| --- | --- |
| Video, Original | MP4: H.264 at the size of the Source, AAC at 192 kbit/s |
| Video, Light | MP4: H.264 within 1280x720 (or 720x1280) at about 30 frames per second, AAC at 128 kbit/s |
| Video, WhatsApp | The same as Light, but never above 16 MB. Refused above 15 minutes |
| Audio | MP3 at 192 kbit/s. Refused when the Source has no sound |
| GIF | 320 (small), 480 (medium) or 640 (large) pixels wide, no sound, plays forever |

### Light and WhatsApp videos

The rules are in `src/shared/video-quality.ts`, the encoding in `src/server/formats.ts`.

- **Never enlarged**: a smaller Source keeps its own size, and one up to about 44 frames per second keeps its frame rate. Above that the video takes one frame every 2, 3 and so on, whichever brings it nearest to 30.
- **WhatsApp limit**: 16 MB, chosen by the user. It is the old limit of WhatsApp: today's seems to be 64 MB or more, but a small file is quick to send. To change it, edit `WHATSAPP_MAX_BYTES`, and the two durations next to it.
- **How it fits**: the light video is made first. If it is below the limit, that is the result. If not, it is encoded again in two runs, at the bit rate that fills the limit. The file is then measured: if it is still too heavy, it is made again with fewer bits.
- **Smaller pictures**: with few bits, small pictures look better than large ones full of blocks. The size follows from how many bits the light video took, so from what it shows, and its smaller side is never below 240 pixels.
- **Duration**: above 3 minutes the page warns that quality may drop.

Perceived quality (VMAF, from 0 to 100) of three sample clips of 10 seconds, by height. The height that youcrop chooses is in the third column:

| Clip | Bit rate of the pictures | Chosen | 720 | 540 | 432 | 360 | 240 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cartoon | 1000 kbit/s | 551 | 76 | 76 | 73 | 69 | 57 |
| Cartoon | 200 kbit/s | 240 | 25 | 35 | 39 | 39 | 34 |
| Jellyfish, much movement | 1000 kbit/s | 600 | 73 | 77 | 79 | 79 | 77 |
| Jellyfish, much movement | 200 kbit/s | 240 | 17 | 24 | 28 | 31 | 36 |
| Animated film | 1000 kbit/s | 720 | 97 | 95 | 94 | 92 | 85 |
| Animated film | 200 kbit/s | 293 | 50 | 59 | 63 | 64 | 62 |

### MP3

An MP3 encoder adds some silence before and after the sound. The file says how much, so ffmpeg and browsers play exactly the duration of the Segments. A player that ignores this plays up to about 50 ms more.

### GIF

- **Width**: a Source narrower than the chosen size keeps its own width. The sizes are in `src/shared/gif.ts`.
- **Frame rate**: the GIF takes one frame every 1, 2, 3 and so on, whichever brings it nearest to 15 per second: 12 from a Source at 24, 12.5 from 25, 15 from 30 or 60. An even step keeps movement even. The count goes on across the joins, so a Segment of a single frame may have no picture in the GIF.
- **Timing**: a GIF counts time in hundredths of a second. Each frame goes on the hundredth nearest to its exact time, so the total stays right at rates such as 29.97.
- **Memory**: the 256 colours are chosen in a run of their own (`palettegen`), on 1000 frames at most, and used in the next one. Memory stays at about 150 MB for any duration. In a single run all the frames would wait in memory: 750 MB for one minute.
- **Disk**: the temporary files take about half the size of the GIF, and go away with the job.
- **Warning**: above 30 seconds the page shows a guess of the size, 0.4 bytes for each pixel of each frame. Only the pictures decide the real size. Measured on 30 seconds at 480 pixels:

| Content | Real size | Guess |
| --- | --- | --- |
| Shaky film with grain | 25 MB | 15 MB |
| Action film | 21 MB | 14 MB |
| Interview | 12 MB | 19 MB |
| Cartoon | 10 MB | 19 MB |
| Recording of a screen | 1.6 MB | 23 MB |

## Uploaded files

The user can upload a file instead of pasting a link: `POST /api/projects/upload?name=<file name>`, with the file as the body.

- The file goes to the disk as it arrives, so its size does not matter to the memory. youcrop sets no limit, but a proxy in front of it may have one.
- The upload belongs to the page: leaving it stops the upload, and nothing is kept (`src/web/VideoUpload.tsx`). The Project is created once the whole file is there and is known to be a video (`src/server/uploads.ts`).
- Then a job in the queue of the downloads makes the Source copy (`src/server/uploaded-video.ts`). H.264 and VP9 pictures that browsers play, and AAC sound, are copied without loss. Anything else is encoded again, as H.264 and AAC at the same size.
- AVI, WMV, MPEG and Ogg files are always encoded again: they do not give every frame an exact time.
- Only the first picture track and the first sound track are kept.
- An HDR video becomes 8-bit H.264 that is still marked as HDR: its colours are not converted.
- The uploaded file stays in the Project until the Source copy is there, so a retry does not need another upload. It goes away right after.
- In the data file, such a Source has `null` as its link and quality.

## Jobs

Making a Source copy and an Export are jobs (`src/server/jobs.ts`). A `Jobs` is a queue that runs one job at a time, in order of arrival. `app.ts` makes two, one for the Sources, downloaded or uploaded, and one for the Exports: one of each can run together. Looking up a link is not a job and never waits. `src/server/stored-job.ts` holds the rules that both share: what is recorded, and when a job can be retried or cancelled.

- Jobs live in memory and go on when the page closes. Each one records its result in the Project's data file.
- The data file never says that a job is waiting or running. After a restart, clean or not, an Export or a download with no result is therefore shown as failed, and can be retried. Nothing restarts on its own.
- A cancelled job is shown as cancelled, also after a restart, and can be retried like a failed one. The cancellation is recorded before the job is stopped; a job that ends in that very moment keeps its result.
- A retry goes to the end of the queue. A waiting Export keeps the Segments it was asked with.
- A job writes only in a temporary folder (`WorkDirs.use`) and moves its finished file into the Project as its last step.
- The file of an Export is moved in first and recorded in the data file right after. If recording it fails, the file is removed; if the server is killed in between, the next start removes it.
- Deleting a Project or an Export first stops its jobs, waiting ones included, and waits for their end (`Jobs.stop`).

## Data folder

| Path | Content |
| --- | --- |
| `projects/<id>/project.json` | The Project's data |
| `projects/<id>/source.mp4` | The Source copy, there only once it is complete |
| `projects/<id>/upload` | The file that the user uploaded, there only until the Source copy is |
| `projects/<id>/exports/<export id>.mp4`, `.mp3` or `.gif` | A finished Export, there only once it is complete |
| `projects/<id>/thumbnail.jpg` | A frame of the Source copy, for the list of Projects; missing when it could not be made |
| `.youcrop-yt-dlp/<channel>` | The updated yt-dlp program, kept for the next start. Safe to delete while the server is stopped |
| `.youcrop-tmp/` | Partial downloads and uploads, and other temporary files, emptied when the server starts |

Nothing is written outside this folder, not even temporary files. yt-dlp also unpacks itself there while it runs, so the folder must not be on a disk mounted with `noexec`. Run only one server on a data folder.

A Project whose data file is damaged is left out of the list, and the server log names it; deleting its folder by hand is safe.

## yt-dlp in the image

The image holds the standalone yt-dlp build for its architecture (arm64 or amd64), in `/opt/yt-dlp`. YouTube also needs a JavaScript runtime: the server tells yt-dlp to use the Node it runs on itself.

To bundle another version, change `YTDLP_VERSION` in the `Dockerfile`.

### Updates

YouTube changes often and breaks old versions of yt-dlp, so the server updates it at every start, before the page opens (`src/server/yt-dlp-update.ts`). To update a running app, use `docker compose restart`. `docker compose logs` tells what happened, and the page shows the version in use.

- **The bundled yt-dlp never changes.** A copy is updated, and used only if it then runs. It is kept in the data folder, so the next start needs a download only when there is something newer.
- **A failed update does not stop the app.** It goes on with the newest version it already has. All of this may delay the start by about a minute at most.

The default channel is `nightly`. yt-dlp [recommends it for regular users](https://github.com/yt-dlp/yt-dlp/blob/2026.12.12/README.md#update): fixes for YouTube arrive there within days, while a stable version comes out about once a month. The price is that a nightly version can bring a new bug. In that case set `YOUCROP_YTDLP_UPDATE` to `stable`, or to `off` for the bundled version.
