import "./run-tests-with-npm-test.generated"
// A session with no key is served by a connected 50 Arms server that lists only `session_connect` and `restart_notice`. The engine words a call to any other tool the same as a call to a
// server that is not there ("no connected MCP tool"), so the plugin tells the states apart by the session's tool list, from one place: the server is absent (none of its tools listed), it is
// there and the session is signed out (its bootstrap tools only), or a sign-in has been completed and the list does not show it yet (a window that ends by itself).
import { describe, expect } from 'claude-code/testing'

import { SIGN_IN_INVITATION } from '../hooks/bundle/floor'
import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { SIGNED_OUT_LABEL, SIGN_IN_TOOLS_WAIT_MS } from '../hooks/plan/config'
import { REFUSAL_PREFIX } from '../hooks/plan/pacing-guard'
import { STARTUP_DEADLINE_MS, STARTUP_FAILURE_LINE } from '../hooks/plan/startup'
import { PACING_READ_DEADLINE_MS, resetPacing } from '../hooks/plan/pacing-line'
import { bandLabel } from '../hooks/plan/words'
import { test, dashboard, EVENT_TEXT, firstPrompt, forceRefresh, momentText, OWN_SESSION, relayPhase, SESSION_MOMENTS, startSession, STAMP_LINE } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const texts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
// the band's state, told by the source's own labels (never retyped): signed out, Disconnected (the server absent), or neither
const DISCONNECTED_LABEL = bandLabel({ phase: 'unreachable' } as any)
const bandState = async (band: any): Promise<'signed-out' | 'disconnected' | 'other'> => {
  const said = await texts(band)
  if (said.includes(SIGNED_OUT_LABEL)) return 'signed-out'
  return said.includes(DISCONNECTED_LABEL) ? 'disconnected' : 'other'
}
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23' } as any
const CONNECTED = JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23 } } })
const PLAN_REFUSED = JSON.stringify({ ok: false, status: 409, body: { error: 'plan_mismatch' } })
const AGENT_LIMIT = JSON.stringify({ state: 'agent_limit_reached', instruction: 'Every team agent is in use.' })
const AGENT_NEEDED = JSON.stringify({ state: 'agent_needed', instruction: 'No team agent exists for this session.' })
// the prompt's context without its time stamp (a signed-out prompt has none: the stamp is the bundle's)
const prompt = async ($: any) => ((await $.prompt.submit({ text: 'next' })).context ?? []).filter((l: string) => !STAMP_LINE.test(l)) as string[]
const connectCalls = (d: any) => d.calls.filter((c: any) => c.tool === 'session_connect')

// a start the pacing guard refused (its refusal begins with the source's own prefix)
const expectRefused = (denied: string | undefined) => expect(denied?.startsWith(REFUSAL_PREFIX)).toBe(true)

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
// a sub-agent start, run to the end of its pacing read: the answer, and the toasts it raised
async function startSubAgent($: any, d: any) {
  const toasted = d.toasts.length
  const pending = spawn($)
  await d.clock.advance(PACING_READ_DEADLINE_MS + 1)
  const answer = await pending
  return { deny: answer.deny as string | undefined, toasts: d.toasts.slice(toasted) as string[] }
}
const mountBand = ($: any) => $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })

// a session without a key, its start-up deadline passed, the band mounted
async function signedOutPastDeadline($: any, on: any) {
  const d = await signedOutSession($, on)
  await d.clock.advance(STARTUP_DEADLINE_MS + 2_000)
  return { d, band: await mountBand($) }
}
// a Sign in at the band, approved, with the app listing the new tools 10 s after the key is stored; `listedAfterMs` is how long the clock then runs on
async function signInAtBand($: any, on: any, listedAfterMs: number) {
  const d = await signedOutSession($, on)
  d.world.listDelayMs = 10_000
  const band = await mountBand($)
  await band.press({ key: 'sign-in' })
  await d.clock.settle()
  d.world.signIn.approved = true
  await d.clock.advance(45_000)
  await d.clock.settle()
  await d.clock.advance(listedAfterMs)
  return { d, band }
}

// An absent server still reads Disconnected after the deadline, with one MCP failure raised (plan-lifecycle.test.tsx), and is refused its sub-agent starts, as is a signed-in session
// whose server drops (pacing-guard.test.tsx): those are not repeated here.
describe('a session that worked and then lost its key', () => {
  // a session that answered before and then lost its key: its server lists only the bootstrap tools
  async function lapsedKey($: any, on: any) {
    resetPacing()
    on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'parent-model', agentId: 'new' }) as any)
    on('tool.call', () => ({ result: {}, text: 'ran', isError: false }) as any)
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    const band = await mountBand($)
    expect(await bandState(band)).toBe('other')
    d.world.signedOut = 'lapsed'
    d.world.tools = 'signed-out'
    await $.command.run({ command: '50arms-plan' })
    await d.clock.advance(20_000)
    return { d, band }
  }

  test('a session that lost its key reads signed out, never Disconnected', async ($, on) => {
    const { band } = await lapsedKey($, on)
    expect(await bandState(band)).toBe('signed-out')
  })

  test('a session that lost its key has its sub-agent start let through, with no pacing failure raised', async ($, on) => {
    const { d } = await lapsedKey($, on)
    const { deny, toasts } = await startSubAgent($, d)
    expect(deny).toBeUndefined()
    expect(toasts).toEqual([])
  })

  test('a session that lost its key claims no slot for its sub-agent', async ($, on) => {
    const { d } = await lapsedKey($, on)
    await startSubAgent($, d)
    expect(d.claimsAllowed).toEqual([])
  })

  // the key is back and the app lists the full tools: the next read works with nothing done by hand
  async function keyBack($: any, on: any) {
    const { d, band } = await lapsedKey($, on)
    d.world.signedOut = null
    d.world.tools = 'full'
    await $.command.run({ command: '50arms-plan' })
    await d.clock.advance(20_000)
    return { d, band }
  }

  test('a session whose key is back leaves the signed-out state by itself', async ($, on) => {
    const { band } = await keyBack($, on)
    expect(await bandState(band)).toBe('other')
  })

  test('a session whose key is back loads its plan again', async ($, on) => {
    const { d } = await keyBack($, on)
    expect(d.world.planId).toBe(23)
  })

  test('a session whose key is back needs no restart', async ($, on) => {
    const { d } = await keyBack($, on)
    expect(d.restartCalls).toEqual([])
  })
})

describe('a session that holds no key, on a server that lists only its bootstrap tools', () => {
  test('the band says signed out, not Disconnected, after the start-up deadline', async ($, on) => {
    const { band } = await signedOutPastDeadline($, on)
    expect(await bandState(band)).toBe('signed-out')
  })

  test('no MCP failure is raised after the start-up deadline', async ($, on) => {
    const { d } = await signedOutPastDeadline($, on)
    expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.mcp)).toEqual([])
  })

  test('a sub-agent start goes through', async ($, on) => {
    const d = await signedOutSession($, on)
    const { deny } = await startSubAgent($, d)
    expect(deny).toBeUndefined()
  })

  test('a sub-agent start raises no pacing failure', async ($, on) => {
    const d = await signedOutSession($, on)
    const { toasts } = await startSubAgent($, d)
    expect(toasts).toEqual([])
  })

  test('a sub-agent start claims no slot', async ($, on) => {
    const d = await signedOutSession($, on)
    await startSubAgent($, d)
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
    await first
    const band = await mountBand($)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    await d.clock.settle()
    await d.clock.advance(15_000)
    expect(await prompt($)).toEqual([EVENT_TEXT('session_start')])
  })

  // Sign in at the band, with the app listing the new tools 10 s after the key is stored
  test('Sign in at the band leaves the signed-out state', async ($, on) => {
    const { band } = await signInAtBand($, on, 20_000)
    expect(await bandState(band)).toBe('other')
  })

  test('Sign in at the band needs no restart', async ($, on) => {
    const { d } = await signInAtBand($, on, 20_000)
    expect(d.restartCalls).toEqual([])
  })

  test('the next sub-agent after a Sign in at the band is counted', async ($, on) => {
    const { d } = await signInAtBand($, on, 20_000)
    const { deny } = await startSubAgent($, d)
    expect(deny).toBeUndefined()
    expect(d.claimsAllowed).toHaveLength(1)
  })

  // the Sign in press is a person's: it lifts the stop of a key a person revoked while the session was closed, which the server lists no tools for either
  async function revokedKeyBand($: any, on: any) {
    const d = await signedOutSession($, on, { signedOut: 'revoked' })
    return { d, band: await mountBand($) }
  }

  test('nothing says a person is signing in before the press', async ($, on) => {
    const { d } = await revokedKeyBand($, on)
    expect(d.world.signIn.calls).toEqual([])
    expect(connectCalls(d).filter((c: any) => c.args.person_sign_in === true)).toEqual([])
  })

  // that the press sends the flag is covered in plan-sign-in-offered.test.tsx; what is new here is that only one call carries it
  test('only one connect call of a Sign in press says a person is signing in', async ($, on) => {
    const { d, band } = await revokedKeyBand($, on)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    expect(connectCalls(d).filter((c: any) => c.args.person_sign_in === true)).toHaveLength(1)
  })
})

// a sign-in that stored the key but whose tool list is still the bootstrap one: calls answer unreachable (the relay retries, the spawn claim stays strict) until the list shows the key or the window ends
for (const lag of [8_500, 12_000, 14_500]) {
  describe(`the agent's own connect that signs in, with the app listing the dashboard tools ${lag} ms later`, () => {
    async function agentSignIn($: any, on: any) {
      const d = await signedOutSession($, on, {}, CONNECTED)
      d.world.listDelayMs = lag
      const band = await mountBand($)
      d.world.signedOut = null
      d.world.keyStoredAt = d.clock.now()
      d.world.planId = 23
      await $.tool.call(CONNECT)
      await d.clock.advance(9_000)
      const pending = spawn($)
      await d.clock.advance(6_000)
      const denied = (await pending).deny as string | undefined
      await d.clock.advance(30_000)
      return { d, band, denied }
    }

    test('a sub-agent started in between is counted or refused, never let through uncounted', async ($, on) => {
      const { d, denied } = await agentSignIn($, on)
      if (denied === undefined) expect(d.claimsAllowed).toHaveLength(1)
      else {
        expectRefused(denied)
        expect(d.claimsAllowed).toEqual([])
      }
    })

    test('the relay comes back by itself, not ended for good', async ($, on) => {
      const { d } = await agentSignIn($, on)
      expect(d.relay.calls.length).toBeGreaterThan(0)
      // not ended for good (off, stopped): its wait is out, and the phase it last wrote is the retry's until a wait answers
      expect(['streaming', 'retrying']).toContain(relayPhase(d))
    })

    test('the band leaves the signed-out state, and is not Disconnected', async ($, on) => {
      const { band } = await agentSignIn($, on)
      expect(await bandState(band)).toBe('other')
    })

    test('no restart is needed', async ($, on) => {
      const { d } = await agentSignIn($, on)
      expect(d.restartCalls).toEqual([])
    })
  })
}

// a connect that stored the key opens the window whatever else it answers: refused its plan, or finding no team agent
for (const [name, answer] of [['refused its plan', PLAN_REFUSED], ['finding no team agent (agent_needed)', AGENT_NEEDED], ['finding every team agent in use', AGENT_LIMIT]] as const) {
  describe(`the agent's own connect that signs in ${name}`, () => {
    async function startInsideWindow($: any, on: any) {
      const d = await signedOutSession($, on, {}, answer)
      d.world.listDelayMs = 1_000_000_000
      d.world.signedOut = null
      d.world.keyStoredAt = d.clock.now()
      await $.tool.call(CONNECT)
      await d.clock.advance(1_000)
      return { d, ...(await startSubAgent($, d)) }
    }

    test('a sub-agent started inside the window is refused', async ($, on) => {
      const { deny } = await startInsideWindow($, on)
      expectRefused(deny)
    })

    test('a sub-agent started inside the window claims no slot', async ($, on) => {
      const { d } = await startInsideWindow($, on)
      expect(d.claimsAllowed).toEqual([])
    })
  })
}

describe('a session start inside the window of a completed sign-in', () => {
  // until the key is stored (the approval answers the waiting call), then the first prompt, while the list is still the bootstrap one
  async function signInToWindow($: any, d: any) {
    d.world.listDelayMs = 10_000
    const band = await mountBand($)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    d.world.signIn.approved = true
    for (let i = 0; i < 120 && d.world.signedOut !== null; i++) await d.clock.advance(500)
    expect(d.world.signedOut).toBeNull()
    await d.clock.settle()
  }
  async function firstPromptInWindow($: any, on: any) {
    const d = await signedOutSession($, on)
    await signInToWindow($, d)
    const first = await firstPrompt($, 'startup')
    return { d, first }
  }

  test('is owed: the first prompt inside the window brings no start texts', async ($, on) => {
    const { first } = await firstPromptInWindow($, on)
    expect(first.startLines).toBeUndefined()
  })

  test('is told once the tool list shows the sign-in', async ($, on) => {
    const { d } = await firstPromptInWindow($, on)
    await d.clock.advance(20_000)
    expect(await prompt($)).toEqual([EVENT_TEXT('session_start')])
  })

  test('is told once only', async ($, on) => {
    const { d } = await firstPromptInWindow($, on)
    await d.clock.advance(20_000)
    await prompt($)
    expect(await prompt($)).toEqual([])
  })

  test('brings no restart notice', async ($, on) => {
    const { d } = await firstPromptInWindow($, on)
    await d.clock.advance(20_000)
    await prompt($)
    expect(d.restartCalls).toEqual([])
  })

  test('is read once, with the id it got when it arrived', async ($, on) => {
    const { d } = await firstPromptInWindow($, on)
    const arrived = d.stateWrites.filter((w: any) => w.key === 'behavior').flatMap((w: any) => w.value.pendingStart?.momentId ?? [])
    await d.clock.advance(20_000)
    await prompt($)
    await prompt($)
    expect(d.world.momentReads.map((m: any) => [m.moment, m.moment_id])).toEqual([['start', arrived[0]]])
  })

  // the conversation's first start found the session signed out, so its texts wait for the sign-in; another start then falls into the window
  for (const [source, moment] of SESSION_MOMENTS.filter(([source]) => source !== 'startup')) {
    test(`a ${moment} in the window, after a start that was told the invitation, is told once by itself, with no start texts beside it`, async ($, on) => {
      const d = await signedOutSession($, on)
      for (const [, each] of SESSION_MOMENTS) d.world.momentTexts[each] = [momentText(`${each} moment text`)]
      expect((await firstPrompt($, 'startup')).startLines).toEqual([SIGN_IN_INVITATION])
      await signInToWindow($, d)
      expect((await firstPrompt($, source)).startLines).toBeUndefined()
      await d.clock.advance(20_000)
      expect([...(await prompt($)), ...(await prompt($))]).toEqual([`${moment} moment text`])
    })
  }

  // a hook that began before the sign-in was completed: its session read is held while the key is stored, then answered while only the bootstrap tools are listed
  for (const source of ['startup', 'resume']) {
    test(`a ${source} whose hook began before the sign-in was completed is owed as unreachable: no invitation to sign in, no restart ask`, async ($, on) => {
      const d = await signedOutSession($, on)
      d.world.listDelayMs = 10_000
      const band = await mountBand($)
      await band.press({ key: 'sign-in' })
      await d.clock.settle()
      await $.classic.SessionStart({ source, cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      let release!: () => void
      d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: new Promise<void>(r => (release = r)) })
      const pending = $.prompt.submit({ text: 'hello' })
      for (let i = 0; i < 20 && d.world.apiHolds.length > 0; i++) await d.clock.advance(50)
      expect(d.world.apiHolds).toEqual([])
      d.world.signIn.approved = true
      for (let i = 0; i < 120 && d.world.signedOut !== null; i++) await d.clock.advance(500)
      expect(d.world.signedOut).toBeNull()
      release()
      const context: string[] = ((await pending).context ?? []).filter((l: string) => !STAMP_LINE.test(l))
      expect(context).toEqual([])
      expect(d.restartCalls).toEqual([])
    })
  }

  // its connection record is on disk, so it is a session known to be on a plan: it is told that its instructions are still loading, as for any start the server could not be asked for
  test('a resume of a session on a plan in the window is told the loading line, then its texts once', async ($, on) => {
    const d = await signedOutSession($, on, { connected: true })
    d.world.momentTexts.resume = [momentText('resume moment text')]
    await signInToWindow($, d)
    const first = await firstPrompt($, 'resume')
    expect(first.startLines).toHaveLength(1)
    expect(first.startLines![0]).toMatch(/loading/)
    await d.clock.advance(20_000)
    expect([...(await prompt($)), ...(await prompt($))].filter(l => /loading|resume moment text/.test(l))).toEqual(['resume moment text'])
    expect(d.restartCalls).toEqual([])
  })
})

describe('the window of a completed sign-in ends by itself', () => {
  // a tool list that never changes
  async function listNeverChanges($: any, on: any) {
    const d = await signedOutSession($, on, {}, CONNECTED)
    d.world.listDelayMs = 1_000_000_000
    const band = await mountBand($)
    d.world.signedOut = null
    d.world.keyStoredAt = d.clock.now()
    await $.tool.call(CONNECT)
    await d.clock.advance(SIGN_IN_TOOLS_WAIT_MS + 5_000)
    await forceRefresh($, d)
    return { d, band }
  }

  test('a tool list that never changes: after the window the session reads signed out again, not Disconnected', async ($, on) => {
    const { band } = await listNeverChanges($, on)
    expect(await bandState(band)).toBe('signed-out')
  })

  test('a tool list that never changes: after the window its sub-agents start outside pacing', async ($, on) => {
    const { d } = await listNeverChanges($, on)
    const { deny } = await startSubAgent($, d)
    expect(deny).toBeUndefined()
  })

  test('a tool list that never changes: after the window its sub-agents claim no slot', async ($, on) => {
    const { d } = await listNeverChanges($, on)
    await startSubAgent($, d)
    expect(d.claimsAllowed).toEqual([])
  })

  // a sign-in the dashboard refused its team agent: the window ends with the list unchanged
  async function signInRefusedItsAgent($: any, on: any) {
    const d = await signedOutSession($, on)
    d.world.listDelayMs = 1_000_000_000
    d.world.signIn.answer = { text: AGENT_NEEDED }
    const band = await mountBand($)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    await d.clock.advance(SIGN_IN_TOOLS_WAIT_MS + 5_000)
    await forceRefresh($, d)
    return { d, band }
  }

  test('a sign-in the dashboard refused its team agent: nothing is left reading Disconnected', async ($, on) => {
    const { band } = await signInRefusedItsAgent($, on)
    expect(await bandState(band)).not.toBe('disconnected')
  })

  test('a sign-in the dashboard refused its team agent: a sub-agent start goes through', async ($, on) => {
    const { d } = await signInRefusedItsAgent($, on)
    const { deny } = await startSubAgent($, d)
    expect(deny).toBeUndefined()
  })

  test('a sign-in the dashboard refused its team agent: a sub-agent start claims no slot', async ($, on) => {
    const { d } = await signInRefusedItsAgent($, on)
    await startSubAgent($, d)
    expect(d.claimsAllowed).toEqual([])
  })

  // a plugin reload in the middle: the fresh load still finds the window
  async function reloadInWindow($: any, on: any) {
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
    return { d, band: await mountBand($) }
  }

  test('a plugin reload in the middle: the fresh load keeps reading the session as signing in, not signed out', async ($, on) => {
    const { d, band } = await reloadInWindow($, on)
    await d.clock.advance(5_000)
    expect(await bandState(band)).not.toBe('signed-out')
  })

  test('a plugin reload in the middle: the session ends on its plan, not signed out and not Disconnected', async ($, on) => {
    const { d, band } = await reloadInWindow($, on)
    await d.clock.advance(35_000)
    expect(await bandState(band)).toBe('other')
    expect(d.world.planId).toBe(23)
  })
})
