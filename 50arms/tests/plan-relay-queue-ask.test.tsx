import "./run-tests-with-npm-test.generated"
// CP-370: the dispatch queue asks a ready agent to take a card and asks another one about a minute later. Claude Code keeps a prompt submitted during a turn until that turn ends, so the plugin holds the ask itself and
// shows it only while the session is idle and 50 Arms still names its card as the session's standing ask (`queue_ask` of GET /api/plan-sessions/me). The surface makes no difference to it, so one is tested.
import { describe, expect } from 'claude-code/testing'

import { readWaitAnswer } from '../hooks/relay/answer'
import { WAIT_MS } from '../hooks/relay/config'
import { test, answerEngineClear, dashboard, engineClears, startSession } from './plan-kit'

const START = { turnId: 't1' } as any
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const CARD = 'CP-7'
const ASK = { cursor: 'c1', text: `Queued work: take ${CARD}`, askCard: CARD }
const ASKED = `[50 Arms plan event] Queued work: take ${CARD}`
const ME = 'GET /api/plan-sessions/me'
// longer than every wait the plugin makes before it shows an ask that stands
const LONG_MS = 3 * WAIT_MS
// the ask stands for a minute, so an idle session is shown it well before one long wait is over
const SOON_MS = WAIT_MS / 2

describe("the dispatch queue's ask to a ready agent", () => {
  async function started($: any, on: any, seed: (d: any) => void = () => {}, options: Record<string, unknown> = {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    const d = dashboard(on, { connected: false, ...options } as any)
    d.relay.server.holdMs = 'timeout_ms'
    d.world.agent = { id: 7, name: 'Katya', avatar_url: null }
    d.world.readyMark = 'app'
    d.world.queueAsk = CARD
    seed(d)
    await startSession($, d, 'desktop')
    return d
  }
  const texts = (d: any): string[] => d.relay.delivered.map((x: { text: string }) => x.text)
  const push = async (d: any, ...events: any[]) => {
    d.relay.push(...events)
    await d.clock.settle()
  }

  test('an ask that reaches an idle session is shown once, well within its minute', async ($, on) => {
    const d = await started($, on)
    await push(d, ASK)
    await d.clock.advance(SOON_MS)
    expect(texts(d)).toEqual([ASKED])
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([ASKED])
  })

  test('an ask that comes while a turn runs is not handed over before that turn ends, then is shown once', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, ASK)
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([])
    await $.turn.complete(TURN)
    await d.clock.advance(SOON_MS)
    expect(texts(d)).toEqual([ASKED])
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([ASKED])
  })

  for (const [what, end] of [
    ['is over', (d: any) => (d.world.queueAsk = null)],
    ['names another card by then', (d: any) => (d.world.queueAsk = 'CP-8')],
    ['still reads as standing after the session took another card', (d: any) => (d.world.card = { id: 'CP-9', title: 'Taken' })],
  ] as const) {
    test(`an ask that ${what} when the turn ends starts no turn`, async ($, on) => {
      const d = await started($, on)
      await $.turn.start(START)
      await push(d, ASK)
      end(d)
      await $.turn.complete(TURN)
      await d.clock.advance(LONG_MS)
      expect(texts(d)).toEqual([])
    })
  }

  test('an ask the session let pass is not shown when the same card is asked for again later', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, ASK)
    d.world.queueAsk = null
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_MS)
    d.world.queueAsk = CARD
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([])
  })

  test('the events behind an ask that waits are delivered at once', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, ASK, { cursor: 'c2', text: 'digest' })
    expect(texts(d)).toEqual(['[50 Arms plan event] digest'])
  })

  test('an ask is not submitted behind a turn that starts while the plugin asks whether it stands', async ($, on) => {
    const d = await started($, on)
    let answer = () => {}
    await push(d, ASK)
    d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: new Promise<void>(resolve => (answer = resolve)) })
    // the turn starts while the first check is still out: a later wait makes a check of its own, which would rightly show the ask to the idle session
    for (let waited = 0; waited < SOON_MS && d.world.apiHolds.length > 0; waited += 100) await d.clock.advance(100)
    expect(d.world.apiHolds).toEqual([])
    expect(texts(d)).toEqual([])
    await $.turn.start(START)
    d.world.queueAsk = null
    answer()
    await d.clock.settle()
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([])
  })

  test('an ask whose check fails is told to the person and shown once the check works', async ($, on) => {
    const d = await started($, on)
    await push(d, ASK)
    d.world.routeThrows[ME] = 'request timed out'
    await d.clock.advance(SOON_MS)
    expect(texts(d)).toEqual([])
    expect(d.toasts.join('\n')).toContain('Queued work not delivered, tried again: ')
    delete d.world.routeThrows[ME]
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([ASKED])
  })

  test('an ask the session refuses is told to the person and tried again', async ($, on) => {
    const d = await started($, on)
    d.relay.dropPrompts('busy')
    await push(d, ASK)
    await d.clock.advance(SOON_MS)
    expect(d.toasts).toContain('Queued work not delivered, tried again: the session did not take the event: busy')
    d.relay.acceptPrompts()
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([ASKED])
  })

  test('an ask queued when the hook module reloads is still shown while it stands', async ($, on) => {
    const d = await started($, on, d => d.seedState('relayOutbox', [{ planId: null, cursor: 'c1', text: ASK.text, urgent: false, acks: [], askCard: CARD }]))
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([ASKED])
  })

  test('an ask held before a /clear is shown in the next conversation while it stands', async ($, on) => {
    answerEngineClear(on)
    // the /clear empties $.state, as the engine does
    const d = await started($, on, () => {}, { stateSteps: true })
    await $.turn.start(START)
    await push(d, ASK)
    await $.turn.complete(TURN)
    await engineClears($, d)
    await d.clock.advance(LONG_MS)
    expect(texts(d)).toEqual([ASKED])
  })

  test('an urgent ask, to hold a card beside other work, still reaches the running turn', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, { ...ASK, urgent: true })
    expect(d.relay.told).toEqual([ASKED])
  })

  test('a shown report that is no dashboard path is a malformed answer', () => {
    const events = [{ cursor: 'c1', text: 'x', urgent: false, idleOnly: false, acks: [], shownReport: 'https://elsewhere.example/shown' }]
    expect(readWaitAnswer({ content: [{ type: 'text', text: JSON.stringify({ events }) }], isError: false })).toMatchObject({ kind: 'failed' })
  })

  test('a card that is no text is a malformed answer', () => {
    const events = [{ cursor: 'c1', text: 'x', urgent: false, idleOnly: false, acks: [], askCard: 7 }]
    expect(readWaitAnswer({ content: [{ type: 'text', text: JSON.stringify({ events }) }], isError: false })).toMatchObject({ kind: 'failed' })
  })
})
