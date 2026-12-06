import "./designated-test-container.mjs";
// DX-4857: the engine's test kit raises every call with origin `engine`, so no behavioural test can raise a plugin-origin tool.call. This pins by
// source that onToolStamp returns on `raisedByPlugin(next.origin)` right after `await next(e)`, before the session start, the disk notice and the finished sub-agent's reminder are taken (they belong to the next real result).
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../hooks/register.tsx', import.meta.url), 'utf8')
const body = source.slice(source.indexOf('async function onToolStamp('))

test('onToolStamp returns a plugin-raised call right after next(e), before toolResultSent, noticeStartEntries and subagentStopEntries', () => {
  const next = body.indexOf('const r = await next(e)')
  const guard = body.indexOf('if (raisedByPlugin(next.origin)) return r')
  const sent = body.indexOf('toolResultSent')
  const stamp = body.indexOf('noticeStartEntries')
  const reminder = body.indexOf('subagentStopEntries')
  assert.ok(next >= 0 && guard > next, 'guard follows await next(e)')
  assert.ok(sent > guard && stamp > guard && reminder > guard, 'guard precedes toolResultSent, noticeStartEntries and subagentStopEntries')
  assert.ok(!body.slice(next + 'const r = await next(e)'.length, guard).replace(/\/\/.*\n/g, '').trim(), 'nothing but comments between')
})

// CP-197: the entries a hook could not fit within one delivery are kept for the context's next hook, and a connect reply's role is counted told, only on the MODEL's own call: the plugin's own calls (get_session, session_connect),
// which run within seconds of every prompt, never use a delivery up (EV-455's last unverified point, EV-455 round 2 on DX-8589)
test("onToolStamp drains the kept entries and counts a connect's role only after the plugin-raised guard, and the plugin's own call is told no notice", () => {
  const guard = body.indexOf('if (raisedByPlugin(next.origin)) return r')
  assert.ok(guard >= 0 && body.indexOf('fitContext(', guard) > guard, 'the fitContext that drains the kept entries follows the guard')
  assert.ok(body.indexOf('noteConnect(') > guard, 'noteConnect follows the guard')
  assert.match(body, /raisedByPlugin\(next\.origin\) \? \[\] : await noticeBeforeTool/)
  // a deny can only be reached after the guard too
  assert.ok(body.indexOf('fitContext(') > guard, 'no fitContext before the guard')
})

// CP-197 code-architecture round 2: the plugin's own `session_connect` (its title re-connect after a `naming: needed` answer, Sign in, the band's) reaches onSessionConnect (through onConnectCall, which refuses a sub-agent's connect first, CP-217) as a plugin-origin call, which no behavioural test can raise
// (DX-4857, above; the kit also answers the plugin's own calls without raising a tool.call). This pins by source the two things that keep such a call from moving the role key: onSessionConnect runs inside onToolStamp (its registration, onConnectCall, comes after it,
// the engine nesting one plugin's registrations first outermost), so a connect's answer is noted before onToolStamp reads the key; and `connectHeld` has one writer per job: `noteHeld` sets it, a ready load that began after the
// connect clears it by its token (one conditional update), and the module start and a clear or resume reset it where `modelPlan` is reset (and carry it as `modelPlan` is carried). Nothing else, a plugin-origin connect included, writes it.
test('onConnectCall (which runs onSessionConnect) is registered after onToolStamp, and connectHeld is written only by noteHeld, the token-conditional clear in applyLoaded and the two resets', () => {
  const stamp = source.indexOf("on('tool.call', onToolStamp)")
  const connect = source.indexOf("on('tool.call', { tool: toolName('session_connect') }, onConnectCall)")
  assert.ok(stamp >= 0 && connect > stamp, 'onConnectCall is registered after onToolStamp')
  const handler = source.slice(source.indexOf('async function onConnectCall('))
  assert.ok(handler.slice(0, handler.indexOf('\n}\n')).includes('onSessionConnect($, e, next)'), 'onConnectCall runs onSessionConnect')
  const writes = [...source.matchAll(/update\(\$, connectHeld, ([^\n]*?)\),?\n/g)].map(m => m[1])
  // the clear's carry writes back the value the ending conversation's reset left (null), as `modelPlan`'s does
  assert.deepEqual(writes.sort(), ['() => ({ key: named, token })', '() => carried.connectHeld', '() => null', '() => null', 'cur => (cur !== null && cur.token === heldAtStart.token ? null : cur)'].sort())
  const held = source.slice(source.indexOf('async function noteHeld('))
  assert.ok(held.indexOf('() => ({ key: named, token })') < held.indexOf('\n}\n'), 'the set is in noteHeld')
  const loaded = source.slice(source.indexOf('async function applyLoaded('))
  assert.ok(loaded.indexOf('cur.token === heldAtStart.token') < loaded.indexOf('\n}\n'), 'the clear is in applyLoaded')
})
