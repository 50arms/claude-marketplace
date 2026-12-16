import "./run-tests-with-npm-test.generated"
// CP-241 (PLAN-169): a desktop session's update in place onto a new version, as the engine runs the hooks. The session's own row read (GET /api/plan-sessions/me) saying the
// Upgrade required toast lists it starts it once per release (a 426 refusal asks for that read), on a desktop session only: the newest plugin and platform MCP are installed in the
// background and `waiting` is reported. At the agent's ready the server is replaced first (the reload check, the start check, the own-server end, the checks after it), then the
// compaction runs and `done` follows once it came back. Whatever goes wrong, the compaction runs. The root file of the session is written at its start.
import { describe, expect } from 'claude-code/testing'

import { AFTER_END_WAIT_MS, COMPACT_RESULT_WAIT_MS, PROGRESS_PATH, parseRootFile, rootFilePath, updateMarkKey } from '../hooks/update/session-update'
import { UPDATE_READY_EVENT, UPDATE_READY_SLOTS } from '../hooks/update/session-update'
import { CLOCK_START, HOME_DIR, OWN_SESSION, bundleEvent, dashboard, startSession, test } from './plan-kit'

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
const control = (releaseId: string | null, mode = 'compact') =>
  JSON.stringify({ v: 1, sessionId: OWN_SESSION.session_id, askedAt: null, control: { floorTokens: 250_000, passAtTokens: 907_000, windowTokens: 1_000_000, releaseUntilMs: releaseId === null ? null : CLOCK_START + 60_000, releaseId, mode, agents: {}, valves: {} } })

const progress = (d: any) => d.api.filter((a: any) => a.method === 'POST' && a.path === PROGRESS_PATH).map((a: any) => a.body)
const API = 'mcp__plugin_50arms_platform__50arms_api'
const CONNECT_TOOL = 'mcp__plugin_50arms_platform__session_connect'
const HIGHER = { outdated: true, mcp: { version: '0.1.646', required: '0.1.660' }, plugin: { version: '0.17.204', required: null } }
// a refusal below an endpoint's floor: the model's call to the dashboard answers it, and the plugin asks for the session's row, whose floors name the release
const REFUSED = JSON.stringify({ ok: false, status: 426, body: { error: 'mcp_outdated', endpoint: 'GET /api/plans/:id', behind: 'mcp', mcp: { have: '0.1.646', need: '0.1.577' }, plugin: null, message: 'update' } })
// a run the module of an earlier plugin version left in $.state with a step still working
const RUN = (over: Record<string, unknown>) => ({ release: 'mcp@0.1.648', step: 'update', failed: null, installed: INSTALLED, minimum: '0.1.648', busy: true, before: null, idBefore: null, how: 'compact', acted: false, compacted: null, ...over })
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

describe('the update of a session in place', () => {
  // a desktop session whose row lists it behind the floor: the start's own row read starts the update
  async function started($: any, on: any, surface = 'desktop', answers: Record<string, unknown> = {}, before: (d: any) => void = () => {}, compacted: unknown = COMPACTED) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => compacted as any)
    const d = dashboard(on, { entrypoint: surface === 'desktop' ? 'claude-desktop' : 'cli', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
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
  // the agent's ready: its release in the control file, the compaction started at the turn's end
  async function ready($: any, d: any, id = 'ready-1', answer = true) {
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control(id)
    await $.turn.complete(TURN)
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

  test('a failed install is reported failed at `update`; the next ready installs again, and its compaction runs alone with no report of its own', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node update-for-restart.mjs': line({ step: 'update', ok: false, detail: 'npm exited 1' }, 1) })
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'update', failed: 'npm exited 1' }])
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    expect(progress(d).slice(2)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
  })

  test('a ready replaces the server first: reload check, start check, the own-server end, the checks after it; then the compaction, and `done` once it came back', async ($, on) => {
    const d = await started($, on)
    await ready($, d, 'ready-1', false)
    expect(scriptRuns(d, 'check-reload.mjs')).toHaveLength(1)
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

  test('a compaction that was skipped is a failed `compact` step, never a done one', async ($, on) => {
    const d = await started($, on, 'desktop', {}, () => {}, SKIPPED)
    await ready($, d)
    const steps = progress(d)
    expect(steps.at(-1)).toMatchObject({ step: 'compact', failed: expect.stringContaining('skipped') })
    expect(steps.some((b: any) => b.step === 'done')).toBe(false)
  })

  test('a start check that fails leaves the old server: nothing is ended, `server` is reported failed with the reason, and the compaction still runs', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-server-start.mjs': line({ ok: false, reason: 'the new version ended before it answered (exit 3)' }, 1) })
    await ready($, d)
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(0)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).slice(2)).toEqual([{ step: 'server' }, { step: 'server', failed: 'the new version ended before it answered (exit 3)' }])
  })

  test('a server that cannot be proven to be the session\'s own is not ended: the step fails with the proof\'s reason, and the compaction runs', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node end-own-server.mjs': line({ ok: false, reason: 'the server (process 321) is not proven to be this session\'s own, so none is ended' }, 1) })
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).at(-1)).toMatchObject({ step: 'server', failed: expect.stringContaining('not proven') })
  })

  test('a tool list that is still the old server\'s fails the step after the checks have been tried for their whole time; the compaction still runs', async ($, on) => {
    const d = await started($, on)
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.646. Tells the agent about an update.'
    await ready($, d)
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).at(-1)).toMatchObject({ step: 'server', failed: expect.stringContaining('still the old server') })
  })

  test('before the desktop\'s plugin reload has come the compaction runs alone: no `server` report, the update waits for the next ready', async ($, on) => {
    const d = await started($, on, 'desktop', { 'node check-reload.mjs': line({ ok: false, pending: true, reason: 'the desktop\'s reload has not come yet' }, 1) })
    // no update step follows this compaction, so nothing waits for its result
    await ready($, d, 'ready-1', false)
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'check-server-start.mjs')).toHaveLength(0)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting'])
    // the reload came: the next ready replaces the server
    d.world.processes['node check-reload.mjs'] = line({ ok: true, version: '0.18.0' })
    await ready($, d, 'ready-2')
    expect(scriptRuns(d, 'end-own-server.mjs')).toHaveLength(1)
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
  async function working($: any, on: any) {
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
      'node check-reload.mjs': line({ ok: true, version: '0.18.0' }),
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

  test('during step `server`: no new run starts, the old run\'s failure lands on the old run, and the higher floor starts its own install after the step has ended', async ($, on) => {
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
    // the failure is reported as step `server` of the run it belongs to, and the compaction ran
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'server'])
    expect(progress(d).at(-1)).toMatchObject({ failed: expect.stringContaining('still the old server') })
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    // the step has ended: the next row read starts the higher floor's own run, which nothing of the old one touched
    await readRow($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
    expect(progress(d).slice(4).map((b: any) => b.step)).toEqual(['update', 'waiting'])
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

  test('a throw while the last step is judged ends the step failed on its own release, and the next release starts', async ($, on) => {
    const { d, raise } = await ready($, on)
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
    // the compaction comes back, and the step's own bookkeeping (the delete of its mark in the store) fails
    d.world.storeDeleteFails = 'the store refused the delete'
    await agentSaysReady($, d)
    expect(progress(d).at(-1)).toMatchObject({ step: 'compact', failed: expect.stringContaining('could not be finished') })
    expect(progress(d).some((b: any) => b.step === 'done')).toBe(false)
    // no run is busy: a higher floor starts its own run
    d.world.storeDeleteFails = undefined
    raise()
    await nextRelease($, d)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(2)
  })

  test('a session id that cannot be read after the step began fails the step, the compaction still runs, and the next release starts', async ($, on) => {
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
    expect(progress(d).at(-1)).toMatchObject({ step: 'compact', failed: expect.stringContaining('the session id could not be read') })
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
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    before(d)
    await startSession($, d, 'desktop')
    await d.clock.settle()
    return d
  }

  test('a reload at `update` installs again (what is installed is skipped)', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'update' }))
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(1)
    expect(progress(d)).toEqual([{ step: 'update' }, { step: 'waiting', installed: INSTALLED }])
  })

  test('a reload at `server` fails the step and starts the compaction the ready chose, which the earlier module never started', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'server' }))
    expect(progress(d)).toEqual([{ step: 'server', failed: 'the plugin reloaded during step "server"' }])
    expect(d.compactRuns).toHaveLength(1)
    expect(scriptRuns(d, 'update-for-restart.mjs')).toHaveLength(0)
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

  test('a reload at `compact` whose compaction never comes back reports the step failed once the wait for it is over', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true }))
    await d.clock.advance(COMPACT_RESULT_WAIT_MS + 2000)
    await d.clock.settle()
    expect(progress(d)).toEqual([{ step: 'compact', failed: 'the compaction came back with no result' }])
  })

  test('a reload at `compact` whose compaction came back skipped reports the step failed with the skip', async ($, on) => {
    const d = await seeded($, on, RUN({ step: 'compact', acted: true, compacted: { ok: false, reason: 'the compaction was skipped: held' } }))
    expect(progress(d)).toEqual([{ step: 'compact', failed: 'the compaction was skipped: held' }])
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

  test('a reload while the server step is still at `waiting` (reload check running) reports nothing and starts the compaction the agent agreed to', async ($, on) => {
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
    d.world.processes['node update-for-restart.mjs'] = options.installFails === true ? line({ step: 'update', ok: false, detail: 'npm exited 1' }, 1) : options.install === undefined ? UPDATED : () => options.install!.then(() => UPDATED)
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

  test('a session whose install failed is told the stop in the server\'s own words and no update notice', async ($, on) => {
    const d = await refusedSession($, on, { stopped: true, installFails: true })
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
