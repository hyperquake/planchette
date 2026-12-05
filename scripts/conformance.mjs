/**
 * Plays conformance/scenario.json through this host (src/host/conformance.ts) and
 * writes what the app received to conformance/messages.json. Run it after a change
 * to the host that changes what interfaces receive, and review the diff: another
 * host must produce the same messages. `npm test` fails while the file is stale.
 *
 *   node scripts/conformance.mjs           write messages.json
 *   node scripts/conformance.mjs --check   exit 1 if it is stale
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

const root = path.resolve(import.meta.dirname, '..')
export const SCENARIO = path.join(root, 'conformance', 'scenario.json')
export const MESSAGES = path.join(root, 'conformance', 'messages.json')

/** What this host sends for the scenario, as messages.json holds it. */
export async function conformanceMessages() {
  const out = mkdtempSync(path.join(tmpdir(), 'planchette-conformance-'))
  try {
    // AppFrame imports appSource only to load apps by id, which a run never does; the
    // real one reads window and Vite's file globs as it loads.
    const stub = path.join(out, 'appsource-stub.js')
    writeFileSync(stub, "export const appSource = { urlFor() { throw new Error('no apps in a conformance run') } }\n")
    await build({
      configFile: false,
      root,
      logLevel: 'warn',
      resolve: { alias: [{ find: /^\.\/appsource$/, replacement: stub }] },
      build: {
        outDir: out,
        emptyOutDir: false,
        minify: false,
        target: 'node20',
        lib: { entry: path.join(root, 'src/host/conformance.ts'), formats: ['es'], fileName: 'conformance' },
      },
    })
    const { runConformance } = await import(pathToFileURL(path.join(out, 'conformance.js')).href)
    const messages = runConformance(JSON.parse(readFileSync(SCENARIO, 'utf8')))
    return `${JSON.stringify(messages, null, 2)}\n`
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = await conformanceMessages()
  if (process.argv.includes('--check')) {
    const current = readFileSync(MESSAGES, 'utf8')
    if (current !== text) {
      console.error('conformance/messages.json is stale: run node scripts/conformance.mjs and review the diff')
      process.exit(1)
    }
    console.log('conformance/messages.json is current')
  } else {
    writeFileSync(MESSAGES, text)
    console.log(`wrote ${path.relative(root, MESSAGES)} (${JSON.parse(text).length} messages)`)
  }
}
