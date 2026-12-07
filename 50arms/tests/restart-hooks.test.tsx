import "./run-tests-with-npm-test.generated"
// CP-226 (PLAN-169): a desktop session's restart onto a new version, as the engine runs the hooks. The session's own row read (GET /api/plan-sessions/me)
// saying the Upgrade required toast lists it starts it once per release (a 426 refusal asks for that read), on a desktop session in auto or bypass
// permissions mode only: the update step runs, the model is asked to finish its work and to say when it is ready (a call of the tool the plugin lists for it),
// and at the quiet point (it said so, no turn, no sub-agent, no background command of the session runs; however long that takes) the plugin writes the succession
// grant and starts the fork itself (EV-699). A report from the fork
// showing the grant's agent and target is the take-over: this session detaches the fork and archives itself at once. Any other report, or none by the
// deadline, is decided by this session's own row read before anything is archived (DEC-5066): its key ended (each platform MCP version's own halt text) is
// the take-over and the fork is kept; a read that answers means none, so the fork is archived and this session keeps running; a read that proves nothing
// (the MCP's 503 dashboard_unreachable, a thrown call) is read again for a bounded wait, then neither is archived and the person is told which to close.
// Each step is reported to the restart progress route: this session reports update through fork, the fork reports handover (judged from its own row, read
// again while it does not answer), detach, archive and done.
import { describe, expect } from 'claude-code/testing'

import { ASK_ENTRY_IDLE_MS, ASK_HELD_RETRY_MS, REMIND_IDLE_MS, RESTART_CALL_MS, SLOW_WATCH_MS, FORK_FOLLOW_MS, FORK_JUDGE_WAIT_MS, FORK_READ_WAIT_MS, QUIET_CHECK_MS, REPORT_DEADLINE_MS, REPORT_POLL_MS, RESTART_PROGRESS_PATH, RESTART_READY_NAME, RESTART_READY_TOOL, MAX_RESTART_ASKS, UNDECIDED_WAIT_MS, archiveRefusedPath, forkReportPath, releaseOfClientVersions, restartAskText, restartRecordPath, waitingPath } from '../hooks/restart/handshake'
import { BACKOFF_MS } from '../hooks/relay/config'
import { HOME_DIR, dashboard, startSession, test } from './plan-kit'

const API = 'mcp__plugin_50arms_platform__50arms_api'
const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const OUTDATED = JSON.stringify({ ok: false, status: 426, body: { error: 'mcp_outdated', endpoint: 'GET /api/plans/:id', behind: 'mcp', mcp: { have: '0.1.646', need: '0.1.577' }, plugin: null, message: 'update' } })
const OK = JSON.stringify({ ok: true, status: 200, body: {} })
const UPDATED = { exitCode: 0, stdout: `${JSON.stringify({ step: 'update', ok: true, detail: 'platform MCP 0.1.648 installed and recorded', installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })}\n` }
const GRANT_ANSWER = { status: 201, body: { grant: { id: 'grant-1', expires_at: '2026-10-03T08:10:00.000Z', role_id: 3, agent: { id: 7, name: 'Wren' }, target: { plan_id: 23 }, succeeds_session_id: 's' }, next_step: 'Next: ...' } }
const RECORD = restartRecordPath(HOME_DIR, 'local_test') as string
const REPORT = forkReportPath(HOME_DIR, 'local_test') as string
const ARCHIVE_REFUSED = archiveRefusedPath(HOME_DIR, 'local_test') as string
const WAITING = waitingPath(HOME_DIR, 'local_test') as string
// what the desktop app says when it keeps a pinned session for the person: seen live as an error (2026-12-07), with the session's id and title before the reason
const PINNED_REASON = 'the app is keeping it for the user (pinned or in use). Wait or ask the user; they can also archive it from the sidebar.'
const REAL_PINNED_REFUSAL = `Session local_c9bad9c5-edbf-4c8e-9f10-f6ba3d3c25e5 ("Wren: PLAN-169 Seamless session restart") was not archived: ${PINNED_REASON}`
const PINNED_ANSWER = `Session "Tendai: PLAN-23 Agent mode" was not archived: ${PINNED_REASON}`
const AGENT_HELD = JSON.stringify({ state: 'agent_held', instruction: 'You hold your team agent.' })
// the session's row behind the toast's platform MCP floor, and a current one, as GET /api/plan-sessions/me answers `clientVersions`
const BEHIND_ROW = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
// the release a restart for BEHIND_ROW runs under, as its record names it
const BEHIND_RELEASE = (releaseOfClientVersions({ session: null, clientVersions: BEHIND_ROW }) as { key: string }).key
const CURRENT_ROW = { outdated: false, mcp: { version: '0.1.648', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
// every progress report the session made, in order
const progress = (d: any) => d.api.filter((a: any) => a.method === 'POST' && a.path === RESTART_PROGRESS_PATH).map((a: any) => a.body)
const forkReport = (over: Record<string, unknown> = {}) => JSON.stringify({ v: 1, fork_session_id: 'local_fork-1', agent_id: 7, plan_id: 23, card_id: null, mcp_version: '0.1.648', failed: null, read_failed: null, at: 1, ...over })
// the session's own row read as the platform MCP answers it once its retries ran out (danxbot packages/danx-dashboard-mcp/src/dashboard-errors.ts failureAnswer)
const ROW = 'GET /api/plan-sessions/me'
const UNREACHABLE = { status: 503, body: { error: 'dashboard_unreachable', message: 'GET did not get an answer from 50 Arms after retrying for 30 s (HTTP 503). Never carry on as if this call had worked: stop the work that depends on it and tell the person. This session is told when 50 Arms answers again.', unreachable_since: '2026-10-03T08:04:00.000Z', detail: 'HTTP 503' } }
// a fork whose own row read failed: no agent, hold or version, and the failed read named
const UNREAD_REPORT = { agent_id: null, plan_id: null, mcp_version: null, read_failed: "reading this fork's own session row failed: 503 GET did not get an answer from 50 Arms" }

describe('the restart onto a new version', () => {
  async function started($: any, on: any, apiText = OUTDATED, surface = 'desktop', before: (d: any) => void = () => {}) {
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
  // the model's own dashboard call, answered by the refusal: it asks for the row read
  const callDashboard = async ($: any, d: any) => {
    await $.tool.call({ tool: API, method: 'GET', path: '/api/plans/23' } as any)
    await d.clock.settle()
  }
  // a main turn ends; the fork never starts at the turn end itself, only at the quiet timer's next look (the Stop snapshot listing what the turn left running may follow the turn end)
  const endTurn = async ($: any, d: any) => {
    await $.turn.complete(TURN)
    await d.clock.settle()
    await d.clock.advance(QUIET_CHECK_MS)
  }
  const updateRuns = (d: any) => d.runCalls.filter((argv: string[]) => argv[0] === 'node' && String(argv[1]).endsWith('/scripts/update-for-restart.mjs'))
  const asks = (d: any) => d.relay.submitted.filter((t: string) => t === restartAskText())
  // a session started on a current row, then listed behind the toast's floor: the next refusal's row read starts the restart
  const behindLater = async ($: any, on: any, surface = 'desktop') => {
    const d = await started($, on, OUTDATED, surface)
    d.world.clientVersions = BEHIND_ROW
    return d
  }

  // the agent says it is ready, by the tool the restart lists for it
  const sayReady = async ($: any, d: any, over: Record<string, unknown> = {}) => {
    const said = await $.tool.call({ tool: RESTART_READY_TOOL, ...over } as any)
    await d.clock.settle()
    return said
  }
  const running = (id: string, status = 'running') => ({ id, type: '50arms:worker-sonnet-high', description: 'a task', status })
  // the refusal, its row read, the update, the ask, the agent saying it is ready and its turn ending at a quiet point: the fork has started and the take-over is awaited
  async function forked($: any, on: any) {
    const d = await behindLater($, on)
    await callDashboard($, d)
    await sayReady($, d)
    await endTurn($, d)
    return d
  }

  test("a refusal asks for the session's row read, whose floors start the restart once: update, one ask; the same release again starts nothing", async ($, on) => {
    const d = await behindLater($, on)
    expect(updateRuns(d)).toHaveLength(0)
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(1)
    expect(asks(d)).toHaveLength(1)
    expect(d.world.appStart.calls).toHaveLength(0)
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(1)
    expect(asks(d)).toHaveLength(1)
  })

  test('a refusal whose row read the toast does not list starts nothing', async ($, on) => {
    const d = await started($, on)
    d.world.clientVersions = { ...BEHIND_ROW, outdated: false }
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(0)
  })

  test("the session's own row read at its start, listed behind, starts the restart with no refusal at all", async ($, on) => {
    const d = await started($, on, OK, 'desktop', d => void (d.world.clientVersions = BEHIND_ROW))
    expect(updateRuns(d)).toHaveLength(1)
    expect(asks(d)).toHaveLength(1)
  })

  test('a terminal session never restarts (only the desktop app hosts sessions a plugin can fork)', async ($, on) => {
    const d = await behindLater($, on, 'terminal')
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(0)
    expect(asks(d)).toHaveLength(0)
  })

  test('a session in a mode that would ask a person to approve the archive keeps the manual restart: no update, no ask, no fork', async ($, on) => {
    const d = await behindLater($, on)
    d.world.appRecord.permissionMode = 'default'
    await callDashboard($, d)
    await endTurn($, d)
    expect(updateRuns(d)).toHaveLength(0)
    expect(asks(d)).toHaveLength(0)
    expect(d.world.appStart.calls).toHaveLength(0)
  })

  test('a failed update forks nothing, says why and reports it', async ($, on) => {
    const d = await behindLater($, on)
    d.world.processes.node = { exitCode: 1, stdout: `${JSON.stringify({ step: 'update', ok: false, detail: 'installing the newest platform MCP failed: ETARGET', installed: {} })}\n` }
    await callDashboard($, d)
    await endTurn($, d)
    expect(asks(d)).toHaveLength(0)
    expect(d.world.appStart.calls).toHaveLength(0)
    expect(d.toasts.some((t: string) => t.includes('"update"') && t.includes('ETARGET'))).toBe(true)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'update', failed: 'installing the newest platform MCP failed: ETARGET' }])
  })

  test('the restart lists the ready tool for the model and names it in the ask; it orders nothing to be stopped', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    expect(d.listedTools).toEqual([RESTART_READY_NAME])
    expect(restartAskText()).toContain(RESTART_READY_TOOL)
    expect(restartAskText()).not.toContain('TaskStop')
  })

  test("nothing forks while a sub-agent the engine lists as running still works, even after the agent said it is ready and ended its turn; the fork starts once it has finished", async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    d.world.agents = [running('a1b2c3')]
    await sayReady($, d)
    await endTurn($, d)
    await d.clock.advance(QUIET_CHECK_MS * 2)
    expect(d.world.appStart.calls).toHaveLength(0)
    d.world.agents = [running('a1b2c3', 'completed')]
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test("a sub-agent waiting on a command of its own is not finished: it holds the fork until the engine lists it ended", async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    d.world.agents = [running('a1b2c3', 'waiting')]
    await sayReady($, d)
    await endTurn($, d)
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(d.world.appStart.calls).toHaveLength(0)
    d.world.agents = []
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test("a background command the engine's Stop snapshot lists as running holds the fork; one it lists as finished does not, so a finished command never holds it", async ($, on) => {
    on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' }, text: 'running' }) as any)
    on('classic.Stop', () => ({}) as any)
    const d = await behindLater($, on)
    await callDashboard($, d)
    await $.tool.call({ tool: 'Bash', command: 'make test', run_in_background: true } as any)
    await sayReady($, d)
    await endTurn($, d)
    const task = (status: string) => ({ id: 'bg1', type: 'shell', status, description: 'make test' })
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('running')] } as any)
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(d.world.appStart.calls).toHaveLength(0)
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [task('completed')] } as any)
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('a newer release arriving while the session finishes starts no second restart: the update step runs again at the quiet point and the one fork follows', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    d.world.agents = [running('a1b2c3')]
    await sayReady($, d)
    await endTurn($, d)
    expect(updateRuns(d)).toHaveLength(1)
    d.world.clientVersions = { ...BEHIND_ROW, mcp: { version: '0.1.646', required: '0.1.700' } }
    await callDashboard($, d)
    expect(updateRuns(d)).toHaveLength(1)
    expect(asks(d)).toHaveLength(1)
    d.world.agents = []
    await d.clock.advance(QUIET_CHECK_MS)
    expect(updateRuns(d)).toHaveLength(2)
    expect(asks(d)).toHaveLength(1)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('an update at the quiet point that fails forks nothing, says why and reports it at the step it is on', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    await sayReady($, d)
    d.world.processes.node = { exitCode: 1, stdout: `${JSON.stringify({ step: 'update', ok: false, detail: 'installing the newest plugin failed: offline', installed: {} })}
` }
    await endTurn($, d)
    expect(d.world.appStart.calls).toHaveLength(0)
    expect(progress(d).at(-1)).toEqual({ step: 'stop', failed: 'installing the newest plugin failed: offline' })
    expect(d.toasts.some((t: string) => t.includes('"stop"') && t.includes('offline'))).toBe(true)
  })

  test('work that runs for hours is waited for, never failed: the run stays at quiet and forks when it is done', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    d.world.agents = [running('a1b2c3')]
    await sayReady($, d)
    await endTurn($, d)
    await d.clock.advance(6 * 60 * 60 * 1000)
    expect(d.world.appStart.calls).toHaveLength(0)
    expect(d.toasts.some((t: string) => t.includes('restart onto the new version failed'))).toBe(false)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    d.world.agents = []
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('the ready tool answers with what still runs, a workflow the Stop snapshot lists holds the fork, and the run records what it waits on', async ($, on) => {
    on('classic.Stop', () => ({}) as any)
    const d = await behindLater($, on)
    await callDashboard($, d)
    d.world.agents = [running('a1b2c3')]
    const said = await sayReady($, d)
    expect(said.result).toContain('a task (a1b2c3)')
    d.world.agents = []
    // the turn ends and the Stop snapshot listing what it left running follows: the fork never starts between the two
    await $.turn.complete(TURN)
    await d.clock.settle()
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'wf1', type: 'workflow', status: 'running', description: 'review' }] } as any)
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(d.world.appStart.calls).toHaveLength(0)
    expect(JSON.parse(d.world.files[WAITING])).toMatchObject({ v: 1, ready: true, waitingOn: 'background work workflow review (wf1)' })
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('a turn that ended with a sub-agent still running does not answer the ask: nothing asks again when the sub-agent finishes, only a turn end that leaves the session idle does', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    d.world.agents = [running('a1b2c3')]
    await endTurn($, d)
    await d.clock.advance(QUIET_CHECK_MS)
    d.world.agents = [running('a1b2c3', 'completed')]
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(asks(d)).toHaveLength(1)
    expect(d.world.appStart.calls).toHaveLength(0)
    await endTurn($, d)
    expect(asks(d)).toHaveLength(2)
  })

  // a run the module finds after a reload of the plugin, as an earlier release of the plugin kept it (no ask count, no ready said)
  const waitingRun = (over: Record<string, unknown> = {}) => ({ release: BEHIND_RELEASE, step: 'quiet', outcome: 'running', reason: null, askedAt: 1, askEnded: false, appSessionId: 'local_test', grant: null, fork: null, takenOver: false, undecidedUntil: null, unsettled: null, ...over })
  const reloadedAt = ($: any, on: any, run: Record<string, unknown>) => started($, on, OK, 'desktop', d => (d.world.clientVersions = BEHIND_ROW, d.seedState('restartRun', run)))

  test('a reload while the restart waits lists the ready tool again and sends nothing more while the ask is delivered; the agent saying ready then forks as before', async ($, on) => {
    const d = await reloadedAt($, on, waitingRun())
    expect(d.listedTools).toEqual([RESTART_READY_NAME])
    expect(asks(d)).toHaveLength(0)
    expect(updateRuns(d)).toHaveLength(0)
    await sayReady($, d)
    await endTurn($, d)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('a run an earlier release of the plugin started is asked afresh at its next idle look: never failed for asks it never had', async ($, on) => {
    const d = await reloadedAt($, on, waitingRun({ askEnded: true }))
    await d.clock.advance(QUIET_CHECK_MS)
    expect(asks(d)).toHaveLength(1)
    expect(d.toasts.some((t: string) => t.includes('restart onto the new version failed'))).toBe(false)
    expect(d.world.appStart.calls).toHaveLength(0)
  })

  test('a reload while the ask is still being delivered delivers it again, once', async ($, on) => {
    const d = await reloadedAt($, on, waitingRun({ askedAt: null }))
    await d.clock.settle()
    expect(asks(d)).toHaveLength(1)
  })

  // CP-241: session af476ae3 stayed at `quiet` for hours; the one state that explains it is an ask the engine never answered the submit of
  test("the agent saying ready counts the ask as entered though the engine never answered its submit: the fork starts when its turn ends", async ($, on) => {
    const d = await behindLater($, on)
    const hold = d.relay.holdPrompts()
    await callDashboard($, d)
    expect(hold.held()).toBe(1)
    await sayReady($, d)
    await endTurn($, d)
    expect(d.world.appStart.calls).toHaveLength(1)
    hold.release()
  })

  test('an ask never counted as entered waits as long as a turn or work runs; an idle session is asked again, and the run fails at quiet once its asks are spent: no wait is silent for ever', async ($, on) => {
    const d = await behindLater($, on)
    const hold = d.relay.holdPrompts()
    await callDashboard($, d)
    expect(hold.held()).toBe(1)
    await $.turn.start({ prompt: 'a message', turnId: 't2' } as any)
    await d.clock.advance(ASK_ENTRY_IDLE_MS + QUIET_CHECK_MS)
    expect(hold.held()).toBe(1)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    await endTurn($, d)
    expect(hold.held()).toBe(1)
    for (let asked = 2; asked <= MAX_RESTART_ASKS; asked++) {
      await d.clock.advance(ASK_ENTRY_IDLE_MS + QUIET_CHECK_MS)
      expect(hold.held()).toBe(asked)
      expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    }
    await d.clock.advance(ASK_ENTRY_IDLE_MS + QUIET_CHECK_MS)
    expect(hold.held()).toBe(MAX_RESTART_ASKS)
    expect(progress(d).at(-1)).toMatchObject({ step: 'quiet' })
    expect(progress(d).at(-1).failed).toContain('never entered the session')
    expect(d.toasts.some((t: string) => t.includes('"quiet"') && t.includes('restart it by hand'))).toBe(true)
    expect(d.world.appStart.calls).toHaveLength(0)
    hold.release()
  })

  test('a turn that starts after the agent said it is ready only delays the fork: it starts once that turn ends and nothing runs', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    await sayReady($, d)
    await $.turn.start({ prompt: 'a message', turnId: 't2' } as any)
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(d.world.appStart.calls).toHaveLength(0)
    await endTurn($, d)
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('a turn ended with nothing running and no ready said asks the agent again, once per such turn end; no sub-agent is stopped', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    expect(asks(d)).toHaveLength(1)
    await endTurn($, d)
    expect(asks(d)).toHaveLength(2)
    expect(d.world.appStart.calls).toHaveLength(0)
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(asks(d)).toHaveLength(2)
  })

  test('an agent that ends its turns without ever saying it is ready fails the run at quiet after the last ask; nothing forks', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    for (let i = 0; i < MAX_RESTART_ASKS; i++) await endTurn($, d)
    expect(asks(d)).toHaveLength(MAX_RESTART_ASKS)
    expect(d.world.appStart.calls).toHaveLength(0)
    expect(progress(d).at(-1)).toMatchObject({ step: 'quiet' })
    expect(progress(d).at(-1).failed).toContain(`${MAX_RESTART_ASKS} times`)
    expect(d.toasts.some((t: string) => t.includes('"quiet"') && t.includes('restart it by hand'))).toBe(true)
  })

  test("the ready tool is the main session's: a sub-agent's call is refused and does not say the session is ready", async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    const said = await sayReady($, d, { agentId: 'a1b2c3' })
    expect(`${said.deny ?? said.text}`).toContain('Only the main session says it is ready')
    await endTurn($, d)
    expect(d.world.appStart.calls).toHaveLength(0)
  })

  test('the ready tool called with no restart waiting says so and starts nothing', async ($, on) => {
    const d = await started($, on, OK)
    const said = await sayReady($, d)
    expect(said.result).toContain('No restart is waiting')
    await endTurn($, d)
    expect(d.world.appStart.calls).toHaveLength(0)
  })

  test('at the quiet point: the succession grant, the record naming what the fork must hold, then the fork, started by the plugin with the grant in its prompt', async ($, on) => {
    const d = await forked($, on)
    const grantCalls = d.api.filter((a: any) => a.method === 'POST' && a.path === '/api/session-launch-grants')
    expect(grantCalls).toHaveLength(1)
    expect(d.world.appStart.calls).toHaveLength(1)
    expect(d.world.appStart.calls[0]).toMatchObject({ initiation: 'user_asked', context: 'fork' })
    expect(d.world.appStart.calls[0].prompt).toContain('"PLAN-23"')
    expect(JSON.parse(d.world.files[RECORD])).toMatchObject({ predecessor: 'local_test', release: BEHIND_RELEASE, grant_id: 'grant-1', agent_id: 7, agent_name: 'Wren', target: { plan_id: 23 }, fork_session_id: 'local_fork-1', taken_up_at: null })
    expect(d.world.appRecord.moves).toEqual([])
  })

  test('each step this session takes is reported as it is taken, update through fork; handover on is the fork\'s to report', async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    await sayReady($, d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    await endTurn($, d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }, { step: 'stop' }, { step: 'fork' }])
  })

  test("the fork's report showing the grant's agent and plan is the take-over: the fork is detached and this session archives itself at once, reporting nothing more", async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport()
    // the take-over ended this session's key: its platform MCP now answers every call with its signed-out halt
    d.world.signedOut = 'lapsed'
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'archive_session self'])
    expect(progress(d)).toHaveLength(4)
  })

  // the app keeping a pinned session refuses the archive as an error (the shape seen live) or as an ordinary answer: the same failed step either way
  for (const [shape, refuse] of [
    ['an error', (d: any) => void (d.world.appRecord.refuse.archive_session = REAL_PINNED_REFUSAL)],
    ['an ordinary answer', (d: any) => void (d.world.appRecord.declined.archive_session = REAL_PINNED_REFUSAL)],
  ] as const) {
    test(`the app refusing to archive a pinned session as ${shape}: the archive step fails with the app's words before any cut, this session stays open, and the person is told which session to close`, async ($, on) => {
      const d = await forked($, on)
      d.world.appSession.title = 'Wren: PLAN-169 Seamless session restart'
      refuse(d)
      d.world.files[REPORT] = forkReport()
      d.world.signedOut = 'lapsed'
      await d.clock.advance(REPORT_POLL_MS)
      expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1'])
      const toast = d.toasts.find((t: string) => t.includes('"archive" failed')) as string
      expect(toast).toContain('Archive the session "Wren: PLAN-169 Seamless session restart" by hand')
      expect(toast).toContain('the app is keeping it for the user')
      // its key has ended with the take-over: the reason, without the app's session id, is left for its fork to report, and this session reports nothing
      expect(JSON.parse(d.world.files[ARCHIVE_REFUSED])).toEqual({ v: 1, reason: PINNED_REASON, fork_session_id: 'local_fork-1' })
      expect(progress(d)).toHaveLength(4)
    })
  }

  test('an archive the app answers with words of no known refusal is still a failed step when this session is still open afterwards: nothing is taken as done', async ($, on) => {
    const d = await forked($, on)
    d.world.appRecord.declined.archive_session = 'Archive queued.'
    d.world.files[REPORT] = forkReport()
    d.world.signedOut = 'lapsed'
    await d.clock.advance(REPORT_POLL_MS)
    expect(JSON.parse(d.world.files[ARCHIVE_REFUSED])).toMatchObject({ reason: 'Archive queued.', fork_session_id: 'local_fork-1' })
    expect(d.toasts.some((t: string) => t.includes('"archive" failed') && t.includes('Archive queued.'))).toBe(true)
  })

  // the take-over proven, the old session handing off while the person had it pinned
  async function pinnedHandOff($: any, on: any, setup: (d: any) => void = () => {}) {
    const d = await forked($, on)
    d.world.appRecord.pinned = true
    setup(d)
    d.world.files[REPORT] = forkReport()
    d.world.signedOut = 'lapsed'
    await d.clock.advance(REPORT_POLL_MS)
    return d
  }

  test('a pinned session moves its pin to the fork: the fork is pinned first, then this session is unpinned, then archived', async ($, on) => {
    const d = await pinnedHandOff($, on)
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'set_pinned local_fork-1 true', 'set_pinned self false', 'archive_session self'])
    expect(d.world.appRecord.others['local_fork-1'].pinned).toBe(true)
    expect(d.world.appRecord.pinned).toBe(false)
  })

  test('a session that was not pinned is archived alone, and its fork is not pinned', async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport()
    d.world.signedOut = 'lapsed'
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'archive_session self'])
    expect(d.world.appRecord.others['local_fork-1'].pinned).toBeUndefined()
  })

  test("a pin the app will not set on the fork stops the hand-off: this session stays pinned and open, nothing is archived, and the reason is left for the fork", async ($, on) => {
    const d = await pinnedHandOff($, on, d => void (d.world.appRecord.declined.set_pinned = 'Not pinned: the user has to approve this.'))
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1'])
    expect(d.world.appRecord.pinned).toBe(true)
    expect(d.toasts.some((t: string) => t.includes('"archive" failed') && t.includes('pinning the fork failed') && t.includes(`Archive the session "${d.world.appSession.title}" by hand`))).toBe(true)
    expect(JSON.parse(d.world.files[ARCHIVE_REFUSED]).reason).toContain('pinning the fork failed')
  })

  test('an unpin the app will not make leaves both sessions pinned and nothing archived', async ($, on) => {
    const d = await pinnedHandOff($, on, d => void (d.world.appRecord.afterMove = move => void (move === 'set_pinned local_fork-1 true' && (d.world.appRecord.declined.set_pinned = 'Not unpinned.'))))
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'set_pinned local_fork-1 true'])
    expect(d.world.appRecord.pinned).toBe(true)
    expect(d.world.appRecord.others['local_fork-1'].pinned).toBe(true)
    expect(d.toasts.some((t: string) => t.includes('unpinning this session failed'))).toBe(true)
  })

  test('an archive refused after the pin moved leaves the fork pinned, this session unpinned and open, and names the session to close', async ($, on) => {
    const d = await pinnedHandOff($, on, d => void (d.world.appRecord.declined.archive_session = PINNED_ANSWER))
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'set_pinned local_fork-1 true', 'set_pinned self false'])
    expect(d.world.appRecord.others['local_fork-1'].pinned).toBe(true)
    expect(d.world.appRecord.pinned).toBe(false)
    expect(d.toasts.some((t: string) => t.includes(`Archive the session "${d.world.appSession.title}" by hand`))).toBe(true)
  })

  // the relay's wait is answered `stopped` once an event wakes it (the real dashboard ends the listener at the take-over)
  const stopListener = async (d: any, atStop: (n: number) => void = () => {}, times = 1) => {
    for (let n = 1; n <= times; n++) d.relay.server.script.push(() => {
      atStop(n)
      return { value: { content: [{ type: 'text', text: JSON.stringify({ stopped: { reason: 'listener_ended', detail: 'the dashboard ended this listener', fix: 'call session_connect again to mint a new listener ticket for this session' } }) }], isError: false } }
    })
    d.relay.push({ cursor: 'wake-1', text: 'wake' })
    await d.clock.settle()
  }
  const stoppedLines = (d: any) => d.relay.told.filter((t: string) => t.includes('events stopped'))

  test('a listener the dashboard ended at the take-over by the fork tells the session nothing: its own key has ended, so it is never told to connect again', async ($, on) => {
    const d = await forked($, on)
    await stopListener(d, () => void (d.world.signedOut = 'superseded'))
    expect(stoppedLines(d)).toEqual([])
  })

  test('a listener that ends while a restart waits for its fork, with the key of this session still answering, is told as any lost listener is', async ($, on) => {
    const d = await forked($, on)
    await stopListener(d)
    expect(stoppedLines(d)).toHaveLength(1)
    expect(stoppedLines(d)[0]).toContain('call session_connect again to mint a new listener ticket')
  })

  test('a listener that ends while the own key read proves nothing is read again after the backoff: once the key is seen ended the session is told nothing', async ($, on) => {
    const d = await forked($, on)
    d.world.routeAnswers[ROW] = UNREACHABLE
    await stopListener(d, n => {
      if (n === 2) {
        delete d.world.routeAnswers[ROW]
        d.world.signedOut = 'superseded'
      }
    }, 2)
    expect(stoppedLines(d)).toEqual([])
    await d.clock.advance(BACKOFF_MS[0] + 1)
    expect(d.relay.calls.length).toBeGreaterThanOrEqual(3)
    expect(stoppedLines(d)).toEqual([])
  })

  test('a listener whose own key read proves nothing for as long as the restart waits when undecided is read again that long, then told as any lost listener is', async ($, on) => {
    const d = await forked($, on)
    d.world.routeAnswers[ROW] = UNREACHABLE
    await stopListener(d, () => {}, 30)
    await d.clock.advance(UNDECIDED_WAIT_MS - 20_000)
    expect(stoppedLines(d)).toEqual([])
    await d.clock.advance(60_000)
    expect(stoppedLines(d)).toHaveLength(1)
  })

  test("an archive refused while this session's own record cannot be read keeps the app's reason: the step fails with it and the reason is left for the fork", async ($, on) => {
    const d = await forked($, on)
    d.world.appRecord.declined.archive_session = PINNED_ANSWER
    d.world.appRecord.afterCall = tool => void (tool === 'archive_session' && (d.world.appRecord.selfReadFails = true))
    d.world.files[REPORT] = forkReport()
    d.world.signedOut = 'lapsed'
    await d.clock.advance(REPORT_POLL_MS)
    const left = JSON.parse(d.world.files[ARCHIVE_REFUSED])
    expect(left.reason).toContain(PINNED_REASON)
    expect(left.reason).toContain('could not be read: get_session: connection closed')
    expect(d.toasts.some((t: string) => t.includes('"archive" failed') && t.includes('the app is keeping it for the user'))).toBe(true)
  })

  test('a detach the app did not carry out (the fork still nests under this session) fails the detach step and archives nothing, since the fork would be archived with this session', async ($, on) => {
    const d = await forked($, on)
    d.world.appRecord.declined.detach_session = 'Not moved: placed by the user.'
    d.world.files[REPORT] = forkReport()
    d.world.signedOut = 'lapsed'
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual([])
    expect(d.toasts.some((t: string) => t.includes('"detach" failed') && t.includes('placed by the user'))).toBe(true)
    expect(ARCHIVE_REFUSED in d.world.files).toBe(false)
  })

  test('a failed fork the app would not archive is told with the failure, in the app\'s words', async ($, on) => {
    const d = await forked($, on)
    d.world.appRecord.declined.archive_session = PINNED_ANSWER
    d.world.files[REPORT] = forkReport({ agent_id: 12 })
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d).at(-1).failed).toContain('the app did not archive the fork either: the app is keeping it for the user (pinned or in use)')
  })

  test('a fork that took over and judged itself behind is kept: this session still archives itself, never the fork', async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport({ mcp_version: '0.1.646', failed: 'this fork still runs below the floor' })
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'archive_session self'])
  })

  test('a session whose fork took over asks for no access again, though its platform MCP answers it signed out', async ($, on) => {
    const d = await forked($, on)
    const connects = () => d.calls.filter((c: any) => c.tool === 'session_connect').length
    const before = connects()
    d.world.files[REPORT] = forkReport()
    d.world.signedOut = 'lapsed'
    await d.clock.advance(REPORT_POLL_MS)
    await endTurn($, d)
    await d.clock.advance(REPORT_POLL_MS * 3)
    expect(connects()).toBe(before)
  })

  test('before the take-over, a fork that signed in as another agent is archived, this session is not, and this session reports the failure', async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport({ agent_id: 12 })
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['archive_session local_fork-1'])
    expect(progress(d).at(-1)).toMatchObject({ step: 'handover' })
    expect(progress(d).at(-1).failed).toContain('not Wren (7)')
  })

  test('a fork that takes nothing over in time is archived and this session is not; the failure is told and reported', async ($, on) => {
    const d = await forked($, on)
    await d.clock.advance(REPORT_DEADLINE_MS + REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['archive_session local_fork-1'])
    expect(d.toasts.some((t: string) => t.includes('took nothing over'))).toBe(true)
    expect(progress(d).at(-1)).toEqual({ step: 'handover', failed: `the fork took nothing over within ${REPORT_DEADLINE_MS / 1000} s` })
  })

  for (const [mcp, halt] of [['an older platform MCP (its signed-out halt)', 'lapsed'], ['a newer platform MCP (its superseded halt)', 'superseded']] as const) {
    test(`at the deadline with no report, this session's own row read no longer answering is the take-over, under ${mcp}: the fork is kept`, async ($, on) => {
      const d = await forked($, on)
      d.world.signedOut = halt
      await d.clock.advance(REPORT_DEADLINE_MS + REPORT_POLL_MS)
      expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'archive_session self'])
    })
  }

  for (const [what, set] of [
    ["the platform MCP's 503 dashboard_unreachable", (d: any) => void (d.world.routeAnswers[ROW] = UNREACHABLE)],
    ['a thrown call', (d: any) => void (d.world.routeThrows[ROW] = 'request timed out after 60000ms')],
  ] as const) {
    test(`at the deadline with no report, ${what} on this session's own row read proves nothing: it is read again, then neither session is archived and the person is told which to close`, async ($, on) => {
      const d = await forked($, on)
      set(d)
      await d.clock.advance(REPORT_DEADLINE_MS + REPORT_POLL_MS)
      expect(d.world.appRecord.moves).toEqual([])
      await d.clock.advance(UNDECIDED_WAIT_MS + REPORT_POLL_MS)
      expect(d.world.appRecord.moves).toEqual([])
      expect(d.toasts.some((t: string) => t.includes('both this session and its fork are kept') && t.includes('does not hold Wren'))).toBe(true)
    })
  }

  test('a run that ended with nothing proven reports its failure once a read answers again', async ($, on) => {
    const d = await forked($, on)
    d.world.routeAnswers[ROW] = UNREACHABLE
    await d.clock.advance(REPORT_DEADLINE_MS + REPORT_POLL_MS)
    await d.clock.advance(UNDECIDED_WAIT_MS + REPORT_POLL_MS)
    delete d.world.routeAnswers[ROW]
    await endTurn($, d)
    expect(d.world.appRecord.moves).toEqual([])
    expect(progress(d).at(-1).step).toBe('handover')
    expect(progress(d).at(-1).failed).toContain('proved nothing')
  })

  test('a run that ended with nothing proven while its key ended asks for no access again and archives nothing', async ($, on) => {
    const d = await forked($, on)
    const connects = () => d.calls.filter((c: any) => c.tool === 'session_connect').length
    // the own row read throws through the wait while the key ends during it (the fork may hold the work), so nothing is proven either way
    d.world.routeThrows[ROW] = 'request timed out after 60000ms'
    await d.clock.advance(REPORT_DEADLINE_MS + REPORT_POLL_MS)
    d.world.signedOut = 'lapsed'
    const before = connects()
    await d.clock.advance(UNDECIDED_WAIT_MS + REPORT_POLL_MS)
    delete d.world.routeThrows[ROW]
    await endTurn($, d)
    await d.clock.advance(REPORT_POLL_MS * 3)
    expect(d.toasts.some((t: string) => t.includes('both this session and its fork are kept'))).toBe(true)
    expect(connects()).toBe(before)
    expect(d.world.appRecord.moves).toEqual([])
  })

  for (const [mcp, halt] of [['an older platform MCP (its signed-out halt)', 'lapsed'], ['a newer platform MCP (its superseded halt)', 'superseded']] as const) {
    test(`a fork that took over but could not read its own row is kept, under ${mcp}: this session's key has ended, so it hands off`, async ($, on) => {
      const d = await forked($, on)
      d.world.files[REPORT] = forkReport(UNREAD_REPORT)
      d.world.signedOut = halt
      await d.clock.advance(REPORT_POLL_MS)
      expect(d.world.appRecord.moves).toEqual(['detach_session local_fork-1', 'archive_session self'])
    })
  }

  test("a report that does not show the take-over is decided by this session's own key before anything is archived: nothing while the read proves nothing, the fork archived once it answers", async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport({ agent_id: 12 })
    d.world.routeAnswers[ROW] = UNREACHABLE
    await d.clock.advance(REPORT_POLL_MS * 2)
    expect(d.world.appRecord.moves).toEqual([])
    delete d.world.routeAnswers[ROW]
    await d.clock.advance(REPORT_POLL_MS)
    expect(d.world.appRecord.moves).toEqual(['archive_session local_fork-1'])
    expect(progress(d).at(-1).failed).toContain('not Wren (7)')
  })

  for (const [mcp, halt] of [['an older platform MCP (its signed-out halt)', 'lapsed'], ['a newer platform MCP (its superseded halt)', 'superseded']] as const) {
    test(`a fork that takes over just as it is archived is told as it is, under ${mcp}: the archived fork holds the work, this session asks for no access and never says it keeps running`, async ($, on) => {
      const d = await forked($, on)
      const connects = () => d.calls.filter((c: any) => c.tool === 'session_connect').length
      const before = connects()
      d.world.appRecord.afterMove = move => {
        if (move === 'archive_session local_fork-1') d.world.signedOut = halt
      }
      await d.clock.advance(REPORT_DEADLINE_MS + REPORT_POLL_MS)
      expect(d.world.appRecord.moves).toEqual(['archive_session local_fork-1'])
      expect(d.toasts.some((t: string) => t.includes('just as it was archived'))).toBe(true)
      expect(d.toasts.some((t: string) => t.includes('This session keeps running'))).toBe(false)
      await endTurn($, d)
      await d.clock.advance(REPORT_POLL_MS * 3)
      expect(connects()).toBe(before)
    })
  }

  test('a report left by an earlier fork is no report', async ($, on) => {
    const d = await forked($, on)
    d.world.files[REPORT] = forkReport({ fork_session_id: 'local_old-fork' })
    await d.clock.advance(REPORT_POLL_MS * 3)
    expect(d.world.appRecord.moves).toEqual([])
  })

  const failedToast = (d: any) => d.toasts.some((t: string) => t.includes('restart onto the new version failed'))
  const HELD = 'the session was stopped and nobody has sent input since'

  test("an ask the person's Stop holds is no failure and spends no ask: it is tried again until the person's next message lets it in, and the agent saying ready then forks", async ($, on) => {
    const d = await behindLater($, on)
    d.relay.dropPrompts(HELD)
    await callDashboard($, d)
    await d.clock.advance((ASK_HELD_RETRY_MS + QUIET_CHECK_MS) * 20)
    expect(failedToast(d)).toBe(false)
    expect(asks(d)).toHaveLength(0)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    d.relay.acceptPrompts()
    await d.clock.advance(ASK_HELD_RETRY_MS + QUIET_CHECK_MS)
    expect(asks(d)).toHaveLength(1)
    await sayReady($, d)
    await endTurn($, d)
    expect(d.world.appStart.calls).toHaveLength(1)
    expect(failedToast(d)).toBe(false)
  })

  test("a held ask let in during a long turn is sent once, however many retry intervals pass; a Stop while it is queued holds it again", async ($, on) => {
    const d = await behindLater($, on)
    d.relay.dropPrompts(HELD)
    await callDashboard($, d)
    await d.clock.advance(ASK_HELD_RETRY_MS + QUIET_CHECK_MS)
    // the person's message starts a turn, and a prompt sent now queues behind it: its submit does not settle until it enters
    d.relay.acceptPrompts()
    const hold = d.relay.holdPrompts()
    await $.turn.start({ prompt: 'a message', turnId: 't2' } as any)
    for (let waited = 0; waited < ASK_HELD_RETRY_MS * 8; waited += QUIET_CHECK_MS) await d.clock.advance(QUIET_CHECK_MS)
    expect(hold.held()).toBe(1)
    expect(failedToast(d)).toBe(false)
    // the person stops again while the copy is queued: it is dropped as held, owed again, and tried once more when the next message lets it in
    d.relay.dropPrompts(HELD)
    hold.release()
    await d.clock.settle()
    d.relay.acceptPrompts()
    const again = d.relay.holdPrompts()
    for (let waited = 0; waited < ASK_HELD_RETRY_MS * 3; waited += QUIET_CHECK_MS) await d.clock.advance(QUIET_CHECK_MS)
    expect(again.held()).toBe(1)
    expect(failedToast(d)).toBe(false)
    again.release()
  })

  test('a run whose ask never counted as entered, with work still listed and the agent idle, is reminded and never failed', async ($, on) => {
    on('classic.Stop', () => ({}) as any)
    const d = await behindLater($, on)
    const hold = d.relay.holdPrompts()
    await callDashboard($, d)
    expect(hold.held()).toBe(1)
    await $.turn.complete(TURN)
    await d.clock.settle()
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'dev1', type: 'shell', status: 'running', description: 'npm run dev' }] } as any)
    await d.clock.advance(QUIET_CHECK_MS * 2)
    expect(hold.held()).toBe(1)
    for (let waited = 0; waited < REMIND_IDLE_MS + QUIET_CHECK_MS * 2; waited += QUIET_CHECK_MS) await d.clock.advance(QUIET_CHECK_MS)
    expect(hold.held()).toBe(2)
    expect(failedToast(d)).toBe(false)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'quiet' }])
    // the reminder names what still runs, never that the ask has not entered
    hold.release()
    await d.clock.settle()
    const reminder = d.relay.submitted.find((t: string) => t.includes('is still waiting:')) as string
    expect(reminder).toContain('npm run dev')
    expect(reminder).not.toContain('has not yet entered')
  })

  test("a turn the person stopped is no answer to the ask: it asks nothing again, the next turn that ends is the answer awaited", async ($, on) => {
    const d = await behindLater($, on)
    await callDashboard($, d)
    await $.turn.complete({ ...TURN, isAborted: true } as any)
    await d.clock.settle()
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(asks(d)).toHaveLength(1)
    await endTurn($, d)
    expect(asks(d)).toHaveLength(2)
  })

  test('a progress report the dashboard never answers holds nothing for ever: the fork still starts', async ($, on) => {
    const d = await behindLater($, on)
    d.hangApi((_method: string, path: string) => path === RESTART_PROGRESS_PATH)
    await callDashboard($, d)
    // the update and quiet reports each wait their bound before the restart goes on to list its ready tool and ask
    const pass = async (ms: number) => {
      for (let waited = 0; waited < ms; waited += QUIET_CHECK_MS) await d.clock.advance(QUIET_CHECK_MS)
    }
    await pass(RESTART_CALL_MS * 2 + QUIET_CHECK_MS)
    expect(asks(d)).toHaveLength(1)
    await sayReady($, d)
    await endTurn($, d)
    await pass(RESTART_CALL_MS * 4)
    expect(d.hungCalls.length).toBeGreaterThan(0)
    expect(d.world.appStart.calls).toHaveLength(1)
    expect(failedToast(d)).toBe(false)
  })

  test('an ask whose submit never settles still ends in a restart once the agent says ready, with the turn-end calls the engine dropped never answered', async ($, on) => {
    const d = await behindLater($, on)
    const hold = d.relay.holdPrompts()
    d.hangApi((method: string, path: string) => method === 'PUT' && path.includes('turn-activity'))
    await callDashboard($, d)
    await sayReady($, d)
    await endTurn($, d)
    await d.clock.advance(RESTART_CALL_MS * 6)
    expect(d.world.appStart.calls).toHaveLength(1)
    hold.release()
  })

  test('work that is listed and an idle session: the agent is reminded of what the restart waits on, again and less often, and nothing fails however long it lasts', async ($, on) => {
    on('classic.Stop', () => ({}) as any)
    const d = await behindLater($, on)
    await callDashboard($, d)
    await sayReady($, d)
    await $.turn.complete(TURN)
    await d.clock.settle()
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'dev1', type: 'shell', status: 'running', description: 'npm run dev' }] } as any)
    const reminders = () => d.relay.submitted.filter((t: string) => t.includes('is still waiting:'))
    await d.clock.advance(QUIET_CHECK_MS)
    expect(reminders()).toHaveLength(0)
    await d.clock.advance(REMIND_IDLE_MS)
    expect(reminders()).toHaveLength(1)
    expect(reminders()[0]).toContain('npm run dev')
    expect(reminders()[0]).not.toContain('has not yet entered')
    await d.clock.advance(30 * 60 * 1000)
    expect(reminders().length).toBeGreaterThan(1)
    expect(reminders().length).toBeLessThan(8)
    expect(asks(d)).toHaveLength(1)
    expect(failedToast(d)).toBe(false)
    expect(d.world.appStart.calls).toHaveLength(0)
  })

  test('a waiting file that cannot be written is shown and decides nothing: the fork still starts', async ($, on) => {
    on('classic.Stop', () => ({}) as any)
    const d = await behindLater($, on)
    d.world.writeFailsFor = WAITING
    await callDashboard($, d)
    await sayReady($, d)
    await $.turn.complete(TURN)
    await d.clock.settle()
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'wf1', type: 'workflow', status: 'running', description: 'review' }] } as any)
    await d.clock.advance(QUIET_CHECK_MS * 3)
    expect(d.toasts.some((t: string) => t.includes('could not be written'))).toBe(true)
    expect(failedToast(d)).toBe(false)
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
    await d.clock.advance(QUIET_CHECK_MS)
    expect(d.world.appStart.calls).toHaveLength(1)
  })

  test('an earlier ask refused late, after the run moved on, fails nothing', async ($, on) => {
    const d = await behindLater($, on)
    const hold = d.relay.holdPrompts()
    await callDashboard($, d)
    await sayReady($, d)
    await endTurn($, d)
    expect(d.world.appStart.calls).toHaveLength(1)
    d.relay.rejectPrompts('the engine gave up on the queued prompt')
    hold.release()
    await d.clock.settle()
    expect(failedToast(d)).toBe(false)
    expect(progress(d).some((b: any) => b.failed)).toBe(false)
  })

  test('the app refusing to start the fork ends the restart with its words, and archives nothing', async ($, on) => {
    const d = await behindLater($, on)
    d.world.appStart.answer = { text: 'this session cannot start sessions that way', isError: true }
    await callDashboard($, d)
    await sayReady($, d)
    await endTurn($, d)
    expect(d.world.appRecord.moves).toEqual([])
    expect(d.toasts.some((t: string) => t.includes('cannot start sessions that way'))).toBe(true)
  })

  test('a report the dashboard refuses is told, and the restart carries on', async ($, on) => {
    const d = await behindLater($, on)
    d.world.routeAnswers[`POST ${RESTART_PROGRESS_PATH}`] = { status: 409, body: { error: 'restart_out_of_order', message_values: { step: 'update', last: 'none' }, message: 'out of order' } }
    await callDashboard($, d)
    await sayReady($, d)
    await endTurn($, d)
    expect(d.toasts.some((t: string) => t.includes('could not report the restart step "update"'))).toBe(true)
    expect(d.world.appStart.calls).toHaveLength(1)
  })
})

describe("the fork's side of the hand-off", () => {
  // a session whose parent wrote the restart record naming it, after its own connect: it took the record up, judged itself and reported
  async function connectedFork($: any, on: any, clientVersions: unknown = CURRENT_ROW, before: (d: any) => void = () => {}, beforeConnect: (d: any) => void = () => {}) {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    d.world.clientVersions = clientVersions
    d.world.appRecord.sessionId = 'local_fork-1'
    d.world.appRecord.parentSessionId = 'local_test'
    d.world.appRecord.detached = false
    d.world.appRecord.others.local_test = { isArchived: false }
    d.world.files[RECORD] = JSON.stringify({ v: 1, predecessor: 'local_test', release: BEHIND_RELEASE, grant_id: 'grant-1', agent_id: 7, agent_name: 'Wren', target: { plan_id: 23 }, fork_session_id: 'local_fork-1', written_at: 1, taken_up_at: null })
    before(d)
    await startSession($, d, 'desktop')
    beforeConnect(d)
    await connect($, d)
    return d
  }
  const connect = async ($: any, d: any) => {
    await $.tool.call({ tool: CONNECT, target: 'PLAN-23' } as any)
    await d.clock.settle()
  }

  test('the fork takes the record up, writes its report with the version its own row names, and reports handover itself', async ($, on) => {
    const d = await connectedFork($, on)
    expect(JSON.parse(d.world.files[REPORT])).toMatchObject({ v: 1, fork_session_id: 'local_fork-1', agent_id: 7, plan_id: 23, card_id: null, mcp_version: '0.1.648', failed: null })
    expect(JSON.parse(d.world.files[RECORD]).taken_up_at).not.toBeNull()
    expect(progress(d)).toEqual([{ step: 'handover' }])
  })

  test("a fork its own row still lists as behind for its parent's release reports its handover failing once, starts no restart of its own and follows nothing more", async ($, on) => {
    const d = await connectedFork($, on, BEHIND_ROW)
    expect(d.runCalls.filter((argv: string[]) => String(argv[1]).endsWith('/scripts/update-for-restart.mjs'))).toHaveLength(0)
    expect(d.relay.submitted.filter((t: string) => t === restartAskText())).toHaveLength(0)
    expect(progress(d)).toHaveLength(1)
    expect(progress(d)[0].step).toBe('handover')
    expect(progress(d)[0].failed).toContain('platform MCP 0.1.646 (floor 0.1.648)')
    expect(JSON.parse(d.world.files[REPORT]).failed).toContain('below the floor')
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS * 2)
    expect(progress(d)).toHaveLength(1)
  })

  test('a fork whose own row read does not answer reads it again, and reports as usual once it answers', async ($, on) => {
    const d = await connectedFork($, on, CURRENT_ROW, () => {}, d => void (d.world.routeAnswers[ROW] = UNREACHABLE))
    expect(REPORT in d.world.files).toBe(false)
    delete d.world.routeAnswers[ROW]
    await d.clock.advance(REPORT_POLL_MS)
    expect(JSON.parse(d.world.files[REPORT])).toMatchObject({ agent_id: 7, plan_id: 23, failed: null, read_failed: null })
    expect(progress(d)).toEqual([{ step: 'handover' }])
  })

  test('past its read window the fork reports the read as failed, never another agent, and is not reported failed: once a read answers it reports handover and follows its predecessor', async ($, on) => {
    const d = await connectedFork($, on, CURRENT_ROW, () => {}, d => void (d.world.routeAnswers[ROW] = UNREACHABLE))
    await d.clock.advance(FORK_READ_WAIT_MS + REPORT_POLL_MS)
    const unread = JSON.parse(d.world.files[REPORT])
    expect(unread).toMatchObject({ agent_id: null, failed: null })
    expect(unread.read_failed).toContain('503')
    expect(progress(d)).toEqual([])
    expect(d.toasts.some((t: string) => t.includes('restart it by hand'))).toBe(false)
    delete d.world.routeAnswers[ROW]
    await d.clock.advance(REPORT_POLL_MS)
    expect(JSON.parse(d.world.files[REPORT])).toMatchObject({ agent_id: 7, plan_id: 23, failed: null, read_failed: null })
    expect(progress(d)).toEqual([{ step: 'handover' }])
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }])
  })

  test('a fork whose own row never answers by the end of its judgement reports its handover failing, naming the read', async ($, on) => {
    const d = await connectedFork($, on, CURRENT_ROW, () => {}, d => void (d.world.routeAnswers[ROW] = UNREACHABLE))
    await d.clock.advance(FORK_JUDGE_WAIT_MS + REPORT_POLL_MS)
    expect(progress(d).at(-1).step).toBe('handover')
    expect(progress(d).at(-1).failed).toContain("reading this fork's own session row failed")
  })

  test('a reload while the fork still judges its own row goes on from its watch: the report and handover follow once the read answers', async ($, on) => {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    d.world.clientVersions = CURRENT_ROW
    d.world.appRecord.sessionId = 'local_fork-1'
    d.world.appRecord.parentSessionId = 'local_test'
    d.world.appRecord.detached = false
    d.world.appRecord.others.local_test = { isArchived: false }
    d.world.files[RECORD] = JSON.stringify({ v: 1, predecessor: 'local_test', release: BEHIND_RELEASE, grant_id: 'grant-1', agent_id: 7, agent_name: 'Wren', target: { plan_id: 23 }, fork_session_id: 'local_fork-1', written_at: 1, taken_up_at: 2 })
    // what the module finds after the reload: the watch as the take-up wrote it, nothing judged yet
    d.seedState('forkWatch', { parent: 'local_test', self: 'local_fork-1', hold: { agent_id: 7, agent_name: 'Wren', target: { plan_id: 23 } }, last: null, readUntil: Number.MAX_SAFE_INTEGER, reportedUnread: false, until: Number.MAX_SAFE_INTEGER })
    await startSession($, d, 'desktop')
    await d.clock.advance(REPORT_POLL_MS)
    expect(JSON.parse(d.world.files[REPORT])).toMatchObject({ fork_session_id: 'local_fork-1', agent_id: 7, plan_id: 23, read_failed: null })
    expect(progress(d)).toEqual([{ step: 'handover' }])
  })

  test("a handover the fork's row already holds is no refusal", async ($, on) => {
    const outOfOrder = { status: 409, body: { error: 'restart_out_of_order', message_values: { step: 'handover', last: 'handover' }, message: 'out of order' } }
    const d = await connectedFork($, on, CURRENT_ROW, d => void (d.world.routeAnswers[`POST ${RESTART_PROGRESS_PATH}`] = outOfOrder))
    expect(progress(d)).toEqual([{ step: 'handover' }])
    expect(d.toasts.some((t: string) => t.includes('could not report'))).toBe(false)
  })

  test('the fork reports detach once its predecessor detached it, then archive and done once the predecessor is archived', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }])
    d.world.appRecord.others.local_test = { isArchived: true }
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }, { step: 'archive' }, { step: 'done' }])
  })

  test('a predecessor that left why the app would not archive it: the fork reports the archive step failed with that reason at once, and tells the person which session to close', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.others.local_test = { isArchived: false, title: 'Wren: PLAN-169' }
    d.world.appRecord.detached = true
    d.world.files[ARCHIVE_REFUSED] = JSON.stringify({ v: 1, reason: 'the app is keeping it for the user (pinned or in use). Wait or ask the user.', fork_session_id: 'local_fork-1' })
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }, { step: 'archive', failed: 'the previous session could not be archived: the app is keeping it for the user (pinned or in use). Wait or ask the user.' }])
    expect(d.toasts.some((t: string) => t.includes('close the previous session "Wren: PLAN-169" by hand') && t.includes('pinned or in use'))).toBe(true)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toHaveLength(3)
  })

  // the old session archived by hand after its archive step was reported failed: the fork goes on at a slow pace and reports the step again, then done
  const slowLooks = async (d: any, count = 1) => {
    for (let i = 0; i < count; i++) await d.clock.advance(SLOW_WATCH_MS + REPORT_POLL_MS)
  }
  const toastsAbout = (d: any) => d.toasts.filter((t: string) => t.includes('close the previous session')).length

  test('an old session archived by hand after its archive was refused: the archive step is reported again without a reason, then done, and the failure is reported and toasted once', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.others.local_test = { isArchived: false, title: 'Wren: PLAN-169' }
    d.world.appRecord.detached = true
    d.world.files[ARCHIVE_REFUSED] = JSON.stringify({ v: 1, reason: 'the app is keeping it for the user (pinned or in use).', fork_session_id: 'local_fork-1' })
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toHaveLength(3)
    await slowLooks(d, 3)
    expect(progress(d)).toHaveLength(3)
    expect(toastsAbout(d)).toBe(1)
    d.world.appRecord.others.local_test = { isArchived: true, title: 'Wren: PLAN-169' }
    await slowLooks(d)
    expect(progress(d).slice(3)).toEqual([{ step: 'archive' }, { step: 'done' }])
    expect(toastsAbout(d)).toBe(1)
    await slowLooks(d, 2)
    expect(progress(d)).toHaveLength(5)
  })

  test('an old session archived by hand after the 60 s stall: the stalled step is reported again, then the steps after it up to done', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }, { step: 'archive', failed: `the previous session was not archived within ${FORK_FOLLOW_MS / 1000} s` }])
    d.world.appRecord.others.local_test = { isArchived: true }
    await slowLooks(d)
    expect(progress(d).slice(3)).toEqual([{ step: 'archive' }, { step: 'done' }])
  })

  test('a restart this session starts itself ends the old watch: nothing of it is reported onto the new run', async ($, on) => {
    on('tool.call', { tool: API }, () => ({ result: {}, text: OUTDATED, isError: false }) as any)
    const d = await connectedFork($, on)
    d.world.processes.node = UPDATED
    d.world.routeAnswers['POST /api/session-launch-grants'] = GRANT_ANSWER
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toHaveLength(3)
    // this session's own later restart, for a newer release than the one it was forked for
    d.world.clientVersions = { outdated: true, mcp: { version: '0.1.648', required: '0.1.700' }, plugin: { version: '0.17.204', required: null } }
    await $.tool.call({ tool: API, method: 'GET', path: '/api/plans/23' } as any)
    await d.clock.settle()
    expect(d.runCalls.filter((argv: string[]) => String(argv[1]).endsWith('/scripts/update-for-restart.mjs'))).toHaveLength(1)
    d.world.appRecord.others.local_test = { isArchived: true }
    await slowLooks(d, 2)
    expect(progress(d).filter((b: any) => b.step === 'done' || (b.step === 'archive' && b.failed === undefined))).toEqual([])
  })

  test('a report the dashboard did not answer is sent again at the next look, in order, and loses no step', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.detached = true
    d.world.appRecord.others.local_test = { isArchived: true }
    d.world.routeAnswers[`POST ${RESTART_PROGRESS_PATH}`] = { status: 503, body: { error: 'unavailable' } }
    await d.clock.advance(REPORT_POLL_MS * 3)
    const sent = progress(d).length
    delete d.world.routeAnswers[`POST ${RESTART_PROGRESS_PATH}`]
    await d.clock.advance(REPORT_POLL_MS * 2)
    expect(progress(d).slice(sent)).toEqual([{ step: 'detach' }, { step: 'archive' }, { step: 'done' }])
  })

  test('a refused archive whose failure report was not answered is reported again, and its toast shows once', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.others.local_test = { isArchived: false, title: 'Wren: PLAN-169' }
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }])
    d.world.files[ARCHIVE_REFUSED] = JSON.stringify({ v: 1, reason: 'the app is keeping it for the user.', fork_session_id: 'local_fork-1' })
    d.world.routeAnswers[`POST ${RESTART_PROGRESS_PATH}`] = { status: 503, body: { error: 'unavailable' } }
    await d.clock.advance(REPORT_POLL_MS * 3)
    delete d.world.routeAnswers[`POST ${RESTART_PROGRESS_PATH}`]
    await d.clock.advance(REPORT_POLL_MS * 2)
    expect(progress(d).filter((b: any) => b.step === 'archive' && String(b.failed).includes('keeping it')).length).toBeGreaterThan(1)
    expect(toastsAbout(d)).toBe(1)
    const sent = progress(d).length
    await d.clock.advance(REPORT_POLL_MS * 3)
    expect(progress(d)).toHaveLength(sent)
  })

  test('after a failed detach, an old session archived by hand reports detach, archive and done', async ($, on) => {
    const d = await connectedFork($, on)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach', failed: `the previous session did not detach this fork within ${FORK_FOLLOW_MS / 1000} s` }])
    d.world.appRecord.others.local_test = { isArchived: true }
    await slowLooks(d)
    expect(progress(d).slice(2)).toEqual([{ step: 'detach' }, { step: 'archive' }, { step: 'done' }])
  })

  test('a detach that succeeds on a retry gives the archive its normal wait: a refusal left later is still reported', async ($, on) => {
    const d = await connectedFork($, on)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toHaveLength(2)
    d.world.appRecord.detached = true
    await slowLooks(d)
    expect(progress(d).slice(2)).toEqual([{ step: 'detach' }])
    d.world.appRecord.others.local_test = { isArchived: false, title: 'Wren: PLAN-169' }
    d.world.files[ARCHIVE_REFUSED] = JSON.stringify({ v: 1, reason: 'the app is keeping it for the user.', fork_session_id: 'local_fork-1' })
    await d.clock.advance(REPORT_POLL_MS * 2)
    expect(progress(d).at(-1)).toMatchObject({ step: 'archive', failed: 'the previous session could not be archived: the app is keeping it for the user.' })
  })

  test('an old session the app no longer knows counts as archived in the slow watch, once the app says so itself', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toHaveLength(3)
    d.world.appRecord.others.local_test = { gone: true }
    await slowLooks(d)
    expect(progress(d).slice(3)).toEqual([{ step: 'archive' }, { step: 'done' }])
  })

  test('a reload while the slow watch runs goes on from it: the archive and done follow once the old session is archived', async ($, on) => {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    d.world.clientVersions = CURRENT_ROW
    d.world.appRecord.sessionId = 'local_fork-1'
    d.world.appRecord.parentSessionId = 'local_test'
    d.world.appRecord.detached = true
    d.world.appRecord.others.local_test = { isArchived: false }
    d.world.files[RECORD] = JSON.stringify({ v: 1, predecessor: 'local_test', release: BEHIND_RELEASE, grant_id: 'grant-1', agent_id: 7, agent_name: 'Wren', target: { plan_id: 23 }, fork_session_id: 'local_fork-1', written_at: 1, taken_up_at: 2 })
    // what the module finds after the reload: the watch as the failed archive left it
    d.seedState('forkWatch', { parent: 'local_test', self: 'local_fork-1', hold: { agent_id: 7, agent_name: 'Wren', target: { plan_id: 23 } }, last: 'detach', readUntil: 0, reportedUnread: true, until: 0, failed: 'archive' })
    await startSession($, d, 'desktop')
    await d.clock.advance(REPORT_POLL_MS * 2)
    expect(progress(d)).toEqual([])
    d.world.appRecord.others.local_test = { isArchived: true }
    await slowLooks(d)
    expect(progress(d)).toEqual([{ step: 'archive' }, { step: 'done' }])
  })

  test('a failed read of the old session changes nothing: no report, no toast, and the watch goes on', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.detached = true
    await d.clock.advance(REPORT_POLL_MS)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toHaveLength(3)
    // (the app being unavailable raises toasts of its own; none of them is about the restart)
    const about = () => d.toasts.filter((t: string) => /restart|previous session/i.test(t)).length
    const before = about()
    d.world.appRecord.others.local_test = { isArchived: true }
    d.setAppReady(false)
    await slowLooks(d, 2)
    expect(progress(d)).toHaveLength(3)
    expect(about()).toBe(before)
    d.setAppReady(true)
    await slowLooks(d)
    expect(progress(d).slice(3)).toEqual([{ step: 'archive' }, { step: 'done' }])
  })

  test('a reason an earlier restart left for another fork is no reason: this fork waits for its predecessor as usual', async ($, on) => {
    const d = await connectedFork($, on)
    d.world.appRecord.detached = true
    d.world.files[ARCHIVE_REFUSED] = JSON.stringify({ v: 1, reason: 'the app is keeping it for the user (pinned or in use).', fork_session_id: 'local_fork-0' })
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }])
    expect(d.toasts.some((t: string) => t.includes('close the previous session'))).toBe(false)
    d.world.appRecord.others.local_test = { isArchived: true }
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }, { step: 'archive' }, { step: 'done' }])
  })

  // a session that waited on the ready list held neither a plan nor a card: the fork's first call is a connect with only the grant, which the platform MCP
  // answers by its team agent's claim (`agent_held`), a state of its own and no {ok, status, body} envelope
  async function connectedReadyFork($: any, on: any) {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: AGENT_HELD, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.agent = { id: 9, name: 'Maren', avatar_url: null }
    d.world.planId = null
    d.world.clientVersions = CURRENT_ROW
    d.world.appRecord.sessionId = 'local_fork-1'
    d.world.appRecord.parentSessionId = 'local_test'
    d.world.appRecord.detached = false
    d.world.appRecord.others.local_test = { isArchived: false }
    d.world.files[RECORD] = JSON.stringify({ v: 1, predecessor: 'local_test', release: BEHIND_RELEASE, grant_id: 'grant-1', agent_id: 9, agent_name: 'Maren', target: { ready: true }, fork_session_id: 'local_fork-1', written_at: 1, taken_up_at: null })
    await startSession($, d, 'desktop')
    await $.tool.call({ tool: CONNECT, launch_grant: 'grant-1' } as any)
    await d.clock.settle()
    return d
  }

  test("a waiting session's fork, answered by its agent's claim, takes the record up: it writes its report, reports handover, then detach, archive and done", async ($, on) => {
    const d = await connectedReadyFork($, on)
    expect(JSON.parse(d.world.files[REPORT])).toMatchObject({ v: 1, fork_session_id: 'local_fork-1', agent_id: 9, plan_id: null, card_id: null, mcp_version: '0.1.648', failed: null })
    expect(JSON.parse(d.world.files[RECORD]).taken_up_at).not.toBeNull()
    expect(progress(d)).toEqual([{ step: 'handover' }])
    d.world.appRecord.detached = true
    d.world.appRecord.others.local_test = { isArchived: true }
    await d.clock.advance(REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach' }, { step: 'archive' }, { step: 'done' }])
  })

  test('a predecessor that never detaches the fork is reported as the detach failing, after the watch runs out', async ($, on) => {
    const d = await connectedFork($, on)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    expect(progress(d)).toEqual([{ step: 'handover' }, { step: 'detach', failed: `the previous session did not detach this fork within ${FORK_FOLLOW_MS / 1000} s` }])
  })

  test('a later connect of the fork takes nothing up again: the report and the watch run once per restart', async ($, on) => {
    const d = await connectedFork($, on)
    await d.clock.advance(FORK_FOLLOW_MS + REPORT_POLL_MS)
    const reported = progress(d).length
    await connect($, d)
    await d.clock.advance(REPORT_POLL_MS * 2)
    expect(progress(d)).toHaveLength(reported)
  })

  test('a session that is no restart fork writes nothing', async ($, on) => {
    on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: OK, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.appRecord.parentSessionId = 'local_test'
    await startSession($, d, 'desktop')
    await $.tool.call({ tool: CONNECT, target: 'PLAN-23' } as any)
    await d.clock.settle()
    expect(REPORT in d.world.files).toBe(false)
    expect(progress(d)).toEqual([])
  })
})
