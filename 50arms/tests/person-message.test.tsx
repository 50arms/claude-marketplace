import "./run-tests-with-npm-test.generated"
// CP-366: the plugin tells 50 Arms what its person typed (a lone `ready`, or anything else), so a session in the middle of a conversation is handed no queued work. The kit's dashboard keeps whether it reads the session as talking
// with its person (`world.personTalking`), and its platform server the report it was given for the next sign-in (`world.personNoted`).
import { describe, expect } from 'claude-code/testing'

import { personReportKey, storedMessageOf } from '../hooks/reports/person-message'
import { test, APPROVAL_REQUIRED, dashboard, startSession } from './plan-kit'

const S = 1000
const HOST = 'local_11111111-1111-4111-8111-111111111111'
const ROUTE = 'POST /api/plan-sessions/me/person-message'
const TYPED = { kind: 'composer' }
const NOTE = '<system-reminder>\nThe session "x" you started (local_1) finished a turn.\n</system-reminder>\n'
const say = ($: any, text: string, origin: object = TYPED) => $.prompt.submit({ text, origin } as any)
const reported = (d: any): string[] => d.world.personMessages
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', title: 'PLAN-23: 50 Arms plugin' } as any
const modelConnect = (on: any) => on('tool.call', { tool: CONNECT.tool }, () => ({ result: {}, text: JSON.stringify(APPROVAL_REQUIRED), isError: false }) as any)
const notes = (d: any) => d.world.machine.calls.filter((c: any) => c.person_wrote === true)

// the person approves the sign-in, and the round that waits for it answers
async function approve(d: any) {
  d.world.signIn.approved = true
  await d.clock.advance(45 * S)
  await d.clock.settle()
}

describe('what the person typed is reported', () => {
  test('a typed message is reported before the turn it starts, and each one is', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    d.world.reportReplies[ROUTE] = { delayMs: S }
    let entered = false
    const first = say($, 'plan the settings pages').then(() => (entered = true))
    await d.clock.settle()
    expect(reported(d)).toEqual(['other'])
    expect(entered).toBe(false)
    await d.clock.advance(S)
    await first
    expect(d.world.personTalking).toBe(true)
    delete d.world.reportReplies[ROUTE]
    await say($, 'from my phone', { kind: 'bridge' })
    expect(reported(d)).toEqual(['other', 'other'])
  })

  test('the word ready alone is reported as ready, also behind the notes the desktop app puts in front of it', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    for (const text of ['ready', ' Ready.\n', `${NOTE}${NOTE}ready`]) await say($, text)
    expect(reported(d)).toEqual(['ready', 'ready', 'ready'])
    for (const text of ['ready to merge?', `${NOTE}how we looking?`, 'are you ready']) await say($, text)
    expect(reported(d).slice(3)).toEqual(['other', 'other', 'other'])
  })

  test('a message no person typed is never reported', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    const kinds = ['sdk', 'plugin', 'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator', 'observer', 'observer-activity', 'auto-continuation', 'unclassified']
    for (const kind of kinds) for (const text of ['ready', `${NOTE}go on`]) await say($, text, { kind, name: 'x', server: 'x' })
    await d.clock.advance(60 * S)
    expect(reported(d)).toEqual([])
  })
})

describe('a report 50 Arms did not take', () => {
  test('holds the message 3 seconds at most, is told, and is sent again until it is taken', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    d.world.reportReplies[ROUTE] = { status: 503, delayMs: 5 * S }
    let entered = false
    const typed = say($, 'one question').then(() => (entered = true))
    await d.clock.advance(3 * S)
    await typed
    expect(entered).toBe(true)
    await d.clock.advance(2 * S)
    expect(d.toasts.filter((t: string) => t.includes('does not know yet that you wrote'))).toHaveLength(1)
    d.world.reportReplies[ROUTE] = { status: 503 }
    await d.clock.advance(60 * S)
    expect(reported(d).length).toBeGreaterThan(2)
    expect(d.toasts.filter((t: string) => t.includes('does not know yet that you wrote'))).toHaveLength(1)
    delete d.world.reportReplies[ROUTE]
    await d.clock.advance(60 * S)
    expect(d.world.personTalking).toBe(true)
    const sent = reported(d).length
    await d.clock.advance(300 * S)
    expect(reported(d)).toHaveLength(sent)
  })

  test('is replaced by the word ready typed after it', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    d.world.reportReplies[ROUTE] = { status: 503 }
    await say($, 'one question')
    await say($, 'ready')
    delete d.world.reportReplies[ROUTE]
    await d.clock.advance(120 * S)
    expect(reported(d).at(-1)).toBe('ready')
    expect(reported(d).filter(m => m === 'other')).toHaveLength(1)
    expect(d.world.personTalking).toBe(false)
  })

  test('waits for the next process of the same desktop session, and is forgotten once it is taken', async ($, on) => {
    const d = dashboard(on, {})
    d.setEnv('CLAUDE_CODE_HOST_SESSION_ID', HOST)
    d.stored.set(personReportKey(HOST), { message: 'other', at: d.clock.now() })
    await startSession($, d, 'desktop')
    await d.clock.settle()
    expect(reported(d)).toEqual(['other'])
    expect(d.stored.has(personReportKey(HOST))).toBe(false)
    d.world.reportReplies[ROUTE] = { status: 503 }
    await say($, 'ready')
    await d.clock.settle()
    expect(storedMessageOf(d.stored.get(personReportKey(HOST)))).toBe('ready')
  })
})

describe('a message typed before the sign-in', () => {
  async function signedOut($: any, on: any) {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    return d
  }

  test('rides the sign-in the model asks for, and the session never reads as free', async ($, on) => {
    const d = await signedOut($, on)
    await say($, 'plan the settings pages')
    expect(reported(d)).toEqual([])
    expect(d.toasts.filter((t: string) => t.includes('does not know yet'))).toEqual([])
    await $.tool.call(CONNECT)
    expect(notes(d)).toHaveLength(1)
    await d.clock.settle()
    // the sign-in alone carries it: the report of its own is refused at first
    d.world.reportReplies[ROUTE] = { status: 503 }
    await approve(d)
    expect(d.world.personTalking).toBe(true)
    delete d.world.reportReplies[ROUTE]
    await d.clock.advance(60 * S)
    expect(reported(d).at(-1)).toBe('other')
  })

  test('is named again on the next round of the sign-in when the platform server restarted and lost it', async ($, on) => {
    const d = await signedOut($, on)
    await say($, 'plan the settings pages')
    await $.tool.call(CONNECT)
    await d.clock.settle()
    d.world.personNoted = false
    await d.clock.advance(45 * S)
    expect(d.world.personNoted).toBe(true)
    await approve(d)
    expect(d.world.personTalking).toBe(true)
  })

  test('is named at once when it is typed while the sign-in waits for its approval', async ($, on) => {
    const d = await signedOut($, on)
    await $.tool.call(CONNECT)
    await d.clock.settle()
    expect(notes(d)).toEqual([])
    await say($, 'plan the settings pages')
    await d.clock.settle()
    expect(d.world.personNoted).toBe(true)
    await approve(d)
    expect(d.world.personTalking).toBe(true)
  })

  test('followed by the word ready: the session is on the ready list once it is signed in', async ($, on) => {
    const d = await signedOut($, on)
    await say($, 'plan the settings pages')
    await $.tool.call(CONNECT)
    await d.clock.settle()
    await say($, 'ready')
    await approve(d)
    await d.clock.settle()
    expect(reported(d)).toEqual(['ready'])
    expect(d.world.personTalking).toBe(false)
  })

  test('is reported after the sign-in when the platform server is too old to take it, and the person is told the fix', async ($, on) => {
    const d = await signedOut($, on)
    d.world.personWroteRefused = true
    await say($, 'plan the settings pages')
    await $.tool.call(CONNECT)
    expect(d.toasts.filter((t: string) => t.includes("50 Arms' MCP is older than the plugin"))).toHaveLength(1)
    await approve(d)
    expect(reported(d)).toEqual(['other'])
    expect(d.world.personTalking).toBe(true)
  })
})

describe('a report the platform server must not keep', () => {
  // the server gives what it keeps to the next connect, however much later, so a signed-in session leaves nothing with it
  test('a signed-in session names nothing to it, also when 50 Arms answers after the connect went out', async ($, on) => {
    const d = dashboard(on, {})
    on('tool.call', { tool: CONNECT.tool }, () => ({ result: {}, text: JSON.stringify({ state: 'agent_held' }), isError: false }) as any)
    await startSession($, d, 'desktop')
    d.world.reportReplies[ROUTE] = { status: 503, delayMs: 5 * S }
    const typed = say($, 'one question')
    await d.clock.advance(3 * S)
    await typed
    const connected = $.tool.call(CONNECT)
    await d.clock.advance(30 * S)
    await connected
    expect(notes(d)).toEqual([])
  })

  test('a message 50 Arms took while a sign-in was still being waited for is not named to it', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    await $.tool.call(CONNECT)
    await d.clock.settle()
    d.world.signedOut = null
    await say($, 'plan the settings pages')
    await d.clock.settle()
    expect(reported(d)).toEqual(['other'])
    expect(notes(d)).toEqual([])
  })
})

test("the agent's accepted return to the ready list ends a report still being sent again", async ($, on) => {
  const d = dashboard(on, {})
  on('tool.call', { tool: 'mcp__plugin_50arms_platform__50arms_api' }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { ready: { state: 'ready' } } }), isError: false }) as any)
  await startSession($, d, 'desktop')
  d.world.reportReplies[ROUTE] = { status: 503 }
  await say($, 'that is all, go back on the list')
  await $.tool.call({ tool: 'mcp__plugin_50arms_platform__50arms_api', method: 'POST', path: '/api/plan-sessions/me/return-to-ready', body: { person_words: 'go back on the list', confidence: 5 } } as any)
  delete d.world.reportReplies[ROUTE]
  await d.clock.advance(120 * S)
  expect(d.world.personTalking).toBe(false)
})
