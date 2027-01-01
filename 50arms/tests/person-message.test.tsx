import "./run-tests-with-npm-test.generated"
// CP-366: the plugin tells 50 Arms what its person typed (a lone `ready`, or anything else), which takes back an agreed clear that has not run (CP-410). The kit's dashboard keeps
// each report that reached it (`world.personMessages`) and those it took (`world.personMessagesTaken`).
import { describe, expect } from 'claude-code/testing'

import { personMessageOf, personReportKey, storedMessageOf } from '../hooks/reports/person-message'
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
// 50 Arms answers the report with a text for the model
const answerWith = (d: any, context: string, delayMs?: number) => (d.world.reportReplies[ROUTE] = { status: 200, delayMs, body: { clear_withdrawn: false, context } })
const timesTold = (r: any, text: string): number => (r.context ?? []).filter((c: string) => c === text).length
const taken = (d: any): string[] => d.world.personMessagesTaken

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
    expect(taken(d)).toEqual(['other'])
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

  test('a message no person typed is no report, whatever its text', () => {
    const kinds = ['sdk', 'plugin', 'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator', 'observer', 'observer-activity', 'auto-continuation', 'unclassified']
    expect(kinds.flatMap(kind => ['ready', `${NOTE}go on`].map(text => personMessageOf({ kind }, text)))).toEqual(Array(2 * kinds.length).fill(null))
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
    expect(taken(d)).toEqual(['other'])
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
    expect(taken(d)).toEqual(['ready'])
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

describe('the text 50 Arms answers a report with', () => {
  const CHANGED = 'person: clicked SLN-16521'
  // a message spoken on a voice call: the person's own origin, behind the note Claude Code puts in front of it
  const SPOKEN = `<system-reminder>\nThe first line of text after this note that is not a system reminder came from a voice call that the user started from this session.\n</system-reminder>\n\n\nwhy this one?`

  test('reaches the model with the typed or spoken message it answers, and with no later one', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    for (const text of ['why this one?', SPOKEN]) {
      answerWith(d, CHANGED)
      expect(timesTold(await say($, text), CHANGED)).toBe(1)
      delete d.world.reportReplies[ROUTE]
      expect(timesTold(await say($, 'and then?'), CHANGED)).toBe(0)
    }
  })

  // 4 s is past the message's own wait, 25 s past the send's deadline too
  for (const late of [4 * S, 25 * S]) {
    test(`that comes ${late / S} s after its message is told with the next message, once`, async ($, on) => {
      const d = dashboard(on, {})
      await startSession($, d, 'desktop')
      answerWith(d, CHANGED, late)
      const first = say($, 'why this one?')
      await d.clock.advance(3 * S)
      expect(timesTold(await first, CHANGED)).toBe(0)
      delete d.world.reportReplies[ROUTE]
      await d.clock.advance(late)
      await d.clock.settle()
      expect(timesTold(await say($, 'hello?'), CHANGED)).toBe(1)
      expect(timesTold(await say($, 'thanks'), CHANGED)).toBe(0)
    })
  }

  test('waits for the next message when its own did not enter the session', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    answerWith(d, CHANGED)
    d.relay.dropPrompts('blocked')
    await say($, 'why this one?')
    d.relay.acceptPrompts()
    delete d.world.reportReplies[ROUTE]
    expect(timesTold(await say($, 'why this one?'), CHANGED)).toBe(1)
  })

  test('is none in a refusal, whatever its body holds', async ($, on) => {
    const d = dashboard(on, {})
    await startSession($, d, 'desktop')
    d.world.reportReplies[ROUTE] = { status: 503, body: { error: 'down', context: CHANGED } }
    expect(timesTold(await say($, 'why this one?'), CHANGED)).toBe(0)
    delete d.world.reportReplies[ROUTE]
    expect(timesTold(await say($, 'hello?'), CHANGED)).toBe(0)
  })
})

describe('a message typed before the sign-in', () => {
  async function signedOut($: any, on: any) {
    const d = dashboard(on, { signedOut: 'signed-out' })
    modelConnect(on)
    await startSession($, d, 'desktop')
    return d
  }

  test('is reported once the session is signed in, the newest one alone', async ($, on) => {
    const d = await signedOut($, on)
    await say($, 'plan the settings pages')
    await $.tool.call(CONNECT)
    await d.clock.settle()
    await say($, 'the billing page too')
    expect(reported(d)).toEqual([])
    expect(d.toasts.filter((t: string) => t.includes('does not know yet'))).toEqual([])
    await approve(d)
    expect(taken(d)).toEqual(['other'])
  })

  test('followed by the word ready: only ready is reported after the sign-in', async ($, on) => {
    const d = await signedOut($, on)
    await say($, 'plan the settings pages')
    await $.tool.call(CONNECT)
    await d.clock.settle()
    await say($, 'ready')
    await approve(d)
    await d.clock.settle()
    expect(reported(d)).toEqual(['ready'])
  })
})
