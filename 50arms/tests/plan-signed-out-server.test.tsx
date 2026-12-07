import "./run-tests-with-npm-test.generated"
// A session with no key is served by a connected 50 Arms server that lists only `session_connect` and `restart_notice`. The engine words a call to any other tool the same as a call to a
// server that is not there ("no connected MCP tool"), so the plugin tells the states apart by the session's tool list, from one place: the server is absent (none of its tools listed), it is
// there and the session is signed out (its bootstrap tools only), or a sign-in has been completed and the list does not show it yet (a window that ends by itself).
import { describe, expect } from 'claude-code/testing'

import { SIGN_IN_INVITATION } from '../hooks/bundle/floor'
import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { SIGNED_OUT_LABEL, SIGN_IN_TOOLS_WAIT_MS } from '../hooks/plan/config'
import { STARTUP_DEADLINE_MS, STARTUP_FAILURE_LINE } from '../hooks/plan/startup'
import { PACING_READ_DEADLINE_MS, resetPacing } from '../hooks/plan/pacing-line'
import { test, dashboard, EVENT_TEXT, firstPrompt, forceRefresh, relayPhase, startSession, STAMP_LINE } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const texts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23' } as any
const CONNECTED = JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23 } } })
const NEVER_CONNECTED = /never connected/
const JUST_SIGNED_IN = /just signed in and its 50 Arms tools are not listed yet.*try again in a few seconds/
const PLAN_REFUSED = JSON.stringify({ ok: false, status: 409, body: { error: 'plan_mismatch' } })
const AGENT_LIMIT = JSON.stringify({ state: 'agent_limit_reached', instruction: 'Every team agent is in use.' })
const AGENT_NEEDED = JSON.stringify({ state: 'agent_needed', instruction: 'No team agent exists for this session.' })
// the prompt's context without its time stamp (a signed-out prompt has none: the stamp is the bundle's)
const prompt = async ($: any) => ((await $.prompt.submit({ text: 'next' })).context ?? []).filter((l: string) => !STAMP_LINE.test(l)) as string[]

// a pacing line with room for a sub-agent: a claim made by a signed-in session is admitted and counted
const RESET = '2026-10-08T12:00:00.000Z'
const PACING = {
  account: 'uuid:u1',
  level: 'on_pace',
  budget: null,
  resets_at: RESET,
  main_agents: 1,
  sub_agents: 0,
  reserved_agents: 0,
  line: 'Pacing line.',
  spend: null,
  limits: [{ limit: 'five_hour', level: 'on_pace', state: 'spare', headroom_minutes: 60, resets_in_minutes: 100, used_percent: 3, target_percent: 95, critical_percent: 99, resets_at: RESET }],
  worst_limit: 'five_hour',
  reason: null,
}

// the engine's own answer beneath the pacing guard: a started sub-agent
// `connectText`: what the model's own session_connect answers (every other tool call is answered `ran`)
async function signedOutSession($: any, on: any, options: Parameters<typeof dashboard>[1] = {}, connectText?: string) {
  resetPacing()
  on('classic.SessionStart', () => ({}) as any)
  on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
  if (connectText === undefined) on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
  else on('tool.call', { tool: 'mcp__plugin_50arms_platform__session_connect' }, () => ({ result: {}, text: connectText, isError: false }) as any)
  const d = dashboard(on, { signedOut: 'signed-out', connected: false, pacingLine: { body: PACING }, ...options })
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

  test('the session start is told the sign-in invitation, not left waiting for a tool the server will not list', async ($, on) => {
    const d = await signedOutSession($, on)
    d.contextReads.length = 0
    const pending = firstPrompt($, 'startup')
    await d.clock.advance(CONTEXT_DEADLINE_MS + 1_000)
    expect((await pending).startLines).toEqual([SIGN_IN_INVITATION])
  })

  test('the start texts reach the session on its next prompt once it signs in, with the app listing the new tools 10 s later', async ($, on) => {
    const d = await signedOutSession($, on)
    d.world.listDelayMs = 10_000
    d.contextReads.length = 0
    const first = firstPrompt($, 'startup')
    await d.clock.advance(CONTEXT_DEADLINE_MS + 1_000)
    expect((await first).startLines).toEqual([SIGN_IN_INVITATION])
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    await d.clock.settle()
    await d.clock.advance(15_000)
    expect(await prompt($)).toEqual([EVENT_TEXT('session_start')])
  })

  test('Sign in at the band, with the app listing the new tools 10 s after the key is stored: the session leaves the signed-out state with no restart, and its next sub-agent is counted', async ($, on) => {
    const d = await signedOutSession($, on)
    d.world.listDelayMs = 10_000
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
    expect(d.claimsAllowed).toHaveLength(1)
  })

  // the Sign in press is a person's: it lifts the stop of a key a person revoked while the session was closed, which the server lists no tools for either
  test('Sign in from the signed-out view says a person is signing in, on the press only', async ($, on) => {
    const d = await signedOutSession($, on, { signedOut: 'revoked' })
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    expect(await texts(band)).toContain(SIGNED_OUT_LABEL)
    expect(d.world.signIn.calls).toEqual([])
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    expect(d.world.signIn.calls[0]?.person_sign_in).toBe(true)
    expect(d.calls.filter(c => c.tool === 'session_connect' && c.args.person_sign_in === true)).toHaveLength(1)
  })
})

// a sign-in that stored the key but whose tool list is still the bootstrap one: calls answer unreachable (the relay retries, the spawn claim stays strict) until the list shows the key or the window ends
for (const lag of [8_500, 12_000, 14_500]) {
  describe(`the agent's own connect that signs in, with the app listing the dashboard tools ${lag} ms later`, () => {
    test('the relay comes back by itself, and a sub-agent started in between is counted or refused, never let through uncounted', async ($, on) => {
      const d = await signedOutSession($, on, {}, CONNECTED)
      d.world.listDelayMs = lag
      const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
      d.world.signedOut = null
      d.world.keyStoredAt = d.clock.now()
      d.world.planId = 23
      await $.tool.call(CONNECT)
      await d.clock.advance(9_000)
      const pending = spawn($)
      await d.clock.advance(6_000)
      const denied = (await pending).deny
      if (denied === undefined) expect(d.claimsAllowed).toHaveLength(1)
      else expect(denied).toMatch(JUST_SIGNED_IN)
      await d.clock.advance(30_000)
      expect(d.world.tools).toBe('full')
      expect(d.relay.calls.length).toBeGreaterThan(0)
      // not ended for good (off, stopped): its wait is out, and the phase it last wrote is the retry's until a wait answers
      expect(['streaming', 'retrying']).toContain(relayPhase(d))
      expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
      expect(await texts(band)).not.toContain('Disconnected')
      expect(d.restartCalls).toEqual([])
    })
  })
}

// a connect that stored the key opens the window whatever else it answers: refused its plan, or finding no team agent
for (const [name, answer] of [['refused its plan', PLAN_REFUSED], ['finding no team agent (agent_needed)', AGENT_NEEDED], ['finding every team agent in use', AGENT_LIMIT]] as const) {
  describe(`the agent's own connect that signs in ${name}`, () => {
    test('opens the window: a sub-agent started inside it is refused for the true reason, not let through uncounted', async ($, on) => {
      const d = await signedOutSession($, on, {}, answer)
      d.world.listDelayMs = 1_000_000_000
      d.world.signedOut = null
      d.world.keyStoredAt = d.clock.now()
      await $.tool.call(CONNECT)
      await d.clock.advance(1_000)
      const pending = spawn($)
      await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
      const denied = (await pending).deny
      expect(denied).toMatch(JUST_SIGNED_IN)
      expect(denied).not.toMatch(NEVER_CONNECTED)
      expect(d.claimsAllowed).toEqual([])
    })
  })
}

describe('a session start inside the window of a completed sign-in', () => {
  test('is owed, and told once the tool list shows the sign-in, with no restart notice', async ($, on) => {
    const d = await signedOutSession($, on)
    d.world.listDelayMs = 10_000
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    d.world.signIn.approved = true
    // until the key is stored (the approval answers the waiting call), then the first prompt, while the list is still the bootstrap one
    for (let i = 0; i < 120 && d.world.signedOut !== null; i++) await d.clock.advance(500)
    expect(d.world.signedOut).toBeNull()
    await d.clock.settle()
    const first = await firstPrompt($, 'startup')
    expect(first.startLines).toBeUndefined()
    await d.clock.advance(20_000)
    expect(await prompt($)).toEqual([EVENT_TEXT('session_start')])
    expect(await prompt($)).toEqual([])
    expect(d.restartCalls).toEqual([])
  })
})

describe('the window of a completed sign-in ends by itself', () => {
  test('a tool list that never changes: after the window the session reads signed out again and its sub-agents start outside pacing', async ($, on) => {
    const d = await signedOutSession($, on, {}, CONNECTED)
    d.world.listDelayMs = 1_000_000_000
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    d.world.signedOut = null
    d.world.keyStoredAt = d.clock.now()
    await $.tool.call(CONNECT)
    await d.clock.advance(SIGN_IN_TOOLS_WAIT_MS + 5_000)
    await forceRefresh($, d)
    expect(await texts(band)).toContain(SIGNED_OUT_LABEL)
    expect(await texts(band)).not.toContain('Disconnected')
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toBeUndefined()
    expect(d.claimsAllowed).toEqual([])
  })

  test('a sign-in the dashboard refused its team agent: the window ends with the list unchanged, and nothing is left reading unreachable', async ($, on) => {
    const d = await signedOutSession($, on)
    d.world.listDelayMs = 1_000_000_000
    d.world.signIn.answer = { text: AGENT_NEEDED }
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    await d.clock.advance(SIGN_IN_TOOLS_WAIT_MS + 5_000)
    await forceRefresh($, d)
    expect(await texts(band)).not.toContain('Disconnected')
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toBeUndefined()
    expect(d.claimsAllowed).toEqual([])
  })

  test('a plugin reload in the middle: the fresh load still finds the window and keeps reading the session as signing in, not signed out', async ($, on) => {
    resetPacing()
    on('classic.SessionStart', () => ({}) as any)
    on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
    on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
    const d = dashboard(on)
    d.world.tools = 'signed-out'
    d.world.signedOut = null
    d.world.listDelayMs = 10_000
    d.world.keyStoredAt = d.clock.now()
    d.seedState('signInDueUntil', d.clock.now() + 12_000)
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    await d.clock.advance(5_000)
    expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
    await d.clock.advance(30_000)
    expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
    expect(d.world.planId).toBe(23)
    expect(await texts(band)).not.toContain('Disconnected')
  })
})

describe('a server that is really absent, or a session that worked and then lost its key', () => {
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

  test('a session that answered before and then lost its key (its server lists only the bootstrap tools) is signed out: the band says so, its sub-agents start outside pacing, and it recovers with no restart', async ($, on) => {
    resetPacing()
    on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
    on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
    d.world.signedOut = 'lapsed'
    d.world.tools = 'signed-out'
    await $.command.run({ command: '50arms-plan' })
    await d.clock.advance(20_000)
    expect(await texts(band)).toContain(SIGNED_OUT_LABEL)
    expect(await texts(band)).not.toContain('Disconnected')
    const pending = spawn($)
    await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
    expect((await pending).deny).toBeUndefined()
    expect(d.toasts.filter(t => t.startsWith('Usage pacing'))).toEqual([])
    expect(d.claimsAllowed).toEqual([])
    // the key is back and the app lists the full tools: the next read works with nothing done by hand
    d.world.signedOut = null
    d.world.tools = 'full'
    await $.command.run({ command: '50arms-plan' })
    await d.clock.advance(20_000)
    expect(await texts(band)).not.toContain(SIGNED_OUT_LABEL)
    expect(await texts(band)).not.toContain('Disconnected')
    expect(d.world.planId).toBe(23)
    expect(d.restartCalls).toEqual([])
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
