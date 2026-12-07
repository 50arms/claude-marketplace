import "./run-tests-with-npm-test.generated"
// A session with no key is served by a connected 50 Arms server that lists only `session_connect` and `restart_notice`. The engine words a call to any other tool the same as a call to a
// server that is not there ("no connected MCP tool"), so the plugin tells the two apart by the session's tool list: the server's tools listed without the one called is a session that
// is signed out, never an absent server.
import { describe, expect } from 'claude-code/testing'

import { SIGNED_OUT_LABEL } from '../hooks/plan/config'
import { STARTUP_DEADLINE_MS, STARTUP_FAILURE_LINE } from '../hooks/plan/startup'
import { PACING_READ_DEADLINE_MS, resetPacing } from '../hooks/plan/pacing-line'
import { test, dashboard, startSession } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const texts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23' } as any
const CONNECTED = JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23 } } })
const NEVER_CONNECTED = /never connected/

// the engine's own answer beneath the pacing guard: a started sub-agent
// `connectText`: what the model's own session_connect answers (every other tool call is answered `ran`)
async function signedOutSession($: any, on: any, options: Parameters<typeof dashboard>[1] = {}, connectText?: string) {
  resetPacing()
  on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
  if (connectText === undefined) on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
  else on('tool.call', { tool: 'mcp__plugin_50arms_platform__session_connect' }, () => ({ result: {}, text: connectText, isError: false }) as any)
  const d = dashboard(on, { signedOut: 'signed-out', connected: false, ...options })
  d.world.tools = 'signed-out'
  await startSession($, d, 'desktop')
  return d
}
const spawn = ($: any) => $.agent.spawn({ prompt: 'work', subagentType: 'general-purpose' })

describe('a session that holds no key, on a server that lists only its bootstrap tools', () => {
  test('the band says signed out and offers Sign in, with no MCP failure after the start-up deadline', async ($, on) => {
    const d = await signedOutSession($, on)
    await d.clock.advance(STARTUP_DEADLINE_MS + 2_000)
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    const said = await texts(band)
    expect(said).toContain(SIGNED_OUT_LABEL)
    expect(said).not.toContain('Disconnected')
    expect((await band.find({ key: 'sign-in' })).text).toBe('Sign in')
    expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.mcp)).toEqual([])
  })

  test('a sub-agent start goes through, nothing claimed', async ($, on) => {
    const d = await signedOutSession($, on)
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toBeUndefined()
    expect(d.toasts.filter(t => t.startsWith('Usage pacing'))).toEqual([])
    expect(d.claimsAllowed).toEqual([])
  })

  test('Sign in at the band, with the app listing the new tools a little after the key is stored: the session leaves the signed-out state with no restart', async ($, on) => {
    const d = await signedOutSession($, on)
    d.world.listLag = 4
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    expect(await texts(band)).toContain(SIGNED_OUT_LABEL)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    await d.clock.settle()
    await d.clock.advance(20_000)
    expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
    expect(await texts(band)).not.toContain('Disconnected')
    expect(d.world.tools).toBe('full')
    expect(d.restartCalls).toEqual([])
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toBeUndefined()
  })

  test("the agent's own connect that signs in, with the tool list updated later: the session leaves the signed-out state with no restart", async ($, on) => {
    const d = await signedOutSession($, on, {}, CONNECTED)
    d.world.listLag = 4
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    d.world.signedOut = null
    await $.tool.call(CONNECT)
    await d.clock.settle()
    await d.clock.advance(20_000)
    expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
    expect(await texts(band)).not.toContain('Disconnected')
    expect(d.world.tools).toBe('full')
    expect(d.restartCalls).toEqual([])
  })
})

describe('a server that is really absent, or a signed-in session whose claim fails', () => {
  test('an absent server (no tool of it listed) is still Disconnected after the deadline, and a sub-agent start is refused', async ($, on) => {
    resetPacing()
    on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
    on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
    const d = dashboard(on, { mcp: 'down' })
    await startSession($, d, 'desktop')
    await d.clock.advance(STARTUP_DEADLINE_MS + 2_000)
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    expect(await texts(band)).toContain('Disconnected')
    expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.mcp)).toHaveLength(1)
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toMatch(NEVER_CONNECTED)
  })

  test('a signed-in session whose server lists only the sign-in tools for a moment: its spawns stay under the cap, it holds its plan, and it recovers with no restart', async ($, on) => {
    resetPacing()
    on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
    on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    const before = await texts(band)
    expect(before).not.toContain(SIGNED_OUT_LABEL)
    d.world.tools = 'signed-out'
    d.world.listLag = 1_000
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toMatch(/Usage pacing/)
    expect(d.claimsAllowed).toEqual([])
    await $.command.run({ command: '50arms-plan' })
    await d.clock.advance(20_000)
    expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
    expect(d.world.planId).toBe(23)
    // the server's full list is back (the app updated it): the next read and the next spawn work with nothing done by hand
    d.world.tools = 'full'
    await d.clock.advance(20_000)
    await $.command.run({ command: '50arms-plan' })
    await d.clock.settle()
    expect(await texts(band)).not.toContain('Disconnected')
    expect(d.restartCalls).toEqual([])
    const again = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await again).deny).toBeUndefined()
  })

  test('a signed-in session whose server then drops is still refused its sub-agent start', async ($, on) => {
    resetPacing()
    on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
    on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
    const options: Parameters<typeof dashboard>[1] = {}
    const d = dashboard(on, options)
    await startSession($, d, 'desktop')
    options.mcp = 'down'
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toMatch(/Usage pacing/)
    expect(d.claimsAllowed).toEqual([])
  })
})
