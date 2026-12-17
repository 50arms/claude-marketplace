import "./run-tests-with-npm-test.generated"
// DX-4880: the model sits idle while the person decides, so each outcome reaches it as a prompt that wakes it (`woken`), never as an
// appended row (`relay.told`) only a later turn would read.
// DX-4548: a sign-in the MODEL started (its session_connect answered approval_required) is watched by the plugin, which tells the
// model once how it ended (approved, denied or expired), so the person never has to type "approved" into the chat.
import { describe, expect } from 'claude-code/testing'

import { SIGN_IN_MIN_ROUND_MS } from '../hooks/plan/config'
import { signInApprovedNote, signInDeniedNote, signInExpiredNote } from '../hooks/plan/notes'
import { relayLine } from '../hooks/relay/delivery'
import { test, APPROVAL_PENDING, APPROVAL_URL, APPROVAL_REQUIRED, CONFIRM_CODE, dashboard, startSession, linksOf, woken } from './plan-kit'

const CALL = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23', title: 'PLAN-23: 50 Arms plugin' } as any
const connectCalls = (d: any) => d.calls.filter((c: any) => c.server === 'plugin:50arms:platform' && c.tool === 'session_connect')
// the model's own call answers the new request, as the MCP does
const modelConnect = (on: any) => on('tool.call', { tool: 'mcp__plugin_50arms_platform__session_connect' }, () => ({ result: {}, text: JSON.stringify(APPROVAL_REQUIRED), isError: false }) as any)

async function modelAsks($: any, d: any) {
  await $.tool.call(CALL)
  await d.clock.settle()
}

describe('a sign-in the model started', () => {
  test('approved: the model is told once to call session_connect again, and the wait ends', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    // the watch repeats the model's own arguments, and tells nothing while the request is open
    // the desktop model connect carries the thread's real title as the app holds it, never the title the model claimed
    expect(connectCalls(d)[0].args).toEqual({ target: 'PLAN-23', title: 'PLAN-23 Agent mode' })
    await d.clock.advance(45_000)
    expect([...d.relay.told, ...woken(d)]).toEqual([])
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toEqual([relayLine(signInApprovedNote(CONFIRM_CODE, 'PLAN-23'))])
    expect(d.relay.told).toEqual([])
    expect(woken(d)[0]).toContain('call session_connect again now')
    // nothing more is told or asked afterwards
    const calls = connectCalls(d).length
    await d.clock.advance(300_000)
    expect(woken(d)).toHaveLength(1)
    expect(connectCalls(d)).toHaveLength(calls)
  })

  // CP-142: the model is told through a prompt that settles only when the turn ends; the band must already have dropped the link and code
  test('approved: the band link and code are gone when the model is told, before its turn ends', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    await modelAsks($, d)
    expect((await linksOf(band)).map(l => l.href)).toContain(APPROVAL_URL)
    const prompts = d.relay.holdPrompts()
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    // the tell is queued behind the running turn, which has not ended
    expect(prompts.held()).toBeGreaterThan(0)
    expect((await linksOf(band)).map(l => l.href)).not.toContain(APPROVAL_URL)
    expect((await band.findAll({ type: 'Text' })).map((t: any) => t.text)).not.toContain(`code ${CONFIRM_CODE}`)
    prompts.release()
    await d.clock.settle()
  })

  test('told once: the same request asked again and approved again tells nothing more', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toHaveLength(1)
    // the key is lost again and the model asks for the very same request id
    d.world.signedOut = 'signed-out'
    d.world.signIn.approved = false
    await modelAsks($, d)
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toHaveLength(1)
  })

  test('denied: the model is told, once, and one toast says so', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    d.world.signIn.answer = { text: JSON.stringify({ state: 'denied', instruction: 'The user denied the request.' }) }
    await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toEqual([relayLine(signInDeniedNote(CONFIRM_CODE))])
    expect(d.relay.told).toEqual([])
    expect(d.toasts).toContain('Sign in was denied.')
  })

  test('expired: the model is told a renewed request is open, and the renewed request is shown and watched, so its approval is told too', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    d.world.signIn.expireAfterCalls = 3
    modelConnect(on)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    for (let i = 0; i < 5; i++) await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toEqual([relayLine(signInExpiredNote(CONFIRM_CODE))])
    expect(d.relay.told).toEqual([])
    expect(woken(d)[0]).toContain('a renewed request is already open')
    expect(d.toasts).toEqual([])
    // and is watched: its approval is told once, with its own code
    d.world.signIn.approved = true
    await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toEqual([relayLine(signInExpiredNote(CONFIRM_CODE)), relayLine(signInApprovedNote('NEWCODE9', 'PLAN-23'))])
    expect(d.relay.told).toEqual([])
  })

  test('a renewed request the model receives as approval_pending is still shown to the person', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    // the model's own call answers a request this session has not shown yet, but as pending
    const renewed = JSON.stringify({ ...APPROVAL_PENDING, approvalUrl: `${APPROVAL_URL}-renewed`, confirmCode: 'NEWCODE9' })
    on('tool.call', { tool: 'mcp__plugin_50arms_platform__session_connect' }, () => ({ result: {}, text: renewed, isError: false }) as any)
    // the plugin's own wait on that request is still pending
    d.world.signIn.answer = { text: renewed, waits: true }
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    await modelAsks($, d)
    expect((await linksOf(band)).map(l => l.href)).toContain(`${APPROVAL_URL}-renewed`)
    expect(d.toasts).toEqual([])
    expect(connectCalls(d).length).toBeGreaterThan(0)
  })

  test('a request with no id is refused: it is not watched and nothing is told', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    on('tool.call', { tool: 'mcp__plugin_50arms_platform__session_connect' }, () => ({ result: {}, text: JSON.stringify({ ...APPROVAL_REQUIRED, approvalUrl: 'http://localhost:5555/' }), isError: false }) as any)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    expect(connectCalls(d)).toHaveLength(0)
    expect(d.toasts.some(t => t.includes('had no id'))).toBe(true)
    expect([...d.relay.told, ...woken(d)]).toEqual([])
    // DX-4630: nothing stays drawn for the refused request, and a later Sign in press starts its own watch
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    expect((await linksOf(band)).map(l => l.href)).not.toContain('http://localhost:5555/')
    d.world.signIn.answer = undefined
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    expect(connectCalls(d).length).toBeGreaterThan(0)
    expect((await linksOf(band)).map(l => l.href)).toContain(APPROVAL_URL)
  })

  for (const reason of ['clear', 'resume'] as const) {
    test(`/${reason} mid-watch ends the watch: no further session_connect call, nothing told to the new conversation`, async ($, on) => {
      const d = dashboard(on, { signedOut: 'signed-out' })
      modelConnect(on)
      on('session.end', () => ({ sessionId: 's1' }) as any)
      await startSession($, d, 'desktop')
      await modelAsks($, d)
      await $.session.end({ reason } as any)
      const calls = connectCalls(d).length
      d.world.signIn.approved = true
      await d.clock.advance(300_000)
      await d.clock.settle()
      expect(connectCalls(d)).toHaveLength(calls)
      expect([...d.relay.told, ...woken(d)]).toEqual([])
    })
  }

  test('/clear while session_connect is in flight frees the sign-in key at once: the new conversation watch runs', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    on('session.end', () => ({ sessionId: 's1' }) as any)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    // the first watch's session_connect is still out (the MCP's wait); abort it
    await $.session.end({ reason: 'clear' } as any)
    const calls = connectCalls(d).length
    await modelAsks($, d)
    expect(connectCalls(d).length).toBeGreaterThan(calls)
  })

  test('an MCP that answers pending at once is not spun: rounds are paced by the minimum round duration', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    d.world.signIn.answer = { text: JSON.stringify(APPROVAL_PENDING) }
    modelConnect(on)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    await d.clock.advance(60_000)
    await d.clock.settle()
    // 60 s at one round per SIGN_IN_MIN_ROUND_MS
    expect(connectCalls(d).length).toBeLessThanOrEqual(60_000 / SIGN_IN_MIN_ROUND_MS + 2)
    expect(connectCalls(d).length).toBeGreaterThan(1)
  })

  test('a repeat call of the model (the request pending) starts no second wait', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    const calls = connectCalls(d).length
    await modelAsks($, d)
    expect(connectCalls(d)).toHaveLength(calls)
  })

  test('the band Sign in press that is denied tells the model nothing: it did not ask', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    d.world.signIn.answer = { text: JSON.stringify({ state: 'denied' }) }
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    expect(d.toasts).toContain('Sign in was denied.')
    expect([...d.relay.told, ...woken(d)]).toEqual([])
  })
})

// CP-314 (dan, 2026-12-14: "this is the agents job, not the operators" and "that message needs to be delivered to the agent, not a toast"): a sign-in that finds no team agent free
// wakes the model with 50 Arms' own words for it (propose an agent, which a person confirms), and the person is shown no toast
describe('a sign-in that finds no team agent free', () => {
  const PROPOSE = 'Propose an agent now.'
  const NEEDED = JSON.stringify({ state: 'agent_needed', instruction: 'OLD WORDS', policies: [{ key: 'a', text: PROPOSE }] })

  test('a press of Sign in: the model is woken to propose an agent, and no toast is shown', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    d.world.signIn.answer = { text: NEEDED }
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toEqual([relayLine(PROPOSE)])
    expect(d.toasts).toEqual([])
  })

  test("the model's own sign-in: the model is woken once to propose an agent, and no toast is shown", async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    await modelAsks($, d)
    d.world.signIn.answer = { text: NEEDED }
    await d.clock.advance(45_000)
    await d.clock.settle()
    expect(woken(d)).toEqual([relayLine(PROPOSE)])
    expect(d.toasts).toEqual([])
  })
})
