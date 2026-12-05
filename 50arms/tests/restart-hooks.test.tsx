import "./run-tests-with-npm-test.generated"
// CP-226 (PLAN-169): a desktop session's restart onto a new version, as the engine runs the hooks. A dashboard answer refusing the session's platform MCP as
// below the floor (426 `mcp_outdated`) starts it once per release, on a desktop session in auto or bypass permissions mode only: the update step runs, the
// model is asked once to wrap up, and at the quiet point (a turn ended since the ask, no sub-agent, no background command) the plugin writes the succession
// grant and starts the fork itself (EV-699). The fork's report (written by the fork's own plugin after its connect) is judged: a match detaches the fork and
// archives this session; anything else archives the fork instead and never this session. The session's own row read (GET /api/plan-sessions/me) saying the
// Upgrade required toast lists it starts it too. Each step is reported to the dashboard's restart progress route: this session reports update through
// handover, and the fork reports detach, archive and done as it sees them.
import { describe, expect } from 'claude-code/testing'

import { FORK_FOLLOW_MS, QUIET_CHECK_MS, REPORT_DEADLINE_MS, REPORT_POLL_MS, RESTART_PROGRESS_PATH, forkReportPath, restartAskText, restartRecordPath } from '../hooks/restart/handshake'
import { HOME_DIR, dashboard, startSession, test } from './plan-kit'

const API = 'mcp__plugin_50arms_platform__50arms_api'
const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const OUTDATED = (need = '0.1.648') => JSON.stringify({ ok: false, status: 426, body: { error: 'mcp_outdated', endpoint: 'GET /api/plans/:id', behind: 'mcp', mcp: { have: '0.1.646', need }, plugin: null, message: 'update' } })
const OK = JSON.stringify({ ok: true, status: 200, body: {} })
const UPDATED = { exitCode: 0, stdout: `${JSON.stringify({ step: 'update', ok: true, detail: 'platform MCP 0.1.648 installed and recorded', installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })}\n` }
const GRANT_ANSWER = { status: 201, body: { grant: { id: 'grant-1', expires_at: '2026-10-03T08:10:00.000Z', role_id: 3, agent: { id: 7, name: 'Wren' }, target: { plan_id: 23 }, succeeds_session_id: 's' }, next_step: 'Next: ...' } }
const RECORD = restartRecordPath(HOME_DIR, 'local_test') as string
const REPORT = forkReportPath(HOME_DIR, 'local_test') as string
// the session's row behind the toast's platform MCP floor, as GET /api/plan-sessions/me answers it
const BEHIND_ROW = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
// every progress report the session made, in order
const progress = (d: any) => d.api.filter((a: any) => a.method === 'POST' && a.path === RESTART_PROGRESS_PATH).map((a: any) => a.body)
const forkReport = (over: Record<string, unknown> = {}) => JSON.stringify({ v: 1, fork_session_id: 'local_fork-1', agent_id: 7, plan_id: 23, card_id: null, mcp_version: '0.1.648', plugin_version: '0.17.204', at: 1, ...over })

describe('the restart onto a new version', () => {
  async function started($: any, on: any, apiText = OUTDATED(), surface = 'desktop', before: (d: any) => void = () => {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.SessionStart', () => ({}) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SubagentStop', () => ({}) as any)
    on('tool.call', { tool: API }, () => ({ result: {}, text: apiText, isError: false }) as any)
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: surface === 'desktop' ? 'claude-desktop' : 'cli' } as any)
    d.world.processes.node = UPDATED
    d.world.routeAnswers['POST /api/session-launch-grants'] = GRANT_ANSWER
    before(d)
    await startSession($, d, surface)
    return d
  }
  // the model's own dashboard call, answered by the refusal
  const callDashboard = async ($: any, d: any) => {
    await $.tool.call({ tool: API, method: 'GET', path: '/api/plans/23' } as any)
    await d.clock.settle()
  }
  const endTurn = async ($: any, d: any) => {
    await $.turn.complete(TURN)
    await d.clock.settle()
  }
  const updateRuns = (d: any) => d.runCalls.filter((argv: string[]) => argv[0] === 'node' && String(argv[1]).endsWith('/scripts/update-for-restart.mjs'))
  const asks = (d: any) => d.relay.submitted.filter((t: string) => t === restartAskText())

  // the refusal, the update, the ask, the ask's turn ending at a quiet point: the fork has started and its report is awaited
  async function forked($: any, on: any) {
    const d = await started($, on)
    await callDashboard($, d)
    await endTurn($, d)
    return d
  }

  test('a refusal below the floor runs the update and asks the model once to wrap up; the same release again starts nothing', async ($, on) => {
    const d = await started($, on)
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(1)
    expect(asks(d)).toHaveLength(1)
    expect(d.world.appStart.calls).toHaveLength(0)
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(1)
    expect(asks(d)).toHaveLength(1)
  })

  test("the session's own row read saying the toast lists it starts the restart, with no refusal at all", async ($, on) => {
    const d = await started($, on, OK, 'desktop', d => void (d.world.clientVersions = BEHIND_ROW))
    expect(updateRuns(d)).toHaveLength(1)
    expect(asks(d)).toHaveLength(1)
  })

  test('a row read the toast does not list starts nothing', async ($, on) => {
    const d = await started($, on, OK, 'desktop', d => void (d.world.clientVersions = { ...BEHIND_ROW, outdated: false }))
    await endTurn($, d)
    expect(updateRuns(d)).toHaveLength(0)
    expect(asks(d)).toHaveLength(0)
  })

  test('a terminal session never restarts (only the desktop app hosts sessions a plugin can fork)', async ($, on) => {
    const d = await started($, on, OUTDATED(), 'terminal')
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(0)
    expect(asks(d)).toHaveLength(0)
  })

  test('a session in a mode that would ask a person to approve the archive keeps the manual restart: no update, no ask, no fork', async ($, on) => {
    const d = await started($, on)
    d.world.appRecord.permissionMode = 'default'
    await callDashboard($, d)
    await endTurn($, d)
    expect(updateRuns(d)).toHaveLength(0)
    expect(asks(d)).toHaveLength(0)
    expect(d.world.appStart.calls).toHaveLength(0)
  })

  test('a failed update forks nothing and says why', async ($, on) => {
    const d = await started($, on)
    d.world.processes.node = { exitCode: 1, stdout: `${JSON.stringify({ step: 'update', ok: false, detail: 'installing the newest platform MCP failed: ETARGET', installed: {} })}\n` }
    await callDashboard($, d)
    await endTurn($, d)
    expect(asks(d)).toHaveLength(0)
    expect(d.world.appStart.calls).toHaveLength(0)
    expect(d.toasts.some((t: string) => t.includes('"update"') && t.includes('ETARGET'))).toBe(true)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'update', failed: 'installing the newest platform MCP failed: ETARGET' }])
  })

  test('each step this session takes is reported as it is taken, update through handover; the fork reports the rest', async ($, on) => {
    const d = await started($, on)
    await callDashboard($, d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    await endTurn($, d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }, { step: 'stop' }, { step: 'fork' }, { step: 'handover' }])
    d.world.files[REPORT] = forkReport()
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'archive_session self'])
    expect(progress(d)).toHaveLength(5)
  })

  test('a report the dashboard refuses is told, and the restart carries on', async ($, on) => {
    const d = await started($, on)
    d.world.routeAnswers[`POST ${RESTART_PROGRESS_PATH}`] = { status: 409, body: { error: 'restart_out_of_order', message: 'out of order' } }
    await callDashboard($, d)
    await endTurn($, d)
    expect(d.toasts.some((t: string) => t.includes('could not report the restart step "update"'))).toBe(true)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('nothing forks while a sub-agent still runs; the fork starts once it has stopped', async ($, on) => {
    const d = await started($, on)
    await callDashboard($, d)
    await $.classic.SubagentStart({ agent_id: 'a1b2c3', agent_type: '50arms:worker-sonnet-high' } as any)
    await endTurn($, d)
    await d.clock.advance(QUIET_CHECK_MS * 2)
    expect(d.world.appStart.calls).toHaveLength(0)
    await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('at the quiet point: the succession grant, the record, then the fork, started by the plugin with the grant in its prompt', async ($, on) => {
    const d = await forked($, on)
    const grantCalls = d.api.filter((a: any) => a.method === 'POST' && a.path === '/api/session-launch-grants')
    expect(grantCalls).toHaveLength(1)
    expect(d.world.appStart.calls).toHaveLength(1)
    expect(d.world.appStart.calls[0]).toMatchObject({ initiation: 'user_asked', context: 'fork' })
    expect(d.world.appStart.calls[0].prompt).toContain('"PLAN-23"')
    expect(JSON.parse(d.world.files[RECORD])).toMatchObject({ predecessor: 'local_test', grant_id: 'grant-1', fork_session_id: 'local_fork-1' })
    expect(d.world.appRecord.moves).toEqual([])
  })

  test("the fork's matching report detaches the fork, then archives this session", async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport()
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'archive_session self'])
  })

  test('a fork that reports an old version is archived and this session is not; the failure is told', async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport({ mcp_version: '0.1.646' })
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['archive_session local_fork-1'])
    expect(d.toasts.some((t: string) => t.includes('below the floor 0.1.648'))).toBe(true)
  })

  test('a fork that reports nothing in time is archived and this session is not', async ($, on) => {
    const d = await forked($, on)
    await d.clock.advance(REPORT_DEADLINE_MS + REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['archive_session local_fork-1'])
    expect(d.toasts.some((t: string) => t.includes('reported nothing'))).toBe(true)
    expect(progress(d).at(-1)).toEqual({ step: 'handover', failed: `the fork reported nothing within ${REPORT_DEADLINE_MS / 1000} s` })
  })

  test('a report left by an earlier fork is no report', async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport({ fork_session_id: 'local_old-fork' })
    await d.clock.advance(REPORT_POLL_MS * 3)
    expect(d.world.appRecord.moves).toEqual([])
  })

  test('the app refusing to start the fork ends the restart with its words, and archives nothing', async ($, on) => {
    const d = await started($, on)
    d.world.appStart.answer = { text: 'this session cannot start sessions that way', isError: true }
    await callDashboard($, d)
    await endTurn($, d)
    expect(d.world.appRecord.moves).toEqual([])
    expect(d.toasts.some((t: string) => t.includes('cannot start sessions that way'))).toBe(true)
  })
})

describe("the fork's report", () => {
  // a fork whose parent wrote the restart record naming it, connected: it has written its report and follows the hand-off
  async function connectedFork($: any, on: any) {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    d.world.appRecord.sessionId = 'local_fork-1'
    d.world.appRecord.parentSessionId = 'local_test'
    d.world.appRecord.detached = false
    d.world.appRecord.others.local_test = { isArchived: false }
    d.world.files[RECORD] = JSON.stringify({ v: 1, predecessor: 'local_test', grant_id: 'grant-1', fork_session_id: 'local_fork-1', written_at: 1 })
    d.world.files['/plugin-data/dashboard-mcp/current'] = '0.1.648\n'
    await startSession($, d, 'desktop')
    await $.tool.call({ tool: CONNECT, target: 'PLAN-23' } as any)
    await d.clock.settle()
    return d
  }

  test('the fork reports detach once its predecessor detached it, then archive and done once the predecessor is archived', async ($, on) => {
    const d = await connectedFork($, on)
    expect(REPORT in d.world.files).toBe(true)
    expect(progress(d)).toEqual([])
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'detach' }])
    d.world.appRecord.others.local_test = { isArchived: true }
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'detach' }, { step: 'archive' }, { step: 'done' }])
  })

  test('a predecessor that never detaches the fork is reported as the detach failing, after the watch runs out', async ($, on) => {
    const d = await connectedFork($, on)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'detach', failed: `the previous session did not detach this fork within ${FORK_FOLLOW_MS / 1000} s` }])
  })

  test("a session whose parent wrote a restart record naming it reports, after its own connect, the agent, the plan and the versions it runs", async ($, on) => {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    d.world.appRecord.sessionId = 'local_fork-1'
    d.world.appRecord.parentSessionId = 'local_test'
    d.world.files[RECORD] = JSON.stringify({ v: 1, predecessor: 'local_test', grant_id: 'grant-1', fork_session_id: 'local_fork-1', written_at: 1 })
    d.world.files['/plugin-data/dashboard-mcp/current'] = '0.1.648\n'
    await startSession($, d, 'desktop')
    await $.tool.call({ tool: CONNECT, target: 'PLAN-23' } as any)
    await d.clock.settle()
    expect(JSON.parse(d.world.files[REPORT])).toMatchObject({ v: 1, fork_session_id: 'local_fork-1', agent_id: 7, plan_id: 23, card_id: null, mcp_version: '0.1.648' })
  })

  test('a session that is no restart fork writes nothing', async ($, on) => {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.appRecord.parentSessionId = 'local_test'
    await startSession($, d, 'desktop')
    await $.tool.call({ tool: CONNECT, target: 'PLAN-23' } as any)
    await d.clock.settle()
    expect(REPORT in d.world.files).toBe(false)
  })
})
