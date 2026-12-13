import "./designated-test-container.mjs";
// DX-4805: the engine's test kit cannot forge a plugin origin, so the one thing no behavioural test can pin is that the module seats the
// tool.check hook at all: without it the plugin's own calls go back to the classifier. This pins the seating by source.
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../hooks/register.tsx', import.meta.url), 'utf8')

test("register.tsx seats the tool.check hook that judges the designer floor on the Agent call and answers the plugin's own calls through ownServerCheck", () => {
  assert.match(source, /on\('tool\.check', async \(\$, e, next\) => \{/)
  assert.match(source, /if \(isAgentTool\(String\(e\.tool\)\)\) \{\s+const refused = await designerCallCheck\(pacingEnv\(\$, null\), \(e as any\)\.input, \(e as any\)\.agentId\)\s+if \(refused !== null\) return refused\s+\}/)
  assert.match(source, /return ownServerCheck\(e, next\)/)
})

// the plugin allows a single unmatched tool.check
test("register.tsx registers no second unmatched tool.check", () => {
  assert.equal(source.match(/on\('tool\.check'/g).length, 1)
})
