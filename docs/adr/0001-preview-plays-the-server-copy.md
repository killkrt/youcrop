# Preview plays the server copy of the Source, not the site's embedded player

The player always shows the copy of the Source that the server downloaded, never the origin site's embedded player (e.g. the YouTube iframe). We accept a wait for the download before any cutting can start, because in return the times seen while marking Segments are exactly the times used for the Export, there are no ads, videos that forbid embedding still work, and the same player works for every site the downloader supports.

## Considered Options

- **Embedded YouTube player, download only at Export**: cutting starts instantly, but times can drift from the exported file, ads interrupt, some videos cannot be embedded, and each new site would need its own player integration.
