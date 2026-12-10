import "./designated-test-container.mjs";
// The plugin declares no sub-agents: an agent starts one with the built-in agent and passes `model` and `effort` in the Agent call. So the plugin ships no
// `agents/` folder and no shipped file names a `worker-<model>-<effort>` agent type.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('../', import.meta.url)

function shippedFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    if (name === 'tests' || name === 'node_modules') return []
    const path = new URL(name + (statSync(new URL(name, dir)).isDirectory() ? '/' : ''), dir)
    return statSync(path).isDirectory() ? shippedFiles(path) : [path]
  })
}

test('the plugin has no agents folder', () => {
  assert.equal(existsSync(new URL('agents', root)), false)
})

test('no shipped file names a worker-<model>-<effort> agent type or an agent file', () => {
  const offenders = shippedFiles(root).filter(f => /worker-(haiku|sonnet|opus|fable)-(low|medium|high)|50arms:worker/.test(readFileSync(f, 'utf8')))
  assert.deepEqual(offenders.map(String), [])
})
