import "./run-tests-with-npm-test.generated"
// CP-226 (PLAN-169): a desktop session's restart onto a new version, as the engine runs the hooks. A dashboard answer refusing the session's platform MCP as
// below the floor (426 `mcp_outdated`) starts it once per release, on a desktop session in auto or bypass permissions mode only: the update step runs, the
// model is asked once to wrap up, and at the quiet point (a turn ended since the ask, no sub-agent, no background command) the plugin writes the succession
// grant and starts the fork itself (EV-699). The fork's report (written by the fork's own plugin after its connect) is judged: a match detaches the fork and
// archives this session; anything else archives the fork instead and never this session.
import { describe, expect } from 'claude-code/testing'

import { QUIET_CHECK_MS, REPORT_DEADLINE_MS, REPORT_POLL_MS, forkReportPath, restartAskText, restartRecordPath } from '../hooks/restart/handshake'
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
const forkReport = (over: Record<string, unknown> = {}) => JSON.stringify({ v: 1, fork_session_id: 'local_fork-1', agent_id: 7, plan_id: 23, card_id: null, mcp_version: '0.1.648', plugin_version: '0.17.204', at: 1, ...over })

describe('the restart onto a new version', () => {
  async function started($: any, on: any, apiText = OUTDATED(), surface = 'desktop') {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.SessionStart', () => ({}) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SubagentStop', () => ({}) as any)
    on('tool.call', { tool: API }, () => ({ result: {}, text: apiText, isError: false }) as any)
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: surface === 'desktop' ? 'claude-desktop' : 'cli' } as any)
    d.world.processes.node = UPDATED
    d.world.routeAnswers['POST /api/session-launch-grants'] = GRANT_ANSWER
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
