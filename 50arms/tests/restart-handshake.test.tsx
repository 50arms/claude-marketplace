import "./run-tests-with-npm-test.generated"
// CP-226 (PLAN-169): the rules of a desktop session's restart onto a new version, as pure decisions (hooks/restart/handshake.ts): which refusal starts it, once
// per release and only on a desktop session in auto or bypass permissions mode; the quiet-point gate; the step order; and the judgement of the fork's report,
// whose every difference archives nothing (EV-699: a hook starts the fork itself, so the plugin runs every step); the second trigger, the session's own row
// read saying the Upgrade required toast lists it; and the progress reports, the predecessor's and the fork's.
import { describe, expect, test } from 'claude-code/testing'

import {
  FORK_FOLLOW_MS,
  PROGRESS_FAILED_MAX,
  RESTART_STEPS,
  advance,
  compareVersions,
  failRun,
  failedStepToReport,
  firstConnectOf,
  forkReportPath,
  forkStall,
  forkStepsToReport,
  isRestartAppTool,
  judgeReport,
  newRun,
  notAutomatic,
  outdatedReleaseOf,
  parseRecord,
  parseReport,
  permitsRestart,
  progressBody,
  quietStep,
  recordText,
  recordedMcpVersionOf,
  releaseOfAnswer,
  releaseOfClientVersions,
  reportText,
  restartRecordPath,
  startedSessionIdOf,
  startsRestart,
  successionGrantOf,
  updateOutcomeOf,
} from '../hooks/restart/handshake'
import type { ForkReport, OutdatedRelease, RestartRun } from '../hooks/restart/handshake'
import { isOwnServerCall } from '../hooks/relay/refusal'

const MCP_BEHIND = { error: 'mcp_outdated', endpoint: 'GET /api/plans/:id', behind: 'mcp', mcp: { have: '0.1.646', need: '0.1.648' }, plugin: null, message: 'update' }
const RELEASE = outdatedReleaseOf(426, MCP_BEHIND) as OutdatedRelease
const GRANT = { id: 'grant-1', agentId: 7, agentName: 'Wren', target: { plan_id: 169 } as const }
const FORK = 'local_fork-1'

// a run that reached the hand-off: the grant written and the fork started
const handingOver = (over: Partial<RestartRun> = {}): RestartRun => ({ ...newRun(RELEASE, 1_000), step: 'handover', appSessionId: 'local_old-1', grant: GRANT, fork: { sessionId: FORK, deadline: 200_000 }, ...over })
const report = (over: Partial<ForkReport> = {}): ForkReport => ({ v: 1, fork_session_id: FORK, agent_id: 7, plan_id: 169, card_id: null, mcp_version: '0.1.648', plugin_version: '0.17.204', at: 5_000, ...over })

describe('which refusal starts a restart', () => {
  test('a 426 mcp_outdated names its release by the floors it must reach', () => {
    expect(RELEASE).toEqual({ key: 'mcp@0.1.648', mcp: { have: '0.1.646', need: '0.1.648' }, plugin: null })
    expect(outdatedReleaseOf(426, { ...MCP_BEHIND, behind: 'both', plugin: { have: null, need: '0.17.204' } })?.key).toBe('mcp@0.1.648 plugin@0.17.204')
  })

  test('any other answer, or a refusal whose floors cannot be read, names no release', () => {
    expect(outdatedReleaseOf(200, MCP_BEHIND)).toBeNull()
    expect(outdatedReleaseOf(426, { error: 'other' })).toBeNull()
    expect(outdatedReleaseOf(426, { ...MCP_BEHIND, mcp: { have: '0.1.646', need: 'latest' } })).toBeNull()
    expect(outdatedReleaseOf(426, { ...MCP_BEHIND, mcp: null, plugin: null })).toBeNull()
  })

  test("the session's own row read names the release the toast lists it by, with the same key as a refusal naming the same floors", () => {
    const row = (clientVersions: unknown) => ({ session: null, clientVersions })
    const behind = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
    expect(releaseOfClientVersions(row(behind))).toEqual(RELEASE)
    expect(releaseOfClientVersions(row({ ...behind, mcp: { version: null, required: '0.1.648' } }))).toEqual({ key: 'mcp@0.1.648', mcp: { have: null, need: '0.1.648' }, plugin: null })
    expect(releaseOfClientVersions(row({ ...behind, plugin: { version: '0.17.200', required: '0.17.204' } }))?.key).toBe('mcp@0.1.648 plugin@0.17.204')
    // the same release a refusal named starts no second run
    expect(startsRestart({ ...newRun(RELEASE, 1), outcome: 'failed' }, releaseOfClientVersions(row(behind)) as OutdatedRelease, true)).toBe(false)
  })

  test('a row that is not outdated, or whose clientVersions is missing or unreadable, names no release', () => {
    const behind = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: null, required: null } }
    expect(releaseOfClientVersions({ clientVersions: { ...behind, outdated: false } })).toBeNull()
    expect(releaseOfClientVersions({ session: null })).toBeNull()
    expect(releaseOfClientVersions({ clientVersions: { ...behind, mcp: { version: '0.1.646', required: 'latest' } } })).toBeNull()
    expect(releaseOfClientVersions({ clientVersions: { ...behind, mcp: { version: '0.1.648', required: '0.1.648' } } })).toBeNull()
  })

  test('every answer is checked: a refusal on any route, the row read only on GET /api/plan-sessions/me answered ok', () => {
    const body = { clientVersions: { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: null, required: null } } }
    expect(releaseOfAnswer('POST', '/api/issues', 426, MCP_BEHIND)).toEqual(RELEASE)
    expect(releaseOfAnswer('GET', '/api/plan-sessions/me', 200, body)).toEqual(RELEASE)
    expect(releaseOfAnswer('get', '/api/plan-sessions/me', 200, body)).toEqual(RELEASE)
    expect(releaseOfAnswer('GET', '/api/plans/23', 200, body)).toBeNull()
    expect(releaseOfAnswer('GET', '/api/plan-sessions/me', 500, body)).toBeNull()
  })

  test('only a desktop session starts one, once per release, and never beside a run still going', () => {
    expect(startsRestart(null, RELEASE, false)).toBe(false)
    expect(startsRestart(null, RELEASE, true)).toBe(true)
    const done = { ...newRun(RELEASE, 1), outcome: 'failed' as const }
    expect(startsRestart(done, RELEASE, true)).toBe(false)
    const next = outdatedReleaseOf(426, { ...MCP_BEHIND, mcp: { have: '0.1.646', need: '0.1.650' } }) as OutdatedRelease
    expect(startsRestart(done, next, true)).toBe(true)
    expect(startsRestart(newRun(RELEASE, 1), next, true)).toBe(false)
  })

  test('only auto and bypass permissions modes restart by themselves; any other mode keeps the manual restart', () => {
    expect(permitsRestart('auto')).toBe(true)
    expect(permitsRestart('bypassPermissions')).toBe(true)
    for (const mode of ['default', 'acceptEdits', 'plan', undefined]) expect(permitsRestart(mode)).toBe(false)
    expect(notAutomatic(newRun(RELEASE, 1), 'default')).toMatchObject({ outcome: 'not_automatic', step: null })
  })
})

describe('the quiet point', () => {
  const idle = { askEnded: true, turnRunning: false, subAgents: 0, shells: 0 }
  test('nothing forks before a turn has ended since the ask, or while a turn runs', () => {
    expect(quietStep({ ...idle, askEnded: false })).toBe('waiting')
    expect(quietStep({ ...idle, turnRunning: true })).toBe('waiting')
  })
  test('a sub-agent or a background command still running is the stopping step', () => {
    expect(quietStep({ ...idle, subAgents: 1 })).toBe('stopping')
    expect(quietStep({ ...idle, shells: 2 })).toBe('stopping')
  })
  test('nothing running after the ask is the quiet point', () => {
    expect(quietStep(idle)).toBe('ready')
  })
})

describe('the step order', () => {
  test('the steps are the progress route\'s, in its order', () => {
    expect(RESTART_STEPS).toEqual(['update', 'quiet', 'stop', 'fork', 'handover', 'detach', 'archive', 'done'])
  })
  test('a run takes each step once, forward only, and ends at done', () => {
    let run: RestartRun | null = newRun(RELEASE, 1)
    for (const step of RESTART_STEPS) {
      run = advance(run, step)
      expect(run?.step).toBe(step)
      expect(advance(run, step)).toBeNull()
    }
    expect(run?.outcome).toBe('done')
  })
  test('a step behind the one reached, a step past the next one, or any step of a run that ended, is not taken', () => {
    const updating = advance(newRun(RELEASE, 1), 'update')
    expect(advance(updating, 'stop')).toBeNull()
    expect(advance(newRun(RELEASE, 1), 'quiet')).toBeNull()
    const forking = advance(advance(advance(updating, 'quiet'), 'stop'), 'fork')
    expect(advance(forking, 'stop')).toBeNull()
    expect(advance(failRun(forking as RestartRun, 'boom'), 'handover')).toBeNull()
    expect(failRun(failRun(forking as RestartRun, 'first'), 'second').reason).toBe('first')
  })
})

describe('the progress reports', () => {
  test('a report names its step, and a failure its reason, cut to what the route takes', () => {
    expect(progressBody('quiet', null)).toEqual({ step: 'quiet' })
    expect(progressBody('fork', 'the grant was refused')).toEqual({ step: 'fork', failed: 'the grant was refused' })
    expect(progressBody('update', 'x'.repeat(400)).failed).toHaveLength(PROGRESS_FAILED_MAX)
  })

  test('the predecessor reports a failure up to handover (update before its first step); from detach on the fork does', () => {
    expect(failedStepToReport(null)).toBe('update')
    for (const step of ['update', 'quiet', 'stop', 'fork', 'handover'] as const) expect(failedStepToReport(step)).toBe(step)
    for (const step of ['detach', 'archive', 'done'] as const) expect(failedStepToReport(step)).toBeNull()
  })

  test('the fork reports detach once it was detached, then archive and done once its predecessor is archived', () => {
    expect(forkStepsToReport('handover', { detached: false, parentArchived: false })).toEqual([])
    expect(forkStepsToReport('handover', { detached: true, parentArchived: false })).toEqual(['detach'])
    expect(forkStepsToReport('handover', { detached: true, parentArchived: true })).toEqual(['detach', 'archive', 'done'])
    expect(forkStepsToReport('detach', { detached: true, parentArchived: true })).toEqual(['archive', 'done'])
    // never an archive before the detach
    expect(forkStepsToReport('handover', { detached: false, parentArchived: true })).toEqual([])
    expect(forkStepsToReport('done', { detached: true, parentArchived: true })).toEqual([])
  })

  test('a predecessor that did not finish in time is the next step failing, with why', () => {
    expect(forkStall('handover')).toEqual({ step: 'detach', failed: `the previous session did not detach this fork within ${FORK_FOLLOW_MS / 1000} s` })
    expect(forkStall('detach')).toEqual({ step: 'archive', failed: `the previous session was not archived within ${FORK_FOLLOW_MS / 1000} s` })
    expect(forkStall('done')).toBeNull()
  })
})

describe("the fork's report", () => {
  test('a report from this run\'s fork, as the grant\'s agent on its plan, at the new versions, passes', () => {
    expect(judgeReport(handingOver(), report())).toEqual({ ok: true })
  })

  test('every difference archives nothing: another session, another agent, another hold, an old or missing version', () => {
    const cases: [Partial<ForkReport>, string][] = [
      [{ fork_session_id: 'local_other' }, 'not the fork'],
      [{ agent_id: 12 }, 'not Wren (7)'],
      [{ agent_id: null }, 'agent none'],
      [{ plan_id: 170 }, 'PLAN-170'],
      [{ plan_id: null, card_id: 'DX-1' }, 'DX-1'],
      [{ mcp_version: '0.1.646' }, 'below the floor 0.1.648'],
      [{ mcp_version: null }, 'no platform MCP version'],
      [{ plugin_version: null }, 'no plugin version'],
    ]
    for (const [over, says] of cases) {
      const verdict = judgeReport(handingOver(), report(over))
      expect(verdict.ok).toBe(false)
      expect((verdict as { reason: string }).reason).toContain(says)
    }
  })

  test('a plugin floor holds the fork\'s plugin to it; a card or ready hand-off is judged by its own target', () => {
    const pluginRun = handingOver({ plugin: { have: '0.17.200', need: '0.17.204' } })
    expect(judgeReport(pluginRun, report({ plugin_version: '0.17.203' })).ok).toBe(false)
    const card = handingOver({ grant: { ...GRANT, target: { card_id: 'CP-9' } } })
    expect(judgeReport(card, report({ plan_id: null, card_id: 'CP-9' })).ok).toBe(true)
    const ready = handingOver({ grant: { ...GRANT, target: { ready: true } } })
    expect(judgeReport(ready, report({ plan_id: null })).ok).toBe(true)
    expect(judgeReport(ready, report()).ok).toBe(false)
  })

  test('the report round-trips, and a text that is no report names its fault', () => {
    const { v: _v, ...fields } = report()
    expect(parseReport(reportText(fields))).toEqual(report())
    expect(parseReport('{"v":1')).toBe('the fork report is not JSON')
    expect(typeof parseReport(JSON.stringify({ v: 1, fork_session_id: FORK, at: 1, agent_id: 'Wren' }))).toBe('string')
  })

  test('the record names its fork once the start answered; a text that is no record is none', () => {
    const fields = { predecessor: 'local_old-1', grant_id: 'grant-1', fork_session_id: null, written_at: 3 }
    expect(parseRecord(recordText(fields))).toEqual({ v: 1, ...fields })
    expect(parseRecord(recordText({ ...fields, fork_session_id: FORK }))?.fork_session_id).toBe(FORK)
    expect(parseRecord('half a reco')).toBeNull()
    expect(parseRecord(null)).toBeNull()
  })

  test('both files sit beside each other, named by the predecessor\'s plain desktop session id', () => {
    expect(restartRecordPath('/home/u', 'local_old-1')).toBe('/home/u/.config/danxbot/restart/local_old-1.json')
    expect(forkReportPath('/home/u', 'local_old-1')).toBe('/home/u/.config/danxbot/restart/local_old-1.report.json')
    expect(restartRecordPath('/home/u', '../x')).toBeNull()
  })
})

describe('the answers the steps read', () => {
  test("the update step's outcome line: installed, or why not", () => {
    const line = (ok: boolean) => `npm notice\n${JSON.stringify({ step: 'update', ok, detail: ok ? 'platform MCP 0.1.648 installed' : 'npm failed', installed: {} })}\n`
    expect(updateOutcomeOf(0, line(true))).toEqual({ ok: true, detail: 'platform MCP 0.1.648 installed' })
    expect(updateOutcomeOf(1, line(false))).toEqual({ ok: false, reason: 'npm failed' })
    expect(updateOutcomeOf(1, 'Error: boom')).toMatchObject({ ok: false })
  })

  test('the succession grant answer, or what it lacks', () => {
    expect(successionGrantOf({ grant: { id: 'grant-1', agent: { id: 7, name: 'Wren' }, target: { plan_id: 169 }, succeeds_session_id: 's' } })).toEqual(GRANT)
    expect(successionGrantOf({ grant: { id: 'g', agent: { id: 7, name: 'Wren' }, target: {} } })).toContain('no target')
    expect(successionGrantOf({})).toContain('no grant id')
  })

  test('the session id the start tool answers', () => {
    expect(startedSessionIdOf('Started session "T" (session_id: local_aa650234-5b8d, name: cp226-probe-fork). It runs on its own.')).toBe('local_aa650234-5b8d')
    expect(startedSessionIdOf('Refused: this session cannot start sessions that way')).toBeNull()
  })

  test("the fork's first call follows the grant's target", () => {
    expect(firstConnectOf(GRANT)).toContain('"PLAN-169"')
    expect(firstConnectOf({ ...GRANT, target: { card_id: 'CP-9' } })).toContain('"CP-9"')
    expect(firstConnectOf({ ...GRANT, target: { ready: true } })).toContain('`launch_grant` "grant-1"')
  })

  test('versions compare as numbers; the recorded version is one strict line', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBe(1)
    expect(compareVersions('0.1.9', '0.1.9')).toBe(0)
    expect(() => compareVersions('latest', '0.1.9')).toThrow()
    expect(recordedMcpVersionOf('0.1.648\n')).toBe('0.1.648')
    expect(recordedMcpVersionOf('garbage')).toBeNull()
  })
})

describe("the plugin's own calls to the desktop app's session tools", () => {
  const plugin = { plugin: '50arms' }
  test('the restart tools the plugin raises pass its permission check; the model\'s own and other tools do not', () => {
    for (const tool of ['mcp__ccd_session__start_session', 'mcp__ccd_session_mgmt__detach_session', 'mcp__ccd_session_mgmt__archive_session']) {
      expect(isRestartAppTool(tool)).toBe(true)
      expect(isOwnServerCall(plugin, tool)).toBe(true)
      expect(isOwnServerCall({ plugin: 'engine' }, tool)).toBe(false)
    }
    expect(isOwnServerCall(plugin, 'mcp__ccd_session_mgmt__delete_session')).toBe(false)
  })
})
