import "./designated-test-container.mjs";
// DX-4857: the engine's test kit raises every call with origin `engine`, so no behavioural test can raise a plugin-origin tool.call. This pins by
// source that onToolStamp passes such a call on (`raisedByPlugin(next.origin, e)`) as its first statement, before the session start, the disk notice and the finished sub-agent's reminder are taken (they belong to the next real result).
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../hooks/register.tsx', import.meta.url), 'utf8')
const body = source.slice(source.indexOf('async function onToolStamp('))

// CP-197: the entries kept for the context's next hook are told, and a connect reply's role is counted told, only on the MODEL's own call too: the plugin's own calls (get_session, session_connect),
// which run within seconds of every prompt, never use a delivery up (EV-455's last unverified point, EV-455 round 2 on DX-8589). Nothing of the hook runs before the guard, so nothing it tells, takes or counts can.
test('the first statement of onToolStamp passes a plugin-raised call on', () => {
  const statements = body.slice(body.indexOf('{\n') + 2).replace(/^\s*\/\/.*\n/gm, '')
  assert.ok(statements.trimStart().startsWith('if (raisedByPlugin(next.origin, e)) return next(e)\n'))
})

// CP-197 code-architecture round 2: the plugin's own `session_connect` (its title re-connect after a `naming: needed` answer, Sign in, the band's) reaches onSessionConnect (through onConnectCall, which refuses a sub-agent's connect first, CP-217) as a plugin-origin call, which no behavioural test can raise
// (DX-4857, above; the kit also answers the plugin's own calls without raising a tool.call). This pins by source the two things that keep such a call from moving the role key: onSessionConnect runs inside onToolStamp (its registration, onConnectCall, comes after it,
// the engine nesting one plugin's registrations first outermost), so a connect's answer is noted before onToolStamp reads the key; and `connectHeld` has one writer per job: `noteRoleKey` sets it (for `noteHeld` and for a start's session row), a ready load
// that began after the connect clears it by its token (one conditional update), and the module start and a clear or resume reset it where `modelPlan` is reset (and carry it as `modelPlan` is carried). Nothing else, a plugin-origin connect included, changes it
// (`roleKeyNewest` writes back what stands, to read the newest).
test('onConnectCall (which runs onSessionConnect) is registered after onToolStamp, and connectHeld is changed only by noteRoleKey, the token-conditional clear in applyLoaded and the two resets', () => {
  const stamp = source.indexOf("on('tool.call', onToolStamp)")
  const connect = source.indexOf("on('tool.call', { tool: toolName('session_connect') }, onConnectCall)")
  assert.ok(stamp >= 0 && connect > stamp, 'onConnectCall is registered after onToolStamp')
  const handler = source.slice(source.indexOf('async function onConnectCall('))
  assert.ok(handler.slice(0, handler.indexOf('\n}\n')).includes('onSessionConnect($, e, next)'), 'onConnectCall runs onSessionConnect')
  const writes = [...source.matchAll(/update\(\$, connectHeld, ([^\n]*?)\),?\n/g)].map(m => m[1])
  // the clear's carry writes back the value the ending conversation's reset left (null), as `modelPlan`'s does
  assert.deepEqual(writes.sort(), ['cur => cur', 'cur => (asked !== undefined && cur?.token !== asked?.token ? cur : { key, token })', '() => carried.connectHeld', '() => null', '() => null', 'cur => (cur !== null && cur.token === heldAtStart.token ? null : cur)'].sort())
  const note = source.slice(source.indexOf('async function noteRoleKey('))
  assert.ok(note.indexOf('cur : { key, token })') < note.indexOf('\n}\n'), 'the set is in noteRoleKey')
  const loaded = source.slice(source.indexOf('async function applyLoaded('))
  assert.ok(loaded.indexOf('cur.token === heldAtStart.token') < loaded.indexOf('\n}\n'), 'the clear is in applyLoaded')
})
