# Cookies file

YouTube sometimes asks for a sign-in: to check that you are not a bot, or to check your age. youcrop then says so on the page. To get past it, give it a file with the cookies of a browser where you are signed in. The file is optional: without it everything else works as before.

**The file works like a password.** Whoever has it can use the account it comes from. Using an account with a downloader can also get it banned, so use a spare account, not your main one.

## Make the file

youcrop needs a text file in the Netscape format. Its first line is `# Netscape HTTP Cookie File` or `# HTTP Cookie File`; a JSON export does not work. A browser extension can export it: pick one with care, since it can read your cookies. The yt-dlp project [names some](https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp).

YouTube replaces the cookies of open pages, which makes an exported file useless. To avoid it ([yt-dlp's advice](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies)):

1. Open a private window and sign in to YouTube.
2. In the same tab, go to `https://www.youtube.com/robots.txt`, and keep no other private tab open.
3. Export the cookies of `youtube.com`.
4. Close the private window and do not use that session again.

## Give it to youcrop

Set the path in `.env`, the settings file that git ignores (see [development.md](development.md#choose-the-data-folder-and-the-port)), then run `docker compose up -d`:

```sh
YOUCROP_COOKIES=/Users/me/private/youtube-cookies.txt
```

If the file does not exist, Compose stops with an error. Without Compose, add this to `docker run`:

```sh
-v /Users/me/private/youtube-cookies.txt:/config/cookies.txt:ro
```

The status at the bottom of the home page then says one of these:

| Status | Meaning |
| --- | --- |
| No cookies file | None was given |
| Cookies file loaded | Every lookup and download uses it. This does not tell whether the site still accepts the cookies |
| Cookies file cannot be used | The app cannot read it, or it is not in the Netscape format. Downloads go on without it |

When the cookies expire, export them again to the same path and run `docker compose restart`.

## Keep it safe

- Keep the file outside this repo and outside the data folder. As a safety net, git and the image build ignore `.env` and any file named like `*cookies*.txt`.
- Let only yourself read it: `chmod 600 youtube-cookies.txt`. On a Linux host the app reads it as user id 1000, so that user must own it (`sudo chown 1000 youtube-cookies.txt`).
- To revoke it, sign out of that account's sessions from the account's security page, then delete the file.

What youcrop does with it:

- The file is mounted read-only and never changed. No page or address of the app shows it, and its content is never logged.
- yt-dlp insists on writing to the file it is given, so each run gets a copy, in the data folder's `.youcrop-tmp/`, readable only by the app's user and deleted when the run ends. If the server is killed during a run, the copy stays until the next start.
