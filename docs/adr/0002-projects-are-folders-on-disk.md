# Projects are folders on disk, not database rows

Each Project is stored as one folder holding a data file, the Source copy, and its Exports; there is no database. youcrop is a single-user tool with tens or hundreds of Projects, so we chose the simplest store: backing up is copying a folder, deleting a Project frees all its space at once, and data and media files cannot drift apart.

## Considered Options

- **SQLite for data, media in separate folders**: faster listing and stricter data, but adds a dependency and migrations, and lets rows and files fall out of sync. Worth revisiting only if Projects reach the thousands or the app becomes multi-user.
