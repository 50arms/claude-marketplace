import "./run-tests-with-npm-test.generated"
// CP-241 (PLAN-169): the rules of a desktop session's update in place onto a new version, as pure decisions (hooks/update/session-update.ts): which answer starts it (the session's own
// row read, once per release by the floors the session must reach; a refusal only asks for that read), only on a desktop session; what a ready does with the run (install again, the
// whole server step, only the compaction, or nothing); the progress report bodies; the checks after the end (the row, and the tool list's version marker); the script outcomes; the
// root file and the pointer file's names.
import { describe, expect, test } from 'claude-code/testing'

import {
  LOAD_ASKS_MAX,
  LOAD_WAITS_TOTAL_MS,
  UPDATE_ORDER_PAUSE_MS,
  behindOf,
  compareVersions,
  currentEnd,
  enginePidOf,
  failureOutcome,
  holdOf,
  installOutcomeOf,
  installedServerFailure,
  isFileSegment,
  loadWaitEnds,
  newRun,
  SERVER_TRIES_MAX,
  outdatedSignalOf,
  owedReport,
  parseRootFile,
  pointerPath,
  progressBody,
  progressOutcomeOf,
  readyAction,
  releaseOfClientVersions,
  rootFilePath,
  rootFileText,
  rowCheck,
  scriptOutcomeOf,
  startsUpdate,
  toolListCheck,
  updateMarkKey,
  updateMarkOf,
  updateOrderDue,
  updateUnderWay,
} from '../hooks/update/session-update'
import { withExitStatus } from '../hooks/reports/failure-codes'
import type { UpdateRun } from '../hooks/update/session-update'

const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const CURRENT = { outdated: false, mcp: { version: '0.1.648', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const release = releaseOfClientVersions({ clientVersions: BEHIND })!
// a step that failed, with the words of what went wrong
const why = (reason: string): UpdateRun['failed'] => ({ report: 'unknown', reason })
const run = (over: Partial<UpdateRun> = {}): UpdateRun => ({ ...newRun(release), busy: false, ...over })

describe('which answer starts an update', () => {
  test('a row read listed behind names the release by the floors the session must reach; a current row names none', () => {
    expect(release.key).toBe('mcp@0.1.648')
    expect(releaseOfClientVersions({ clientVersions: CURRENT })).toBeNull()
    expect(releaseOfClientVersions({})).toBeNull()
    expect(releaseOfClientVersions({ clientVersions: { ...BEHIND, mcp: { version: 'x', required: '0.1.648' } } })).toBeNull()
  })

  test('only the session\'s own row read, or a 426 refusal, is a signal; a refusal never names a release', () => {
    expect(outdatedSignalOf('GET', '/api/plan-sessions/me', 200, { clientVersions: BEHIND })).toEqual({ kind: 'release', release })
    expect(outdatedSignalOf('GET', '/api/plan-sessions/me', 500, { clientVersions: BEHIND })).toBeNull()
    expect(outdatedSignalOf('GET', '/api/plans/23', 200, { clientVersions: BEHIND })).toBeNull()
    expect(outdatedSignalOf('GET', '/api/plans/23', 426, { error: 'mcp_outdated' })).toEqual({ kind: 'refused' })
  })

  // CP-357: the same read says when the session runs the versions it must, which ends an update that holds a failure
  test('the session\'s own row read saying it is not outdated is the `current` signal; a row with no readable versions says nothing', () => {
    expect(outdatedSignalOf('GET', '/api/plan-sessions/me', 200, { clientVersions: CURRENT })).toEqual({ kind: 'current' })
    expect(outdatedSignalOf('GET', '/api/plan-sessions/me', 200, {})).toBeNull()
    expect(outdatedSignalOf('GET', '/api/plans/23', 200, { clientVersions: CURRENT })).toBeNull()
    expect(behindOf({ clientVersions: BEHIND })).toBe(true)
    expect(behindOf({ clientVersions: CURRENT })).toBe(false)
    expect(behindOf({ clientVersions: { outdated: true } })).toBeNull()
    expect(behindOf(null)).toBeNull()
  })

  test('an update starts on a desktop session, once per release; a higher floor while it waits is a new release; never while an install runs', () => {
    expect(startsUpdate(null, release, true)).toBe(true)
    expect(startsUpdate(null, release, false)).toBe(false)
    expect(startsUpdate(run({ step: 'waiting' }), release, true)).toBe(false)
    const higher = releaseOfClientVersions({ clientVersions: { ...BEHIND, mcp: { version: '0.1.646', required: '0.1.650' } } })!
    expect(startsUpdate(run({ step: 'waiting' }), higher, true)).toBe(true)
    // one owner per step: no step of the run under way works while another release's run would replace it
    for (const step of ['update', 'server', 'compact'] as const) expect(startsUpdate(run({ step, busy: true }), higher, true)).toBe(false)
    expect(startsUpdate(run({ step: 'server', failed: why('x') }), higher, true)).toBe(true)
  })

  // CP-389
  test('a run that gave up on a silent server starts over when a row read lists the session behind after all, and its last compaction still counts; one with a try to come does not', () => {
    const gaveUp = run({ step: 'server', failed: why('x'), retry: { tries: SERVER_TRIES_MAX, at: null }, tried: { installed: null, at: 5 } })
    expect(startsUpdate(gaveUp, release, true)).toBe(true)
    expect(newRun(release, gaveUp).tried).toEqual({ installed: null, at: 5 })
    expect(startsUpdate(run({ step: 'server', failed: why('x'), retry: { tries: 1, at: 5 } }), release, true)).toBe(false)
    // a step stopped by what no try changes is no silent server
    expect(startsUpdate(run({ step: 'server', failed: why('x'), retry: { tries: 1, at: null } }), release, true)).toBe(false)
  })
})

describe('the asks for a missed load', () => {
  test('each ask is followed by twice the wait of the one before it, and the waits last the whole time together', () => {
    const waits = Array.from({ length: LOAD_ASKS_MAX }, (_, i) => loadWaitEnds({ version: '0.18.2', asks: i + 1, askedAt: 0 }))
    for (let i = 1; i < waits.length; i++) expect(waits[i]! / waits[i - 1]!).toBe(2)
    expect(Math.round(waits.reduce((sum, wait) => sum + wait, 0))).toBe(LOAD_WAITS_TOTAL_MS)
  })
})

describe('the plugin\'s own order to compact for a waiting update', () => {
  const installed = { platform_mcp: '0.1.648', plugin: '0.18.2' }
  const waiting = run({ step: 'waiting', installed, tried: { installed, at: 1000 } })

  test('a compaction that left the update waiting holds it back until the pause has passed', () => {
    expect(updateOrderDue(waiting, 1000 + UPDATE_ORDER_PAUSE_MS - 1)).toBe(false)
    expect(updateOrderDue(waiting, 1000 + UPDATE_ORDER_PAUSE_MS)).toBe(true)
  })

  test('other versions installed since that compaction are ordered at once', () => {
    expect(updateOrderDue({ ...waiting, installed: { ...installed, plugin: '0.18.3' } }, 2000)).toBe(true)
    expect(updateOrderDue({ ...waiting, installed: { ...installed, platform_mcp: '0.1.649' } }, 2000)).toBe(true)
  })
})

describe('whether an update is under way, so a message names it as the fix', () => {
  test('while it installs, waits for the next compaction or replaces the server, a step the session tries again by itself included', () => {
    for (const over of [{ step: 'update' }, { step: 'update', failed: why('npm exited 1'), retry: { tries: 1, at: 5 } }, { step: 'waiting' }, { step: 'waiting', busy: true }, { step: 'server' }, { step: 'server', failed: why('no new server'), retry: { tries: 1, at: 5 } }] as Partial<UpdateRun>[]) expect(updateUnderWay(run(over))).toBe(true)
  })

  test('not with no update, after an install or a replacement that failed with no try left, or once the server is replaced', () => {
    expect(updateUnderWay(null)).toBe(false)
    for (const over of [{ step: 'update', failed: why('npm exited 1'), retry: { tries: 7, at: null } }, { step: 'server', failed: why('no new server'), retry: { tries: 6, at: null } }, { step: 'compact' }, { step: 'done' }] as Partial<UpdateRun>[]) expect(updateUnderWay(run(over))).toBe(false)
  })
})

describe('what a ready does with the run', () => {
  test('no run, a finished run, a run whose install still works: nothing, so the compaction or clear runs alone', () => {
    expect(readyAction(null, true)).toBe('none')
    expect(readyAction(run({ step: 'done' }), true)).toBe('none')
    expect(readyAction(run({ step: 'update', busy: true }), true)).toBe('none')
    expect(readyAction(run({ step: 'update' }), true)).toBe('none')
  })

  test('a failed install starts again; the compaction or clear runs alone', () => {
    expect(readyAction(run({ step: 'update', failed: why('npm said no') }), true)).toBe('install')
  })

  test('waiting: the whole server step, but only for a session still listed behind', () => {
    expect(readyAction(run({ step: 'waiting' }), true)).toBe('server')
    expect(readyAction(run({ step: 'waiting' }), false)).toBe('none')
  })

  test('a failed server step is run whole again; a server step cut off with no failure recorded is left alone', () => {
    expect(readyAction(run({ step: 'server', failed: why('the start check failed') }), true)).toBe('server')
    expect(readyAction(run({ step: 'server' }), true)).toBe('none')
  })

  // CP-387: the server that failed may be the very reason the row cannot be read
  test('with no verdict from the row, a server step that failed is run again, and an update that only waits is left alone', () => {
    expect(readyAction(run({ step: 'server', failed: why('the new server answered nothing') }), null)).toBe('server')
    expect(readyAction(run({ step: 'server', failed: why('the new server answered nothing') }), false)).toBe('none')
    expect(readyAction(run({ step: 'waiting' }), null)).toBe('none')
  })

  test('a failed compaction step is tried again alone, whether or not the session is still listed behind (its server was replaced)', () => {
    expect(readyAction(run({ step: 'compact', failed: why('the compaction was skipped') }), false)).toBe('compact')
    expect(readyAction(run({ step: 'compact' }), true)).toBe('none')
  })
})

// CP-357 (PLAN-169 RULE-4): a failure is judged from the session's state now; only a behind session no automatic step can move on has an error
describe('what a step\'s failure means', () => {
  test('a session that runs the versions it must has no error: the update ends `done` by the reports the route takes from the step', () => {
    expect(failureOutcome('compact', false, false, true)).toEqual({ kind: 'current', report: ['done'] })
    expect(failureOutcome('server', false, false, true)).toEqual({ kind: 'current', report: ['compact', 'done'] })
    expect(failureOutcome('update', false, false, true)).toEqual({ kind: 'current', report: ['update'] })
    expect(failureOutcome('waiting', false, false, true)).toEqual({ kind: 'current', report: [] })
    // a blocker for the next try means nothing once the session runs the versions it must
    expect(failureOutcome('server', false, true, false)).toEqual({ kind: 'current', report: ['compact', 'done'] })
  })

  test('a behind session whose server or compaction step failed goes back to `waiting` for its next compaction, with no error', () => {
    expect(failureOutcome('server', true, false, true)).toEqual({ kind: 'retry' })
    expect(failureOutcome('compact', true, false, true)).toEqual({ kind: 'retry' })
  })

  test('a failed install, a failure at `waiting`, or a failure judged with no row verdict waits for its next try, with no error', () => {
    expect(failureOutcome('update', true, false, true)).toEqual({ kind: 'wait' })
    expect(failureOutcome('waiting', true, false, true)).toEqual({ kind: 'wait' })
    expect(failureOutcome('compact', null, false, true)).toEqual({ kind: 'wait' })
  })

  test('only a session that is behind (or not known to be current) and that no automatic step can move on is an error', () => {
    expect(failureOutcome('server', true, true, false)).toEqual({ kind: 'error' })
    expect(failureOutcome('server', null, true, false)).toEqual({ kind: 'error' })
  })

  test('a row read saying the session runs current versions ends an update holding a failure, never one a step is working on or one with no failure', () => {
    expect(currentEnd(run({ step: 'compact', failed: why('x') }))).toEqual(['done'])
    expect(currentEnd(run({ step: 'server', failed: why('x') }))).toEqual(['compact', 'done'])
    expect(currentEnd(run({ step: 'update', failed: why('x') }))).toEqual(['update'])
    expect(currentEnd(run({ step: 'compact', failed: why('x'), busy: true }))).toBeNull()
    // CP-389: the session came up on the versions it must run some other way, so no compaction is left to update it
    expect(currentEnd(run({ step: 'waiting' }))).toEqual([])
    expect(currentEnd(run({ step: 'done' }))).toBeNull()
    expect(currentEnd(null)).toBeNull()
  })
})

describe('the progress reports', () => {
  test('a step is reported by name; `waiting` carries what the install got; a failure carries its code', () => {
    expect(progressBody('update', null)).toEqual({ step: 'update' })
    expect(progressBody('waiting', null, { platform_mcp: '0.1.648', plugin: '0.18.3' })).toEqual({ step: 'waiting', installed: { platform_mcp: '0.1.648', plugin: '0.18.3' } })
    expect(progressBody('waiting', null, null)).toEqual({ step: 'waiting' })
    expect(progressBody('server', 'server_start_failed:3')).toEqual({ step: 'server', failed: 'server_start_failed:3' })
  })

  test('the report still owed for a failed step is its code, never its words', () => {
    const owed = { step: 'update', unreported: 5 } as const
    expect(owedReport(run({ ...owed, failed: { report: 'install_failed:1', reason: 'npm exited 1' } }))).toEqual({ step: 'update', failed: 'install_failed:1', installed: null })
  })

  test('a code carries the exit status of a program that failed, and none when it gave no such number', () => {
    expect(withExitStatus('install_failed', 3221225477)).toBe('install_failed:3221225477')
    for (const none of [null, undefined, 0, -1, 1.5, 10_000_000_000]) expect(withExitStatus('command_failed', none)).toBe('command_failed')
  })

  test('a 409 naming the very step sent as the last is taken as already reported; any other refusal is told', () => {
    expect(progressOutcomeOf('waiting', null, true, 200, {}).kind).toBe('recorded')
    expect(progressOutcomeOf('waiting', null, false, 409, { error: 'restart_out_of_order', message_values: { last: 'waiting' } }).kind).toBe('already')
    expect(progressOutcomeOf('waiting', 'unknown', false, 409, { error: 'restart_out_of_order', message_values: { last: 'waiting' } }).kind).toBe('refused')
    // CP-389: `waiting` after a lost `update` report
    expect(progressOutcomeOf('waiting', null, false, 409, { error: 'restart_out_of_order', message_values: { last: 'none' } }).kind).toBe('update_missing')
    expect(progressOutcomeOf('server', null, false, 409, { error: 'restart_out_of_order', message_values: { last: 'update' } }).kind).toBe('refused')
  })
})

describe('the checks after the end', () => {
  const row = (session: unknown, clientVersions: unknown = CURRENT) => ({ session, clientVersions })
  const held = { session_id: 's', plan_id: 23, card_id: null, agent: { id: 7 } }

  test('the same agent and hold passes, whatever versions the row still names (it lags the new server)', () => {
    const before = holdOf(row(held))!
    expect(before).toEqual({ agentId: 7, planId: 23, cardId: null })
    expect(rowCheck(before, row(held))).toEqual({ ok: true })
    expect(rowCheck(before, row(held, BEHIND))).toEqual({ ok: true })
  })

  test('a different agent or hold, or no agent, fails with what was found', () => {
    const before = holdOf(row(held))!
    expect(rowCheck(before, row({ ...held, agent: { id: 8 } }))).toMatchObject({ ok: false, reason: expect.stringContaining('hold changed') })
    expect(rowCheck(before, row({ ...held, plan_id: null, card_id: 'DX-1' }))).toMatchObject({ ok: false })
    expect(rowCheck(null, row({ ...held, agent: null }))).toMatchObject({ ok: false })
    expect(rowCheck(null, {})).toMatchObject({ ok: false })
  })

  test('only the tool list\'s marker proves the new server: restart_notice starts with `@50arms/platform-mcp <version>. ` at the version the new server must reach or newer', () => {
    const tools = (description: string) => [{ name: 'mcp__plugin_50arms_platform__restart_notice', description }]
    expect(toolListCheck(tools('@50arms/platform-mcp 0.1.648. Tells the agent'), '0.1.648')).toEqual({ ok: true })
    expect(toolListCheck(tools('@50arms/platform-mcp 0.1.650. Tells the agent'), '0.1.648')).toEqual({ ok: true })
    expect(toolListCheck(tools('@50arms/platform-mcp 0.1.646. Tells the agent'), '0.1.648')).toMatchObject({ ok: false, reason: expect.stringContaining('still the old server') })
    expect(toolListCheck(tools('Tells the agent'), '0.1.648')).toMatchObject({ ok: false, reason: expect.stringContaining('no `@50arms/platform-mcp <version>. ` marker') })
    expect(toolListCheck([], '0.1.648')).toMatchObject({ ok: false, reason: expect.stringContaining('no restart_notice') })
  })
})

describe('the scripts\' outcomes', () => {
  test('the last printed line is the outcome; a failure names its reason or detail', () => {
    expect(scriptOutcomeOf('the check', 0, 'noise\n{"ok":true,"version":"0.1.9"}\n')).toEqual({ ok: true, data: { ok: true, version: '0.1.9' } })
    expect(scriptOutcomeOf('the check', 1, '{"ok":false,"reason":"nope"}')).toEqual({ ok: false, reason: 'nope', exitStatus: 1 })
    expect(scriptOutcomeOf('the check', 1, '{"ok":false,"pending":"0.18.2","reason":"later"}')).toEqual({ ok: false, reason: 'later', exitStatus: 1, pending: '0.18.2' })
    expect(scriptOutcomeOf('the check', 0, 'no json')).toMatchObject({ ok: false, reason: expect.stringContaining('printed no outcome line') })
    expect(scriptOutcomeOf('the check', 3, '{"ok":true}')).toMatchObject({ ok: false, reason: expect.stringContaining('exited 3') })
  })

  test('the install\'s outcome carries what was installed, each version or null', () => {
    const line = JSON.stringify({ step: 'update', ok: true, detail: 'installed', installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })
    expect(installOutcomeOf(0, line)).toEqual({ ok: true, installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })
    expect(installOutcomeOf(1, JSON.stringify({ ok: false, detail: 'npm failed' }))).toEqual({ ok: false, reason: 'npm failed', exitStatus: 1 })
  })
})

describe('the root file and the pointer file', () => {
  test('a session id is a plain file name segment, and the root file lives under the plugin data folder', () => {
    expect(isFileSegment('7c9e6f2a-1b3d_X')).toBe(true)
    for (const bad of ['', 'a b', '../x', 'a/b', undefined, 5]) expect(isFileSegment(bad)).toBe(false)
    expect(rootFilePath('/data/', 'abc-1')).toBe('/data/session-roots/abc-1')
    expect(rootFilePath('/data', '../x')).toBeNull()
    expect(rootFilePath('', 'abc')).toBeNull()
  })

  test('the file is one line of JSON that parses back, and a line that is not a root file is none', () => {
    const text = rootFileText('/plugins/cache/50arms/50arms/0.18.3', 4242)
    expect(text.endsWith('\n') && text.trim().includes('\n')).toBe(false)
    expect(parseRootFile(text)).toEqual({ root: '/plugins/cache/50arms/50arms/0.18.3', writer: 4242 })
    expect(parseRootFile('{"root": "')).toBeNull()
    expect(parseRootFile('{"root":"x","writer":"4242"}')).toBeNull()
  })

  test('the pointer file is named by the desktop\'s host id; the engine\'s pid is CLAUDE_PID', () => {
    expect(pointerPath('/home/u/', 'local_1')).toBe('/home/u/.config/danxbot/session-hosts/local_1.json')
    expect(pointerPath('/home/u', '../x')).toBeNull()
    expect(enginePidOf({ CLAUDE_PID: '4242' })).toBe(4242)
    expect(enginePidOf({ CLAUDE_PID: '0' })).toBeNull()
    expect(enginePidOf({})).toBeNull()
  })

  test('the update\'s mark in the store is per host id and reads back only whole', () => {
    expect(updateMarkKey('local_1')).toBe('update-compact:local_1')
    expect(updateMarkOf({ release: 'mcp@1', at: 1, until: 2 })).toEqual({ release: 'mcp@1', at: 1, until: 2 })
    expect(updateMarkOf({ release: 'mcp@1' })).toBeNull()
  })
})

describe('versions', () => {
  test('are compared as numbers, major first, and a value that is no x.y.z throws', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBe(1)
    expect(compareVersions('0.2.0', '0.10.0')).toBe(-1)
    expect(() => compareVersions('0.1', '0.1.0')).toThrow()
  })
})

// an install that got a server older than the required one is a failed install, never one to report `waiting`
describe('what an install got, against the required version', () => {
  const got = (platform_mcp: string | null) => ({ platform_mcp, plugin: null })

  test('a lower version is `version_not_published`, naming both; the required one or a higher one passes, compared as numbers', () => {
    expect(installedServerFailure(got('0.1.9'), '0.1.10')).toEqual({ report: 'version_not_published', reason: 'npm did not have platform MCP 0.1.10 yet and gave 0.1.9' })
    expect(installedServerFailure(got('0.1.10'), '0.1.10')).toBeNull()
    expect(installedServerFailure(got('0.1.11'), '0.1.10')).toBeNull()
  })

  test('with no required version anything passes, no server version included', () => {
    expect(installedServerFailure(got('0.1.1'), null)).toBeNull()
    expect(installedServerFailure(got(null), null)).toBeNull()
  })

  test('with a required version, an install that names no server version is a failed install with its own reason', () => {
    expect(installedServerFailure(got(null), '0.1.10')).toEqual({ report: 'install_failed', reason: 'the install named no platform MCP version, and 0.1.10 is required' })
  })
})
