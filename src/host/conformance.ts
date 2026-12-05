/**
 * The host conformance run: one scripted session on a table, played through this
 * host's real parts (TableModel, the TUIO input, AppFrame), recording every message
 * the app would receive.
 *
 * Another host of Planchette interfaces (an exhibit player, for one) plays the same
 * script through its own host and must produce the same messages. The script is
 * conformance/scenario.json; what this host sends is conformance/messages.json,
 * written by `node scripts/conformance.mjs` and checked by `npm test`. Both ship in
 * the SDK package (scripts/pack-sdk.mjs), under @planchette/sdk/conformance/.
 *
 * Runs in Node, not a browser: it stands in a clock, a window and an iframe, and
 * restores the globals it replaced when done.
 */
import { PROTOCOL_VERSION, type HostMessage, type SurfaceInfo } from '../sdk/types'
import { AppFrame } from './appframe'
import { TableModel } from './model'
import { installTuio, type TuioFrame } from './tuio'

/** One step of the script, at `at` ms on the host's clock. */
export type ConformanceStep =
  | { at: number; do: 'hello' }
  | { at: number; do: 'frame' }
  | { at: number; do: 'puck'; session: number; markerId: number; x: number; y: number; angle: number }
  | { at: number; do: 'unpuck'; session: number }
  | { at: number; do: 'touch'; session: number; x: number; y: number }
  | { at: number; do: 'untouch'; session: number }

export interface ConformanceScenario {
  /** What the steps exercise, for whoever reads a failure. */
  description: string
  surface: SurfaceInfo
  steps: ConformanceStep[]
}

export function runConformance(scenario: ConformanceScenario): HostMessage[] {
  const g = globalThis as Record<string, unknown>
  const saved = {
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    performance: Object.getOwnPropertyDescriptor(globalThis, 'performance'),
  }
  let clock = 0
  const listeners: Array<(ev: MessageEvent) => void> = []
  const sent: HostMessage[] = []
  const contentWindow = { postMessage: (m: HostMessage) => sent.push(structuredClone(m)) }
  const iframe = { style: {}, contentWindow, src: '' } as unknown as HTMLIFrameElement

  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: (type: string, fn: (ev: MessageEvent) => void) => {
        if (type === 'message') listeners.push(fn)
      },
      removeEventListener: () => {},
    },
  })
  try {
    const model = new TableModel(scenario.surface)
    const frame = new AppFrame(iframe, model)
    // As main.ts wires them.
    model.subscribe((name, data) => frame.sendEvent(name, data))
    let push: (f: TuioFrame) => void = () => {}
    installTuio(model, { onTuioFrame: (cb) => (push = cb) })
    const empty = (): TuioFrame => ({
      pucks: { added: [], moved: [], removed: [] },
      touches: { added: [], moved: [], removed: [] },
    })

    for (const step of scenario.steps) {
      clock = step.at
      const f = empty()
      switch (step.do) {
        case 'hello': {
          const data = { __table: PROTOCOL_VERSION, type: 'hello', sdkVersion: 'conformance' }
          for (const fn of [...listeners]) fn({ source: contentWindow, data } as unknown as MessageEvent)
          continue
        }
        case 'frame':
          frame.tick()
          continue
        case 'puck': {
          const { session, markerId, x, y, angle } = step
          f.pucks.moved.push({ key: String(session), markerId, tag: markerId, x, y, angle })
          break
        }
        case 'unpuck':
          f.pucks.removed.push(String(step.session))
          break
        case 'touch':
          f.touches.moved.push({ key: String(step.session), x: step.x, y: step.y })
          break
        case 'untouch':
          f.touches.removed.push(String(step.session))
          break
      }
      push(f)
    }
    return sent
  } finally {
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(globalThis, k, d)
      else delete g[k]
    }
  }
}
