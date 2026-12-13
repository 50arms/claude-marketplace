import "./run-tests-with-npm-test.generated"
// CP-298: every call to the platform server names the conversation that makes it (the main conversation, or a sub-agent by its agent id), so 50 Arms keeps what it told each
// conversation apart. The argument is sent only while the session's running server takes it (its own row names a version at or above the floor): an older server refuses the
// unknown argument, which would fail every call of a session that still runs one.
import { describe, expect } from 'claude-code/testing'

import { CONVERSATION_MCP_FLOOR, callConversation, conversationOf, reportAgentId, runningMcpVersionOf, takesConversation, withConversation } from '../hooks/context/conversation'
import { dueRequests, enqueueDelivery, EMPTY_QUEUE } from '../hooks/bundle/reports'
import { toolName } from '../hooks/plan/config'
import { SUB_BRIEFING, bundleEvent, dashboard, deliveredReports, forceRefresh, startSession, test } from './plan-kit'

const rowNaming = (version: string | null) => ({ outdated: false, mcp: { version, required: '0.1.1' }, plugin: { version: '0.23.3', required: null } })

describe('the conversation a call names (pure)', () => {
  test('the floor release and every later one take the argument; an older one, an unknown one and one that is no strict version do not', () => {
    expect(CONVERSATION_MCP_FLOOR).toBe('0.1.809')
    for (const v of ['0.1.809', '0.1.810', '0.1.1000', '0.2.0', '1.0.0']) expect(takesConversation(v)).toBe(true)
    for (const v of [null, '0.1.808', '0.1.81', '0.0.999', '0.1.809-canary.1', 'v0.1.809', '']) expect(takesConversation(v)).toBe(false)
  })

  test("the running version is the session row's clientVersions.mcp.version; a row that names none is null, and an answer without clientVersions says nothing", () => {
    expect(runningMcpVersionOf({ clientVersions: rowNaming('0.1.809') })).toBe('0.1.809')
    expect(runningMcpVersionOf({ clientVersions: rowNaming(null) })).toBeNull()
    expect(runningMcpVersionOf({ clientVersions: rowNaming('garbage') })).toBeNull()
    expect(runningMcpVersionOf({ session: null })).toBeUndefined()
    expect(runningMcpVersionOf(null)).toBeUndefined()
  })

  test("the model's call names the loop it runs in, whatever it put in the argument; the plugin's own call names the conversation it was made for, else the main one", () => {
    expect(conversationOf(undefined)).toBe('main')
    expect(conversationOf('a1')).toBe('a1')
    expect(callConversation(true, false, undefined, 'a1')).toBe('main')
    expect(callConversation(true, false, 'a1', 'main')).toBe('a1')
    expect(callConversation(true, true, 'a1', undefined)).toBe('main')
    expect(callConversation(true, true, undefined, 'a2')).toBe('a2')
  })

  test('nothing is named while the server does not take it, nor a name the server would not keep', () => {
    expect(callConversation(false, false, 'a1', 'a1')).toBeNull()
    expect(callConversation(false, true, undefined, 'a2')).toBeNull()
    expect(callConversation(true, false, 'a/1', undefined)).toBeNull()
    expect(callConversation(true, false, 'x'.repeat(129), undefined)).toBeNull()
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

  test("a delivery report names the conversation it was told to, null for the main one, and nothing while the calls name none", () => {
    expect(reportAgentId(true, 'main')).toBeNull()
    expect(reportAgentId(true, 'a1')).toBe('a1')
    expect(reportAgentId(true, null)).toBeUndefined()
    expect(reportAgentId(false, 'a1')).toBeUndefined()
    let q = enqueueDelivery(EMPTY_QUEUE, { kind: 'delivery', event: 'tool.after' }, 'main', 0)
    q = enqueueDelivery(q, { kind: 'delivery', event: 'tool.after' }, 'a1', 0)
    expect(dueRequests(q, 0, true)[0]?.body).toEqual({ reports: [{ kind: 'delivery', event: 'tool.after', agent_id: null }, { kind: 'delivery', event: 'tool.after', agent_id: 'a1' }] })
    expect(dueRequests(q, 0)[0]?.body).toEqual({ reports: [{ kind: 'delivery', event: 'tool.after' }, { kind: 'delivery', event: 'tool.after' }] })
  })
})

const ANSWER = { result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }
const SUB = { agent_id: 'a1', agent_type: 'general-purpose' }

describe('the conversation every call to the platform server names', () => {
  // `version`: what the session's own row names as its running server (undefined: the row says nothing of it)
  async function started($: any, on: any, version: string | null | undefined) {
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
    const d = dashboard(on)
    if (version !== undefined) d.world.clientVersions = rowNaming(version)
    await startSession($, d, 'terminal')
    const call = (extra: Record<string, unknown>) => $.tool.call({ tool: toolName('50arms_api'), method: 'GET', path: '/api/issues/DX-9', ...extra } as any)
    // the plugin's own 50arms_api calls, as the server received them
    const own = () => d.calls.filter((c: any) => c.tool === '50arms_api').map((c: any) => c.args)
    return { d, reached, call, own }
  }

  test("on a server that takes it, the main conversation's call names `main` and a sub-agent's its agent id, replacing what the model put there", async ($, on) => {
    const k = await started($, on, '0.1.809')
    await k.call({})
    await k.call({ conversation: 'a9' })
    await k.call({ agentId: 'a1' })
    await k.call({ agentId: 'a1', conversation: 'main' })
    expect(k.reached.map(e => e.conversation)).toEqual(['main', 'main', 'a1', 'a1'])
  })

  test('every tool of the server names it, not only 50arms_api', async ($, on) => {
    const k = await started($, on, '0.1.810')
    await $.tool.call({ tool: toolName('docs_read'), id: 'topic.index', agentId: 'a1' } as any)
    expect(k.reached).toEqual([expect.objectContaining({ id: 'topic.index', conversation: 'a1' })])
  })

  for (const [label, version] of [['an older server', '0.1.808'], ['a row that names no version', null], ['an answer without clientVersions', undefined]] as const) {
    test(`on ${label}, no call carries it: the model's own value is taken out, and the plugin's calls name none`, async ($, on) => {
      const k = await started($, on, version)
      await k.call({ conversation: 'main' })
      await k.call({ agentId: 'a1' })
      expect(k.reached.map(e => 'conversation' in e)).toEqual([false, false])
      expect(k.own().length).toBeGreaterThan(0)
      expect(k.own().some((a: any) => 'conversation' in a)).toBe(false)
    })
  }

  test("the plugin's own calls name the main conversation once the row names a server that takes it, and a reconnect onto such a server starts naming it", async ($, on) => {
    const k = await started($, on, '0.1.808')
    expect(k.own().some((a: any) => 'conversation' in a)).toBe(false)
    k.d.world.clientVersions = rowNaming('0.1.809')
    await forceRefresh($, k.d)
    const before = k.own().length
    await forceRefresh($, k.d)
    const after = k.own().slice(before)
    expect(after.length).toBeGreaterThan(0)
    expect(after.every((a: any) => a.conversation === 'main')).toBe(true)
    await k.call({})
    expect(k.reached.at(-1).conversation).toBe('main')
  })

  test("a sub-agent's compaction reads its open refs naming that sub-agent's conversation", async ($, on) => {
    const k = await started($, on, '0.1.809')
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

  test('each delivery report names the conversation it was told to: null for the main one, the agent id for a sub-agent', async ($, on) => {
    const k = await started($, on, '0.1.809')
    k.d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['After a tool.'], { id: 310 })
    await $.classic.SubagentStart(SUB)
    await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
    await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)
    await k.d.clock.settle()
    expect(deliveredReports(k.d, 'tool.after').map(r => r.agent_id)).toEqual([null, 'a1'])
  })

  test('on an older server the delivery reports go out as before, naming no conversation', async ($, on) => {
    const k = await started($, on, '0.1.808')
    k.d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['After a tool.'], { id: 310 })
    await $.classic.SubagentStart(SUB)
    await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
    await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)
    await k.d.clock.settle()
    const sent = deliveredReports(k.d, 'tool.after')
    expect(sent).toHaveLength(2)
    expect(sent.some(r => 'agent_id' in r)).toBe(false)
  })
})
