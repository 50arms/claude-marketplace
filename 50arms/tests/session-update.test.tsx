import "./run-tests-with-npm-test.generated"
// CP-241 (PLAN-169): the rules of a desktop session's update in place onto a new version, as pure decisions (hooks/update/session-update.ts): which answer starts it (the session's own
// row read, once per release by the floors the session must reach; a refusal only asks for that read), only on a desktop session; what a ready does with the run (install again, the
// whole server step, only the compaction, or nothing); the progress report bodies; the checks after the end (the row, and the tool list's version marker); the script outcomes; the
// root file and the pointer file's names.
import { describe, expect, test } from 'claude-code/testing'

import {
  PROGRESS_FAILED_MAX,
  compareVersions,
  enginePidOf,
  holdOf,
  installOutcomeOf,
  isFileSegment,
  newRun,
  outdatedSignalOf,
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
} from '../hooks/update/session-update'
import type { UpdateRun } from '../hooks/update/session-update'

const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const CURRENT = { outdated: false, mcp: { version: '0.1.648', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const release = releaseOfClientVersions({ clientVersions: BEHIND })!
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

  test('an update starts on a desktop session, once per release; a higher floor while it waits is a new release; never while an install runs', () => {
    expect(startsUpdate(null, release, true)).toBe(true)
    expect(startsUpdate(null, release, false)).toBe(false)
    expect(startsUpdate(run({ step: 'waiting' }), release, true)).toBe(false)
    const higher = releaseOfClientVersions({ clientVersions: { ...BEHIND, mcp: { version: '0.1.646', required: '0.1.650' } } })!
    expect(startsUpdate(run({ step: 'waiting' }), higher, true)).toBe(true)
    // one owner per step: no step of the run under way works while another release's run would replace it
    for (const step of ['update', 'server', 'compact'] as const) expect(startsUpdate(run({ step, busy: true }), higher, true)).toBe(false)
    expect(startsUpdate(run({ step: 'server', failed: 'x' }), higher, true)).toBe(true)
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
    expect(readyAction(run({ step: 'update', failed: 'npm said no' }), true)).toBe('install')
  })

  test('waiting: the whole server step, but only for a session still listed behind', () => {
    expect(readyAction(run({ step: 'waiting' }), true)).toBe('server')
    expect(readyAction(run({ step: 'waiting' }), false)).toBe('none')
  })

  test('a failed server step is run whole again; a server step cut off with no failure recorded is left alone', () => {
    expect(readyAction(run({ step: 'server', failed: 'the start check failed' }), true)).toBe('server')
    expect(readyAction(run({ step: 'server' }), true)).toBe('none')
  })

  test('a failed compaction step is tried again alone, whether or not the session is still listed behind (its server was replaced)', () => {
    expect(readyAction(run({ step: 'compact', failed: 'the compaction was skipped' }), false)).toBe('compact')
    expect(readyAction(run({ step: 'compact' }), true)).toBe('none')
  })
})

describe('the progress reports', () => {
  test('a step is reported by name; `waiting` carries what the install got; a failure carries its reason cut to the route\'s longest', () => {
    expect(progressBody('update', null)).toEqual({ step: 'update' })
    expect(progressBody('waiting', null, { platform_mcp: '0.1.648', plugin: '0.18.3' })).toEqual({ step: 'waiting', installed: { platform_mcp: '0.1.648', plugin: '0.18.3' } })
    expect(progressBody('waiting', null, null)).toEqual({ step: 'waiting' })
    expect(progressBody('server', 'x'.repeat(PROGRESS_FAILED_MAX + 50))?.failed).toHaveLength(PROGRESS_FAILED_MAX)
    expect(progressBody('server', 'no start')).toEqual({ step: 'server', failed: 'no start' })
  })

  test('a 409 naming the very step sent as the last is taken as already reported; any other refusal is told', () => {
    expect(progressOutcomeOf('waiting', null, true, 200, {}).kind).toBe('recorded')
    expect(progressOutcomeOf('waiting', null, false, 409, { error: 'restart_out_of_order', message_values: { last: 'waiting' } }).kind).toBe('already')
    expect(progressOutcomeOf('waiting', 'why', false, 409, { error: 'restart_out_of_order', message_values: { last: 'waiting' } }).kind).toBe('refused')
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
    expect(scriptOutcomeOf('the check', 1, '{"ok":false,"reason":"nope"}')).toEqual({ ok: false, reason: 'nope' })
    expect(scriptOutcomeOf('the check', 1, '{"ok":false,"pending":true,"reason":"later"}')).toEqual({ ok: false, reason: 'later', pending: true })
    expect(scriptOutcomeOf('the check', 0, 'no json')).toMatchObject({ ok: false, reason: expect.stringContaining('printed no outcome line') })
    expect(scriptOutcomeOf('the check', 3, '{"ok":true}')).toMatchObject({ ok: false, reason: expect.stringContaining('exited 3') })
  })

  test('the install\'s outcome carries what was installed, each version or null', () => {
    const line = JSON.stringify({ step: 'update', ok: true, detail: 'installed', installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })
    expect(installOutcomeOf(0, line)).toEqual({ ok: true, installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })
    expect(installOutcomeOf(1, JSON.stringify({ ok: false, detail: 'npm failed' }))).toEqual({ ok: false, reason: 'npm failed' })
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
