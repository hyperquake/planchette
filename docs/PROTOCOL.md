# Event API and wire protocol

The contract between the simulator host and a designer app. Field semantics
deliberately mirror [TUIO](https://www.tuio.org/), the open protocol for tangible
interactive surfaces, so that a hardware bridge is later a translation layer
rather than a rewrite.

Types live in `src/sdk/types.ts` and are the single source of truth; the host
imports them too.

## Coordinates and units

| Concept | Convention |
| ------- | ---------- |
| Position | Normalized `x`, `y` in `0..1`, y axis pointing **down**. Millimetres are carried alongside as `mmX`, `mmY`. |
| Angle | Radians, `0` = marker north toward the top of the screen, **clockwise positive**, range `[0, 2*PI)`. |
| Velocity | `vx`, `vy` in normalized units per second. `vAngle` in radians per second. |
| Time | Milliseconds from the host's `performance.now()`. |
| Layout | An app is laid out at `surface.widthPx` x `surface.heightPx` and scaled down for preview. One CSS pixel is one real table pixel. |

Designers should work in millimetres. Pixels are a rendering detail that changes
with the panel; millimetres are what the person at the table experiences.

## Objects

### `SurfaceInfo`

`id`, `label`, `widthPx`, `heightPx`, `widthMm`, `heightMm`, `pxPerMm`,
`puckDiameterMm`.

The default surface is a 55 inch 16:9 panel at 4K: 1218 x 685 mm, 3840 x 2160 px,
**3.153 px/mm** (about 80 dpi). So 20mm is 63px and a 60mm puck is 189px.

### `Puck`

A tangible object on the surface.

- `id` is a **session id**, stable only while the puck is continuously tracked.
- `markerId` is the **physical marker class** (a Codice tag on MultiTaction
  hardware, a TUIO class id on the wire). This is what you switch on to decide
  what a puck means, and what you should key your own state by.
- `x`, `y`, `mmX`, `mmY`, `angle`, `vx`, `vy`, `vAngle`, `firstSeen`, `lastSeen`.

### `Touch`

A finger, palm, or stylus contact.

- `id`, `x`, `y`, `mmX`, `mmY`, `firstSeen`, `lastSeen`.
- `radiusMm` is the contact radius. A fingertip is roughly 8mm; a palm is much
  larger, which is how palm rejection gets built.
- `edge` is the nearest table edge (`n`, `s`, `e`, `w`), a cheap hint for which
  side of the table a user is standing on.

Puck ids and touch ids are drawn from **one shared counter**, as in TUIO.

### `TableState`

`{ pucks: Puck[], touches: Touch[], surface: SurfaceInfo, t: number }`

## Events

`puckadd`, `puckmove`, `puckremove`, `touchstart`, `touchmove`, `touchend`.

`puckremove` means the tracker stopped seeing the marker. That is **not** the
same as the user removing the object: a hand or a sleeve passing over a puck
produces a removal followed by an add with a **new session id**. Apply a grace
period before destroying state, and key by `markerId` so the re-acquired puck
maps back onto the same thing.

## Transport

Host and app talk only over `postMessage`, which is what makes the transport
swappable. Every message carries `__table: 1` as a version marker.

App to host:

```
{ __table: 1, type: 'hello',   sdkVersion }      // repeated until config arrives
{ __table: 1, type: 'content', path }            // the app read this file (table.content)
{ __table: 1, type: 'send',    name, data }      // a named moment (table.send)
```

Host to app:

```
{ __table: 1, type: 'config',  surface, state }  // handshake reply, carries initial state
{ __table: 1, type: 'state',   state }           // full snapshot, once per frame
{ __table: 1, type: 'event',   name, data }      // discrete event
{ __table: 1, type: 'content', path, data }      // newer version of a file the app read
{ __table: 1, type: 'host',    name, data }      // a named moment (table.on('host:<name>'))
```

**Unknown types are ignored, in both directions.** That is the compatibility
rule, and it is why `content`, `send` and `host` (0.2.0-beta.5) did not change
the version marker: an older interface on a newer host never sends them and
ignores what it is sent, and a newer interface on an older host sends them into
silence. A host must keep ignoring types it does not know, and an interface must
keep working when a host never answers one.

`content` paths are relative to the interface's folder, without a leading `./`
(`content/content.json`). The app reads the file itself, so a host need not
serve it specially; a host that can tell when it changes sends the new parsed
JSON, and only for paths the app announced. Planchette does this for files saved
in the workspace. `host` and `send` names are free text the host and interface
agree on; `data` is anything that survives structured cloning.

Notes on the handshake, both of which exist because of real failure modes:

1. `config` carries the **initial state**, so `table.state()` is already correct
   the instant `table.ready()` fires.
2. On `hello`, the host **replays** a `puckadd` for every puck already on the
   surface and a `touchstart` for every contact. Without this, an app that
   reloads (HMR, or the Reload button) while pucks sit on the table comes back
   blind, because it missed their original events.

The SDK folds each discrete event into its cached state **before** dispatching
it, so a handler calling `table.state()` or `table.nearestPuck()` always sees a
table that includes the thing it is being told about. Relying on the once-per-frame
snapshot instead would fail intermittently, roughly one frame in every few.

Full state is sent every frame rather than deltas. The payload is tiny for a
realistic number of contacts, and it is far easier to debug.

## Other hosts

Planchette is one host; anything that speaks this protocol can run an
interface. Each release attaches `planchette-sdk-<version>.tgz`, built by
`npm run pack:sdk`, an npm-shaped package with two entry points:

| Import | What it is | Who imports it |
| ------ | ---------- | -------------- |
| `@planchette/sdk` | `sdk.js`, the SDK itself. Importing it starts it: inside a frame it says `hello`, at the top level it runs solo. | Interfaces. A host ships this file to them and never imports it. |
| `@planchette/sdk/protocol` | `PROTOCOL_VERSION` and the types on this page (`Puck`, `Touch`, `SurfaceInfo`, `TableState`, `HostMessage`, `AppMessage`, `ContentUpdate`), with no side effects. | Hosts. |
| `@planchette/sdk/three.js` | Three.js as one file, the bundle the desktop app serves (MIT, `three.LICENSE`). | Interfaces, as `three`. A host ships it. |

Interfaces import bare specifiers (`@planchette/sdk`, `three`), so a host must
resolve them, as the desktop app does by injecting an import map into every
interface page (`PROVIDED` in `electron/main.js`). The package's `package.json`
lists the same map under `planchette.provided`, each specifier against the file
in the package that provides it:

```json
"planchette": { "provided": { "@planchette/sdk": "sdk.js", "three": "three.js" }, "three": "0.185.1" }
```

Build the import map from that list rather than a copy of it, so an interface
gets what Planchette gives it. If the interface page has its own import map,
merge into it and let the interface's entries win, as the desktop app does. The
package is not published to npm; vendor the tarball from the release and pin its
version.

### Host conformance

The package also carries `conformance/scenario.json`, a scripted session on a
table, and `conformance/messages.json`, every message Planchette's own host
sends an interface during it. Play the script through your host and compare: if
the messages differ, an interface will behave differently there than in
Planchette.

Each step has a time `at`, in milliseconds on the host's clock (`firstSeen`,
`lastSeen`, `t` and velocities come from it), and one of:

| `do` | Meaning |
| ---- | ------- |
| `hello` | The interface says `hello` (the second one is a reload). |
| `frame` | An animation frame: the host sends `state` if anything changed or is down. |
| `puck` | The tracker reports session `session` as logical marker `markerId` at `x`, `y`, `angle`: placed if the session is new, moved if not. |
| `unpuck` | Session `session` is gone (it may be one the host never saw). |
| `touch` / `untouch` | The same for a finger (a TUIO cursor, radius 9 mm). |

The surface is the scenario's `surface`. `src/host/conformance.ts` is how
Planchette plays it; `npm test` fails if `messages.json` no longer matches.
Compare numbers with a small tolerance: they are computed the same way, but a
host in another language may round differently.

## Solo mode

If the SDK finds itself at the top level rather than in an iframe, it starts a
minimal built-in input fallback instead of connecting to a host. It reports the
**browser window** as the surface while keeping the real table's `pxPerMm`, so
millimetre sizing stays honest and you are simply working on a smaller table.

## Mapping to real hardware

The desktop app takes TUIO 1.1 from a real table and feeds it into the same
model the mouse drives, so an interface cannot tell the difference and needs no
changes. Setting a table up is in [`TABLE.md`](TABLE.md); this is the mapping.

| TUIO | This API |
| ---- | -------- |
| `/tuio/2Dobj set s i x y a X Y A m r` | `Puck`: `x`/`y` and `a`=`angle`, after the table's calibration. `i`, the printed tag, becomes `markerId` through the table's assignments. |
| `/tuio/2Dcur set s x y X Y m` | `Touch`: `x`/`y`. 2Dcur carries no size, so `radiusMm` is a fixed 9mm. |
| `alive` / `fseq` | Presence and frame order, which become add and remove events. Late frames are dropped by TUIO's own rule. |

**`markerId` is logical.** Pucks carry whatever tag ids were printed on them.
Each table assigns its tags to the small numbers interfaces use (1, 2, 3...), so
an interface written against puck 1 in the simulator gets puck 1 on any table,
whatever is printed on it. Until a table has any assignments, raw tag ids pass
through unchanged.

`id` is assigned by the host, as it is for a simulated puck. It changes whenever
the tracker re-acquires a marker, exactly as TUIO's own session id does.

A table may reserve one tag as a **control puck**, which opens the host's
interface picker. It never reaches an interface.

Not read yet: `/tuio/2Dblb` (contact size, which palm rejection would want) and
TUIO 2.0. Existing JavaScript TUIO clients, if those are ever wanted in the
browser: [`InteractiveScapeGmbH/tuio_client_js`](https://github.com/InteractiveScapeGmbH/tuio_client_js)
(TUIO 1.1 and 2.0) and [`Tuio.js`](https://github.com/fe9lix/Tuio.js).
