import "./run-tests-with-npm-test.generated"
// CP-241 (PLAN-169): a desktop session's update in place onto a new version, as the engine runs the hooks. The session's own row read (GET /api/plan-sessions/me) saying the
// Upgrade required toast lists it starts it once per release (a 426 refusal asks for that read), on a desktop session only: the newest plugin and platform MCP are installed in the
// background and `waiting` is reported. At the agent's ready the server is replaced first (the start check, the own-server end, the checks after it), then the
// compaction runs and `done` follows once it came back. Whatever goes wrong, the compaction runs. The root file of the session is written at its start.
import { describe, expect } from 'claude-code/testing'

import { AFTER_END_WAIT_MS, COMPACT_RESULT_POLL_MS, COMPACT_RESULT_WAIT_MS, INSTALL_TICK_MS, INSTALL_TRIES_MAX, LOAD_ASKS_MAX, LOAD_IDLE_MS, LOAD_SETTLE_MS, LOAD_TICK_MS, LOAD_WAITS_TOTAL_MS, PROGRESS_PATH, REPORT_TIMEOUT_MS, STEP_READ_TIMEOUT_MS, UPDATE_ORDER_PAUSE_MS, installWaitMs, parseRootFile, rootFilePath, updateMarkKey } from '../hooks/update/session-update'
import { UPDATE_READY_EVENT, UPDATE_READY_SLOTS } from '../hooks/update/session-update'
import { CLOCK_START, HOME_DIR, OWN_SESSION, SESSION_ROOT, bundleEvent, dashboard, startSession, test } from './plan-kit'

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

const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const CURRENT = { outdated: false, mcp: { version: '0.1.648', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const control = (releaseId: string | null, mode = 'compact', untilMs = CLOCK_START + 60_000) =>
  JSON.stringify({ v: 1, sessionId: OWN_SESSION.session_id, askedAt: null, control: { floorTokens: 250_000, passAtTokens: 907_000, windowTokens: 1_000_000, releaseUntilMs: releaseId === null ? null : untilMs, releaseId, mode, agents: {}, valves: {} } })

const progress = (d: any) => d.api.filter((a: any) => a.method === 'POST' && a.path === PROGRESS_PATH).map((a: any) => a.body)
const API = 'mcp__plugin_50arms_platform__50arms_api'
const CONNECT_TOOL = 'mcp__plugin_50arms_platform__session_connect'
const HIGHER = { outdated: true, mcp: { version: '0.1.646', required: '0.1.660' }, plugin: { version: '0.17.204', required: null } }
// a refusal below an endpoint's floor: the model's call to the dashboard answers it, and the plugin asks for the session's row, whose floors name the release
const REFUSED = JSON.stringify({ ok: false, status: 426, body: { error: 'mcp_outdated', endpoint: 'GET /api/plans/:id', behind: 'mcp', mcp: { have: '0.1.646', need: '0.1.577' }, plugin: null, message: 'update' } })
// a run the module of an earlier plugin version left in $.state with a step still working
const RUN = (over: Record<string, unknown>) => ({ release: 'mcp@0.1.648', step: 'update', failed: null, installed: INSTALLED, load: null, retry: null, tried: null, minimum: '0.1.648', busy: true, before: null, idBefore: null, how: 'compact', acted: false, compacted: null, ...over })
// The ready's compaction has started when the compact command ran; the update's last step then waits for the result `session.compact` settles. The engine raises that event itself, a kit fake's `$` cannot, so the test
// raises it here, in time (`answer` false leaves the step waiting and the clock where it is).
const compactionComes = async ($: any, d: any, answer = true) => {
  await d.clock.settle()
  for (let i = 0; i < 6000 && d.compactRuns.length === 0; i++) await d.clock.advance(10)
  if (answer) {
    await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
    // the last step reads the result at its next poll
    await d.clock.advance(2000)
    await d.clock.settle()
  }
}
const scriptRuns = (d: any, name: string) => d.runCalls.filter((argv: string[]) => argv[0] === 'node' && String(argv[1]).endsWith(`/scripts/${name}`))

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
  async function started($: any, on: any, surface = 'desktop', answers: Record<string, unknown> = {}, before: (d: any) => void = () => {}, compacted: unknown = COMPACTED, hostId: string | null = 'local_test') {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => compacted as any)
    const d = dashboard(on, { entrypoint: surface === 'desktop' ? 'claude-desktop' : 'cli', env: hostId === null ? {} : { CLAUDE_CODE_HOST_SESSION_ID: hostId } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    // the row lists the session behind until the server's end script ran, as the new server's own reads make it current
    Object.defineProperty(d.world, 'clientVersions', { get: () => (scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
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

  test('an install that fails every time is the update\'s error, with the reason, only once every try is used, and is then not tried again', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': INSTALL_FAILED })
    for (let failed = 1; failed < INSTALL_TRIES_MAX; failed++) {
      expect(progress(d).filter((b: any) => b.failed !== undefined)).toEqual([])
      await clockPasses(d, installWaitMs(failed))
    }
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(INSTALL_TRIES_MAX)
    expect(progress(d).at(-1)).toEqual({ step: 'update', failed: 'npm exited 1' })
    await clockPasses(d, installWaitMs(INSTALL_TRIES_MAX))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(INSTALL_TRIES_MAX)
  })

  test('an install that failed for a reason no later try can change is reported at once', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': line({ step: 'update', ok: false, final: true, detail: 'installed_plugins.json lists no install of 50arms@50arms' }, 1) })
    expect(progress(d).at(-1).failed).toContain('lists no install')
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

  test('a compaction that was skipped while the session is still behind is no error: the session goes back to `waiting` for its next compaction, which tries the update again', async ($, on) => {
    const d = await started($, on, 'desktop', {}, () => {}, SKIPPED)
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    await ready($, d)
    const steps = progress(d)
    expect(steps.map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'update', 'waiting'])
    expect(steps.some((b: any) => b.failed !== undefined)).toBe(false)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    // that next compaction replaces the server again
    await ready($, d, 'ready-2')
    expect(progress(d).slice(6, 8).map((b: any) => b.step)).toEqual(['server', 'compact'])
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(2)
  })

  test('a start check that fails leaves the old server: nothing is ended, no error is reported, the compaction still runs, and the session goes back to `waiting` for its next compaction', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': line({ ok: false, reason: 'the new version ended before it answered (exit 3)' }, 1) })
    await ready($, d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(0)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a server that cannot be proven to be the session\'s own is not ended: no error is reported, the compaction runs, and the session waits for its next compaction', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node end-own-server.mjs': line({ ok: false, reason: 'the server (process 321) is not proven to be this session\'s own, so none is ended' }, 1) })
    // nothing was ended, so the old server runs on and the row still lists the session behind
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a tool list that is still the old server\'s, on a row still behind, waits for the next compaction once the checks have been tried for their whole time; the compaction still runs', async ($, on) => {
    const d = await started($, on)
    Object.defineProperty(d.world, 'clientVersions', { get: () => BEHIND, configurable: true })
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.646. Tells the agent about an update.'
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2).map((b: any) => b.step)).toEqual(['server', 'update', 'waiting'])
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
    await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
    await timePasses(COMPACT_RESULT_POLL_MS)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'server' }, { step: 'compact' }, { step: 'done' }])
  })

  test('a behind session no update step can move on is reported failed, naming why it cannot go on', async ($, on) => {
    // a desktop session the engine gave no desktop session id: its own server can never be named, so no try can replace it
    const d = await started($, on, 'desktop', {}, () => {}, COMPACTED, null)
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(0)
    expect(progress(d).at(-1)).toEqual({ step: 'server', failed: expect.stringContaining('no update step can replace its server') })
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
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

  test('a plugin the app does not load after every ask is reported as the update\'s error, naming both versions, and the session is not asked to compact', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': line({ ok: true }) })
    for (let i = 0; i < LOAD_ASKS_MAX + 2; i++) await askWaited(d)
    expect(scriptRuns(d, 'ask-reload.mjs')).toHaveLength(LOAD_ASKS_MAX)
    const reports = progress(d)
    expect(reports).toHaveLength(2)
    expect(reports[1].step).toBe('update')
    expect(reports[1].failed).toContain('runs plugin 0.18.0, but 0.18.2 is installed')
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
    expect(reports[1].failed).toContain('the reload check could not run')
    expect(reports[1].failed).toContain('EBUSY')
  })

  for (const [what, answers] of [
    ['check', { 'node check-reload.mjs': NO_INSTALL }],
    ['ask', { 'node check-reload.mjs': NOT_LOADED, 'node ask-reload.mjs': NO_INSTALL }],
  ] as const) {
    test(`a reason no later try can change, met by the ${what}, is reported at once`, async ($, on) => {
      const d = await started($, on, 'desktop', answers)
      await missed(d)
      expect(progress(d).at(-1).failed).toContain('lists no install')
    })
  }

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
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
    for (const [key, value] of Object.entries({
      'node update-for-restart.mjs': UPDATED,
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
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'update', 'waiting'])
    expect(progress(d).some((b: any) => b.failed !== undefined)).toBe(false)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    // the step has ended: the next row read starts the higher floor's own run, which nothing of the old one touched
    await readRow($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(3)
    expect(progress(d).slice(5).map((b: any) => b.step)).toEqual(['update', 'waiting'])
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
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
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
      d.seedState('sessionUpdate', RUN({ installed: null, how: null, busy: false, failed: 'npm exited 1', retry: lastTry }))
      d.world.processes['node update-for-restart.mjs'] = INSTALL_FAILED
    })
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(0)
    await clockPasses(d, installWaitMs(1))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    expect(progress(d).at(-1)).toEqual({ step: 'update', failed: 'npm exited 1' })
  })

  test('a reload makes one more try of a failed install that had none left: an install on this computer just worked', async ($, on) => {
    const d = await seeded($, on, RUN({ installed: null, how: null, busy: false, failed: 'npm exited 1', retry: { tries: INSTALL_TRIES_MAX, at: null } }))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    expect(progress(d).at(-1)).toEqual({ step: 'waiting', installed: INSTALLED })
  })

  // CP-367: this reload is the one the session waited for
  for (const [state, over] of [['waits for', { busy: true }], ['gave up on', { busy: false, failed: 'the session runs plugin 0.18.0' }]] as const) {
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

  test('a reload at `server` ends the step with no error (the behind session goes back to `waiting` for its next compaction) and starts the compaction the ready chose, which the earlier module never started', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'server' }))
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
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
  test('a reload at `compact` whose compaction never comes back, on a behind session, goes back to `waiting` for the next compaction once the wait for it is over, with no error', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true }))
    await d.clock.advance(COMPACT_RESULT_WAIT_MS + 2000)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a reload at `compact` whose compaction came back skipped, on a behind session, goes back to `waiting` for the next compaction, with no error', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true, compacted: { ok: false, reason: 'the compaction was skipped: held' } }))
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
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
        d.seedState('sessionUpdate', RUN({ step, failed: 'an earlier failure', busy: false }))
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

  test('a row read that says the session runs the versions it must leaves an update with no failure as it stands', async ($, on) => {
    const d = await startedWith($, on, d => {
      d.seedState('sessionUpdate', RUN({ step: 'waiting', busy: false }))
      d.world.clientVersions = CURRENT
    })
    expect(progress(d)).toEqual([])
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

  test('a reload while the server step is still at `waiting` reports nothing and starts the compaction the agent agreed to', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'waiting', busy: true, how: 'compact' }))
    expect(progress(d)).toEqual([])
    expect(d.compactRuns).toHaveLength(1)
  })

  test('a reload at `waiting` does nothing', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'waiting', busy: false }))
    expect(progress(d)).toEqual([])
    expect(d.compactRuns).toHaveLength(0)
  })

  test('the first start of a new process reports `done` from the mark a clear that ended the old process left, once; an expired mark reports nothing', async ($, on) => {
    const d = await startedWith($, on, d => {
      d.world.clientVersions = CURRENT
      d.stored.set(updateMarkKey('local_test'), { release: 'mcp@0.1.648', at: CLOCK_START, until: CLOCK_START + 600_000 })
    })
    await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' } as any)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'done' }])
    expect(d.stored.has(updateMarkKey('local_test'))).toBe(false)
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
    Object.defineProperty(d.world, 'clientVersions', { get: () => (scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
    for (const [key, value] of Object.entries({
      'node update-for-restart.mjs': UPDATED,
      'node check-reload.mjs': line({ ok: true, version: '0.18.0' }),
      'node check-server-start.mjs': line({ ok: true, version: '0.1.648', folder: ROOT }),
      'node end-own-server.mjs': line({ ok: true, pid: 321 }),
      'node session-roots.mjs': line({ ok: true, removed: [] }),
    })) d.world.processes[key] = value as any
    await startSession($, d, 'desktop')
    await d.clock.settle()
    d.world.files[CONTROL_FILE] = control(null, 'clear')
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control('ready-1', 'clear')
    await $.turn.complete(TURN)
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
  async function refusedSession($: any, on: any, options: { install?: Promise<unknown>; installFails?: boolean; noHandshake?: boolean; stopped?: boolean; readyBody?: Record<string, unknown>; readyReply?: () => string } = {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => COMPACTED as any)
    on('tool.call', { tool: API }, (_$: any, e: any) => (e.path === '/api/plan-sessions/me/compaction-ready' ? ({ result: {}, text: options.readyReply?.() ?? readyAnswer(options.readyBody ?? {}), isError: false } as any) : undefined))
    // the model's own connect to the plan the session holds
    on('tool.call', { tool: CONNECT_TOOL }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'A plan' } } }), isError: false }) as any)
    const d = dashboard(on, { entrypoint: 'claude-desktop', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    Object.defineProperty(d.world, 'clientVersions', { get: () => (scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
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
