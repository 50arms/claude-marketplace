import "./run-tests-with-npm-test.generated"
// CP-298: every call to the platform server names the conversation that makes it (the main conversation, or a sub-agent by its agent id), so 50 Arms keeps what it told each
// conversation apart. CP-299 (PLAN-151 comment 31877, no path for an older platform server past 24 hours): the argument is sent from the session's start with no version
// check; a platform server too old to take it refuses it, and the plugin fails loudly with the restart line instead of sending the call without it.
import { describe, expect } from 'claude-code/testing'

import { callConversation, conversationOf, reportAgentId, stampedCall, withConversation } from '../hooks/context/conversation'
import { dueRequests, enqueueDelivery, EMPTY_QUEUE } from '../hooks/bundle/reports'
import { toolName } from '../hooks/plan/config'
import { STALE_MCP_LINE } from '../hooks/relay/refusal'
import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { SUB_BRIEFING, bundleEvent, dashboard, deliveredReports, firstPrompt, forceRefresh, startSession, test } from './plan-kit'

const rowNaming = (version: string | null) => ({ outdated: false, mcp: { version, required: '0.1.1' }, plugin: { version: '0.23.3', required: null } })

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
  test("a call in the loop of a sub-agent the plugin started names that sub-agent, as any sub-agent's call does; the plugin's own call names what it was made for", () => {
    const startedSubAgent = { plugin: '50arms', tier: 'user' }
    const pluginsOwn = { plugin: '50arms', tier: 'user', pluginId: '50arms@inline' }
    expect(stampedCall({ method: 'GET', agentId: 'a1' }, startedSubAgent)).toEqual({ method: 'GET', agentId: 'a1', conversation: 'a1' })
    expect(stampedCall({ agentId: 'a1', conversation: 'main' }, startedSubAgent).conversation).toBe('a1')
    expect(stampedCall({ agentId: 'a1' }, { plugin: 'engine', tier: 'core' }).conversation).toBe('a1')
    expect(stampedCall({ agentId: 'a1' }, pluginsOwn).conversation).toBe('main')
    expect(stampedCall({ agentId: 'a1', conversation: 'a2' }, pluginsOwn).conversation).toBe('a2')
    // a call of a replaced plugin load carries no load id either; on the main loop it is still the plugin's own
    expect(stampedCall({ conversation: 'a2' }, startedSubAgent).conversation).toBe('a2')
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
  // `version`: what the session's own row names as its running server (undefined: the row says nothing of it); `mcp`: the kit's platform server mode
  async function started($: any, on: any, given: { version?: string | null; mcp?: 'beforeConversation' } = {}) {
    on('classic.SessionStart', () => ({}) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SubagentStop', () => ({}) as any)
    on('classic.PreCompact', () => ({}) as any)
    on('session.compact', async () => ({ messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }) as any)
    // what reaches the server of the model's own calls: the engine's call, beneath every hook of the plugin
    const reached: any[] = []
    on('tool.call', { tool: toolName('50arms_api') }, (_$: any, e: any) => (reached.push(e), ANSWER as any))
    on('tool.call', { tool: toolName('docs_read') }, (_$: any, e: any) => (reached.push(e), ANSWER as any))
    on('tool.call', () => ({ result: {}, text: 'done' }) as any)
    const d = dashboard(on, given.mcp === undefined ? {} : { mcp: given.mcp })
    if (given.version !== undefined) d.world.clientVersions = rowNaming(given.version)
    await startSession($, d, 'terminal')
    const call = (extra: Record<string, unknown>) => $.tool.call({ tool: toolName('50arms_api'), method: 'GET', path: '/api/issues/DX-9', ...extra } as any)
    // the plugin's own 50arms_api calls, as the server received them
    const own = () => d.calls.filter((c: any) => c.tool === '50arms_api').map((c: any) => c.args)
    return { d, reached, call, own }
  }

  for (const [label, version] of [['a row that names no version', undefined], ['a row that names none', null], ['a row naming a release older than the argument', '0.1.808'], ['a current release', '0.1.813']] as const) {
    test(`with ${label}, the main conversation's call names \`main\` and a sub-agent's its agent id, replacing what the model put there: no version is checked first`, async ($, on) => {
      const k = await started($, on, { version })
      await k.call({})
      await k.call({ conversation: 'a9' })
      await k.call({ agentId: 'a1' })
      await k.call({ agentId: 'a1', conversation: 'main' })
      expect(k.reached.map(e => e.conversation)).toEqual(['main', 'main', 'a1', 'a1'])
    })
  }

  test('every tool of the server names it, not only 50arms_api', async ($, on) => {
    const k = await started($, on)
    await $.tool.call({ tool: toolName('docs_read'), id: 'topic.index', agentId: 'a1' } as any)
    expect(k.reached).toEqual([expect.objectContaining({ id: 'topic.index', conversation: 'a1' })])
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
    expect(first).toContain(STALE_MCP_LINE)
    expect(first).not.toMatch(/unrecognized/i)
    expect(k.d.toasts).toContain(`Plan load failed: ${STALE_MCP_LINE}`)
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
