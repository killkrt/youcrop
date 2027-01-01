# 01 — Choose the quality of a video Export

Status: resolved

## What to build

Let the user choose how good, and so how heavy, an exported video is, above all to send it on WhatsApp. Presets that adapt to the Source and the duration (chosen by the user over a slider of the size and over fixed presets).

## Acceptance criteria

- [x] A video can be exported as Original (as before), Light, or WhatsApp.
- [x] Light has at most 720p and about 30 frames per second, and never enlarges a smaller Source.
- [x] WhatsApp is never above 16 MB (limit chosen by the user): when needed, the bit rate and the picture size go down.
- [x] The page warns when a long video will lose quality, and refuses one too long to fit.
- [x] The list tells the quality of each Export, and Restore brings it back.
- [x] Exports made before this still work, as Original ones.

## Answer

`videoQuality` in an Export. See "Light and WhatsApp videos" in `docs/development.md`.
