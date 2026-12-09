import "./run-tests-with-npm-test.generated"
// CP-241 (PLAN-169): a desktop session's update in place onto a new version, as the engine runs the hooks. The session's own row read (GET /api/plan-sessions/me) saying the
// Upgrade required toast lists it starts it once per release (a 426 refusal asks for that read), on a desktop session only: the newest plugin and platform MCP are installed in the
// background and `waiting` is reported. At the agent's ready the server is replaced first (the reload check, the start check, the own-server end, the checks after it), then the
// compaction runs and `done` follows once it came back. Whatever goes wrong, the compaction runs. The root file of the session is written at its start.
import { describe, expect } from 'claude-code/testing'

import { PROGRESS_PATH, parseRootFile, rootFilePath } from '../hooks/update/session-update'
import { CLOCK_START, HOME_DIR, OWN_SESSION, dashboard, startSession, test } from './plan-kit'

const CONTROL_FILE = `${HOME_DIR}/.config/danxbot/compaction/${OWN_SESSION.session_id}.json`
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const START = { prompt: 'go', turnId: 't1' } as any
const TRANSCRIPT = [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }]
const COMPACTED = { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }
const SKIPPED = { skip: 'held by the handshake' }
const line = (outcome: unknown, exitCode = 0) => ({ exitCode, stdout: `${JSON.stringify(outcome)}\n` })
const INSTALLED = { platform_mcp: '0.1.648', plugin: 'skipped' }
const UPDATED = line({ step: 'update', ok: true, detail: 'installed', installed: INSTALLED })

const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const CURRENT = { outdated: false, mcp: { version: '0.1.648', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const control = (releaseId: string | null) =>
  JSON.stringify({ v: 1, sessionId: OWN_SESSION.session_id, askedAt: null, control: { floorTokens: 250_000, passAtTokens: 907_000, windowTokens: 1_000_000, releaseUntilMs: releaseId === null ? null : CLOCK_START + 60_000, releaseId, mode: 'compact', agents: {}, valves: {} } })

const progress = (d: any) => d.api.filter((a: any) => a.method === 'POST' && a.path === PROGRESS_PATH).map((a: any) => a.body)
const scriptRuns = (d: any, name: string) => d.runCalls.filter((argv: string[]) => argv[0] === 'node' && String(argv[1]).endsWith(`/scripts/${name}`))

describe('the update of a session in place', () => {
  // a desktop session whose row lists it behind the floor: the start's own row read starts the update
  async function started($: any, on: any, surface = 'desktop', answers: Record<string, unknown> = {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', () => COMPACTED as any)
    const d = dashboard(on, { entrypoint: surface === 'desktop' ? 'claude-desktop' : 'cli', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    // the row lists the session behind until the server's end script ran, as the new server's own reads make it current
    Object.defineProperty(d.world, 'clientVersions', { get: () => (scriptRuns(d, 'end-own-server.mjs').length > 0 ? CURRENT : BEHIND), configurable: true })
    d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
    d.world.processes['node update-for-restart.mjs'] = UPDATED
    d.world.processes['node check-reload.mjs'] = line({ ok: true, version: '0.18.0' })
    d.world.processes['node check-server-start.mjs'] = line({ ok: true, version: '0.1.648', folder: '/plugin' })
    d.world.processes['node end-own-server.mjs'] = line({ ok: true, pid: 321 })
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    for (const [key, value] of Object.entries(answers)) d.world.processes[key] = value as any
    await startSession($, d, surface)
    await d.clock.settle()
    return d
  }
  // the agent's ready: its release in the control file, the compaction started at the turn's end
  async function ready($: any, d: any, id = 'ready-1') {
    d.world.files[CONTROL_FILE] = control(null)
    await $.turn.start(START)
    d.world.files[CONTROL_FILE] = control(id)
    await $.turn.complete(TURN)
    await d.clock.settle()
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
    await ready($, d)
    expect(scriptRuns(d, 'check-reload.mjs')).toHaveLength(1)
    expect(scriptRuns(d, 'check-server-start.mjs')[0]).toEqual(['node', '/plugin/scripts/check-server-start.mjs', '/plugin', '0.1.648'])
    // the end names the session's pointer file and its engine's pid (CLAUDE_PID)
    expect(scriptRuns(d, 'end-own-server.mjs')[0]).toEqual(['node', '/plugin/scripts/end-own-server.mjs', `${HOME_DIR}/.config/danxbot/session-hosts/local_test.json`, '4242'])
    expect(d.compactRuns).toHaveLength(1)
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact'])
    // the compaction comes back with a result: the update is done
    await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
    await d.clock.settle()
    expect(progress(d).map((b: any) => b.step)).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
  })

  test('a compaction that was skipped is a failed `compact` step, never a done one', async ($, on) => {
    const d = await started($, on)
    on('session.compact', () => SKIPPED as any)
    await ready($, d)
    await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
    await d.clock.settle()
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
    await ready($, d)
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
    expect(parseRootFile(d.world.files[path] as string)).toEqual({ root: '/plugin', writer: 4242 })
    expect(scriptRuns(d, 'session-roots.mjs').some((argv: string[]) => argv[2] === 'sweep' && argv[3] === '/plugin-data')).toBe(true)
  })
})
