import "./run-tests-with-npm-test.generated"
// CP-241 (PLAN-169): a desktop session's update in place onto a new version, as the engine runs the hooks. The session's own row read (GET /api/plan-sessions/me) saying the
// Upgrade required toast lists it starts it once per release (a 426 refusal asks for that read), on a desktop session only: the newest plugin and platform MCP are installed in the
// background and `waiting` is reported. At the agent's ready the server is replaced first (the start check, the own-server end, the checks after it), then the
// compaction runs and `done` follows once it came back. Whatever goes wrong, the compaction runs. A compaction of the main agent that Claude Code or the person starts does the same (CP-460). The root file of the session is written at its start.
import { describe, expect } from 'claude-code/testing'

import { AFTER_END_WAIT_MS, COMPACT_RESULT_WAIT_MS, INSTALL_TICK_MS, INSTALL_TRIES_MAX, LOAD_ASKS_MAX, LOAD_IDLE_MS, LOAD_SETTLE_MS, LOAD_TICK_MS, LOAD_WAITS_TOTAL_MS, PROGRESS_PATH, REPORT_TIMEOUT_MS, SERVER_TRIES_MAX, STEP_READ_TIMEOUT_MS, UPDATE_FIX, UPDATE_ORDER_PAUSE_MS, installWaitMs, owedReasonKey, parseRootFile, rootFilePath, updateMarkKey } from '../hooks/update/session-update'
import { UPDATE_READY_EVENT, UPDATE_READY_SLOTS } from '../hooks/update/session-update'
import { usedReleaseKey } from '../hooks/compaction/control'
import { CLEARED_SESSION_ID, CLEARED_TEMPLATE, CLOCK_START, COMPACTED_MARK, HOME_DIR, OWN_SESSION, SESSION_ID, SESSION_ROOT, STOPPED, STOPPED_AFTER_MS, bundleEvent, clearedMoment, dashboard, startSession, test, testWithStop } from './plan-kit'

const CONTROL_FILE = `${HOME_DIR}/.config/danxbot/compaction/${OWN_SESSION.session_id}.json`
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const START = { prompt: 'go', turnId: 't1' } as any
const TRANSCRIPT = [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }]
const COMPACTED = { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }
const SKIPPED = { skip: 'held by the handshake' }
// the plugin folder the host reports as `$.plugin.root`: the folder above this tests folder, wherever the checkout or the test container puts it
const ROOT = new URL('..', import.meta.url).pathname.slice(0, -1)
const line = (outcome: unknown, exitCode = 0) => ({ exitCode, stdout: `${JSON.stringify(outcome)}\n` })
const INSTALLED = { platform_mcp: '0.1.648', plugin: 'skipped' }
const UPDATED = line({ step: 'update', ok: true, detail: 'installed', installed: INSTALLED })
// an install that got the server of the higher floor, and one that got a server below the floor
const UPDATED_HIGHER = line({ step: 'update', ok: true, detail: 'installed', installed: { platform_mcp: '0.1.660', plugin: 'skipped' } })
const UPDATED_TOO_LOW = line({ step: 'update', ok: true, detail: 'installed', installed: { platform_mcp: '0.1.647', plugin: 'skipped' } })
const CHECK_FAILED = line({ ok: false, reason: 'the new version ended before it answered (exit 3)' }, 1)
// what a prompt's context says about why the update still waits
const whyIn = (context: readonly string[]): string[] => context.filter(t => t.includes('Update not applied yet') || t.includes('Update error'))
// what a tool result of the main conversation, or of a sub-agent, says about it
const whyInResult = async ($: any, agentId?: string): Promise<string[]> => whyIn(((await $.tool.call({ tool: 'Bash', command: 'ls', ...(agentId === undefined ? {} : { agentId }) } as any)).context ?? []) as string[])
const why = async ($: any): Promise<string[]> => whyIn(((await $.prompt.submit({ text: 'what now' })).context ?? []) as string[])

const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const CURRENT = { outdated: false, mcp: { version: '0.1.648', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const control = (releaseId: string | null, mode = 'compact', untilMs = CLOCK_START + 60_000, sessionId: string = OWN_SESSION.session_id) =>
  JSON.stringify({ v: 1, sessionId, askedAt: null, control: { floorTokens: 250_000, passAtTokens: 907_000, windowTokens: 1_000_000, releaseUntilMs: releaseId === null ? null : untilMs, releaseId, mode, agents: {}, valves: {} } })

const progress = (d: any) => d.api.filter((a: any) => a.method === 'POST' && a.path === PROGRESS_PATH).map((a: any) => a.body)
const API = 'mcp__plugin_50arms_platform__50arms_api'
const CONNECT_TOOL = 'mcp__plugin_50arms_platform__session_connect'
const HIGHER = { outdated: true, mcp: { version: '0.1.646', required: '0.1.660' }, plugin: { version: '0.17.204', required: null } }
// a refusal below an endpoint's floor: the model's call to the dashboard answers it, and the plugin asks for the session's row, whose floors name the release
const REFUSED = JSON.stringify({ ok: false, status: 426, body: { error: 'mcp_outdated', endpoint: 'GET /api/plans/:id', behind: 'mcp', mcp: { have: '0.1.646', need: '0.1.577' }, plugin: null, message: 'update' } })
// a run the module left in $.state before its reload, with a step still working
const RUN = (over: Record<string, unknown>) => ({ release: 'mcp@0.1.648', step: 'update', failed: null, installed: INSTALLED, load: null, retry: null, tried: null, unreported: null, minimum: '0.1.648', busy: true, before: null, idBefore: null, how: 'compact', acted: false, compacted: null, ...over })
// a step that failed, as the run keeps it: the code 50 Arms gets and the words the session is told
const FAILED = (report: string, reason: string) => ({ report, reason })
// what the agent was told of an update that cannot go on
const errorsTold = (d: any): string[] => d.relay.told.filter((t: string) => t.includes('Update error'))
// The plugin's /compact command ends only once its compaction is over, as the engine's does (EV-4016): `compactionComes` ends it
const commandEnds = new Map<unknown, () => void>()
const commandRunsOn = (d: any) => {
  if (commandEnds.has(d.world)) return
  d.world.compactHold = new Promise<void>(resolve => void commandEnds.set(d.world, resolve))
}
// The ready's compaction has started when the compact command ran; the update's last step then waits for the result `session.compact` settles. The engine raises that event itself, a kit fake's `$` cannot, so the test
// raises it here, in time (`answer` false leaves the step waiting and the clock where it is).
// `runs`: how many compactions the session has started by then.
const compactionComes = async ($: any, d: any, answer = true, runs = 1) => {
  if (answer) commandRunsOn(d)
  await d.clock.settle()
  for (let i = 0; i < 6000 && d.compactRuns.length < runs; i++) await d.clock.advance(10)
  if (answer) {
    try {
      await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
    } finally {
      commandEnds.get(d.world)!()
      commandEnds.delete(d.world)
      d.world.compactHold = null
    }
    // the last step reads the result at its next poll
    await d.clock.advance(2000)
    await d.clock.settle()
  }
}
// The conversation starts anew from its finished compaction, which until then counts as under way. A turn a person began runs meanwhile, so the plugin submits no resume prompt of its own and the
// test's next prompt is the first one.
const restarts = async ($: any, d: any) => {
  await $.turn.start(START)
  await $.classic.SessionStart({ source: 'compact', cwd: '/work', session_id: d.world.sessionId, transcript_path: '/work/main.jsonl' } as any)
  await d.clock.settle()
}
// The session's tool list names the server it runs: the old one until the end script has run, then `0.1.648`, unless a test sets it
const newServerListed = (d: any) => {
  let set: string | null = null
  Object.defineProperty(d.world, 'noticeDescription', {
    get: () => set ?? `@50arms/platform-mcp ${scriptRuns(d, 'end-own-server.mjs').length > 0 ? '0.1.648' : '0.1.646'}. Tells the agent about an update.`,
    set: (text: string) => void (set = text),
    configurable: true,
  })
}
// whatever Node each ran on: a script started on another program than the test's answer names gets no answer of its own
const scriptRuns = (d: any, name: string) => d.runCalls.filter((argv: string[]) => String(argv[1]).endsWith(`/scripts/${name}`))

const INSTALL_FAILED = line({ step: 'update', ok: false, detail: 'npm exited 1' }, 1)
// `ms` pass on the wall clock, as over a computer's sleep, and the next look at it comes
const clockPasses = async (d: any, ms: number) => {
  d.suspend(ms)
  await d.clock.advance(INSTALL_TICK_MS)
  await d.clock.settle()
}
// every try of the install that is still to come is made, from the `failed`th that failed
const installTriesPass = async (d: any, failed = 1) => {
  for (let i = failed; i < INSTALL_TRIES_MAX; i++) await clockPasses(d, installWaitMs(i))
}

// the record of installed plugins, which every session on the computer shares, locked for a moment
const LOCKED = line({ ok: false, reason: 'cannot read installed_plugins.json (EBUSY), so the installed plugin\'s scopes are unknown' }, 1)
// what no later try changes
const NO_INSTALL = line({ ok: false, final: true, reason: 'installed_plugins.json lists no install of 50arms@50arms' }, 1)
const NOT_LOADED = line({ ok: false, pending: '0.18.2', reason: 'the session runs plugin 0.18.0, but 0.18.2 is installed at user scope' }, 1)
// the time in which an idle session counts the app's reload as missed, and the next look after it
const missed = async (d: any) => {
  await d.clock.advance(LOAD_SETTLE_MS + LOAD_IDLE_MS + LOAD_TICK_MS)
  await d.clock.settle()
}
// The wait after the last ask passes. Only the wall clock jumps, as over a computer's sleep: the wait is judged by it.
const askWaited = async (d: any) => {
  d.suspend(LOAD_WAITS_TOTAL_MS)
  await missed(d)
}

describe('the update of a session in place', () => {
  // a desktop session whose row lists it behind the floor: the start's own row read starts the update
  // `hostId`: the desktop session id the engine gives the session (null: none)
  async function started($: any, on: any, surface = 'desktop', answers: Record<string, unknown> = {}, before: (d: any) => void = () => {}, compacted: unknown = COMPACTED, hostId: string | null = 'local_test', options: Record<string, unknown> = {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('classic.SessionStart', () => ({}) as any)
    on('session.compact', () => (typeof compacted === 'function' ? compacted() : compacted) as any)
    const d = dashboard(on, { entrypoint: surface === 'desktop' ? 'claude-desktop' : 'cli', env: hostId === null ? {} : { CLAUDE_CODE_HOST_SESSION_ID: hostId }, ...options } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    // the row lists the session behind until the server's end script ran, as the new server's own reads make it current
    Object.defineProperty(d.world, 'clientVersions', { get: () => (scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
    newServerListed(d)
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    d.world.processes['node check-reload.mjs'] = line({ ok: true, version: '0.18.0' })
    d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
    d.world.processes['node end-own-server.mjs'] = line({ ok: true, pid: 321 })
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    for (const [key, value] of Object.entries(answers)) d.world.processes[key] = value as any
    before(d)
    await startSession($, d, surface)
    await d.clock.settle()
    return d
  }
  // the agent's ready: its release in the control file at the turn's end
  async function agreed($: any, d: any, id: string) {
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control(id, 'compact', d.clock.now() + 60_000)
    await $.turn.complete(TURN)
  }
  // ... and the compaction it started
  async function ready($: any, d: any, id = 'ready-1', answer = true) {
    if (answer) commandRunsOn(d)
    await agreed($, d, id)
    await compactionComes($, d, answer)
  }

  test('a row listed behind installs the newest versions and reports `update`, then `waiting` with what was installed; nobody is asked anything', async ($, on) => {
    const d = await started($, on)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    // the session goes on working: no prompt was submitted to it, and nothing else ran
    expect(d.relay.submitted).toEqual([])
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(0)
  })

  // CP-385: Claude Code picks the install a session loads by its project folder, wherever its shell stands
  test('with the shell in another folder, the install and the reload check are made for the project folder', async ($, on) => {
    const d = await started($, on, 'desktop', {}, d => (d.world.cwd = '/elsewhere'))
    expect(scriptRuns(d, 'update-for-restart.mjs').map((argv: string[]) => argv[2])).toEqual([SESSION_ROOT])
    expect(scriptRuns(d, 'check-reload.mjs').map((argv: string[]) => argv[3])).toEqual([SESSION_ROOT])
  })

  // CP-433
  test('on a Node the machine names, every script of the update runs on that Node', async ($, on) => {
    const NODE = '/opt/fifty-arms/bin/node'
    const named = (d: any) => {
      d.world.files[NODE] = ''
      for (const key of Object.keys(d.world.processes)) if (key.startsWith('node ')) d.world.processes[key.replace('node', NODE)] = d.world.processes[key]
    }
    const d = await started($, on, 'desktop', {}, named, COMPACTED, 'local_test', { env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test', FIFTY_ARMS_NODE: NODE } })
    await ready($, d)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    const scripts = d.runCalls.filter((argv: string[]) => String(argv[1]).endsWith('.mjs'))
    expect([...new Set(scripts.map((argv: string[]) => argv[0]))]).toEqual([NODE])
  })

  test('the same release again installs nothing more', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
  })

  test('a terminal session is never updated (only the desktop hosts a session whose server can be replaced under it)', async ($, on) => {
    const d = await started($, on, 'terminal')
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(0)
    expect(progress(d)).toEqual([])
  })

  // CP-357 (PLAN-169 RULE-4): the next ready installs again, so a failed install is no error: nothing is reported failed
  test('a failed install reports no error while the next ready can install again; that ready installs, and its compaction runs alone with no report of its own', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': INSTALL_FAILED })
    expect(progress(d)).toEqual([{ step: 'update' }])
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    expect(progress(d).slice(1)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
  })

  // CP-384: nothing orders a compaction while the install has not succeeded, so a failed install that waited for the next ready left the session behind with nobody told
  test('a failed install is tried again by the idle session itself after a growing wait, with no error, until one succeeds', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': INSTALL_FAILED })
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    await clockPasses(d, installWaitMs(1))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    // the wait after the second failure is longer than the one after the first
    await clockPasses(d, installWaitMs(1))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    await clockPasses(d, installWaitMs(2) - installWaitMs(1))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(3)
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
    expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([])
    expect(d.compactRuns).toHaveLength(0)
  })

  test('an install that fails every time is the update\'s error only once every try is used, and is then not tried again: 50 Arms gets its code, the agent the reason', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': INSTALL_FAILED })
    for (let failed = 1; failed < INSTALL_TRIES_MAX; failed++) {
      expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([])
      await clockPasses(d, installWaitMs(failed))
    }
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(INSTALL_TRIES_MAX)
    expect(progress(d).at(-1)).toEqual({ step: 'update', failed: 'install_failed:1' })
    expect(errorsTold(d)).toEqual([expect.stringContaining('npm exited 1')])
    expect(JSON.stringify(d.api)).not.toContain('npm exited 1')
    await clockPasses(d, installWaitMs(INSTALL_TRIES_MAX))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(INSTALL_TRIES_MAX)
  })

  test('an install that failed for a reason no later try can change is reported at once', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': line({ step: 'update', ok: false, final: true, detail: 'installed_plugins.json lists no install of 50arms@50arms' }, 1) })
    expect(progress(d).at(-1).failed).toBe('install_failed:1')
    expect(errorsTold(d)).toEqual([expect.stringContaining('lists no install')])
    await installTriesPass(d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
  })

  test('a ready replaces the server first: start check, the own-server end, the checks after it; then the compaction, and `done` once it came back', async ($, on) => {
    const d = await started($, on)
    await ready($, d, 'ready-1', false)
    expect(scriptRuns(d, 'check-server-start.mjs')[0]).toEqual(['node', `${ROOT}/scripts/check-server-start.mjs`, ROOT, '0.1.648'])
    // the end names the session's pointer file and its engine's pid (CLAUDE_PID)
    expect(scriptRuns(d, 'end-own-server.mjs')[0]).toEqual(['node', `${ROOT}/scripts/end-own-server.mjs`, `${HOME_DIR}/.config/danxbot/session-hosts/local_test.json`, '4242'])
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact'])
    // the compaction comes back with a result: the update is done
    await compactionComes($, d)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
  })

  test('a row that still names the old versions after the end (it lags the new server) holds nothing: the new server\'s own tool list proves the switch, and the update reports `done`', async ($, on) => {
    const d = await started($, on)
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    await ready($, d)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
  })

  // CP-357 (PLAN-169 RULE-4): a failure is judged from the session's state now. Running the versions it must, the session has no error; behind, its next compaction tries again.
  // CP-378: the stop told the update as its fix, so the update must end it
  test('a kept event queue the plugin cannot read goes with the old server: the relay waits on the new one', async ($, on) => {
    const d = await started($, on, 'desktop', {}, d => d.seedState('relayOutbox', [{ planId: 23, cursor: 'c1', text: 'old shape', urgent: false }]))
    expect(d.relay.server.calls).toHaveLength(0)
    await ready($, d)
    expect(progress(d).at(-1)).toEqual({ step: 'done' })
    expect(d.relay.server.calls.length).toBeGreaterThan(0)
  })

  test('a compaction that was skipped while the session runs the versions it must is no error: the update is `done`', async ($, on) => {
    const d = await started($, on, 'desktop', {}, () => {}, SKIPPED)
    await ready($, d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }, { step: 'server' }, { step: 'compact' }, { step: 'done' }])
  })

  test('a compaction that was skipped while the session is still behind: the failed step is reported and the update starts over, for the next compaction to try again', async ($, on) => {
    const d = await started($, on, 'desktop', {}, () => {}, SKIPPED)
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    await ready($, d)
    const steps = progress(d)
    expect(steps.map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'compact', 'update', 'waiting'])
    expect(steps.filter((b: any) => b.failed !== undefined)).toEqual([{ step: 'compact', failed: 'compaction_failed' }])
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    // that next compaction replaces the server again
    await ready($, d, 'ready-2')
    expect(progress(d).slice(7, 9).map((b: any) => b.step)).toEqual(['server', 'compact'])
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(2)
  })

  test('a start check that fails leaves the old server: nothing is ended, the compaction still runs, the failed step is reported and the update starts over', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': line({ ok: false, reason: 'the new version ended before it answered (exit 3)' }, 1) })
    await ready($, d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(0)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'server', failed: 'server_start_failed:1' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a server that cannot be proven to be the session\'s own is not ended: the compaction runs, the failed step is reported and the update starts over', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node end-own-server.mjs': line({ ok: false, reason: 'the server (process 321) is not proven to be this session\'s own, so none is ended' }, 1) })
    // nothing was ended, so the old server runs on and the row still lists the session behind
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'server', failed: 'server_not_replaced:1' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a tool list that is still the old server\'s, on a row still behind, is reported as a failed step once the checks have been tried for their whole time, and the update starts over; the compaction still runs', async ($, on) => {
    const d = await started($, on)
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.646. Tells the agent about an update.'
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2).map((b: any) => b.step)).toEqual(['server', 'server', 'update', 'waiting'])
    expect(progress(d)[3]).toEqual({ step: 'server', failed: 'server_not_current' })
  })

  test('a server step that fails while the session\'s row says it runs the versions it must ends the update `done`, with no error', async ($, on) => {
    const d = await started($, on)
    // the checks after the end never see the new tool list, while the row already names the new versions
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.646. Tells the agent about an update.'
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'compact' }, { step: 'done' }])
  })

  // CP-387: the engine puts no time limit on a call, so a new server that took a call and never answered it left the step busy for good
  test('a new server that never answers ends the step with no error, the compaction runs, and the next ready replaces the server again, though the row cannot be read before it', async ($, on) => {
    const d = await started($, on)
    const timePasses = async (ms: number) => {
      for (let passed = 0; passed < ms; passed += STEP_READ_TIMEOUT_MS) await d.clock.advance(STEP_READ_TIMEOUT_MS)
      await d.clock.settle()
    }
    d.world.processes['node end-own-server.mjs'] = () => {
      d.world.apiHangs = true
      return line({ ok: true, pid: 321 })
    }
    await agreed($, d, 'ready-1')
    // the checks after the end, the read under way as their time ends, and the read that judges the failure
    await timePasses(AFTER_END_WAIT_MS + 2 * STEP_READ_TIMEOUT_MS)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }])
    // the server started in its place by the next try answers
    d.world.processes['node end-own-server.mjs'] = () => {
      d.world.apiHangs = false
      return line({ ok: true, pid: 322 })
    }
    await agreed($, d, 'ready-2')
    // the old server answers neither the read before the step nor the step's report
    await timePasses(STEP_READ_TIMEOUT_MS + REPORT_TIMEOUT_MS)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(2)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(2)
    expect(d.compactRuns).toHaveLength(2)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'server' }, { step: 'compact' }])
  })

  // CP-389: a ready is a call through the session's own server, which a silent one never carries, so the tries after the first are the session's own
  // `minutes` pass, in steps short enough for the reads' own time limits to run out in turn
  const minutesPass = async (d: any, minutes: number) => {
    for (let passed = 0; passed < minutes * 60_000; passed += STEP_READ_TIMEOUT_MS) await d.clock.advance(STEP_READ_TIMEOUT_MS)
    await d.clock.settle()
  }
  // every server started in the old one's place takes calls and answers none, until the `answersFrom`th
  async function silentServer($: any, on: any, answersFrom = Infinity) {
    const d = await started($, on)
    d.world.processes['node end-own-server.mjs'] = () => {
      d.world.apiHangs = scriptRuns(d, 'end-own-server.mjs').length < answersFrom
      return line({ ok: true, pid: 321 })
    }
    await agreed($, d, 'ready-1')
    return d
  }

  test('a session whose new server never answers replaces it again by itself, with no ready, and the update ends once one answers', async ($, on) => {
    const d = await silentServer($, on, 2)
    await minutesPass(d, 4)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(2)
    // the one compaction the agent agreed to
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).at(-1)).toEqual({ step: 'done' })
    expect(d.toasts.filter((t: string) => t.includes('Update error'))).toEqual([])
  })

  test('a replaced server that answers nothing: the next prompt carries why, though the session\'s row cannot be read', async ($, on) => {
    const d = await silentServer($, on)
    await minutesPass(d, 1.5)
    expect(d.compactRuns).toHaveLength(1)
    const sent = $.prompt.submit({ text: 'what now' })
    await d.clock.advance(STEP_READ_TIMEOUT_MS)
    // what the last check after the end found: the call that got no answer within its limit
    expect(whyIn(((await sent).context ?? []) as string[])).toEqual([expect.stringContaining(`${STEP_READ_TIMEOUT_MS / 1000} s`)])
  })

  test('the session\'s own later try that ends `done` drops the reason untold', async ($, on) => {
    const d = await silentServer($, on, 2)
    await minutesPass(d, 4)
    expect(progress(d).at(-1)).toEqual({ step: 'done' })
    expect(await why($)).toEqual([])
  })

  // CP-389: the report that the update waits is what makes 50 Arms order the compaction
  test('a `waiting` report the dashboard never answered is sent again until it is taken', async ($, on) => {
    const d = await started($, on, 'desktop', {}, d => {
      const report = { method: 'POST', path: PROGRESS_PATH }
      d.world.apiHolds.push({ ...report, hold: Promise.resolve() }, { ...report, hold: new Promise(() => {}) })
    })
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting'])
    await minutesPass(d, 10)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'waiting'])
  })

  // the progress route does not take the reports `refuses` names, for a reason that passes: the session's team agent lapsed for a while
  const reportsRefused = (d: any, refuses: (body: any) => boolean) => {
    const key = `POST ${PROGRESS_PATH}`
    d.world.routeAnswers[key] = (body: any) => (refuses(body) ? { status: 403, body: { error: 'agent_not_held' } } : null)
    return () => void delete d.world.routeAnswers[key]
  }

  test('a `waiting` report the dashboard refuses for a while is sent again until it is taken', async ($, on) => {
    let taken = () => {}
    const d = await started($, on, 'desktop', {}, d => void (taken = reportsRefused(d, body => body.step === 'waiting')))
    await minutesPass(d, 2)
    taken()
    const before = progress(d).length
    await minutesPass(d, 3)
    expect(progress(d).slice(before)).toEqual([{ step: 'waiting', installed: INSTALLED }])
  })

  test('the error of a step with no try left is reported again until the dashboard takes it', async ($, on) => {
    let taken = () => {}
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': NO_INSTALL }, d => void (taken = reportsRefused(d, body => body.failed !== undefined)))
    await minutesPass(d, 2)
    taken()
    const before = progress(d).length
    await minutesPass(d, 3)
    expect(progress(d).slice(before)).toEqual([{ step: 'update', failed: 'install_failed:1' }])
  })

  // the compaction still to come would summarise away what the agent is told before it
  test('a behind session no update step can move on is reported failed, and the agent is told why with the first prompt after the compaction, once, in place of an older reason', async ($, on) => {
    // a desktop session id that names no file: the session's own server can never be named, so no try can replace it
    const d = await started($, on, 'desktop', {}, () => {}, COMPACTED, 'local.test')
    d.stored.set(owedReasonKey('local.test'), { text: 'an older reason', until: CLOCK_START + UPDATE_ORDER_PAUSE_MS })
    await ready($, d)
    await restarts($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(0)
    expect(progress(d).at(-1)).toEqual({ step: 'server', failed: 'server_not_replaced' })
    expect(errorsTold(d)).toEqual([])
    const told = await why($)
    expect(told).toHaveLength(1)
    expect(told[0]).not.toContain('an older reason')
    expect(await why($)).toEqual([])
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
  })

  test('a session with no desktop session id has no place to keep the words, so they are told at once', async ($, on) => {
    const d = await started($, on, 'desktop', {}, () => {}, COMPACTED, null)
    await ready($, d)
    expect(progress(d).at(-1)).toEqual({ step: 'server', failed: 'server_not_replaced' })
    expect(errorsTold(d)).toHaveLength(1)
  })

  // an install that got a server older than the required one is a failed install, never `waiting`
  test('an install below the required version is tried again by the session itself, reports `waiting` only once it got the version, and the next ready updates at once', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': UPDATED_TOO_LOW })
    expect(progress(d)).toEqual([{ step: 'update' }])
    // a compaction made meanwhile runs alone
    await ready($, d, 'ready-1', false)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    // the clock runs, not only the time the plugin reads (clockPasses), so the next ready's release is still open when it comes
    await d.clock.advance(installWaitMs(2) + INSTALL_TICK_MS)
    await d.clock.settle()
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
    expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([])
    await ready($, d, 'ready-2')
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
    expect(d.compactRuns).toHaveLength(2)
    expect(progress(d).map((b: any) => b.step).slice(-3)).toEqual(['server', 'compact', 'done'])
  })

  test('a version npm never has is the update\'s error only once every try is used: `version_not_published`, both versions told to the agent, never `waiting`', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': UPDATED_TOO_LOW })
    for (let failed = 1; failed < INSTALL_TRIES_MAX; failed++) {
      expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([])
      await clockPasses(d, installWaitMs(failed))
    }
    expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([{ step: 'update', failed: 'version_not_published' }])
    expect(progress(d).filter((b: any) => b.step === 'waiting')).toEqual([])
    expect(errorsTold(d)).toEqual([expect.stringMatching(/0\.1\.648.*0\.1\.647/s)])
    await clockPasses(d, installWaitMs(INSTALL_TRIES_MAX))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(INSTALL_TRIES_MAX)
  })

  // ---- why the update still waits ----

  test('after a failed start check, the first prompt after the compaction carries the check\'s words once, and no report to 50 Arms holds them', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await restarts($, d)
    expect(await why($)).toEqual([expect.stringContaining('ended before it answered (exit 3)')])
    expect(await why($)).toEqual([])
    expect(JSON.stringify(d.api)).not.toContain('ended before it answered')
  })

  test('a start check that found a server below the required version reports `version_not_published` before `update`, and tells both versions', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': line({ ok: false, reason: 'the new version 0.1.647 is below the minimum 0.1.648', version: '0.1.647' }, 1) })
    await ready($, d)
    await restarts($, d)
    expect(progress(d).slice(2, 5)).toEqual([{ step: 'server' }, { step: 'server', failed: 'version_not_published' }, { step: 'update' }])
    expect(await why($)).toEqual([expect.stringMatching(/0\.1\.648.*0\.1\.647/s)])
  })

  for (const [what, compacted, options, words] of [
    ['was skipped', SKIPPED, {}, 'held by the handshake'],
    // the kit cannot carry a command's own refusal words
    ['was refused as a command', COMPACTED, { compactRunFails: 'not now' }, ''],
  ] as const) {
    test(`a compaction that ${what} while the session stays behind: the next prompt carries why, once`, async ($, on) => {
      const d = await started($, on, 'desktop', {}, () => {}, compacted, 'local_test', options)
      Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
      await ready($, d, 'ready-1', what === 'was skipped')
      await d.clock.settle()
      expect(progress(d)).toContainEqual({ step: 'compact', failed: 'compaction_failed' })
      expect(await why($)).toEqual([expect.stringContaining(words)])
      expect(await why($)).toEqual([])
    })
  }

  // the words that say why are the dashboard's refusal of the row read, and the engine's of the hook's environment
  for (const [what, breaks, words] of [
    ['the session\'s own row gives no verdict', (d: any) => void (d.world.routeAnswers['GET /api/plan-sessions/me'] = { status: 500, body: { error: 'row_store_down' } }), 'row_store_down'],
    ['a fault comes before the server step is taken', (d: any) => void d.hookEnvFails(), 'the plugin data folder cannot be made'],
  ] as const) {
    test(`a compaction that leaves the update waiting because ${what}: the agent is told why, and no failure is reported`, async ($, on) => {
      const d = await started($, on)
      breaks(d)
      await ready($, d, 'ready-1', false)
      expect(d.compactRuns).toHaveLength(1)
      expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([])
      expect(await why($)).toEqual([expect.stringContaining(words)])
    })
  }

  test('the next ready that succeeds before any prompt entered drops the reason untold', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await restarts($, d)
    d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
    await ready($, d, 'ready-2', false)
    await compactionComes($, d, true, 2)
    await restarts($, d)
    expect(progress(d).at(-1)).toEqual({ step: 'done' })
    expect(await why($)).toEqual([])
  })

  test('a row that says the session runs the required versions drops the reason untold', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await restarts($, d)
    Object.defineProperty(d.world, 'clientVersions', { get: () => CURRENT, configurable: true })
    await ready($, d, 'ready-2', false)
    expect(await why($)).toEqual([])
  })

  test('a prompt that does not enter does not use the reason up', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await restarts($, d)
    d.relay.dropPrompts('not now')
    await $.prompt.submit({ text: 'refused' })
    d.relay.dropPrompts(undefined as any)
    expect(await why($)).toHaveLength(1)
    expect(await why($)).toEqual([])
  })

  test('a prompt that enters while the compaction runs leaves the reason for the first prompt after it', async ($, on) => {
    let finish!: () => void
    const held = new Promise<unknown>(resolve => (finish = () => resolve(COMPACTED)))
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED }, () => {}, held)
    await ready($, d, 'ready-1', false)
    const compaction = $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
    await d.clock.settle()
    expect(await why($)).toEqual([])
    finish()
    await compaction
    await restarts($, d)
    expect(await why($)).toHaveLength(1)
  })

  test('a prompt that enters while the /clear is under way leaves the reason for the first prompt after it', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    let release!: () => void
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control('ready-1', 'clear', d.clock.now() + 60_000)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(await why($)).toEqual([])
    release()
    await d.clock.settle()
    expect(await why($)).toHaveLength(1)
  })

  test('on a plan-connected idle session the plugin\'s own resume prompt after the compaction wakes the agent, and its first tool result carries the reason, once', async ($, on) => {
    on('tool.call', () => ({ result: {}, text: 'done' }) as any)
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await $.classic.SessionStart({ source: 'compact', cwd: '/work', session_id: d.world.sessionId, transcript_path: '/work/main.jsonl' } as any)
    await d.clock.settle()
    expect(d.relay.submitted.filter((t: string) => t.includes(COMPACTED_MARK))).toHaveLength(1)
    // the engine runs no hook of the plugin on the plugin's own prompt
    expect(whyIn(d.relay.promptContexts)).toEqual([])
    expect(await whyInResult($, 'a1')).toEqual([])
    // results that land together: one of them carries it
    expect((await Promise.all([whyInResult($), whyInResult($)])).flat()).toEqual([expect.stringContaining('ended before it answered')])
    expect(await whyInResult($)).toEqual([])
    expect(await why($)).toEqual([])
  })

  test('the plugin\'s own resume prompt after a clear wakes the agent, and its first tool result carries the reason, once', async ($, on) => {
    on('tool.call', () => ({ result: {}, text: 'done' }) as any)
    on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED }, d => (d.world.momentTexts.clear = clearedMoment()), COMPACTED, 'local_test', { stateSteps: true })
    let release!: () => void
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control('ready-1', 'clear', d.clock.now() + 60_000)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(d.world.clearsStarted).toBe(1)
    // the engine's /clear around the plugin's command: the conversation ends, $.state is emptied, the new one starts and the command comes back; the resume prompt comes after its own reads of
    // the dashboard, which take a while
    await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
    d.wipeState()
    d.world.sessionId = CLEARED_SESSION_ID
    d.holdApi(200)
    await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: CLEARED_SESSION_ID, transcript_path: '/work/cleared.jsonl' } as any)
    release()
    const cleared = () => d.relay.submitted.filter((t: string) => t.includes(CLEARED_TEMPLATE.slice(0, CLEARED_TEMPLATE.indexOf('.'))))
    for (let i = 0; i < 100 && cleared().length === 0; i++) {
      await d.clock.advance(100)
      await d.clock.settle()
    }
    expect(cleared()).toHaveLength(1)
    d.holdApi(0)
    expect(await whyInResult($)).toEqual([expect.stringContaining('ended before it answered')])
    expect(await whyInResult($)).toEqual([])
  })

  test('a reason outlives the run: a higher floor read after the failed compaction does not drop it', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await restarts($, d)
    Object.defineProperty(d.world, 'clientVersions', { get: () => HIGHER, configurable: true })
    d.world.processes['node update-for-restart.mjs'] = UPDATED_HIGHER
    await ready($, d, 'ready-2', false)
    // the first install, the one the failed check started over, and the higher version's own
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(3)
    expect(await why($)).toHaveLength(1)
  })

  // the row each new process reads first: a behind one leaves the reason owed, one that says it runs the required versions drops it
  for (const [what, versions, until, told] of [
    ['is told with the first prompt of a new process whose session is behind', BEHIND, UPDATE_ORDER_PAUSE_MS, 1],
    ['is not told by a new process whose session runs the required versions', CURRENT, UPDATE_ORDER_PAUSE_MS, 0],
    ['that has expired is not told', BEHIND, -1, 0],
  ] as const) {
    test(`a stored reason with no update run ${what}`, async ($, on) => {
      const d = await started($, on, 'desktop', {}, d => {
        Object.defineProperty(d.world, 'clientVersions', { get: () => versions, configurable: true })
        d.stored.set(owedReasonKey('local_test'), { text: '[50 ARMS] Update not applied yet: an earlier try.', until: CLOCK_START + until })
      })
      expect(await why($)).toHaveLength(told)
    })
  }

  test('after a reload that found a claimed release not started, a prompt that enters before its compaction has run leaves the reason', async ($, on) => {
    let ran!: () => void
    const d = await started($, on, 'desktop', {}, d => {
      d.world.compactHold = new Promise<void>(resolve => (ran = resolve))
      d.seedState('claimedRelease', { releaseId: 'ready-9', how: 'compact', started: false })
      d.stored.set(owedReasonKey('local_test'), { text: '[50 ARMS] Update not applied yet: an earlier try.', until: CLOCK_START + UPDATE_ORDER_PAUSE_MS })
    })
    expect(d.compactRuns).toHaveLength(1)
    expect(await why($)).toEqual([])
    ran()
    await d.clock.settle()
    expect(await why($)).toHaveLength(1)
  })

  test('a newer reason written while the told prompt enters is kept for the next prompt', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await restarts($, d)
    d.relay.duringPrompt(async () => void d.stored.set(owedReasonKey('local_test'), { text: '[50 ARMS] Update not applied yet: a newer try.', until: CLOCK_START + UPDATE_ORDER_PAUSE_MS }))
    expect(await why($)).toEqual([expect.stringContaining('ended before it answered')])
    d.relay.duringPrompt(async () => {})
    expect(await why($)).toEqual([expect.stringContaining('a newer try')])
  })

  // ---- a store that refuses every call ----

  test('a store that fails when a step fails: the step is still reported and the install started over, and the next prompt still enters', async ($, on) => {
    const d = await started($, on)
    d.world.processes['node check-server-start.mjs'] = () => {
      d.relay.breakStore('the disk is full')
      return CHECK_FAILED
    }
    await ready($, d)
    await restarts($, d)
    expect(progress(d).slice(3)).toEqual([{ step: 'server', failed: 'server_start_failed:1' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    expect(await why($)).toEqual([])
    expect(d.toasts.some((t: string) => t.includes('the disk is full'))).toBe(true)
  })

  test('an error before a compaction, with a store that cannot keep it, is told to the agent at once', async ($, on) => {
    const d = await started($, on, 'desktop', {}, () => {}, COMPACTED, 'local.test')
    d.world.processes['node check-server-start.mjs'] = () => {
      d.relay.breakStore('the disk is full')
      return line({ ok: true, version: '0.1.648', folder: ROOT })
    }
    await ready($, d)
    expect(progress(d).at(-1)).toEqual({ step: 'server', failed: 'server_not_replaced' })
    expect(errorsTold(d)).toHaveLength(1)
  })

  test('a store that fails as the told prompt enters does not stop the prompt', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    await restarts($, d)
    d.relay.duringPrompt(async () => d.relay.breakStore('the disk is full'))
    expect(await why($)).toHaveLength(1)
    expect(d.toasts.some((t: string) => t.includes('the disk is full'))).toBe(true)
  })

  // CP-367: a compaction asked for before the installed plugin is loaded cannot do the update, so `waiting`, which asks for it, is reported only once the session runs that version
  const LOADED = line({ ok: true, version: '0.18.2' })

  test('a session that does not run the installed plugin yet is not reported `waiting`, and a compaction it makes runs alone', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED })
    expect(progress(d)).toEqual([{ step: 'update' }])
    await ready($, d, 'ready-1', false)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
    expect(progress(d)).toEqual([{ step: 'update' }])
  })

  test('an idle session the app did not load the plugin into asks the app again, and is reported `waiting` once it runs that version', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': line({ ok: true }) })
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(0)
    await missed(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toEqual([['node', `${ROOT}/scripts/ask-reload.mjs`, ROOT]])
    d.world.processes['node check-reload.mjs'] = LOADED
    await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(1)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('while a turn runs the app holds its reload back, so nothing is asked however long the turn lasts', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': line({ ok: true }) })
    await $.turn.start(START)
    for (let i = 0; i < 5; i++) await missed(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(0)
  })

  test('a session that is never idle for long asks the app again after two turns ended without the plugin loaded', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': line({ ok: true }) })
    await $.turn.start(START)
    await d.clock.advance(LOAD_SETTLE_MS)
    for (let i = 0; i < 2; i++) {
      await $.turn.complete(TURN)
      await $.turn.start(START)
    }
    await d.clock.advance(LOAD_TICK_MS)
    await d.clock.settle()
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(1)
  })

  test('after an ask the app is not asked again until the wait after it has passed', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': line({ ok: true }) })
    await missed(d)
    await missed(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(1)
    await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(2)
  })

  test('a plugin the app does not load after every ask is the update\'s error, the agent is told both versions, and the session is not asked to compact', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': line({ ok: true }) })
    for (let i = 0; i < LOAD_ASKS_MAX + 2; i++) await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(LOAD_ASKS_MAX)
    const reports = progress(d)
    expect(reports).toHaveLength(2)
    expect(reports[1]).toEqual({ step: 'update', failed: 'plugin_not_loaded' })
    expect(errorsTold(d)).toEqual([expect.stringContaining('runs plugin 0.18.0, but 0.18.2 is installed')])
  })

  // CP-383: the check reads, and the ask rewrites, one file every session on the computer shares
  test('a check that fails for a passing reason is made again, and the session is reported `waiting` as soon as one answers that the plugin is loaded', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': LOCKED })
    expect(progress(d)).toEqual([{ step: 'update' }])
    d.world.processes['node check-reload.mjs'] = LOADED
    await d.clock.advance(LOAD_TICK_MS)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(0)
  })

  test('an ask that fails for a passing reason is one of the tries: the app is asked again after the wait, with no error', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': LOCKED })
    await missed(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(1)
    d.world.processes['node ask-reload.mjs'] = line({ ok: true })
    await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(2)
    d.world.processes['node check-reload.mjs'] = LOADED
    await askWaited(d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('checks and asks that fail every time are the update\'s error only once every try is used', async ($, on) => {
    const timesOut = () => {
      throw new Error('the script timed out')
    }
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': timesOut, 'node ask-reload.mjs': LOCKED })
    while (scriptRuns(d, 'ask-reload.mjs').length < LOAD_ASKS_MAX) {
      expect(progress(d)).toEqual([{ step: 'update' }])
      await askWaited(d)
    }
    for (let i = 0; i < 3; i++) await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(LOAD_ASKS_MAX)
    const reports = progress(d)
    expect(reports).toHaveLength(2)
    expect(reports[1]).toEqual({ step: 'update', failed: 'plugin_not_loaded' })
    expect(errorsTold(d)).toEqual([expect.stringMatching(/the reload check could not run.*EBUSY/s)])
  })

  for (const [what, answers] of [
    ['check', { 'node check-reload.mjs': NO_INSTALL }],
    ['ask', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': NO_INSTALL }],
  ] as const) {
    test(`a reason no later try can change, met by the ${what}, is reported at once`, async ($, on) => {
      const d = await started($, on, 'desktop', answers)
      await missed(d)
      expect(progress(d).at(-1).failed).toBe('plugin_not_loaded')
    expect(errorsTold(d)).toEqual([expect.stringContaining('lists no install')])
    })
  }

  // ---- CP-460: every compaction of the main agent applies the waiting update ----

  const steps = (d: any) => progress(d).map((b: any) => b.step)
  const compacts = ($: any, trigger = 'auto', over: Record<string, unknown> = {}) => $.session.compact({ trigger, messages: TRANSCRIPT, ...over } as any)
  // the engine's own compaction, beneath the plugin's hook: how often it ran
  const engine = (answer: () => unknown = () => COMPACTED) => {
    const ran = { count: 0 }
    return { ran, compacted: () => (ran.count++, answer()) }
  }
  // what a hooked compaction does after it came back (the judgement of its step) runs detached
  const settled = async (d: any) => {
    await d.clock.settle()
    await d.clock.advance(2000)
    await d.clock.settle()
  }
  const heldStartCheck = () => {
    let pass!: () => void
    const held = new Promise<void>(resolve => (pass = resolve))
    return { pass, answer: async () => (await held, line({ ok: true, version: '0.1.648', folder: ROOT })) }
  }

  test('Claude Code\'s own compaction replaces the server before it runs, waits for it, and reports `done`, with no /compact or /clear of the plugin\'s', async ($, on) => {
    const check = heldStartCheck()
    const e = engine()
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': check.answer }, () => {}, e.compacted)
    const compaction = compacts($)
    await settled(d)
    expect(e.ran.count).toBe(0)
    expect(steps(d)).toEqual(['update', 'waiting', 'server'])
    check.pass()
    expect(await compaction).toEqual(COMPACTED)
    await settled(d)
    expect(e.ran.count).toBe(1)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
    expect(steps(d)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    expect(d.compactRuns).toHaveLength(0)
    expect(d.world.clearsStarted).toBe(0)
  })

  test('the person\'s own /compact applies the update, also after a ready whose own /compact failed the start check: the mark of the plugin\'s own is used up by that one event', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    await ready($, d)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(1)
    d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
    await compacts($, 'manual')
    await settled(d)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(2)
    expect(steps(d).slice(-3)).toEqual(['server', 'compact', 'done'])
  })

  test('a /compact of the plugin\'s that ends without a compaction leaves no mark: the person\'s next /compact applies the update', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED })
    // the command ends at once and no `session.compact` event comes, as in a conversation with nothing to compact
    await ready($, d, 'ready-1', false)
    expect(d.compactRuns).toHaveLength(1)
    d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
    await compacts($, 'manual')
    await settled(d)
    expect(steps(d).slice(-3)).toEqual(['server', 'compact', 'done'])
  })

  test('under the handshake, the compaction that passes only because holding it would end the session applies the update', async ($, on) => {
    const e = engine()
    const d = await started($, on, 'desktop', {}, d => (d.world.files[CONTROL_FILE] = control(null)), e.compacted)
    d.world.context = { tokens: 907_000, window: 1_000_000 }
    await compacts($)
    await settled(d)
    expect(e.ran.count).toBe(1)
    expect(steps(d)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
  })

  test('a proposal the gate refuses, a precompute and a sub-agent\'s compaction apply no update', async ($, on) => {
    const e = engine()
    const d = await started($, on, 'desktop', {}, d => (d.world.files[CONTROL_FILE] = control(null)), e.compacted)
    d.world.context = { tokens: 300_000, window: 1_000_000 }
    expect(((await compacts($)) as any).skip).toBeDefined()
    expect(e.ran.count).toBe(0)
    d.world.context = { tokens: 907_000, window: 1_000_000 }
    await compacts($, 'precompute')
    // out of the handshake, a sub-agent's proposal passes
    delete d.world.files[CONTROL_FILE]
    await compacts($, 'auto', { agentId: 'a1' })
    await settled(d)
    expect(e.ran.count).toBe(2)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
    expect(steps(d)).toEqual(['update', 'waiting'])
  })

  test('a start check that fails at a hooked compaction: it runs, the failed step is reported and the update starts over; the next compaction ends `done`', async ($, on) => {
    const e = engine()
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': CHECK_FAILED }, () => {}, e.compacted)
    await compacts($)
    await settled(d)
    expect(e.ran.count).toBe(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'server', failed: 'server_start_failed:1' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
    await compacts($)
    await settled(d)
    expect(steps(d).slice(-3)).toEqual(['server', 'compact', 'done'])
  })

  for (const [what, answer] of [
    ['skips', () => SKIPPED],
    ['throws on', () => { throw new Error('the engine failed') }],
  ] as const) {
    test(`a hooked compaction that the engine ${what}, in a session still behind, reports \`compact\` failed, passes that on and leaves the run free for the next one`, async ($, on) => {
      const e = engine(answer)
      const d = await started($, on, 'desktop', {}, () => {}, e.compacted)
      Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
      const came = await compacts($).then((r: any) => r.skip, () => 'rejected')
      expect(came).toBe(what === 'skips' ? SKIPPED.skip : 'rejected')
      await settled(d)
      expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([{ step: 'compact', failed: 'compaction_failed' }])
      await compacts($).catch(() => {})
      await settled(d)
      expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(2)
    })
  }

  test('a ready after a hooked compaction came back starts its own /compact', async ($, on) => {
    const d = await started($, on)
    await compacts($)
    await settled(d)
    await restarts($, d)
    await $.turn.complete(TURN)
    await ready($, d, 'ready-1', false)
    expect(d.compactRuns).toHaveLength(1)
  })

  test('a ready that arrives while a hooked compaction is held, which the engine then skips, stays waiting and starts its own /compact at the turn\'s end', async ($, on) => {
    const check = heldStartCheck()
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': check.answer }, d => (d.world.files[CONTROL_FILE] = control(null)), SKIPPED)
    d.world.context = { tokens: 907_000, window: 1_000_000 }
    await $.turn.start(START)
    const compaction = compacts($)
    await settled(d)
    d.world.files[CONTROL_FILE] = control('ready-1', 'compact', d.clock.now() + 60_000)
    check.pass()
    await compaction
    await settled(d)
    expect(d.stored.has(usedReleaseKey('local_test', 'ready-1'))).toBe(false)
    await $.turn.complete(TURN)
    await compactionComes($, d, false)
    expect(d.compactRuns).toHaveLength(1)
  })

  testWithStop('a hooked compaction the engine gives up, whose compaction never comes back, leaves the run free: the step is reported failed, and the next compaction applies the update', async ($, on) => {
    const answers = [new Promise(() => {}), COMPACTED]
    const d = await started($, on, 'desktop', {}, () => {}, () => answers.shift())
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    const compaction = compacts($, 'auto', { instructions: STOPPED })
    await d.clock.settle()
    await d.clock.advance(STOPPED_AFTER_MS)
    expect(((await compaction) as any).skip).toBe('stopped')
    await d.clock.advance(COMPACT_RESULT_WAIT_MS + 2000)
    await d.clock.settle()
    expect(progress(d)).toContainEqual({ step: 'compact', failed: 'compaction_failed' })
    await compacts($)
    await settled(d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(2)
    expect(steps(d).at(-1)).toBe('done')
  })

  test('running work never puts the update off: the server is replaced beside a sub-agent and a background command, whose calls are not held', async ($, on) => {
    on('classic.SubagentStart', () => ({}) as any)
    on('tool.call', (_$: any, e: any) => ({ result: { stdout: '', stderr: '', interrupted: false, ...(e.command === 'sleep 99' ? { backgroundTaskId: 'bg1' } : {}) }, text: 'ran' }) as any)
    const check = heldStartCheck()
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': check.answer })
    await $.classic.SubagentStart({ agent_id: 'a1b2c3', agent_type: 'general-purpose' } as any)
    await $.tool.call({ tool: 'Bash', command: 'sleep 99' } as any)
    const compaction = compacts($)
    await settled(d)
    const call: any = await $.tool.call({ tool: API, method: 'GET', path: '/api/plans/23', agentId: 'a1b2c3' } as any)
    expect(call.text).toBe('ran')
    check.pass()
    await compaction
    await settled(d)
    expect(steps(d)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
  })

  for (const mode of ['compact', 'clear'] as const) {
    test(`a \`${mode}\` ready that arrives while a hooked compaction's update runs is spent: no /compact and no /clear then or afterwards`, async ($, on) => {
      const check = heldStartCheck()
      const d = await started($, on, 'desktop', { 'node check-server-start.mjs': check.answer }, d => (d.world.files[CONTROL_FILE] = control(null)))
      d.world.context = { tokens: 907_000, window: 1_000_000 }
      // in a turn, as Claude Code's own compaction is: no idle check starts anything meanwhile
      await $.turn.start(START)
      const compaction = compacts($)
      await settled(d)
      d.world.files[CONTROL_FILE] = control('ready-1', mode, d.clock.now() + 60_000)
      await d.clock.advance(5_000)
      check.pass()
      await compaction
      await restarts($, d)
      await $.turn.complete(TURN)
      await d.clock.advance(10_000)
      expect(d.compactRuns).toHaveLength(0)
      expect(d.world.clearsStarted).toBe(0)
    })

    test(`a \`${mode}\` ready that lands at a turn's end while a hooked compaction is held for the update is spent at once`, async ($, on) => {
      const check = heldStartCheck()
      const d = await started($, on, 'desktop', { 'node check-server-start.mjs': check.answer }, d => (d.world.files[CONTROL_FILE] = control(null)))
      const compaction = compacts($, 'manual')
      await settled(d)
      await $.turn.start(START)
      d.world.files[CONTROL_FILE] = control('ready-1', mode, d.clock.now() + 60_000)
      await $.turn.complete(TURN)
      await d.clock.settle()
      // spent while the compaction is still held
      expect(d.stored.has(usedReleaseKey('local_test', 'ready-1'))).toBe(true)
      check.pass()
      await compaction
      await settled(d)
      await restarts($, d)
      await $.turn.complete(TURN)
      await d.clock.advance(10_000)
      expect(d.compactRuns).toHaveLength(0)
      expect(d.world.clearsStarted).toBe(0)
    })
  }

  test('the /compact a `clear` ready becomes, because a turn began during its update, tries the update once', async ($, on) => {
    let fail!: () => void
    const held = new Promise<void>(resolve => (fail = resolve))
    const e = engine()
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': async () => (await held, CHECK_FAILED) }, () => {}, e.compacted)
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control('ready-1', 'clear', d.clock.now() + 60_000)
    await $.turn.complete(TURN)
    await settled(d)
    await $.turn.start(START)
    fail()
    await compactionComes($, d)
    expect(d.world.clearsStarted).toBe(0)
    expect(d.compactRuns).toHaveLength(1)
    expect(e.ran.count).toBe(1)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(1)
  })

  test('a session that is not behind updates nothing at its ready', async ($, on) => {
    const d = await started($, on)
    Object.defineProperty(d.world, 'clientVersions', { get: () => CURRENT, configurable: true })
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting'])
  })
})

describe('the session\'s root file', () => {
  test('a session start writes `{root, writer}` under the session\'s engine id, as one line, before the other start work, and sweeps the files whose engine has ended', async ($, on) => {
    on('turn.complete', () => ({ text: 'done' }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    await startSession($, d, 'desktop')
    await d.clock.settle()
    const path = rootFilePath('/plugin-data', d.world.sessionId) as string
    expect(parseRootFile(d.world.files[path] as string)).toEqual({ root: ROOT, writer: 4242 })
    expect(scriptRuns(d, 'session-roots.mjs').some((argv: string[]) => argv[2] === 'sweep' && argv[3] === '/plugin-data')).toBe(true)
  })
})

describe('one owner per step (a higher floor read while a step works)', () => {
  async function working($: any, on: any, loaded: unknown = line({ ok: true, version: '0.18.0' })) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => COMPACTED as any)
    on('tool.call', { tool: API }, () => ({ result: {}, text: REFUSED, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    let floors: unknown = BEHIND
    Object.defineProperty(d.world, 'clientVersions', { get: () => (floors === HIGHER ? HIGHER : scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : floors), configurable: true })
    newServerListed(d)
    for (const [key, value] of Object.entries({
      'node update-for-restart.mjs': () => (floors === HIGHER ? UPDATED_HIGHER : UPDATED),
      'node check-reload.mjs': loaded,
      'node check-server-start.mjs': line({ ok: true, version: '0.1.648', folder: ROOT }),
      'node end-own-server.mjs': line({ ok: true, pid: 321 }),
      'node session-roots.mjs': line({ ok: true, removed: [] }),
    })) d.world.processes[key] = value as any
    await startSession($, d, 'desktop')
    await d.clock.settle()
    return { d, raise: () => void (floors = HIGHER) }
  }
  const readRow = async ($: any, d: any) => {
    await $.tool.call({ tool: API, method: 'GET', path: '/api/plans/23' } as any)
    await d.clock.settle()
  }
  // `wait`: the compaction has started and its result is not given yet; `settle`: the clock runs on, no result is given; `answer`: the result is given
  const agentReady = async ($: any, d: any, how: 'wait' | 'settle' | 'answer' = 'answer') => {
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control('ready-1')
    await $.turn.complete(TURN)
    if (how === 'settle') await d.clock.settle()
    else await compactionComes($, d, how === 'answer')
  }

  test('during step `server`: no new run starts, the old run\'s failure is judged on the old run, and the higher floor starts its own install after the step has ended', async ($, on) => {
    const { d, raise } = await working($, on)
    let release!: () => void
    d.world.processHolds.push({ command: `node ${ROOT}/scripts/check-server-start.mjs ${ROOT} 0.1.648`, hold: new Promise<void>(r => (release = r)) })
    await agentReady($, d, 'settle')
    raise()
    await readRow($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    // the tool list stays the old server's, so the checks after the end are tried for their whole time and the step fails
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.646. Tells the agent about an update.'
    release()
    await d.clock.advance(AFTER_END_WAIT_MS + 5000)
    await d.clock.settle()
    // the failure of step `server` is the old run's: the session is behind and the next compaction can try again, so it goes back to `waiting` with no error, and the compaction ran
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'server', 'update', 'waiting'])
    expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([{ step: 'server', failed: 'server_not_current' }])
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    // the step has ended: the next row read starts the higher floor's own run, which nothing of the old one touched
    await readRow($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(3)
    expect(progress(d).slice(6).map((b: any) => b.step)).toEqual(['update', 'waiting'])
  })

  test('while the session waits for the app to load the installed plugin, a higher floor starts its own install at once', async ($, on) => {
    const { d, raise } = await working($, on, NOT_LOADED)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    raise()
    d.world.processes['node check-reload.mjs'] = line({ ok: true, version: '0.18.3' })
    await readRow($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'update', 'waiting'])
    // the wait it took over reports nothing more
    await missed(d)
    expect(progress(d)).toHaveLength(3)
  })

  test('during step `compact`: the old run is done once, and the higher floor then starts its own run, never a second install beside it', async ($, on) => {
    const { d, raise } = await working($, on)
    await agentReady($, d, 'wait')
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact'])
    raise()
    await readRow($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    await compactionComes($, d)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    await readRow($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    expect(progress(d).slice(5).map((b: any) => b.step)).toEqual(['update', 'waiting'])
  })
})

describe('a fault in the last step never leaves the run busy', () => {
  async function ready($: any, on: any) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => COMPACTED as any)
    on('tool.call', { tool: API }, () => ({ result: {}, text: REFUSED, isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    let floors: unknown = BEHIND
    Object.defineProperty(d.world, 'clientVersions', { get: () => (floors === HIGHER ? HIGHER : scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : floors), configurable: true })
    for (const [key, value] of Object.entries({
      'node update-for-restart.mjs': UPDATED,
      'node check-reload.mjs': line({ ok: true, version: '0.18.0' }),
      'node check-server-start.mjs': line({ ok: true, version: '0.1.648', folder: ROOT }),
      'node end-own-server.mjs': line({ ok: true, pid: 321 }),
      'node session-roots.mjs': line({ ok: true, removed: [] }),
    })) d.world.processes[key] = value as any
    await startSession($, d, 'desktop')
    await d.clock.settle()
    return { d, raise: () => void (floors = HIGHER) }
  }
  const agentSaysReady = async ($: any, d: any) => {
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control('ready-1')
    await $.turn.complete(TURN)
    await compactionComes($, d)
  }
  const nextRelease = async ($: any, d: any) => {
    await $.tool.call({ tool: API, method: 'GET', path: '/api/plans/23' } as any)
    await d.clock.settle()
  }

  test('a throw while the last step is judged still ends the step on its own release (judged from the session\'s state: it runs the versions it must, so `done`), and the next release starts', async ($, on) => {
    const { d, raise } = await ready($, on)
    newServerListed(d)
    // the compaction comes back, and the step's own bookkeeping (the delete of its mark in the store) fails
    d.world.storeDeleteFails = 'the store refused the delete'
    await agentSaysReady($, d)
    expect(d.toasts.some((t: string) => t.includes('could not finish the update\'s last step'))).toBe(true)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    // no run is busy: a higher floor starts its own run
    d.world.storeDeleteFails = undefined
    raise()
    await nextRelease($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
  })

  test('a session id that cannot be read after the step began ends the step by the session\'s state (current: `done`), the compaction still runs, and the next release starts', async ($, on) => {
    const { d, raise } = await ready($, on)
    // the tool list is read once the server was replaced: the read after the step began (`compact` takes the id first) is the one refused
    Object.defineProperty(d.world, 'noticeDescription', {
      get: () => {
        d.world.sessionIdFail = { skip: 1, reason: 'the engine could not name the session' }
        return '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
      },
      configurable: true,
    })
    await agentSaysReady($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    raise()
    await nextRelease($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
  })
})

describe('a reload in the middle of an update, and a clear that ended the process', () => {
  const seeded = ($: any, on: any, run: Record<string, unknown>) => startedWith($, on, d => d.seedState('sessionUpdate', run))
  async function startedWith($: any, on: any, before: (d: any) => void) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => COMPACTED as any)
    on('classic.SessionStart', () => ({}) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    d.world.clientVersions = BEHIND
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    d.world.processes['node check-reload.mjs'] = line({ ok: true, version: '0.18.0' })
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    before(d)
    await startSession($, d, 'desktop')
    await d.clock.settle()
    return d
  }

  test('a reload at `update` before the install ended installs again (what is installed is skipped)', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'update', installed: null }))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  // CP-384: the reload another session's install causes ends the module that waited for the next try
  test('a reload while a failed install waits for its next try makes that try when it is due, and the tries before the reload still count', async ($, on) => {
    const lastTry = { tries: INSTALL_TRIES_MAX - 1, at: CLOCK_START + installWaitMs(1) }
    const d = await startedWith($, on, d => {
      d.seedState('sessionUpdate', RUN({ installed: null, how: null, busy: false, failed: FAILED('install_failed:1', 'npm exited 1'), retry: lastTry }))
      d.world.processes['node update-for-restart.mjs'] = INSTALL_FAILED
    })
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(0)
    await clockPasses(d, installWaitMs(1))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    expect(progress(d).at(-1)).toEqual({ step: 'update', failed: 'install_failed:1' })
  })

  test('a reload makes one more try of a failed install that had none left: an install on this computer just worked', async ($, on) => {
    const d = await seeded($, on, RUN({ installed: null, how: null, busy: false, failed: FAILED('install_failed:1', 'npm exited 1'), retry: { tries: INSTALL_TRIES_MAX, at: null } }))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
  })

  // CP-367: this reload is the one the session waited for
  for (const [state, over] of [['waits for', { busy: true }], ['gave up on', { busy: false, failed: FAILED('plugin_not_loaded', 'the session runs plugin 0.18.0') }]] as const) {
    test(`the reload an installed update ${state} reports it \`waiting\`, with no second install`, async ($, on) => {
      const d = await seeded($, on, RUN({ step: 'update', how: null, ...over }))
      expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(0)
      expect(progress(d)).toEqual([{ step: 'waiting', installed: INSTALLED }])
    })
  }

  // each ask reloads the module, so a count or a wait the module kept would start over and the asks would never end
  const askedBefore = ($: any, on: any, load: Record<string, unknown>) =>
    startedWith($, on, d => {
      d.seedState('sessionUpdate', RUN({ step: 'update', how: null, load }))
      d.world.processes['node check-reload.mjs'] = NOT_LOADED
      d.world.processes['node ask-reload.mjs'] = line({ ok: true })
    })

  test('after a reload that did not load the plugin, the wait after the ask before it goes on', async ($, on) => {
    const d = await askedBefore($, on, { version: '0.18.2', asks: 1, askedAt: CLOCK_START })
    await missed(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(0)
    await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(1)
  })

  test('the asks made before a reload that did not load the plugin still count: after the last one the failure is reported', async ($, on) => {
    const d = await askedBefore($, on, { version: '0.18.2', asks: LOAD_ASKS_MAX, askedAt: CLOCK_START })
    await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(0)
    expect(progress(d).map((b: any) => [b.step, typeof b.failed])).toEqual([['update', 'string']])
  })

  test('the asks made for an earlier version do not count for the version installed now', async ($, on) => {
    const d = await askedBefore($, on, { version: '0.18.1', asks: LOAD_ASKS_MAX, askedAt: CLOCK_START })
    await missed(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(1)
    expect(progress(d)).toEqual([])
  })

  test('a reload at `server` reports the failed step, starts the update over and starts the compaction the ready chose, which the earlier module never started', async ($, on) => {
    const d = await startedWith($, on, d => {
      commandRunsOn(d)
      d.seedState('sessionUpdate', RUN({ step: 'server' }))
    })
    expect(progress(d)).toEqual([{ step: 'server', failed: 'unknown' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    // the event of that /compact is the plugin's own: it tries the update no second time (CP-460)
    await compactionComes($, d)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
  })

  test('a prompt entering after the plugin queued the cut-off compaction and before it ran leaves the reason for the first prompt after it', async ($, on) => {
    let ran!: () => void
    const d = await startedWith($, on, d => {
      d.seedState('sessionUpdate', RUN({ step: 'server' }))
      d.world.compactHold = new Promise<void>(resolve => (ran = resolve))
    })
    expect(d.compactRuns).toHaveLength(1)
    expect(await why($)).toEqual([])
    ran()
    await d.clock.settle()
    expect(progress(d)[0]).toEqual({ step: 'server', failed: 'unknown' })
    expect(await why($)).toHaveLength(1)
  })

  for (const [what, clearFails] of [['has ended', undefined], ['was refused', 'the engine said no']] as const) {
    test(`after a reload cut off the server step of a clear, once that /clear ${what} the next prompt carries the reason and a later ready compacts`, async ($, on) => {
      const d = await startedWith($, on, d => {
        d.seedState('sessionUpdate', RUN({ step: 'server', how: 'clear' }))
        d.world.clearFails = clearFails
      })
      expect(d.world.clearsStarted).toBe(1)
      expect(await why($)).toHaveLength(1)
      // a clear gives the conversation a new engine id, and the relay's file stays under the id 50 Arms knows the session by
      const readId = clearFails === undefined ? SESSION_ID : OWN_SESSION.session_id
      const file = `${HOME_DIR}/.config/danxbot/compaction/${readId}.json`
      d.world.files[file] = control(null, 'compact', undefined, readId)
      await $.turn.start(START)
      d.world.files[file] = control('ready-1', 'compact', d.clock.now() + 60_000, readId)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.compactRuns).toHaveLength(1)
    })
  }

  // a failure the session judges again by a try of its own was told before, or still waits to be: it is not owed a second time
  test('a try of the session\'s own that judges the same failure again reports it and owes the agent nothing more', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'server', failed: FAILED('server_not_current', 'the new server answered nothing'), busy: false, how: null, retry: { tries: 1, at: CLOCK_START } }))
    expect(progress(d).slice(0, 2)).toEqual([{ step: 'server', failed: 'server_not_current' }, { step: 'update' }])
    expect(await why($)).toEqual([])
  })

  // CP-354: a reload during step `compact` is no failure by itself: the step is judged by what the compaction or clear came back with, whichever module instance sees it
  const compactionResult = async ($: any, d: any) => {
    await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
    await d.clock.advance(2000)
    await d.clock.settle()
  }

  test('a reload at `compact` after its compaction started reports `done` once that compaction comes back, and starts nothing more', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true }))
    expect(progress(d)).toEqual([])
    await compactionResult($, d)
    expect(progress(d)).toEqual([{ step: 'done' }])
    expect(d.compactRuns).toHaveLength(0)
  })

  test('a reload at `compact` after its compaction already came back reports `done` at once', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true, compacted: { ok: true, reason: null } }))
    expect(progress(d)).toEqual([{ step: 'done' }])
    expect(d.compactRuns).toHaveLength(0)
  })

  // CP-357 (PLAN-169 RULE-4): while the next compaction can try the update again, neither is an error: the behind session goes back to `waiting`, which asks for that compaction
  test('a reload at `compact` whose compaction never comes back, on a behind session, goes back to `waiting` for the next compaction once the wait for it is over, with the failed step reported', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true }))
    await d.clock.advance(COMPACT_RESULT_WAIT_MS + 2000)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'compact', failed: 'compaction_failed' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a reload at `compact` whose compaction came back skipped, on a behind session, goes back to `waiting` for the next compaction, with the failed step reported', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true, compacted: { ok: false, reason: 'the compaction was skipped: held' } }))
    expect(progress(d)).toEqual([{ step: 'compact', failed: 'compaction_failed' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a reload at `compact` whose compaction never comes back, on a session that runs the versions it must, ends the update `done`', async ($, on) => {
    const d = await startedWith($, on, d => {
      d.seedState('sessionUpdate', RUN({ step: 'compact', acted: true }))
      d.world.clientVersions = CURRENT
    })
    await d.clock.advance(COMPACT_RESULT_WAIT_MS + 2000)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'done' }])
  })

  // the reports that clear a failure stored at each step, in the order the progress route takes them
  for (const [step, clears] of [
    ['compact', [{ step: 'done' }]],
    ['server', [{ step: 'compact' }, { step: 'done' }]],
    ['update', [{ step: 'update' }]],
  ] as const) {
    test(`a row read that says the session runs the versions it must clears a failure the update reported at \`${step}\`, and the update ends`, async ($, on) => {
      const d = await startedWith($, on, d => {
        d.seedState('sessionUpdate', RUN({ step, failed: FAILED('unknown', 'an earlier failure'), busy: false }))
        d.world.clientVersions = CURRENT
      })
      expect(progress(d)).toEqual(clears)
      // the update has ended: a ready after it updates nothing
      d.world.files[CONTROL_FILE] = control(null)
      await $.turn.start(START)
      d.world.files[CONTROL_FILE] = control('ready-1')
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(progress(d)).toEqual(clears)
      expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(0)
    })
  }

  test('a row read that says the session runs the versions it must ends an update that waits, with no report; listed behind again, at the same floors too, the session updates again', async ($, on) => {
    const d = await startedWith($, on, d => {
      d.seedState('sessionUpdate', RUN({ step: 'waiting', busy: false }))
      d.world.clientVersions = CURRENT
    })
    expect(progress(d)).toEqual([])
    d.world.clientVersions = BEHIND
    await $.turn.start(START)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a reload at `compact` during its clear reports `done` once the session id changed', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true, how: 'clear', idBefore: OWN_SESSION.session_id }))
    expect(progress(d)).toEqual([])
    d.world.sessionId = 'cleared-session'
    await d.clock.advance(2000)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'done' }])
  })

  test('a reload at `compact` before the compaction started starts the compaction the agent agreed to, and reports `done` once it comes back', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: false }))
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d)).toEqual([])
    await compactionResult($, d)
    expect(progress(d)).toEqual([{ step: 'done' }])
  })

  // CP-460: a compaction Claude Code or the person started is held by the hook, never started by the plugin
  test('a reload while a hooked compaction is held starts nothing of its own: the step is `done` once, when that compaction comes back', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', how: 'hooked', acted: true }))
    await compactionResult($, d)
    expect(progress(d)).toEqual([{ step: 'done' }])
    expect(d.compactRuns).toHaveLength(0)
    expect(d.world.clearsStarted).toBe(0)
  })

  test('a reload while a hooked compaction is held, whose compaction never comes back, reports the failed step and starts nothing', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', how: 'hooked', acted: true }))
    await d.clock.advance(COMPACT_RESULT_WAIT_MS + 2000)
    await d.clock.settle()
    expect(progress(d)[0]).toEqual({ step: 'compact', failed: 'compaction_failed' })
    expect(d.compactRuns).toHaveLength(0)
  })

  for (const [over, reported] of [
    [{ step: 'server' }, [{ step: 'server', failed: 'unknown' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }]],
    [{ step: 'waiting', busy: true }, []],
  ] as const) {
    test(`a reload during a hooked compaction's update at \`${over.step}\` starts no /compact or /clear, and the next compaction applies the update`, async ($, on) => {
      const d = await startedWith($, on, d => {
        Object.defineProperty(d.world, 'clientVersions', { get: () => (scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
        newServerListed(d)
        d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
        d.world.processes['node end-own-server.mjs'] = line({ ok: true, pid: 321 })
        d.seedState('sessionUpdate', RUN({ ...over, how: 'hooked' }))
      })
      expect(d.compactRuns).toHaveLength(0)
      expect(d.world.clearsStarted).toBe(0)
      expect(progress(d)).toEqual(reported)
      await compactionResult($, d)
      expect(progress(d).slice(reported.length).map((b: any) => b.step)).toEqual(['server', 'compact', 'done'])
    })
  }

  test('a reload while the server step is still at `waiting` reports nothing and starts the compaction the agent agreed to', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'waiting', busy: true, how: 'compact' }))
    expect(progress(d)).toEqual([])
    expect(d.compactRuns).toHaveLength(1)
  })

  for (const [what, over, report] of [
    ['that the update waits', { step: 'waiting' }, { step: 'waiting', installed: INSTALLED }],
    ['of a failed server step with no try left', { step: 'server', failed: FAILED('server_not_current', 'no new server'), retry: { tries: SERVER_TRIES_MAX, at: null } }, { step: 'server', failed: 'server_not_current' }],
  ] as const) {
    test(`a reload while the report ${what} was on its way sends it again`, async ($, on) => {
      const d = await seeded($, on, RUN({ ...over, busy: false, how: null, unreported: CLOCK_START }))
      expect(progress(d)[0]).toEqual(report)
    })
  }

  // CP-389: a session whose server answers nothing, with `tries` of its server step used; the tries before a reload count, so the last one is a try away
  const silentAfter = ($: any, on: any, tries: number, over: Record<string, unknown> = {}, answers: Record<string, unknown> = {}) =>
    startedWith($, on, d => {
      newServerListed(d)
      d.world.apiHangs = true
      d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
      d.world.processes['node end-own-server.mjs'] = line({ ok: true, pid: 321 })
      for (const [key, value] of Object.entries(answers)) d.world.processes[key] = value as any
      d.seedState('sessionUpdate', RUN({ step: 'server', failed: FAILED('server_not_current', 'the new server answered nothing'), busy: false, how: null, retry: { tries, at: tries < SERVER_TRIES_MAX ? CLOCK_START : null }, ...over }))
    })
  // the reads of one try run out in turn: its own, its report, the checks after the end, the one that judges it and the report of the error
  const tryPasses = async (d: any) => {
    for (let passed = 0; passed < AFTER_END_WAIT_MS + 6 * STEP_READ_TIMEOUT_MS; passed += STEP_READ_TIMEOUT_MS) await d.clock.advance(STEP_READ_TIMEOUT_MS)
    await d.clock.settle()
  }

  test('the last try of a server that never answers ends in an error shown in the session, to the person and to the agent, once, and no try follows', async ($, on) => {
    const d = await silentAfter($, on, SERVER_TRIES_MAX - 1)
    await tryPasses(d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
    expect(d.toasts.filter((t: string) => t.includes('Update error'))).toHaveLength(1)
    const told = d.relay.told.filter((t: string) => t.includes('Update error'))
    expect(told).toHaveLength(1)
    // no update is coming any more, so the error names what a person can do
    expect(told[0]).not.toContain(UPDATE_FIX)
    await clockPasses(d, 60 * 60_000)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
  })

  // the code 50 Arms gets of each way the last try can fail, the words of which only the session is told
  for (const [what, over, answers, report, reason] of [
    ['the new version does not start', {}, { 'node check-server-start.mjs': line({ ok: false, reason: 'it ended at once: secret.txt' }, 1) }, { step: 'server', failed: 'server_start_failed:1' }, 'secret.txt'],
    ['the old server is not ended', {}, { 'node end-own-server.mjs': line({ ok: false, reason: 'process 321 is not proven' }, 1) }, { step: 'server', failed: 'server_not_replaced:1' }, 'process 321'],
    ['the new server passes no check', {}, {}, { step: 'server', failed: 'server_not_current' }, 'the session\'s own call after the end failed'],
    ['the compaction was skipped', { step: 'compact', failed: null, busy: true, how: 'compact', acted: true, compacted: { ok: false, reason: 'held by the handshake' } }, {}, { step: 'compact', failed: 'compaction_failed' }, 'held by the handshake'],
  ] as const) {
    test(`when ${what}, 50 Arms gets a code and the agent the reason`, async ($, on) => {
      const d = await silentAfter($, on, SERVER_TRIES_MAX - 1, over, answers)
      await tryPasses(d)
      expect(progress(d).find((b: any) => b.failed !== undefined)).toEqual(report)
      expect(errorsTold(d)).toEqual([expect.stringContaining(reason)])
      expect(JSON.stringify(progress(d))).not.toContain(reason)
    })
  }

  test('a session that gave up on a silent server starts its update over, in an idle session too, once the server answers again', async ($, on) => {
    const d = await silentAfter($, on, SERVER_TRIES_MAX)
    await d.clock.advance(STEP_READ_TIMEOUT_MS)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(0)
    // the relay's waits met the same silence
    d.relay.server.script.push(() => ({ deny: 'the server did not answer' }))
    d.relay.server.wake?.()
    await d.clock.settle()
    d.world.apiHangs = false
    d.relay.server.wake?.()
    for (let i = 0; i < 4; i++) await d.clock.advance(STEP_READ_TIMEOUT_MS)
    await d.clock.settle()
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
  })

  test('a reload at `waiting` does nothing', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'waiting', busy: false }))
    expect(progress(d)).toEqual([])
    expect(d.compactRuns).toHaveLength(0)
  })

  // CP-389: the release is spent, and the attempt noted, before the update marks itself busy: a reload in between lost the compaction the agent had agreed to
  describe('a reload after the agent\'s ready was used up and before its compaction started', () => {
    const CLAIM = (over: Record<string, unknown> = {}) => ({ releaseId: 'ready-1', how: 'compact', started: false, ...over })
    const reloaded = ($: any, on: any, run: Record<string, unknown> | null, claim: unknown) =>
      startedWith($, on, d => {
        Object.defineProperty(d.world, 'clientVersions', { get: () => (run === null || scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
        newServerListed(d)
        d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
        d.world.processes['node end-own-server.mjs'] = line({ ok: true, pid: 321 })
        if (run !== null) d.seedState('sessionUpdate', run)
        d.seedState('claimedRelease', claim)
      })

    test('while the update waited, the reloaded module runs the update and the compaction, once', async ($, on) => {
      const d = await reloaded($, on, RUN({ step: 'waiting', busy: false, how: null, tried: { installed: INSTALLED, at: CLOCK_START } }), CLAIM())
      await compactionComes($, d)
      expect(progress(d).map((b: any) => b.step)).toEqual(['server', 'compact', 'done'])
      expect(d.compactRuns).toHaveLength(1)
      // the same release, still in the control file, starts no second one
      d.world.files[CONTROL_FILE] = control('ready-1')
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.compactRuns).toHaveLength(1)
    })

    test('while the server step had just taken the waiting update, the whole update and the compaction run, once', async ($, on) => {
      const d = await reloaded($, on, RUN({ step: 'waiting', busy: true, how: 'compact' }), CLAIM())
      await compactionComes($, d)
      expect(progress(d).map((b: any) => b.step)).toEqual(['server', 'compact', 'done'])
      expect(d.compactRuns).toHaveLength(1)
    })

    test('while the update still installed, the compaction runs once', async ($, on) => {
      const d = await reloaded($, on, RUN({ step: 'update', installed: null, how: null }), CLAIM())
      await d.clock.settle()
      expect(d.compactRuns).toHaveLength(1)
    })

    test('in a session with no update the compaction runs', async ($, on) => {
      const d = await reloaded($, on, null, CLAIM())
      expect(d.compactRuns).toHaveLength(1)
    })

    test('during step `server` the compaction runs once, though both the step and the claim owe it', async ($, on) => {
      const d = await reloaded($, on, RUN({ step: 'server' }), CLAIM())
      await d.clock.advance(10_000)
      await d.clock.settle()
      expect(d.compactRuns).toHaveLength(1)
    })

    // CP-460: its `session.compact` event is the plugin's own, so the failed start check is not run again
    test('the /compact owed after a reload does not try the update a second time', async ($, on) => {
      const d = await startedWith($, on, d => {
        commandRunsOn(d)
        d.world.processes['node check-server-start.mjs'] = CHECK_FAILED
        d.seedState('sessionUpdate', RUN({ step: 'waiting', busy: false, how: null }))
        d.seedState('claimedRelease', CLAIM())
      })
      await compactionComes($, d)
      expect(d.compactRuns).toHaveLength(1)
      expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(1)
    })

    test('a claim whose compaction had started starts nothing', async ($, on) => {
      const d = await reloaded($, on, RUN({ step: 'waiting', busy: false, how: null }), CLAIM({ started: true }))
      expect(d.compactRuns).toHaveLength(0)
      expect(progress(d)).toEqual([])
    })
  })

  test('the first start of a new process reports `done` from the mark a clear that ended the old process left, once; an expired mark reports nothing', async ($, on) => {
    const d = await startedWith($, on, d => {
      // a row with no verdict, so nothing but the mark's own handling can drop the reason
      d.world.clientVersions = undefined
      d.stored.set(updateMarkKey('local_test'), { release: 'mcp@0.1.648', at: CLOCK_START, until: CLOCK_START + 600_000 })
      d.stored.set(owedReasonKey('local_test'), { text: '[50 ARMS] Update not applied yet: an earlier try.', until: CLOCK_START + UPDATE_ORDER_PAUSE_MS })
    })
    await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' } as any)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'done' }])
    expect(d.stored.has(updateMarkKey('local_test'))).toBe(false)
    expect(await why($)).toEqual([])
  })

  test('an expired mark reports nothing', async ($, on) => {
    const d = await startedWith($, on, d => {
      d.world.clientVersions = CURRENT
      d.stored.set(updateMarkKey('local_test'), { release: 'mcp@0.1.648', at: 1, until: 2 })
    })
    await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' } as any)
    await d.clock.settle()
    expect(progress(d)).toEqual([])
  })
})

describe('the update before a clear the agent chose', () => {
  test('a ready with `clear` replaces the server, clears the session, and reports `done` once the session id changed', async ($, on) => {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('classic.SessionStart', () => ({}) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    // a row that lags the new server, so no row read drops the reason below
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    newServerListed(d)
    for (const [key, value] of Object.entries({
      'node update-for-restart.mjs': UPDATED,
      'node check-reload.mjs': line({ ok: true, version: '0.18.0' }),
      'node check-server-start.mjs': line({ ok: true, version: '0.1.648', folder: ROOT }),
      'node end-own-server.mjs': line({ ok: true, pid: 321 }),
      'node session-roots.mjs': line({ ok: true, removed: [] }),
    })) d.world.processes[key] = value as any
    await startSession($, d, 'desktop')
    await d.clock.settle()
    // a reason an earlier try left: the clear can end the process, so it is gone before the clear runs
    d.stored.set(owedReasonKey('local_test'), { text: 'an earlier try', until: CLOCK_START + UPDATE_ORDER_PAUSE_MS })
    let release!: () => void
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    d.world.files[CONTROL_FILE] = control(null, 'clear')
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control('ready-1', 'clear')
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(d.world.clearsStarted).toBe(1)
    expect(d.stored.has(owedReasonKey('local_test'))).toBe(false)
    release()
    await d.clock.settle()
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    expect(d.clearRuns).toHaveLength(1)
    expect(d.compactRuns).toHaveLength(0)
    // the mark the clear needed is gone once the step was judged
    expect(d.stored.has(updateMarkKey('local_test'))).toBe(false)
  })
})

describe('the root file at a session id change and at the end of the process', () => {
  async function started($: any, on: any) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
    // the test engine lets a hook beneath the plugins answer session.load only with `{ skip }`: it has no conversation to resolve an id from, so the write for a resolved id is out of its reach
    on('session.load', () => ({ skip: 'no conversation to load' }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop' } as any)
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    await startSession($, d, 'desktop')
    await d.clock.settle()
    return d
  }

  test('a swap that resolves no id writes no root file and never vetoes the swap: the answer goes through as it came', async ($, on) => {
    const d = await started($, on)
    const rootFiles = () => Object.keys(d.world.files).filter(f => f.includes('session-roots'))
    const before = rootFiles().length
    expect(await $.session.load({} as any)).toEqual({ skip: 'no conversation to load' })
    expect(rootFiles()).toHaveLength(before)
  })

  test('a session end that ends the process drops its own engine\'s files first; a /clear or a /resume drops none', async ($, on) => {
    const d = await started($, on)
    await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
    await $.session.end({ reason: 'resume', sessionId: d.world.sessionId } as any)
    const drops = () => scriptRuns(d, 'session-roots.mjs').filter((argv: string[]) => argv[2] === 'drop')
    expect(drops()).toHaveLength(0)
    await $.session.end({ reason: 'prompt_input_exit', sessionId: d.world.sessionId } as any)
    expect(drops()).toEqual([['node', `${ROOT}/scripts/session-roots.mjs`, 'drop', '/plugin-data', '4242']])
  })
})


// A session whose platform MCP server is below the event stream's floor: the stream stops its relay, so neither the dashboard's request to compact for the update nor the compaction's
// release can reach it. The plugin tells the agent the update is ready, from the bundle's `session.update_ready`, and takes the release from the answer to the agent's own ready call.
describe('a session whose server the event stream refused', () => {
  const READY_TEMPLATE = 'Your update is ready.{{slot:notice_label}} say ready on {{slot:ready_path}} and compact now.'
  const READY_TEXT = `Your update is ready.${UPDATE_READY_SLOTS.notice_label} say ready on ${UPDATE_READY_SLOTS.ready_path} and compact now.`
  // the old server's own stop words, as it passes them on
  const OLD_SERVER_STOP = { reason: 'mcp_outdated', detail: "the dashboard's event stream needs 0.1.812 or newer", fix: 'restart this Claude Code session, or reconnect its platform server in /mcp, to install the current version' }
  const READY_RELEASE = (releaseId: string, mode = 'compact', expiresAt = CLOCK_START + 60_000) => ({ release_id: releaseId, release_mode: mode, release_expires_at: new Date(expiresAt).toISOString() })
  const readyAnswer = (body: Record<string, unknown>) => JSON.stringify({ ok: true, status: 200, body })

  // `install` gates the install's answer: a promise the test settles when the install may finish
  // `readyReply` answers the agent's ready call as the dashboard does at that moment (read at each call); else `readyBody`, accepted
  // `versions` answers the session's row in place of the one above
  async function refusedSession($: any, on: any, options: { versions?: () => unknown; install?: Promise<unknown>; installFails?: boolean; noHandshake?: boolean; stopped?: boolean; readyBody?: Record<string, unknown>; readyReply?: () => string } = {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => COMPACTED as any)
    on('tool.call', { tool: API }, (_$: any, e: any) => (e.path === '/api/plan-sessions/me/compaction-ready' ? ({ result: {}, text: options.readyReply?.() ?? readyAnswer(options.readyBody ?? {}), isError: false } as any) : undefined))
    // the model's own connect to the plan the session holds
    on('tool.call', { tool: CONNECT_TOOL }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'A plan' } } }), isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    Object.defineProperty(d.world, 'clientVersions', { get: () => (scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
    newServerListed(d)
    if (options.versions !== undefined) Object.defineProperty(d.world, 'clientVersions', { get: options.versions, configurable: true })
    d.world.bundle.events[UPDATE_READY_EVENT] = bundleEvent(UPDATE_READY_EVENT, [READY_TEMPLATE], { id: 9100, slots: ['notice_label', 'ready_path'], hookSlots: ['notice_label', 'ready_path'], mechanism: 'plugin.prompt' })
    d.world.processes['node update-for-restart.mjs'] = options.installFails === true ? INSTALL_FAILED : options.install === undefined ? UPDATED : () => options.install!.then(() => UPDATED)
    if (options.noHandshake === true) d.world.files[CONTROL_FILE] = control(null).replace(/"control":\{.*\}\}$/, '"control":null}')
    d.world.processes['node check-reload.mjs'] = line({ ok: true, version: '0.18.0' })
    d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: ROOT })
    d.world.processes['node end-own-server.mjs'] = line({ ok: true, pid: 321 })
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    if (options.stopped === true) d.relay.server.stopped = OLD_SERVER_STOP
    await startSession($, d, 'desktop')
    await d.clock.settle()
    return d
  }
  const noticesTold = (d: any) => d.relay.submitted.filter((t: string) => t.includes(READY_TEXT))
  const everythingToldOf = (d: any) => [...d.relay.submitted, ...d.relay.told].join('\n')

  test('the stop of an outdated server while the update waits tells the agent the update is ready, once, and never to restart or reconnect', async ($, on) => {
    const d = await refusedSession($, on)
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
    d.relay.server.stopped = OLD_SERVER_STOP
    d.relay.push({ cursor: 'c1', text: 'wake the wait' })
    await d.clock.settle()
    expect(noticesTold(d)).toHaveLength(1)
    expect(everythingToldOf(d)).not.toContain('/mcp')
    expect(everythingToldOf(d)).not.toContain('events stopped')
    await d.clock.advance(120_000)
    expect(noticesTold(d)).toHaveLength(1)
  })

  // The wait under way ends with no event, as its time runs out, and the stream stops at the next one: no event means no refresh of the session's row, as in an idle session
  const streamStops = async (d: any, stopped: Record<string, unknown> = OLD_SERVER_STOP) => {
    d.relay.server.stopped = stopped
    d.relay.server.wake?.()
    await d.clock.advance(10_000)
    await d.clock.settle()
  }

  // CP-389: a release that raises the stream's floor stops the stream of an idle session before anything else tells the session that it is behind
  test('a stop that is the first the idle session hears of a new version starts the update at once, and the agent is told only that it is ready', async ($, on) => {
    let versions = CURRENT as unknown
    const d = await refusedSession($, on, { versions: () => versions })
    versions = BEHIND
    await streamStops(d)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    expect(noticesTold(d)).toHaveLength(1)
    expect(everythingToldOf(d)).not.toContain('/mcp')
    expect(everythingToldOf(d)).not.toContain('events stopped')
  })

  test('a stop whose session row cannot be read asks for it again by itself, and the agent is told nothing of a restart meanwhile', async ($, on) => {
    let versions = CURRENT as unknown
    const d = await refusedSession($, on, { versions: () => versions })
    versions = BEHIND
    d.world.apiHangs = true
    await streamStops(d)
    for (let i = 0; i < 6; i++) await d.clock.advance(STEP_READ_TIMEOUT_MS)
    expect(progress(d)).toEqual([])
    d.world.apiHangs = false
    for (let i = 0; i < 12; i++) await d.clock.advance(STEP_READ_TIMEOUT_MS)
    await d.clock.settle()
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
    expect(noticesTold(d)).toHaveLength(1)
    expect(everythingToldOf(d)).not.toContain('/mcp')
  })

  // CP-389: the session's server was started again on the new version while its update waited, so no update is left to fix a later fault of it
  const FAULT = { reason: 'relay_failed', detail: 'the relay of this server failed', fix: 'reconnect its platform server in /mcp' }
  for (const [how, hangs] of [['its row says so', false], ['only its tool list says so, the server answering nothing', true]] as const) {
    test(`a fault of the server in a session that came up on the required versions while its update waited gets its own fix, never the update's (${how})`, async ($, on) => {
      let versions = BEHIND as unknown
      const d = await refusedSession($, on, { versions: () => versions })
      expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
      versions = CURRENT
      d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
      d.world.apiHangs = hangs
      await streamStops(d, FAULT)
      for (let i = 0; i < 3; i++) await d.clock.advance(STEP_READ_TIMEOUT_MS)
      await d.clock.settle()
      expect(d.relay.told.join('\n')).toContain(FAULT.fix)
      expect(everythingToldOf(d)).not.toContain(UPDATE_FIX)
    })
  }

  // EV-1483: the agent's ready came before the dashboard had asked for the compaction and was refused; the notice, told once per stop, was then never told again while the
  // dashboard asked 14 times. The notice's own text says it comes again on every turn until the update is applied.
  test('a ready the dashboard refused does not use the notice up: each turn the session begins tells it again, once, until a ready is accepted', async ($, on) => {
    let reply = JSON.stringify({ ok: false, status: 409, body: { error: 'compaction_not_enabled' } })
    const d = await refusedSession($, on, { stopped: true, readyReply: () => reply })
    expect(noticesTold(d)).toHaveLength(1)
    // the agent says ready before the dashboard has asked: refused, and its turn ends
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    await $.turn.complete(TURN)
    await d.clock.advance(120_000)
    expect(noticesTold(d)).toHaveLength(1)
    // the next turn the session begins (another session's message, a person's, a finished sub-agent's notice) is told the notice again, once
    await $.prompt.submit({ text: 'a message from another session' })
    await d.clock.settle()
    expect(noticesTold(d)).toHaveLength(2)
    await d.clock.advance(120_000)
    expect(noticesTold(d)).toHaveLength(2)
    expect(everythingToldOf(d)).not.toContain('/mcp')
    // the ready accepted: no turn tells it again, and the update runs to its end (the release lasts ten minutes from the answer, as the dashboard's does)
    reply = readyAnswer(READY_RELEASE('rel-9', 'compact', d.clock.now() + 600_000))
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    await $.prompt.submit({ text: 'a person asks something meanwhile' })
    await d.clock.settle()
    expect(noticesTold(d)).toHaveLength(2)
    await $.turn.complete(TURN)
    await compactionComes($, d)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    await $.prompt.submit({ text: 'after the update' })
    await d.clock.settle()
    expect(noticesTold(d)).toHaveLength(2)
  })

  // the agent's accepted ready on a session whose new version does not start: the compaction runs and leaves the update waiting
  async function compactedForNothing($: any, on: any) {
    const ready = { answer: '' }
    const d = await refusedSession($, on, { stopped: true, readyReply: () => ready.answer })
    d.world.processes['node check-server-start.mjs'] = line({ ok: false, reason: 'the new version ended before it answered (exit 3)' }, 1)
    ready.answer = readyAnswer(READY_RELEASE('rel-9', 'compact', d.clock.now() + 600_000))
    commandRunsOn(d)
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    await $.turn.complete(TURN)
    await compactionComes($, d)
    expect(d.compactRuns).toHaveLength(1)
    return d
  }
  const nextTurn = async ($: any, d: any) => {
    await $.prompt.submit({ text: 'a message from another session' })
    await d.clock.settle()
  }

  test('a compaction that left the update waiting is not ordered again on the next turns, until the pause after it has passed', async ($, on) => {
    const d = await compactedForNothing($, on)
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
    expect(noticesTold(d)).toHaveLength(1)
    await nextTurn($, d)
    expect(noticesTold(d)).toHaveLength(1)
    d.suspend(UPDATE_ORDER_PAUSE_MS)
    await nextTurn($, d)
    expect(noticesTold(d)).toHaveLength(2)
  })

  // CP-389: a reload ends the module that carries the notice, and nothing else tells an idle session whose stream is stopped
  test('the notice counts as told only once it was handed to the session', async ($, on) => {
    const d = await refusedSession($, on)
    let enteredByThen = -1
    d.beforeWriteWhere('outdatedStop', (stop: any) => stop?.told === true, async () => void (enteredByThen = noticesTold(d).length))
    await streamStops(d)
    expect(enteredByThen).toBe(1)
  })

  test('a notice whose prompt Claude Code keeps for later is told once, and the next install\'s is told again in the same idle session', async ($, on) => {
    let versions = BEHIND as unknown
    const d = await refusedSession($, on, { stopped: true, versions: () => versions })
    expect(noticesTold(d)).toHaveLength(1)
    await d.clock.advance(120_000)
    expect(noticesTold(d)).toHaveLength(1)
    // a higher version is required while the update waits, and a connect reads the session's row
    versions = HIGHER
    d.world.processes['node update-for-restart.mjs'] = UPDATED_HIGHER
    await $.tool.call({ tool: CONNECT_TOOL, target: 'PLAN-23' } as any)
    await d.clock.settle()
    expect(progress(d).filter((b: any) => b.step === 'waiting')).toHaveLength(2)
    expect(noticesTold(d)).toHaveLength(2)
  })

  test('a notice Claude Code refuses stays owed and is sent again after a growing wait, until it enters', async ($, on) => {
    const d = await refusedSession($, on)
    const sent = () => d.relay.attempts.filter((a: any) => a.text.includes(READY_TEXT)).length
    d.relay.dropPrompts('not now')
    await streamStops(d)
    await d.clock.advance(50_000)
    expect(sent()).toBe(1)
    for (let i = 0; i < 4; i++) await d.clock.advance(10_000)
    expect(sent()).toBe(2)
    d.relay.dropPrompts(undefined)
    for (let i = 0; i < 12; i++) await d.clock.advance(10_000)
    expect(noticesTold(d)).toHaveLength(1)
    expect(sent()).toBe(3)
  })

  test('a dashboard slow to take the `waiting` report brings no second notice: the idle check may tell it meanwhile', async ($, on) => {
    let finish = () => {}
    const d = await refusedSession($, on, { stopped: true, install: new Promise<void>(resolve => void (finish = resolve)) })
    d.world.files[CONTROL_FILE] = control(null)
    // a turn's end arms the idle check
    await $.turn.start(START)
    await $.turn.complete(TURN)
    d.world.apiHolds.push({ method: 'POST', path: PROGRESS_PATH, hold: new Promise(() => {}) })
    finish()
    for (let i = 0; i < 10; i++) await d.clock.advance(5_000)
    await d.clock.settle()
    expect(progress(d).some((b: any) => b.step === 'waiting')).toBe(true)
    expect(noticesTold(d)).toHaveLength(1)
  })

  test('an idle session whose install had failed for good is told its update is ready once a later install succeeds', async ($, on) => {
    const ready = { answer: '' }
    const d = await refusedSession($, on, { stopped: true, installFails: true, versions: () => BEHIND, readyReply: () => ready.answer })
    await installTriesPass(d)
    expect(d.relay.told.join('\n')).toContain('events stopped')
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    // a ready makes one more try of the install (its release outlasts the hours the tries took on the wall clock)
    ready.answer = readyAnswer(READY_RELEASE('rel-9', 'compact', d.clock.now() + 24 * 60 * 60_000))
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    await $.turn.complete(TURN)
    await d.clock.advance(10_000)
    await d.clock.settle()
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
    expect(noticesTold(d)).toHaveLength(1)
  })

  // CP-389: an idle session begins no turn, so nothing told it once the pause had passed
  test('an idle session is told again once the pause after a compaction that left the update waiting has passed', async ($, on) => {
    const d = await compactedForNothing($, on)
    await d.clock.advance(60_000)
    expect(noticesTold(d)).toHaveLength(1)
    d.suspend(UPDATE_ORDER_PAUSE_MS)
    await d.clock.advance(60_000)
    await d.clock.settle()
    expect(noticesTold(d)).toHaveLength(2)
  })

  // EV-1483: each update-ready prompt carried the notice twice: every stop of a restarted relay claimed the notice again while the one before it still waited to enter
  test('the relay stopped again before the next turn tells no second notice', async ($, on) => {
    const d = await refusedSession($, on, { stopped: true })
    expect(noticesTold(d)).toHaveLength(1)
    // the model's own connect starts the relay again, and the stream stops it again
    await $.turn.start(START)
    await $.tool.call({ tool: CONNECT_TOOL, target: 'PLAN-23' } as any)
    await d.clock.settle()
    expect(d.relay.server.calls.length).toBeGreaterThan(1)
    expect(noticesTold(d)).toHaveLength(1)
  })

  test('a server refused before its update was installed is told as soon as the install finishes, and nothing before', async ($, on) => {
    let finish = () => {}
    const d = await refusedSession($, on, { stopped: true, install: new Promise<void>(resolve => void (finish = resolve)) })
    await d.clock.advance(5000)
    expect(progress(d)).toEqual([{ step: 'update' }])
    expect(noticesTold(d)).toHaveLength(0)
    expect(everythingToldOf(d)).not.toContain('/mcp')
    finish()
    await d.clock.settle()
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
    expect(noticesTold(d)).toHaveLength(1)
    expect(everythingToldOf(d)).not.toContain('/mcp')
  })

  test('a session whose install failed is told nothing while a try is still to come, and the stop in the server\'s own words once every try is used', async ($, on) => {
    const d = await refusedSession($, on, { stopped: true, installFails: true })
    expect(d.relay.told.join('\n')).not.toContain('events stopped')
    await installTriesPass(d)
    expect(noticesTold(d)).toHaveLength(0)
    expect(d.relay.told.join('\n')).toContain('events stopped')
  })

  // CP-343 (PBLM-7550): no session is left out for its compaction state; its ready is answered with a release like any other's
  test('a session under no compaction handshake is told the update is ready, and its ready runs the update and the compaction', async ($, on) => {
    const d = await refusedSession($, on, { stopped: true, noHandshake: true, readyBody: READY_RELEASE('rel-9') })
    expect(noticesTold(d)).toHaveLength(1)
    expect(everythingToldOf(d)).not.toContain('/mcp')
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    await $.turn.complete(TURN)
    await compactionComes($, d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
  })

  test('the ready call\'s answer carries the release while the stream is stopped: the server is replaced, the compaction runs and the update is done, as for any session', async ($, on) => {
    const d = await refusedSession($, on, { stopped: true, readyBody: READY_RELEASE('rel-9') })
    expect(noticesTold(d)).toHaveLength(1)
    // the agent says ready; no control file has a release, the stream being down
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    await $.turn.complete(TURN)
    await compactionComes($, d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    // the same release arriving later in the control file is never spent twice
    d.world.files[CONTROL_FILE] = control('rel-9')
    await $.turn.start(START)
    await $.turn.complete(TURN)
    await d.clock.advance(10_000)
    expect(d.compactRuns).toHaveLength(1)
  })

  test('the relay waits on the new server as soon as the old one has ended, before the checks after the end pass, so the new server keeps the session alive while they run', async ($, on) => {
    const d = await refusedSession($, on, { stopped: true, readyBody: READY_RELEASE('rel-9') })
    let waitsAtEnd = -1
    d.world.processes['node end-own-server.mjs'] = async () => {
      // the new server serves the event stream; its tool list is not announced yet, so the checks after the end do not pass
      d.relay.server.stopped = null
      d.world.noticeDescription = '@50arms/platform-mcp 0.1.646. Tells the agent about an update.'
      waitsAtEnd = d.relay.server.calls.length
      return line({ ok: true, pid: 321 })
    }
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    await $.turn.complete(TURN)
    await d.clock.advance(10_000)
    expect(progress(d).at(-1)).toEqual({ step: 'server' })
    expect(waitsAtEnd).toBeGreaterThanOrEqual(0)
    expect(d.relay.server.calls.length).toBeGreaterThan(waitsAtEnd)
    // the new server's tool list is announced: the checks pass and the update goes on to the end
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
    await compactionComes($, d)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
  })

  // CP-343: the answer's release is acted on while the stream runs too, and the stream's copy of the same id is the same release
  test('a ready answer with a release while the stream runs runs the update and one compaction, its stream copy spent with it', async ($, on) => {
    const d = await refusedSession($, on, { readyBody: READY_RELEASE('rel-9') })
    await $.turn.start(START)
    await $.tool.call({ tool: API, method: 'POST', path: UPDATE_READY_SLOTS.ready_path } as any)
    d.world.files[CONTROL_FILE] = control('rel-9')
    await $.turn.complete(TURN)
    await compactionComes($, d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
    await $.turn.start(START)
    await $.turn.complete(TURN)
    await d.clock.advance(10_000)
    expect(d.compactRuns).toHaveLength(1)
  })
})
