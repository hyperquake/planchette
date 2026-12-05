/**
 * Pack the SDK as release/planchette-sdk-<version>.tgz, an npm-shaped package
 * attached to every release.
 *
 * For hosts other than Planchette that run Planchette interfaces (an exhibit
 * player, for one). Two entry points:
 *
 *   @planchette/sdk           sdk.js, what an interface imports. Importing it
 *                             starts the SDK (it connects to a host or goes solo),
 *                             so a host ships it but never imports it.
 *   @planchette/sdk/protocol  the wire types and PROTOCOL_VERSION, with no side
 *                             effects: what a host imports.
 *
 * It also carries three.js, the same bundle the desktop app serves, and lists in
 * package.json ("planchette.provided") every bare specifier the app provides to
 * interfaces and the file that provides it. A host builds its import map from that
 * list, so a sketch gets exactly what Planchette gives it. The list must match
 * PROVIDED in electron/main.js; this script fails if it does not.
 *
 * Not published to npm (yet). A consumer vendors the tarball from the release.
 * Self-contained: builds into its own staging folder, so it does not care what
 * dist/ holds or whether pack:web ran first.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build } from 'vite'
import { conformanceMessages, MESSAGES, SCENARIO } from './conformance.mjs'

const root = path.resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const stage = path.join(root, 'release', 'sdk-package')
const artifact = `planchette-sdk-${pkg.version}.tgz`
// three does not export its package.json; read it where it is installed.
const threeVersion = JSON.parse(readFileSync(path.join(root, 'node_modules/three/package.json'), 'utf8')).version

rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })

// sdk.js, exactly as the desktop app serves it.
await build({
  configFile: path.join(root, 'vite.sdk.config.ts'),
  logLevel: 'warn',
  build: { outDir: stage, emptyOutDir: false },
})

// three.js, exactly as the desktop app serves it.
await build({
  configFile: path.join(root, 'vite.vendor.config.ts'),
  logLevel: 'warn',
  build: { outDir: stage, emptyOutDir: false },
})

// What the desktop app provides to interfaces, as files in this package.
const PROVIDED = { '@planchette/sdk': 'sdk.js', three: 'three.js' }
const appProvides = /const PROVIDED = \{([^}]*)\}/.exec(readFileSync(path.join(root, 'electron/main.js'), 'utf8'))
const appKeys = [...(appProvides?.[1] ?? '').matchAll(/['"]?([@\w/.-]+)['"]?\s*:/g)].map((m) => m[1]).sort()
if (appKeys.join() !== Object.keys(PROVIDED).sort().join()) {
  throw new Error(`PROVIDED in electron/main.js (${appKeys.join(', ')}) and in this script differ; update both`)
}

// protocol.js: types.ts compiled alone, so a host gets PROTOCOL_VERSION without
// pulling in the SDK's start-up.
await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: stage,
    emptyOutDir: false,
    target: 'es2022',
    minify: false,
    lib: { entry: path.join(root, 'src/sdk/types.ts'), formats: ['es'], fileName: () => 'protocol.js' },
  },
})

// Type definitions, from the same tsconfig the workspace seed uses.
const tsc = path.join(path.dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin', 'tsc')
execFileSync(process.execPath, [tsc, '-p', 'tsconfig.sdk.json'], { cwd: root, stdio: 'inherit' })
cpSync(path.join(root, 'dist-types'), path.join(stage, 'types'), { recursive: true })

// The host conformance script and what this host sends for it, refused if stale.
if (readFileSync(MESSAGES, 'utf8') !== (await conformanceMessages())) {
  throw new Error('conformance/messages.json is stale: run node scripts/conformance.mjs and review the diff')
}
mkdirSync(path.join(stage, 'conformance'))
copyFileSync(SCENARIO, path.join(stage, 'conformance', 'scenario.json'))
copyFileSync(MESSAGES, path.join(stage, 'conformance', 'messages.json'))

copyFileSync(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'))
// The bundle drops three's own notice, so ship its licence beside it.
copyFileSync(path.join(root, 'node_modules/three/LICENSE'), path.join(stage, 'three.LICENSE'))
writeFileSync(
  path.join(stage, 'README.md'),
  `# @planchette/sdk ${pkg.version}

The SDK for interfaces that run on [Planchette](https://github.com/hyperquake/planchette),
and the wire protocol for hosts that run them.

- \`@planchette/sdk\` (\`sdk.js\`): what an interface imports. Importing it starts it:
  inside a frame it says \`hello\` to its host, at the top level it runs solo. A host
  ships this file for its interfaces and never imports it.
- \`@planchette/sdk/protocol\` (\`protocol.js\`): \`PROTOCOL_VERSION\` and the message,
  puck, touch and surface types, with no side effects. What a host imports.
- \`conformance/\`: a scripted session on a table (\`scenario.json\`) and every message
  Planchette's own host sends an interface for it (\`messages.json\`). Another host
  plays the same script and should send the same messages; see
  [docs/PROTOCOL.md](https://github.com/hyperquake/planchette/blob/v${pkg.version}/docs/PROTOCOL.md#host-conformance).
- \`three.js\`: Three.js as one file, the same bundle the desktop app serves (MIT,
  \`three.LICENSE\`).

\`planchette.provided\` in package.json maps each bare specifier the desktop app
provides to interfaces to the file here that provides it. A host turns it into the
import map it adds to each interface page.

The protocol is described in
[docs/PROTOCOL.md](https://github.com/hyperquake/planchette/blob/v${pkg.version}/docs/PROTOCOL.md),
the interface API in
[docs/API.md](https://github.com/hyperquake/planchette/blob/v${pkg.version}/docs/API.md).

Attached to each Planchette release; not published to npm.
`,
)
writeFileSync(
  path.join(stage, 'package.json'),
  `${JSON.stringify(
    {
      name: '@planchette/sdk',
      version: pkg.version,
      description: 'The SDK for Planchette interfaces, and the wire protocol for hosts that run them.',
      license: pkg.license,
      author: pkg.author,
      repository: { type: 'git', url: 'git+https://github.com/hyperquake/planchette.git' },
      type: 'module',
      main: './sdk.js',
      types: './types/index.d.ts',
      exports: {
        '.': { types: './types/index.d.ts', default: './sdk.js' },
        './protocol': { types: './types/types.d.ts', default: './protocol.js' },
        './three.js': './three.js',
        './conformance/*': './conformance/*',
        './package.json': './package.json',
      },
      files: ['sdk.js', 'protocol.js', 'three.js', 'three.LICENSE', 'types', 'conformance', 'LICENSE', 'README.md'],
      planchette: { provided: PROVIDED, three: threeVersion },
    },
    null,
    2,
  )}\n`,
)

// npm is npm.cmd on Windows, which node will not spawn without a shell; under
// `npm run` the path to npm's own script is in npm_execpath.
const npm = process.env.npm_execpath
  ? [process.execPath, [process.env.npm_execpath]]
  : [process.platform === 'win32' ? 'npm.cmd' : 'npm', []]
rmSync(path.join(root, 'release', artifact), { force: true })
const out = execFileSync(npm[0], [...npm[1], 'pack', '--json', '--pack-destination', '..'], {
  cwd: stage,
  encoding: 'utf8',
  shell: !process.env.npm_execpath && process.platform === 'win32',
})
const [{ filename, files }] = JSON.parse(out)

// Fail rather than ship a package missing what a consumer needs.
const have = new Set(files.map((f) => f.path))
const need = [
  'package.json',
  'sdk.js',
  'protocol.js',
  'three.js',
  'types/index.d.ts',
  'types/types.d.ts',
  'conformance/scenario.json',
  'conformance/messages.json',
  'LICENSE',
  'README.md',
]
const missing = need.filter((f) => !have.has(f))
if (missing.length) throw new Error(`${filename} is missing ${missing.join(', ')}`)
if (filename !== artifact) throw new Error(`npm named the package ${filename}, expected ${artifact}`)

rmSync(stage, { recursive: true, force: true })
console.log(`release/${artifact} (${files.length} files)`)
