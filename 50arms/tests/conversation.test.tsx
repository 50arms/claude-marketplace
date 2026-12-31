import "./run-tests-with-npm-test.generated"
// CP-298: every call to the platform server names the conversation that makes it (the main conversation, or a sub-agent by its agent id), so 50 Arms keeps what it told each
// conversation apart. CP-299 (PLAN-151 comment 31877, no path for an older platform server past 24 hours): the argument is sent from the session's start with no version
// check; a platform server too old to take it refuses it, and the plugin fails loudly with the restart line instead of sending the call without it. CP-341 (DEC-6147, EV-1601): the
// model's own call is never changed (a change voids auto mode's verdict for the whole response); it is named beside it, in a file by its tool use id the server reads.
import { describe, expect } from 'claude-code/testing'

import { RUNS_ON_UNKNOWN, TOOL_USE_FILE_MAX_AGE_MS, callConversation, conversationOf, modelCallStatement, namedBeside, ownCallStamped, reportAgentId, runsOnOf, staleToolUseFiles, toolUseFilePath, withConversation } from '../hooks/context/conversation'
import { dueRequests, enqueueDelivery, EMPTY_QUEUE } from '../hooks/bundle/reports'
import { toolName } from '../hooks/plan/config'
import { staleMcpLine } from '../hooks/relay/refusal'
import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { CLOCK_START, HOME_DIR, SUB_BRIEFING, bundleEvent, dashboard, deliveredReports, firstPrompt, forceRefresh, servedCall, startSession, test } from './plan-kit'

describe('the conversation a call names (pure)', () => {
  test("the model's call names the loop it runs in, whatever it put in the argument; the plugin's own call names the conversation it was made for, else the main one", () => {
    expect(conversationOf(undefined)).toBe('main')
    expect(conversationOf('a1')).toBe('a1')
    expect(callConversation(false, undefined, 'a1')).toBe('main')
    expect(callConversation(false, 'a1', 'main')).toBe('a1')
    expect(callConversation(true, 'a1', undefined)).toBe('main')
    expect(callConversation(true, undefined, 'a2')).toBe('a2')
  })

  // CP-330 (EV-1448): the host names the plugin as the origin of every call made in the loop of a sub-agent the plugin started itself (a card brief's builder or gate
  // reviewer), and leaves the plugin load's id off it; the plugin's own `$` call carries that id. Measured on Claude Code 2.1.345.
  test("a call in the loop of a sub-agent the plugin started is that sub-agent's model's own, named beside it like any model call; the plugin's own call is named in its arguments", () => {
    const startedSubAgent = { plugin: '50arms', tier: 'user' }
    const pluginsOwn = { plugin: '50arms', tier: 'user', pluginId: '50arms@inline' }
    expect(namedBeside(startedSubAgent, { agentId: 'a1' })).toBe(true)
    expect(namedBeside({ plugin: 'engine', tier: 'core' }, { agentId: 'a1' })).toBe(true)
    expect(namedBeside({ plugin: 'engine', tier: 'core' }, {})).toBe(true)
    expect(namedBeside(pluginsOwn, { agentId: 'a1' })).toBe(false)
    // a call of a replaced plugin load carries no load id either; on the main loop it is still the plugin's own
    expect(namedBeside(startedSubAgent, {})).toBe(false)
  })

  test("the plugin's own call names the conversation it was made for, else the main one", () => {
    expect(ownCallStamped({ method: 'GET' }, RUNS_ON_UNKNOWN)).toEqual({ method: 'GET', conversation: 'main' })
    expect(ownCallStamped({ agentId: 'a1' }, RUNS_ON_UNKNOWN).conversation).toBe('main')
    expect(ownCallStamped({ agentId: 'a1', conversation: 'a2' }, RUNS_ON_UNKNOWN).conversation).toBe('a2')
    const right = { method: 'GET', conversation: 'main' }
    expect(ownCallStamped(right, RUNS_ON_UNKNOWN)).toBe(right)
  })

  // CP-317: Claude Code passes the plugin's own `$.mcp.call` through the hook that calls this; the test engine does not, so the hook's own-call side is tested here
  test("the plugin's own call names the model and effort its conversation runs on, and leaves out one that is not known", () => {
    expect(ownCallStamped({ method: 'GET' }, { model: 'claude-opus-5-6', effort: 'high' })).toEqual({ method: 'GET', conversation: 'main', conversation_model: 'claude-opus-5-6', conversation_effort: 'high' })
    expect(ownCallStamped({ method: 'GET', conversation: 'a1' }, { model: 'claude-haiku-5-5', effort: null })).toEqual({ method: 'GET', conversation: 'a1', conversation_model: 'claude-haiku-5-5' })
  })

  test("a model call's statement names the loop it runs in, and a connect's the thread's real title or none", () => {
    expect(modelCallStatement(undefined, null, RUNS_ON_UNKNOWN)).toEqual({ v: 1, conversation: 'main' })
    expect(modelCallStatement('a1', null, RUNS_ON_UNKNOWN)).toEqual({ v: 1, conversation: 'a1' })
    expect(modelCallStatement('a/1', null, RUNS_ON_UNKNOWN)).toEqual({ v: 1, conversation: null })
    expect(modelCallStatement(undefined, null, RUNS_ON_UNKNOWN, { title: 'Tendai: DX-9 A card' })).toEqual({ v: 1, conversation: 'main', title: 'Tendai: DX-9 A card' })
    expect(modelCallStatement('a1', null, RUNS_ON_UNKNOWN, { title: null })).toEqual({ v: 1, conversation: 'a1', title: null })
  })

  // CP-317: a value the server's own shape check would drop, or a file it would refuse whole, is never written
  test('what a request ran on is its model id and effort level or number; a value the server would not keep is unknown', () => {
    expect(runsOnOf({ model: 'claude-haiku-5-5', effort: 'xhigh' })).toEqual({ model: 'claude-haiku-5-5', effort: 'xhigh' })
    expect(runsOnOf({ model: 'claude-opus-5-6[1m]', effort: 4096 })).toEqual({ model: 'claude-opus-5-6[1m]', effort: '4096' })
    expect(runsOnOf({ model: 'claude-haiku-5-5' })).toEqual({ model: 'claude-haiku-5-5', effort: null })
    for (const request of [undefined, {}, { model: '', effort: '' }, { model: 'm'.repeat(129), effort: 'e'.repeat(33) }, { model: 'opus; drop', effort: 'very high' }]) expect(runsOnOf(request)).toEqual(RUNS_ON_UNKNOWN)
  })

  test("a call's file is named by its plain tool use id under the tool-use folder; any other id names none", () => {
    expect(toolUseFilePath('/home/u', 'toolu_01AbC-9')).toBe('/home/u/.config/danxbot/tool-use/toolu_01AbC-9.json')
    for (const id of [undefined, '', '../x', 'a/b', 'a.b', 7, 'x'.repeat(257)]) expect(toolUseFilePath('/home/u', id)).toBeNull()
  })

  test('only call files older than any call runs are stale', () => {
    const now = 10 * TOOL_USE_FILE_MAX_AGE_MS
    const entries = [
      { name: 'old.json', kind: 'file', mtimeMs: now - TOOL_USE_FILE_MAX_AGE_MS - 1 },
      { name: 'fresh.json', kind: 'file', mtimeMs: now - 1000 },
      { name: 'old.txt', kind: 'file', mtimeMs: 0 },
      { name: 'dir.json', kind: 'dir', mtimeMs: 0 },
    ]
    expect(staleToolUseFiles(entries, now)).toEqual(['old.json'])
  })

  test('a name the server would not keep is never sent', () => {
    expect(callConversation(false, 'a/1', undefined)).toBeNull()
    expect(callConversation(false, 'x'.repeat(129), undefined)).toBeNull()
  })

  test('the argument is set, replaced, or taken out; an input already right is the same object', () => {
    const e = { tool: 'mcp__x__y', method: 'GET' }
    expect(withConversation(e, 'main')).toEqual({ tool: 'mcp__x__y', method: 'GET', conversation: 'main' })
    expect(withConversation({ ...e, conversation: 'forged' }, 'a1')).toEqual({ ...e, conversation: 'a1' })
    expect(withConversation({ ...e, conversation: 'forged' }, null)).toEqual(e)
    expect(withConversation(e, null)).toBe(e)
    const right = { ...e, conversation: 'main' }
    expect(withConversation(right, 'main')).toBe(right)
  })

  test('every delivery report names the conversation it was told to, null for the main one, with no version to check first', () => {
    expect(reportAgentId('main')).toBeNull()
    expect(reportAgentId('a1')).toBe('a1')
    expect(reportAgentId(null)).toBeUndefined()
    let q = enqueueDelivery(EMPTY_QUEUE, { kind: 'delivery', event: 'tool.after' }, 'main', 0)
    q = enqueueDelivery(q, { kind: 'delivery', event: 'tool.after' }, 'a1', 0)
    expect(dueRequests(q, 0)[0]?.body).toEqual({ reports: [{ kind: 'delivery', event: 'tool.after', agent_id: null }, { kind: 'delivery', event: 'tool.after', agent_id: 'a1' }] })
  })
})

const ANSWER = { result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }
const SUB = { agent_id: 'a1', agent_type: 'general-purpose' }

describe('the conversation every call to the platform server names', () => {
  // `mcp`: the kit's platform server mode
  async function started($: any, on: any, given: { mcp?: 'beforeConversation' } = {}) {
    on('classic.SessionStart', () => ({}) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SubagentStop', () => ({}) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', async () => ({ messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }) as any)
    // what reaches the server of the model's own calls (the engine's call, beneath every hook of the plugin), and what the server serves of it (the call's file in place of its arguments)
    const reached: any[] = []
    const served: any[] = []
    let world: any = null
    const serve = (e: any) => (reached.push(e), served.push(servedCall({ world }, e)), ANSWER as any)
    on('tool.call', { tool: toolName('50arms_api') }, (_$: any, e: any) => serve(e))
    on('tool.call', { tool: toolName('docs_read') }, (_$: any, e: any) => serve(e))
    on('tool.call', () => ({ result: {}, text: 'done' }) as any)
    on('turn.step', async function* (_$: any, e: any) {
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
    } as any)
    const d = dashboard(on, given.mcp === undefined ? {} : { mcp: given.mcp })
    world = d.world
    await startSession($, d, 'terminal')
    const call = (extra: Record<string, unknown>) => $.tool.call({ tool: toolName('50arms_api'), method: 'GET', path: '/api/issues/DX-9', ...extra } as any)
    // the plugin's own 50arms_api calls, as the server received them
    const own = () => d.calls.filter((c: any) => c.tool === '50arms_api').map((c: any) => c.args)
    // the call files on the fixture's disk now
    const callFiles = () => Object.keys(d.world.files).filter(p => p.startsWith(`${HOME_DIR}/.config/danxbot/tool-use/`))
    // one model request of the main conversation
    const request = async (ran: { model: string; effort?: string }) => {
      const stream = $.turn.step({ turnId: 't1', index: 0, messageCount: 4, ...ran })
      while (!(await stream.next()).done);
    }
    return { d, reached, served, call, own, callFiles, request }
  }

  test("the model's call goes out exactly as the model sent it, and is served naming `main` for the main conversation and the agent id for a sub-agent, whatever the model put there", async ($, on) => {
    const k = await started($, on)
    await k.call({})
    await k.call({ conversation: 'a9' })
    await k.call({ agentId: 'a1' })
    await k.call({ agentId: 'a1', conversation: 'main' })
    expect(k.reached.map(e => e.conversation)).toEqual([undefined, 'a9', undefined, 'main'])
    expect(k.served.map(e => e.conversation)).toEqual(['main', 'main', 'a1', 'a1'])
    // each call's file is removed once the call has answered
    await k.d.clock.settle()
    expect(k.callFiles()).toEqual([])
    expect(k.d.world.fsRemoved.filter((p: string) => p.includes('/tool-use/'))).toHaveLength(4)
  })

  // CP-317: 50 Arms records these on the gate round a call signs
  const ranOn = (e: any) => [e.conversation_model, e.conversation_effort]
  const HAIKU = { id: 'a1', type: 'general-purpose', description: 'review', status: 'running', effort: 'max', lastRequest: { at: 0, model: 'claude-haiku-5-5', effort: 'medium' } }

  test("the main conversation's call is served naming the model and effort of its latest request, and neither before its first", async ($, on) => {
    const k = await started($, on)
    await k.call({})
    await k.request({ model: 'claude-opus-5-6', effort: 'high' })
    await k.call({})
    await k.request({ model: 'claude-sonnet-5-6' })
    await k.call({})
    expect(k.served.map(ranOn)).toEqual([[undefined, undefined], ['claude-opus-5-6', 'high'], ['claude-sonnet-5-6', undefined]])
    expect(k.reached.every(e => !('conversation_model' in e) && !('conversation_effort' in e))).toBe(true)
  })

  test("a sub-agent's call is served naming what its last request ran on, never the effort set for it or the main conversation's", async ($, on) => {
    const k = await started($, on)
    await k.request({ model: 'claude-opus-5-6', effort: 'high' })
    k.d.world.agents = [HAIKU, { ...HAIKU, id: 'a2', lastRequest: undefined }] as any
    await k.call({ agentId: 'a1' })
    await k.call({ agentId: 'a2' })
    await k.call({ agentId: 'unlisted' })
    expect(k.served.map(ranOn)).toEqual([['claude-haiku-5-5', 'medium'], [undefined, undefined], [undefined, undefined]])
  })

  test("a sub-agent's call whose agent list cannot be read still runs named, with no model or effort, and the person is told once", async ($, on) => {
    const k = await started($, on)
    k.d.world.agentsUnreadable = true
    await k.call({ agentId: 'a1' })
    await k.call({ agentId: 'a1' })
    expect(k.served.map(e => [e.conversation, ...ranOn(e)])).toEqual([['a1', undefined, undefined], ['a1', undefined, undefined]])
    expect(k.d.toasts.filter((t: string) => t.startsWith('A 50 Arms call could not name the model and effort'))).toHaveLength(1)
  })

  // CP-361: the server keeps the folder it started in, so each call names the one its conversation works in now
  test('a call made after the session moved into another folder is served in that folder', async ($, on) => {
    const k = await started($, on)
    const startedIn = k.d.world.cwd
    await k.call({})
    k.d.world.cwd = '/work/worktrees/CP-9'
    await k.call({})
    expect(k.served.map(e => e.session_root)).toEqual([startedIn, '/work/worktrees/CP-9'])
  })

  for (const [name, folder] of [['cannot be read', null], ['is no absolute path', 'worktrees/CP-9']] as const) {
    test(`a call whose working folder ${name} names its conversation and no folder, and the person is told once`, async ($, on) => {
      const k = await started($, on)
      k.d.world.cwd = folder
      await k.call({})
      await k.call({})
      expect(k.served.map(e => e.conversation)).toEqual(['main', 'main'])
      expect(k.served.every(e => !('session_root' in e))).toBe(true)
      expect(k.d.toasts.filter((t: string) => t.startsWith('A 50 Arms call could not name its folder'))).toHaveLength(1)
    })
  }

  test('every tool of the server is named, not only 50arms_api', async ($, on) => {
    const k = await started($, on)
    await $.tool.call({ tool: toolName('docs_read'), id: 'topic.index', agentId: 'a1' } as any)
    expect(k.reached).toHaveLength(1)
    expect(k.reached[0].conversation).toBeUndefined()
    expect(k.served).toEqual([expect.objectContaining({ id: 'topic.index', conversation: 'a1' })])
  })

  test('a call whose file cannot be written still runs, unchanged and unnamed, and the person is told once', async ($, on) => {
    const k = await started($, on)
    k.d.world.fsWriteDeniedFor = '/tool-use/'
    await k.call({})
    await k.call({ agentId: 'a1' })
    expect(k.reached).toHaveLength(2)
    expect(k.served.map(e => e.conversation)).toEqual([undefined, undefined])
    expect(k.d.toasts.filter((t: string) => t.startsWith('A 50 Arms call could not name its conversation'))).toHaveLength(1)
  })

  test("a session start prunes the call files a process left behind once they are older than any call runs, and keeps a fresh one", async ($, on) => {
    const dir = `${HOME_DIR}/.config/danxbot/tool-use`
    on('classic.SessionStart', () => ({}) as any)
    const d = dashboard(on)
    d.world.files[`${dir}/toolu_old.json`] = JSON.stringify({ v: 1, conversation: 'main' })
    d.world.fileTimes[`${dir}/toolu_old.json`] = CLOCK_START - TOOL_USE_FILE_MAX_AGE_MS - 1
    d.world.files[`${dir}/toolu_fresh.json`] = JSON.stringify({ v: 1, conversation: 'main' })
    d.world.fileTimes[`${dir}/toolu_fresh.json`] = CLOCK_START - 1000
    await startSession($, d, 'terminal')
    await d.clock.settle()
    expect(Object.keys(d.world.files).filter(p => p.startsWith(dir))).toEqual([`${dir}/toolu_fresh.json`])
  })

  test("the plugin's own calls name the main conversation from the session's start, before any row read names a version, and after a refresh", async ($, on) => {
    const k = await started($, on)
    expect(k.own().length).toBeGreaterThan(0)
    expect(k.own().every((a: any) => a.conversation === 'main')).toBe(true)
    const before = k.own().length
    await forceRefresh($, k.d)
    const after = k.own().slice(before)
    expect(after.length).toBeGreaterThan(0)
    expect(after.every((a: any) => a.conversation === 'main')).toBe(true)
  })

  test('a platform server too old to take the argument is refused loudly: the agent and the person are told to restart the session, and no call is sent again without the argument', async ($, on) => {
    const k = await started($, on, { mcp: 'beforeConversation' })
    const first = (await firstPrompt($, 'startup')).context.join('\n')
    expect(first).toContain(staleMcpLine(false))
    expect(first).not.toMatch(/unrecognized/i)
    expect(k.d.toasts).toContain(`Plan load failed: ${staleMcpLine(false)}`)
    expect(k.d.conversationRefusals).toContain('GET /api/plan-sessions/me')
    // no fallback: the server refused every call, each for carrying the argument, and none went out again without it (a call without it would reach the server)
    await k.d.clock.advance(RETRY_WINDOW_MS + 1_000)
    await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
    expect(k.d.conversationRefusals.length).toBeGreaterThan(1)
    expect(k.own().filter((a: any) => !('conversation' in a))).toEqual([])
  })

  test("a sub-agent's compaction reads its open refs naming that sub-agent's conversation", async ($, on) => {
    const k = await started($, on)
    const text = 'Open refs you listed:\nDX-9 In flight card (In Progress)'
    k.d.world.openRefs = { key: 'open_refs', mechanism: 'plugin.context', frequency: 'every', text, chars: text.length, rules: [] }
    k.d.world.agents = [{ id: 'a1', type: 'general-purpose', description: 'build the thing', status: 'running' }]
    await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }], agentId: 'a1' })
    await $.classic.SessionStart({ source: 'compact', cwd: '/work', session_id: 'own', transcript_path: '/work/main.jsonl' })
    const before = k.d.world.openRefReads.length
    const told = ((await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)).context ?? []).join('\n')
    expect(told).toContain(SUB_BRIEFING('a1', 'general-purpose build the thing'))
    expect(told).toContain('DX-9 In flight card (In Progress)')
    expect(k.d.world.openRefReads.slice(before)).toEqual([{ plugin_version: expect.any(String), agent_id: 'a1', reply_to_file: true, conversation: 'a1' }])
  })

  test('each delivery report names the conversation it was told to, null for the main one and the agent id for a sub-agent, before any row read names a version', async ($, on) => {
    const k = await started($, on)
    k.d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['After a tool.'], { id: 310 })
    await $.classic.SubagentStart(SUB)
    await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
    await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)
    await k.d.clock.settle()
    expect(deliveredReports(k.d, 'tool.after').map(r => r.agent_id)).toEqual([null, 'a1'])
  })
})
