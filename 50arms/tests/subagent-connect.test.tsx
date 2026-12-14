import "./run-tests-with-npm-test.generated"
// CP-217: a sub-agent's connect moves the session it works for off the plan or card it holds, so the tool-call hook refuses it before it is sent. The caller is read only from
// what the `tool.call` event carries: `agentId` (a sub-agent's call) and `next.origin` (`engine` for the model's call, the plugin's name for a call the plugin raised).
import { describe, expect } from 'claude-code/testing'

import { SUBAGENT_CONNECT_REFUSAL, subagentApiConnectRefusal, subagentSessionConnectRefusal } from '../hooks/plan/subagent-connect'
import { DISCONNECT_GLYPH } from '../hooks/plan/config'
import { test, dashboard, startSession } from './plan-kit'

const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
const API = 'mcp__plugin_50arms_platform__50arms_api'
const ENGINE = { origin: { plugin: 'engine' } }
// the plugin's own call carries its load's id; a call in the loop of a sub-agent the plugin started carries the plugin's name and no load id (CP-330, EV-1448)
const OWN = { origin: { plugin: '50arms', pluginId: '50arms@inline' } }
const STARTED_SUB_AGENT = { origin: { plugin: '50arms' } }
const connectCalls = (d: any) => d.calls.filter((c: any) => c.tool === 'session_connect')
const apiConnects = (d: any) => d.calls.filter((c: any) => c.tool === '50arms_api' && /me\/connect/.test(String(c.args.path)))

describe('the refusal (pure)', () => {
  test("a sub-agent's session_connect that names a target or an assignment is refused, the text saying why in plain words", () => {
    expect(subagentSessionConnectRefusal({ agentId: 'a1', target: 'CP-206' }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(subagentSessionConnectRefusal({ agentId: 'a1', target: 'PLAN-23', disconnect: true } as any, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(subagentSessionConnectRefusal({ agentId: 'a1', assignment_id: 42 }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(SUBAGENT_CONNECT_REFUSAL).toContain('A sub-agent connects no session')
    expect(SUBAGENT_CONNECT_REFUSAL).toContain('already holds')
  })

  test("a sub-agent's connect that names neither goes through (it only signs in)", () => {
    expect(subagentSessionConnectRefusal({ agentId: 'a1' }, ENGINE)).toBeNull()
    expect(subagentSessionConnectRefusal({ agentId: 'a1', target: '' }, ENGINE)).toBeNull()
  })

  test("a sub-agent the plugin started is refused as any sub-agent is", () => {
    expect(subagentSessionConnectRefusal({ agentId: 'a1', target: 'CP-206' }, STARTED_SUB_AGENT)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'POST', path: '/api/plan-sessions/me/connect' }, STARTED_SUB_AGENT)).toBe(SUBAGENT_CONNECT_REFUSAL)
  })

  test("the main thread's connect (no agentId) goes through", () => {
    expect(subagentSessionConnectRefusal({ target: 'PLAN-23' }, ENGINE)).toBeNull()
    expect(subagentSessionConnectRefusal({ target: 'DX-1', assignment_id: 42 }, ENGINE)).toBeNull()
  })

  test("a connect the plugin raised itself goes through whatever the event carries: the thread title, the Disconnect button, the reconnect after a clear", () => {
    expect(subagentSessionConnectRefusal({ target: 'DX-7061', title: 'Dunnock: DX-7061 x' } as any, OWN)).toBeNull()
    expect(subagentSessionConnectRefusal({ target: 'PLAN-23', disconnect: true } as any, OWN)).toBeNull()
    expect(subagentSessionConnectRefusal({ target: 'PLAN-23' }, OWN)).toBeNull()
    expect(subagentSessionConnectRefusal({ agentId: 'a1', target: 'PLAN-23' }, OWN)).toBeNull()
  })

  test("a sub-agent's 50arms_api POST or DELETE to the connect route is refused; any other call is not", () => {
    for (const method of ['POST', 'post', 'DELETE']) expect(subagentApiConnectRefusal({ agentId: 'a1', method, path: '/api/plan-sessions/me/connect' }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'DELETE', path: '/api/plan-sessions/me/connect?target=PLAN-23' }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    // the plan route holds or leaves a plan by the same `me` id
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'POST', path: '/api/plan-sessions/me/plan' }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'DELETE', path: '/api/plan-sessions/me/plan' }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    // and for the session's own id, which a sub-agent knows
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'POST', path: '/api/plan-sessions/0e82d0c8-d6ed/plan' }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'DELETE', path: '/api/plan-sessions/0e82d0c8-d6ed/plan' }, ENGINE)).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'GET', path: '/api/plan-sessions/0e82d0c8-d6ed/plan' }, ENGINE)).toBeNull()
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'POST', path: '/api/plan-sessions/a/b/plan' }, ENGINE)).toBeNull()
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'GET', path: '/api/plan-sessions/me/plan' }, ENGINE)).toBeNull()
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'GET', path: '/api/plan-sessions/me/connect' }, ENGINE)).toBeNull()
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'POST', path: '/api/plan-sessions/me/person-disconnect' }, ENGINE)).toBeNull()
    expect(subagentApiConnectRefusal({ method: 'POST', path: '/api/plan-sessions/me/connect' }, ENGINE)).toBeNull()
    expect(subagentApiConnectRefusal({ agentId: 'a1', method: 'POST', path: '/api/plan-sessions/me/connect' }, OWN)).toBeNull()
  })
})

describe('the tool-call hook', () => {
  test("a sub-agent's session_connect is denied with the text and never sent; the main thread's is sent", async ($, on) => {
    const d = dashboard(on)
    // what beneath the plugin answers a call that is let through, counted
    const reached: any[] = []
    on('tool.call', { tool: CONNECT }, (_$: any, e: any) => (reached.push(e), { result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }) as any)
    await startSession($, d, 'desktop')
    const before = connectCalls(d).length
    const denied = await $.tool.call({ tool: CONNECT, target: 'CP-206', agentId: 'a1' } as any)
    expect(denied.deny).toBe(SUBAGENT_CONNECT_REFUSAL)
    expect(connectCalls(d)).toHaveLength(before)
    expect(reached).toHaveLength(0)
    const sent = await $.tool.call({ tool: CONNECT, target: 'PLAN-23' } as any)
    expect(sent.deny).toBeUndefined()
    expect(reached).toHaveLength(1)
  })

  test("a sub-agent's 50arms_api connect and leave are denied and never sent; its other calls are", async ($, on) => {
    const d = dashboard(on)
    const reached: any[] = []
    on('tool.call', { tool: API }, (_$: any, e: any) => (reached.push(e), { result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }) as any)
    await startSession($, d, 'desktop')
    for (const method of ['POST', 'DELETE']) {
      const denied = await $.tool.call({ tool: API, method, path: '/api/plan-sessions/me/connect', agentId: 'a1' } as any)
      expect(denied.deny).toBe(SUBAGENT_CONNECT_REFUSAL)
    }
    expect(apiConnects(d)).toHaveLength(0)
    expect(reached).toHaveLength(0)
    const read = await $.tool.call({ tool: API, method: 'GET', path: '/api/plans/mine', agentId: 'a1' } as any)
    expect(read.deny).toBeUndefined()
    expect(reached).toHaveLength(1)
  })

  test("a sub-agent's connect and plan hold through 50arms_api are denied, and so is a session_connect naming an assignment", async ($, on) => {
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    for (const path of ['/api/plan-sessions/me/connect', '/api/plan-sessions/me/plan']) {
      expect((await $.tool.call({ tool: API, method: 'POST', path, agentId: 'a1' } as any)).deny).toBe(SUBAGENT_CONNECT_REFUSAL)
    }
    expect((await $.tool.call({ tool: CONNECT, assignment_id: 42, agentId: 'a1' } as any)).deny).toBe(SUBAGENT_CONNECT_REFUSAL)
  })

  test("the band's Disconnect (the plugin's own connect) is sent while the hook refuses sub-agents", async ($, on) => {
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    expect((await band.find({ key: 'disconnect' }))?.text).toBe(DISCONNECT_GLYPH)
    await band.press({ key: 'disconnect' })
    await d.clock.settle()
    expect(connectCalls(d).filter((c: any) => c.args.disconnect)).toEqual([{ server: 'plugin:50arms:platform', tool: 'session_connect', args: { target: 'PLAN-23', disconnect: true } }])
  })
})
