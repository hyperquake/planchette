/**
 * @planchette/sdk
 *
 * The one module a designer app imports. It gives you the state of the table
 * two ways:
 *
 *   Pull, for render loops (canvas, Pixi, Three, or a DOM diff):
 *     table.ready(() => {
 *       requestAnimationFrame(function loop() {
 *         const { pucks, touches } = table.state()
 *         render(pucks, touches)
 *         requestAnimationFrame(loop)
 *       })
 *     })
 *
 *   Push, for DOM UI that reacts to discrete moments:
 *     table.on('puckadd', p => openPanelFor(p.markerId))
 *
 * And two things from whatever runs the table, which any host may or may not
 * provide, so an interface works without them:
 *     const atlas = await table.content('content/content.json')   your own file,
 *     table.on('content', ({ path, data }) => rebuild(data))       and newer versions
 *     table.on('host:reset', () => backToStart())                  named moments in,
 *     table.send('share', { plate: 'lattice' })                    and out
 *
 * The same code runs against the simulator, against a standalone browser window
 * (solo mode), and later against real hardware, because only the transport
 * changes.
 */

import { connect, postToHost, REFERENCE_PX_PER_MM, SDK_VERSION } from './transport'
import {
  type ContentUpdate,
  PROTOCOL_VERSION,
  type Puck,
  type SurfaceInfo,
  type TableEventMap,
  type TableEventName,
  type TableState,
  type Touch,
} from './types'
import { angleDelta, applyCssVars, DEG, nearestEdge, wrapAngle } from './units'

export type { ContentUpdate, Puck, SurfaceInfo, TableState, Touch, TableEventName } from './types'

/**
 * Everything table.on() can listen for: the table's own events, `content` when
 * the host has a newer version of a file read with table.content(), and
 * `host:<name>` for a named moment from whatever runs the table.
 */
export type AnyEventMap = TableEventMap & { content: ContentUpdate } & { [K in `host:${string}`]: unknown }
export type AnyEventName = keyof AnyEventMap

/** The file table.content() reads when not told otherwise. */
export const DEFAULT_CONTENT_PATH = 'content/content.json'

const FALLBACK_SURFACE: SurfaceInfo = {
  id: 'pending',
  label: 'Not connected',
  widthPx: 3840,
  heightPx: 2160,
  widthMm: 3840 / REFERENCE_PX_PER_MM,
  heightMm: 2160 / REFERENCE_PX_PER_MM,
  pxPerMm: REFERENCE_PX_PER_MM,
  puckDiameterMm: 60,
}

const EMPTY: TableState = Object.freeze({
  pucks: Object.freeze([]) as unknown as Puck[],
  touches: Object.freeze([]) as unknown as Touch[],
  surface: FALLBACK_SURFACE,
  t: 0,
})

let state: TableState = EMPTY
let connected = false
let readyFired = false
const readyCbs: Array<(ctx: { surface: SurfaceInfo }) => void> = []
const handlers = new Map<string, Set<(data: never) => void>>()
/** Each content file's pending or settled read, by normalized path. */
const contentReads = new Map<string, Promise<unknown>>()
/** The newest version a host pushed, which beats a fetch still in flight. */
const contentPushed = new Map<string, unknown>()

function dispatch(name: string, data: unknown): void {
  const set = handlers.get(name)
  if (!set) return
  for (const fn of [...set]) safely(() => (fn as (d: unknown) => void)(data))
}

/** "./content/a.json" -> "content/a.json". Refuses anything outside the interface's folder. */
function contentPath(path: string): string {
  const p = String(path).replace(/^(\.\/)+/, '')
  if (!p || /^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith('/') || p.split('/').includes('..')) {
    throw new TypeError(
      `table.content: "${path}" must be a path inside the interface's folder, like "content/content.json"`,
    )
  }
  return p
}

/**
 * Freeze what we hand out so that a designer mutating a puck by accident fails
 * loudly instead of silently desynchronising from the host.
 */
function freeze(s: TableState): TableState {
  s.pucks.forEach(Object.freeze)
  s.touches.forEach(Object.freeze)
  Object.freeze(s.pucks)
  Object.freeze(s.touches)
  Object.freeze(s.surface)
  return Object.freeze(s)
}

const isSolo = connect({
  config(surface, initial) {
    connected = true
    state = freeze({ ...initial, surface })
    applyCssVars(surface)
    if (!readyFired) {
      readyFired = true
      for (const cb of readyCbs) safely(() => cb({ surface }))
      readyCbs.length = 0
    }
  },
  state(next) {
    state = freeze(next)
  },
  event(name, data) {
    // Fold the event into the cached state BEFORE dispatching it. A handler that
    // calls table.state(), nearestPuck(), or puckById() must see a table that
    // already includes the thing it is being told about. Without this, discrete
    // events can outrun the once-per-frame state snapshot and a handler runs
    // against the previous frame, which fails intermittently and is miserable to
    // debug.
    fold(name, data)
    dispatch(name, data)
  },
  content(path, data) {
    // Only files this interface asked for: a host cannot hand it things it never read.
    if (!contentReads.has(path)) return
    contentPushed.set(path, data)
    contentReads.set(path, Promise.resolve(data))
    dispatch('content', Object.freeze({ path, data }))
  },
  host(name, data) {
    dispatch(`host:${name}`, data)
  },
})

function fold(name: TableEventName, data: Puck | Touch): void {
  const isPuck = name.startsWith('puck')
  const list: readonly (Puck | Touch)[] = isPuck ? state.pucks : state.touches
  let next: (Puck | Touch)[]

  if (name === 'puckremove' || name === 'touchend') {
    next = list.filter((o) => o.id !== data.id)
  } else {
    next = [...list]
    const i = next.findIndex((o) => o.id === data.id)
    if (i >= 0) next[i] = data
    else next.push(data)
  }

  state = freeze(isPuck ? { ...state, pucks: next as Puck[] } : { ...state, touches: next as Touch[] })
}

function safely(fn: () => void): void {
  try {
    fn()
  } catch (err) {
    console.error('[table] handler threw', err)
  }
}

export const table = {
  version: SDK_VERSION,

  /** True when running standalone rather than inside the simulator. */
  get isSolo(): boolean {
    return isSolo
  },

  get connected(): boolean {
    return connected
  },

  /** Physical and pixel description of the surface you are drawing on. */
  get surface(): SurfaceInfo {
    return state.surface
  },

  /** A frozen snapshot of everything on the table right now. Cheap to call every frame. */
  state(): TableState {
    return state
  },

  get pucks(): readonly Puck[] {
    return state.pucks
  },

  get touches(): readonly Touch[] {
    return state.touches
  },

  /** Runs once the surface geometry is known. Call your setup from here. */
  ready(cb: (ctx: { surface: SurfaceInfo }) => void): void {
    if (readyFired) safely(() => cb({ surface: state.surface }))
    else readyCbs.push(cb)
  },

  /** Subscribe to a discrete event. Returns an unsubscribe function. */
  on<K extends AnyEventName>(name: K, fn: (data: AnyEventMap[K]) => void): () => void {
    let set = handlers.get(name)
    if (!set) handlers.set(name, (set = new Set()))
    set.add(fn as (data: never) => void)
    return () => void set!.delete(fn as (data: never) => void)
  },

  off<K extends AnyEventName>(name: K, fn: (data: AnyEventMap[K]) => void): void {
    handlers.get(name)?.delete(fn as (data: never) => void)
  },

  /**
   * Your own content file, parsed as JSON: a path inside the interface's folder,
   * resolved against the page. Read the usual way, so it works in solo mode and
   * on any host. The host is also told you read it, and one that can will send
   * newer versions to table.on('content'); later calls resolve to the newest.
   */
  content(path: string = DEFAULT_CONTENT_PATH): Promise<unknown> {
    const p = contentPath(path)
    let read = contentReads.get(p)
    if (!read) {
      postToHost({ __table: PROTOCOL_VERSION, type: 'content', path: p })
      read = fetch(new URL(p, document.baseURI))
        .then((r) => {
          if (!r.ok) throw new Error(`table.content: ${p} answered ${r.status}`)
          return r.json() as Promise<unknown>
        })
        .then((data) => (contentPushed.has(p) ? contentPushed.get(p) : data))
      contentReads.set(p, read)
      // A failed read is not remembered, so calling again retries.
      read.catch(() => {
        if (contentReads.get(p) === read) contentReads.delete(p)
      })
    }
    return read
  },

  /**
   * Tell whatever runs the table that something happened, e.g.
   * table.send('share', { plate: 'lattice' }). `data` must survive
   * structured cloning (plain objects, arrays, strings, numbers). A host that
   * does not listen ignores it; in solo mode it is logged to the console.
   */
  send(name: string, data: unknown = null): void {
    if (typeof name !== 'string' || !name) throw new TypeError('table.send: name must be a non-empty string')
    if (isSolo) console.info('[table] send', name, data)
    else postToHost({ __table: PROTOCOL_VERSION, type: 'send', name, data })
  },

  /** Millimetres to pixels. The unit you should be designing in. */
  mm(v: number): number {
    return v * state.surface.pxPerMm
  },

  /** Pixels to millimetres. */
  px(v: number): number {
    return v / state.surface.pxPerMm
  },

  deg(radians: number): number {
    return radians * DEG
  },

  rad(degrees: number): number {
    return degrees / DEG
  },

  puckById(id: number): Puck | undefined {
    return state.pucks.find((p) => p.id === id)
  },

  /** All pucks carrying a given physical marker. */
  pucksByMarker(markerId: number): Puck[] {
    return state.pucks.filter((p) => p.markerId === markerId)
  },

  /** Closest puck to a point given in millimetres, optionally within a radius. */
  nearestPuck(mmX: number, mmY: number, withinMm = Infinity): Puck | undefined {
    let best: Puck | undefined
    let bestD = withinMm
    for (const p of state.pucks) {
      const d = Math.hypot(p.mmX - mmX, p.mmY - mmY)
      if (d <= bestD) [best, bestD] = [p, d]
    }
    return best
  },

  /** Closest touch to a point given in millimetres, optionally within a radius. */
  nearestTouch(mmX: number, mmY: number, withinMm = Infinity): Touch | undefined {
    let best: Touch | undefined
    let bestD = withinMm
    for (const t of state.touches) {
      const d = Math.hypot(t.mmX - mmX, t.mmY - mmY)
      if (d <= bestD) [best, bestD] = [t, d]
    }
    return best
  },
}

export { angleDelta, wrapAngle, nearestEdge, applyCssVars }
