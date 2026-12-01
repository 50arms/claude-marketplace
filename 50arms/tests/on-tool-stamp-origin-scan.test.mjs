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
test("onToolStamp drains the kept entries and counts a connect reply's role only after the plugin-raised guard, and the plugin's own call is told no notice", () => {
  const guard = body.indexOf('if (raisedByPlugin(next.origin)) return r')
  assert.ok(guard >= 0 && body.indexOf('fitContext(', guard) > guard, 'the fitContext that drains the kept entries follows the guard')
  assert.ok(body.indexOf('noteConnectRole(') > guard, 'noteConnectRole follows the guard')
  assert.match(body, /raisedByPlugin\(next\.origin\) \? \[\] : await noticeBeforeTool/)
  // a deny can only be reached after the guard too
  assert.ok(body.indexOf('fitContext(') > guard, 'no fitContext before the guard')
})
