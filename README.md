# youcrop

A self-hosted web app that cuts videos. Paste a link or upload a file, mark the parts to keep, and export them as MP4, MP3 or GIF.

- **Works with YouTube and many other sites**, through [yt-dlp](https://github.com/yt-dlp/yt-dlp), which updates itself at every start.
- **Takes your own files too**, such as MP4, MOV, MKV, WebM or AVI. What browsers cannot play is converted.
- **Cuts to the exact frame.** Drag the edges on the timeline, type a time, or step frame by frame. Every change can be undone.
- **Shows the result first.** Preview plays only the parts you keep.
- **Makes videos that are easy to send.** Keep the original quality, make a lighter file, or one for WhatsApp that always stays within 16 MB.
- **Remembers your work.** Projects, videos and exports stay on your server until you delete them.
- **One Docker image**, with everything it needs inside. No database.

## Run it

You need Docker on an x86-64 machine:

```sh
docker run -d --name youcrop -p 3000:3000 -v youcrop_data:/data killkrt/youcrop
```

Then open <http://localhost:3000>. The first start can take up to a minute, while yt-dlp updates.

On an ARM machine, such as a Mac with Apple silicon, build the image from this repo instead:

```sh
git clone https://github.com/killkrt/youcrop.git
cd youcrop
docker compose up -d --build
```

On Unraid, follow the [Unraid guide](docs/unraid.md).

> [!WARNING]
> youcrop has no login. Anyone who can reach the page can use it and delete your projects: keep it on your home network or behind a VPN, not open to the internet.

## Use it

1. Paste the link of a video, choose the quality, and wait for the download. Or choose a video file from your computer, and keep the page open until it is uploaded.
2. Play the video. Press <kbd>I</kbd> where a part to keep begins and <kbd>O</kbd> where it ends. Repeat for as many parts as you like.
3. Check the result with Preview, then export it. The parts are joined in one file.

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> | Play or pause |
| <kbd>←</kbd> <kbd>→</kbd> | One frame back or forward |
| <kbd>I</kbd> <kbd>O</kbd> | Mark start, mark end |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Z</kbd> | Undo |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> | Redo |

Playlists and live broadcasts are not supported. If YouTube asks for a sign-in, youcrop can use a [cookies file](docs/cookies.md).

Download only videos you have the right to use, and respect the terms of the site they come from.

## More

- [Build, run, and test](docs/development.md): settings, development setup, and how the code is organised
- [Release the image and run it on Unraid](docs/unraid.md)
- [Cookies file](docs/cookies.md)
- [Glossary](GLOSSARY.md) and [design decisions](docs/adr/)

Made with Node, React, [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [FFmpeg](https://ffmpeg.org).

## License

[MIT](LICENSE)
