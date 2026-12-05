import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { conformanceMessages, MESSAGES } from '../scripts/conformance.mjs'

// conformance/messages.json is what other hosts check themselves against. A host
// change that alters what interfaces receive must regenerate it, so the diff is
// reviewed rather than slipping out in a release.
test('conformance/messages.json is what this host sends for the scenario', async () => {
  const fresh = await conformanceMessages()
  assert.equal(readFileSync(MESSAGES, 'utf8'), fresh, 'stale: run node scripts/conformance.mjs and review the diff')
  const messages = JSON.parse(fresh)
  assert.equal(messages[0].type, 'config')
  assert.ok(messages.some((m) => m.type === 'event' && m.name === 'touchend'))
})
