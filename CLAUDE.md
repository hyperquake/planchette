# Working on the simulator

This file is for developing **the simulator itself**. If you are writing an
interface that runs on the table, read [`docs/DESIGN-RULES.md`](docs/DESIGN-RULES.md)
and [`docs/API.md`](docs/API.md) instead; almost nothing here applies to that.

    npm run dev      # http://localhost:5173
    npm run check    # TypeScript
    npm run lint     # oxlint, and the only static checking electron/ gets
    npm run format   # prettier, code only: prose, html and css are hand-formatted
    npm test         # unit tests for the pure parts: OSC, TUIO, table.json, upgrades
    npm run smoke    # launches the real desktop shell and drives it over CDP

## Shape of the thing

Four parts, and the boundaries between them are load-bearing:

- **`src/host/`** owns all puck and touch state and the UI around the surface.
  Every mutation goes through `TableModel`, which is what lets the inspector, the
  input layer, and `window.sim` all see one consistent truth.
- **`src/sdk/`** is what an interface imports. It is the public contract, so the
  wire types live here in `types.ts` and the host imports them from the SDK, not
  the other way round.
- **`examples/<id>/`** are example interfaces, served as static files.
- **`electron/`** is a shell: a custom `planchette://` protocol, a workspace folder on
  disk, a file watcher, and the TUIO listener for a real table (`tuio.js`,
  configured per machine by `table.json`; see [`docs/TABLE.md`](docs/TABLE.md)).

Host and interface communicate **only** over `postMessage`. That is the seam that
lets the same interface code run against the simulator, standalone in a browser,
and on a real table, where the host is fed by TUIO instead of the mouse.

## Invariants worth not breaking

Each of these exists because the obvious alternative was tried or considered and
is wrong.

1. **The app iframe is laid out at the table's real resolution** (3840x2160) and
   scaled down by a transform on an ancestor. One CSS pixel inside an interface
   is always one real table pixel; only the preview shrinks. This is the whole
   reason the simulator is trustworthy about size.
2. **The host UI and interfaces share one origin** (`planchette://host`): the UI
   from the bundle, interfaces from `/workspace/`. The web build serves examples
   from `/examples/` instead, and `appSource.urlFor()` is the single place that
   knows the difference. One origin is what matters; do not give interfaces their
   own origin without a reason.
3. **The SDK folds each event into its cached state before dispatching it.** A
   handler calling `table.state()` or `nearestPuck()` must see a table that
   already includes the thing it is being told about. Relying on the
   once-per-frame snapshot instead fails roughly one frame in sixty, which is the
   worst possible failure rate.
4. **`config` carries the initial state, and `hello` replays `puckadd` for
   everything already on the surface.** Otherwise an interface that reloads while
   three pucks sit on the table comes back blind.
5. **TUIO field semantics.** Normalized 0..1 coordinates with y down, angles in
   radians, 0 pointing up, clockwise positive. A session `id` that changes on
   re-acquisition, and a `markerId` that does not. Keep these exact; they are the
   hardware bridge's contract.
6. **The host persists pucks to `sessionStorage`.** Editing a file under
   `examples/` makes Vite full-reload every connected client, the host page
   included. Without persistence a designer loses their whole arrangement on
   every save.
7. **`backgroundThrottling: false`** in the Electron window. Interfaces render in
   a `requestAnimationFrame` loop, and Chromium throttles rAF hard once it decides
   a window is occluded. A designer watching the simulator while typing in another
   app would otherwise see it freeze.
8. **A real table's input arrives already meaning something.** Tag-to-`markerId`
   mapping, calibration and the control puck are all applied in
   `electron/tuio.js`, so the renderer and interfaces only ever see logical
   marker ids. Changing the mapping re-announces everything from the raw data
   held there, because trackers send positions only for things that move; a
   puck sitting still would otherwise vanish until touched. For the same reason
   TUIO pucks are never persisted to `sessionStorage` (6): the tracker replays them.
9. **The app only overwrites workspace files it wrote and nobody edited.** That
   is what `.planchette/seed.json` is for. Never write into a designer's
   workspace any other way, and never edit `scripts/seed-history.json`: it is
   the record of what 0.1.x shipped, and legacy upgrades are judged against it.

## Bare specifiers

Interfaces import `@planchette/sdk` and `three`. Those resolve two different ways, and
**both have to be updated together** (with the copy in `scripts/pack-sdk.mjs`, which
tells other hosts what to provide; packing fails if it differs from `PROVIDED`):

| Environment  | Mechanism                                                        |
| ------------ | ---------------------------------------------------------------- |
| Vite dev     | `resolve.alias` in `vite.config.ts`, plus node resolution          |
| Packaged app | the `PROVIDED` map in `electron/main.js`, injected as an import map |

To offer a new library, you need three things: a vendor entry under
`src/vendor/`, a Vite lib config that emits a self-contained file into `dist/`,
and an entry in `PROVIDED` and in `scripts/pack-sdk.mjs`. Copying a file out of `node_modules` usually does not
work, because packages like Three split their ESM build across several files.

## Testing

`npm run smoke` is the real test. It launches the actual Electron shell against a
throwaway workspace and drives the renderer over the Chrome DevTools Protocol,
covering the things that only break once packaged: workspace seeding, the preload
bridge, MIME types, the injected import map actually resolving, path traversal
being refused, the file watcher, and pucks surviving a reload.

`npm run smoke:embed` is the equivalent for the embeddable web build: it builds
the artifact with a relative base, serves it from a subpath, frames it in an
iframe, and drives it over CDP. Both gate CI on the mac runner.

For ad hoc work on the web path, drive `window.sim` from the browser console. It takes
millimetres and degrees and is the same entry point the toolbar uses.

Note when testing in a browser: a backgrounded tab pauses `requestAnimationFrame`
everywhere, so a frozen mid-transition value is usually the tab being hidden
rather than a bug. Taking a screenshot forces frames to run.

## Gotchas already paid for

- **npm 11 blocks install scripts.** Electron's postinstall is what downloads the
  binary, so it is approved in `package.json` under `allowScripts`, pinned to an
  exact version. Bumping Electron means re-running `npm approve-scripts electron`.
- **WebGL clamps line width to 1 pixel**, which is 0.3mm on this panel and
  therefore invisible. `examples/arcane-table/lib/ribbon.js` builds strokes from
  triangles instead.
- **Never pass `devicePixelRatio` to a WebGL renderer here.** The surface is
  already at native resolution; on a retina laptop that would ask for four times
  the pixels the table has.
- **Overlay class names are global.** Log rows once carried `class="puck"` and
  inherited the absolutely-positioned overlay styles, which flung them into the
  page corner. Prefix UI classes.
- **Unsigned macOS builds must still be ad-hoc signed** or they will not launch on
  Apple Silicon at all, and the error says "damaged", which sends people chasing
  a corrupt download.

## Common tasks

- **Add a surface preset**: `PRESETS` in `src/host/surface.ts`. Give the physical
  width in millimetres; height is derived from the pixel aspect.
- **Add an example interface**: a folder under `examples/` with an `index.html`
  and a `CLAUDE.md`. It appears in the picker automatically. Add it to `EXAMPLES`
  in `scripts/build-seed.mjs` to ship it to designers.
- **Change the event API**: `src/sdk/types.ts` first, then the host, then
  `docs/PROTOCOL.md` and `docs/API.md`. Keep TUIO alignment in mind.
- **Change what a workspace gets**: edit `scripts/build-seed.mjs` or the docs it
  copies. Existing workspaces pick the change up on their next open, through
  the upgrade (invariant 9); there is nothing else to do.
- **Change `table.json`'s shape**: bump `TABLE_CONFIG_VERSION` in
  `electron/table-config.js` and add a step to `MIGRATIONS`, so a table's
  enrollment survives the upgrade.
- **Work on the TUIO path without a table**: `node scripts/tuio-send.mjs`, with
  table input on in Settings.
- **Anything a user would notice**: add it under `## [Unreleased]` in
  `CHANGELOG.md`. At release time that section is retitled to the version, and
  `scripts/release-body.mjs` publishes it above the durable install guidance in
  `docs/release-notes.md`. A release whose version has no changelog section
  fails the build rather than shipping a page that says nothing.
- **Icons**: `build/icon.icns` and `build/icon.ico` are discovered by filename
  because `buildResources: build` is set. Do not add a `mac.icon`, `win.icon`, or
  top-level `icon:` key, and do not rebuild them from a single PNG: each carries
  two pieces of artwork, a solid lens below 48px and a knocked-out ring above.
  Everything under `build/`, `public/` and `brand/` is generated by
  `brand/tools/make-icons.py` from geometry, so change a constant there and
  re-run rather than editing an export. Read [`brand/CLAUDE.md`](brand/CLAUDE.md)
  before touching any of it.
