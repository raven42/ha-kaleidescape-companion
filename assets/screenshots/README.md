# Documentation screenshots

These supplied PNG captures illustrate the project README and user guides. Keep
their original resolution and aspect ratio so interface text stays readable when
opened at full size. Documentation uses linked Markdown images, which fit the
available text column in GitHub's renderer and open the full-resolution capture
when selected.

Place each image beside the task it illustrates, with descriptive alt text and a
short caption explaining the visible state. Treat titles, counts, dates and
enabled features as examples, not setup requirements. Update the image and
caption together when the interface changes.

| Screenshot                                                                                                                                                    | Documentation                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `kaleidescape-companion.png`                                                                                                                                  | [Project README](../../README.md)                               |
| `ha-integration.png`                                                                                                                                          | [Installation](../../docs/getting-started.md)                   |
| `settings.png`                                                                                                                                                | [Configuration](../../docs/guides/configuration.md)             |
| `library.png`, `journal-list.png`, `library-cover-preview.png`, `library-search.png`, `library-filters.png`, `movie-details.png`, `collection-management.png` | [Journal and Library](../../docs/guides/journal-and-library.md) |
| `metadata-manager.png`                                                                                                                                        | [Metadata](../../docs/guides/metadata.md)                       |
| `calendar.png`, `journal-year.png`                                                                                                                            | [Calendars](../../docs/guides/calendars.md)                     |
| `dashboard.png`, `dashboard-cover-layout.png`, `dashboard-full-library.png`, `dashboard-journal.png`                                                          | [Dashboard cards](../../docs/guides/dashboard-cards.md)         |
| `dashboard-remote.png`, `now-playing.png`, `now-playing-standby.png`, `now-playing-ready.png`, `player-remote.png`, `player-search.png`                       | [Player controls](../../docs/guides/player-controls.md)         |

These are documentation assets. Runtime packaging selects files only from the
integration directory and does not include this folder. Screenshots can contain
third-party title artwork, marks and UI data; those elements are not licensed
under the project's Apache-2.0 license. Do not reuse them outside documentation
without permission from their respective owners.
