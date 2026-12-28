# Changelog

Notable changes to Planchette. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semantic versioning](https://semver.org/spec/v2.0.0.html).

`docs/release-notes.md` is a different thing: it is the install and first-run
guidance published as the body of every GitHub release, and it does not change
from one version to the next.

## [Unreleased]

### Changed

- The workspace guides and the Claude skill no longer say the table is always 55
  inches. They say to pick the real table's size in the **Surface** menu, and to
  read it from `surface` rather than hardcode it.

### Fixed

- The Planchette wordmark lost its last letter on computers with Untitled Sans
  installed. Its type is now outlined, so it looks the same everywhere.

## [0.2.0-beta.5] - 2026-12-05

A fifth beta of 0.2.0. Interfaces can read their content with `table.content()`
and trade named moments with whatever runs the table; other hosts get a
conformance check; and one interface's own folder opens as a workspace.
Published as a pre-release.

### Added

- `table.content(path)` reads an interface's own content file, and
  `table.on('content')` hears newer versions. In the desktop app, saving a file
  read this way sends it to the running interface instead of reloading it, so
  pucks and open menus stay put.
- Host events: `table.on('host:<name>')` hears a named moment from whatever runs
  the table, and `table.send(name, data)` tells it one. The inspector's new
  **Host events** panel fires them and logs what an interface sends; so do
  `sim.host()` and `sim.sends`.
- The protocol gains `content`, `send` and `host` messages. Unknown message types
  were already ignored both ways, so older interfaces and older hosts keep
  working, and the version marker stays `1`.
- The SDK package carries a host conformance check: a scripted session on a
  table and every message Planchette's host sends for it
  (`@planchette/sdk/conformance/`), so another host can confirm it behaves the
  same. See "Host conformance" in `docs/PROTOCOL.md`.
- A folder with an `index.html` at its top opens as a workspace of one
  interface (**File > Add Workspace…**): the app runs and watches it where it is
  and seeds nothing into it, so a designer can work in a project repository's
  `sketch/` folder directly.

### Changed

- The `radial-atlas` example reads its content with `table.content()`, rebuilds
  its menus when the file is saved, clears the stage on `host:reset`, and sends
  `plate` when a plate is shown.

## [0.2.0-beta.4] - 2026-12-04

A fourth beta of 0.2.0. Other hosts can now run Planchette interfaces, from an
SDK package attached to the release, and a 75 inch table preset. Published as a
pre-release.

### Added

- A 75 inch 4K table surface preset, `table75-4k`.
- Each release attaches `planchette-sdk-<version>.tgz`, the SDK as a package
  for other hosts that run Planchette interfaces: `sdk.js` and `three.js` to
  ship to interfaces, a list of the bare specifiers they resolve to, and
  `@planchette/sdk/protocol`, the wire types and `PROTOCOL_VERSION`, for the
  host. See `docs/PROTOCOL.md`.

### Changed

- The README describes present mode, which runs an interface on a real table
  over TUIO, and what it is for: studio tests, not running an exhibit.

### Fixed

- A `surface` in `table.json` that Planchette does not know used to be ignored
  silently, so everything was drawn at the wrong size. Present mode now falls
  back to `table55-4k` and says so in an orange banner on the table.

## [0.2.0-beta.3] - 2026-11-24

A third beta of 0.2.0, after the first setup on a real table. Published as a
pre-release.

### Changed

- `docs/TABLE.md` now covers what the first table setup found: a tracker box
  configured from its own web page, giving the computer an address on the
  tracker's network, choosing the display output, and the checklist results
  for the 65 inch NEC table.

### Fixed

- On Windows, `Ctrl+,` did not open Settings. **File > Settings…** always
  worked, and still does.

## [0.2.0-beta.2] - 2026-11-23

A second beta of 0.2.0, with tools for measuring lag on a real table.
Published as a pre-release.

### Added

- **Table > Latency Check** (`Ctrl+Shift+L`, or `Cmd+Shift+L` on a Mac), for
  working out where lag on a real table comes from. A ruler ahead of each
  moving puck and finger shows the whole delay, end to end, and a readout
  splits it into frame rate, tracker rate, Planchette's own delay, updates
  while moving, and pucks lost and found. `docs/TABLE.md` has a 20 minute test
  to run with it.

### Fixed

- On Windows, editing an interface did not reload it when the workspace path
  contained a short (8.3) folder name, such as `C:\Users\RUNNER~1\...`. The
  watcher now follows the folder's full path.

## [0.2.0-beta.1] - 2026-11-13

A beta of 0.2.0, for testing on a real table. Published as a pre-release.

### Added

- **Run interfaces on a real table.** The desktop app listens for TUIO 1.1 from
  a table's tracker (pucks and fingers) and feeds it to interfaces exactly as
  the simulator does, so they need no changes. Off unless switched on in
  **Settings > Table input**; a designer's machine never opens a socket. See
  `docs/TABLE.md`.
- **Present mode** for the table's own computer: fullscreen on the table's
  display at one table pixel per screen pixel whatever the display scaling, no
  authoring chrome, native touch ignored. **Table > Enter Present Mode**, or
  `"present": true` in `table.json` to boot into it.
- **A control puck** that opens an interface picker on the table: put it down,
  turn it, touch an interface to open it.
- **Table > Assign Pucks** maps the tags printed on a table's pucks to the
  marker numbers interfaces use, and **Table > Calibrate** lines the tracker up
  with the screen. Both apply live. Stored per computer in `table.json`.
- `scripts/tuio-send.mjs`, a stand-in tracker for working without a table.
- `npm test`: unit tests for OSC decoding, TUIO frames, `table.json` and
  workspace upgrades, gating CI on both runners.

### Changed

- **Workspaces are now kept up to date.** Opening a workspace refreshes its
  reference docs, SDK types and agent guidance when the app has newer ones. A
  file you edited is kept, with the new version written beside it
  (`API.new.md`); anything you deleted stays deleted; interfaces and examples
  are never overwritten. A notice says what changed. Works for workspaces
  created by 0.1.0 and 0.1.1.
- `table.version` and the SDK's `hello` now report the app's version. They said
  0.1.0 in every release so far.

## [0.1.1] - 2026-08-26

### Fixed

- Reopening the window from the macOS dock left it permanently blank. IPC
  handlers were registered per window, and `ipcMain.handle` refuses a second
  registration for the same channel, so the throw landed before the window was
  ever pointed at a URL. They are now registered once for the process.
- Two copies running at once raced on `settings.json`, each overwriting the
  other's idea of the current workspace. A second launch now focuses the
  existing window instead.
- The workspace file watcher was not closed on quit.
- macOS builds carried `Copyright © 2026 Planchette`, the product name standing
  in for a vendor, because `package.json` named no author.

### Security

- An interface could navigate the whole shell away from the app and leave no way
  back. Interfaces share the host's origin by design, so `window.top` was
  reachable from inside the frame; only the main process could refuse it, and
  it now does.
- The host UI is served with a Content Security Policy. It is deliberately not
  applied to interfaces, which are meant to run whatever inline script their
  author wrote in their own folder.
- Interface and workspace names were interpolated into the pickers as markup, so
  a folder named like an HTML tag ran script in the document that holds the
  preload bridge. Options are built as DOM nodes now.
- The SDK accepted table messages from any window rather than only from the
  host, which the host was already checking for in the other direction.

### Added

- MIT licence. The notice ships inside the app bundle and the web artifact, not
  only in the repository.
- `npm run lint` (oxlint) and `npm run format` (Prettier), both gating CI.
  oxlint is the only static checking `electron/` and `scripts/` get, being plain
  JavaScript that `tsc` never sees.
- `engines.node`, `repository`, and `author` in `package.json`.

### Changed

- Release pages now say what changed. The body was previously install
  instructions alone, identical for every version; it now leads with that
  version's changelog section, assembled by `scripts/release-body.mjs`. A
  release whose version has no changelog section fails the build rather than
  publishing a page that says nothing.
- Workspace files are served with `Cache-Control: no-store`. The watcher's
  reload worked before only because a response with no validators happens to be
  treated as stale.
- The model and the input layer use the SDK's existing `angleDelta` rather than
  each reimplementing it. No behavioural change.
- Removed a write-only counter from the `radial-atlas` example, which designers
  read as reference code.

## [0.1.0] - 2026-08-21

First release.

- A simulator for a 4K multitouch table that also tracks physical pucks, laid
  out at the table's real resolution and scaled down for preview, so one CSS
  pixel in an interface is one real table pixel.
- `@planchette/sdk`, whose wire format mirrors TUIO so that a hardware bridge
  becomes a transport swap rather than a rewrite.
- A desktop app for macOS and Windows with a workspace folder on disk, a file
  watcher, and **File > New interface…** scaffolding.
- An embeddable web build for putting a live demo in a page.
- Three example interfaces and a starter template, seeded into a designer's
  workspace along with the API reference, the design rules, type declarations,
  and an agent skill.
- `window.sim`, which drives the same model the toolbar does, in millimetres and
  degrees.
- Four surface presets, an inspector showing raw wire values, and puck
  arrangements that survive a reload.

[Unreleased]: https://github.com/hyperquake/planchette/compare/v0.2.0-beta.5...HEAD
[0.2.0-beta.5]: https://github.com/hyperquake/planchette/compare/v0.2.0-beta.4...v0.2.0-beta.5
[0.2.0-beta.4]: https://github.com/hyperquake/planchette/compare/v0.2.0-beta.3...v0.2.0-beta.4
[0.2.0-beta.3]: https://github.com/hyperquake/planchette/compare/v0.2.0-beta.2...v0.2.0-beta.3
[0.2.0-beta.2]: https://github.com/hyperquake/planchette/compare/v0.2.0-beta.1...v0.2.0-beta.2
[0.2.0-beta.1]: https://github.com/hyperquake/planchette/compare/v0.1.1...v0.2.0-beta.1
[0.1.1]: https://github.com/hyperquake/planchette/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/hyperquake/planchette/releases/tag/v0.1.0
