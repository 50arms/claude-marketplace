import "./run-tests-with-npm-test.generated"
// CP-284: 50 Arms marks a record meant only for an idle session (`idleOnly`: the idle nudge and the queued-job nudge, which say "nothing of yours is running"). Claude Code queues a submitted prompt behind a running
// turn, where the plugin cannot look at it again, so the plugin holds such a record until the session has stayed idle for one whole wait of the relay (20 s), then drops it when a sub-agent or a background command of
// the session (one that 50 Arms still counts as running) runs and delivers it otherwise. The surface makes no difference to any of it, so one is tested.
import { describe, expect } from 'claude-code/testing'

import { readWaitAnswer } from '../hooks/relay/answer'
import { COUNTED_AGAIN_MS, WAIT_MS } from '../hooks/relay/config'
import { isCountedCall } from '../hooks/relay/counted-call'
import { test, dashboard, startSession, answerEngineClear, engineClears } from './plan-kit'

const KEY = 'relayCursor:sess-own'
const START = { turnId: 't1' } as any
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const NUDGE = { cursor: 'c1', text: 'You still hold this queued job', idleOnly: true }
const NUDGED = '[50 Arms plan event] You still hold this queued job'
const SUB = { agent_id: 'a1', agent_type: 'general-purpose' } as any
// the model's own connect that takes a queued card job, and its leave of that card
const CONNECT_JOB = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'CP-7' } as any
const LEAVE_JOB = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'CP-7', disconnect: true } as any
// longer than the two waits the plugin needs to see the session idle
const LONG_IDLE_MS = 3 * WAIT_MS
// a command is aged with `d.suspend`, which moves the clock the plugin reads without running the 90 waits in between
const MINUTE_MS = 60_000
const API = 'mcp__plugin_50arms_platform__50arms_api'
// the model's own call that the dashboard counts as the session at work
const CARD_READ = { tool: API, method: 'GET', path: '/api/issues/CP-7' } as any
// longer than the dashboard goes without counting a session's calls again
const QUIET_MS = 2 * COUNTED_AGAIN_MS

describe('a record meant only for an idle session', () => {
  async function started($: any, on: any, seed: (d: any) => void = () => {}, options: Record<string, unknown> = {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SubagentStop', () => ({}) as any)
    let commands = 0
    on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: `bg${++commands}` }, text: 'running' }) as any)
    // the model's own connect holds the card on the dashboard's row, and its leave ends that hold
    on('tool.call', { tool: CONNECT_JOB.tool }, (_$: any, e: any) => {
      d.world.card = e.disconnect ? null : { id: e.target, title: 'A queued job' }
      const body = e.disconnect ? { session: { cardId: null }, leftCard: { id: e.target, title: 'A queued job' } } : { session: { cardId: e.target } }
      return { result: {}, text: JSON.stringify({ ok: true, status: 200, body }), isError: false } as any
    })
    on('tool.call', { tool: API }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }) as any)
    const d = dashboard(on, options as any)
    d.relay.server.holdMs = 'timeout_ms'
    seed(d)
    await startSession($, d, 'desktop')
    return d
  }
  const texts = (d: any): string[] => d.relay.delivered.map((x: { text: string }) => x.text)
  const push = async (d: any, ...events: any[]) => {
    d.relay.push(...events)
    await d.clock.settle()
  }

  test('a nudge that arrives in a turn which then starts a background sub-agent is dropped: it never reaches the session, not even once the sub-agent has ended', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.classic.SubagentStart(SUB)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    await $.turn.complete({ ...TURN, agentId: 'a1' })
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
    expect(d.stored.get(KEY)).toMatchObject({ planId: 23, cursor: 'c1' })
  })

  test('a nudge is dropped while a background command of the session that started less than 30 minutes ago runs', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await $.tool.call({ tool: 'Bash', command: 'make build', run_in_background: true } as any)
    await $.turn.complete(TURN)
    d.suspend(28 * MINUTE_MS)
    await push(d, NUDGE)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  // 50 Arms counts a background command as running work for 30 minutes from its start, so a nudge it sends after that is meant for the session although the command is still up
  test('a nudge is delivered when the only running work is a background command that started 30 minutes ago', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run preview', run_in_background: true } as any)
    await $.turn.complete(TURN)
    d.suspend(30 * MINUTE_MS)
    await push(d, NUDGE)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  test('a nudge is dropped while a younger background command runs beside one too old to count', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await $.tool.call({ tool: 'Bash', command: 'npm run preview', run_in_background: true } as any)
    await $.turn.complete(TURN)
    d.suspend(30 * MINUTE_MS)
    await $.turn.start(START)
    await $.tool.call({ tool: 'Bash', command: 'make build', run_in_background: true } as any)
    await push(d, NUDGE)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  test('a nudge that arrives in a turn which makes no 50 Arms call is delivered once, after the turn, when nothing of the session runs', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, NUDGE)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  test('a nudge that reaches a session which stays idle is delivered once', async ($, on) => {
    const d = await started($, on)
    await push(d, NUDGE)
    await d.clock.advance(2 * LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  // CP-377: the dashboard decides a new nudge by itself once the session has worked and stopped again, so one held while the session worked is outdated
  for (const [who, call] of [['the session', CARD_READ], ['a sub-agent of it', { ...CARD_READ, agentId: 'a1' }]] as const) {
    test(`a nudge held while a turn runs in which ${who} calls 50 Arms is never shown`, async ($, on) => {
      const d = await started($, on)
      await $.tool.call(CARD_READ)
      await d.clock.advance(QUIET_MS)
      await $.turn.start(START)
      await push(d, NUDGE)
      await $.tool.call(call)
      await $.turn.complete(TURN)
      await d.clock.advance(LONG_IDLE_MS)
      expect(texts(d)).toEqual([])
    })
  }

  test('the next nudge is delivered after one was dropped for a working turn', async ($, on) => {
    const d = await started($, on)
    await $.tool.call(CARD_READ)
    await d.clock.advance(QUIET_MS)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.tool.call(CARD_READ)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
    await push(d, { ...NUDGE, cursor: 'c2' })
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  // the dashboard counts a session's calls at most once a minute, and sends the queued-job nudge again only after a call it counted: dropped here, the nudge would never come again
  test('a nudge is kept when the only call made since is too close to the one before it to be counted', async ($, on) => {
    const d = await started($, on)
    await $.tool.call(CARD_READ)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.tool.call(CARD_READ)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  test('a nudge is dropped by a long turn whose calls never pause for a minute', async ($, on) => {
    const d = await started($, on)
    await $.tool.call(CARD_READ)
    await $.turn.start(START)
    await push(d, NUDGE)
    for (let waited = 0; waited <= COUNTED_AGAIN_MS; waited += WAIT_MS) {
      await d.clock.advance(WAIT_MS)
      await $.tool.call(CARD_READ)
    }
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  test('a nudge is not submitted behind a turn that starts while the plugin checks what the session holds, and is dropped when that turn calls 50 Arms', async ($, on) => {
    const d = await started($, on)
    await $.tool.call(CARD_READ)
    await d.clock.advance(QUIET_MS)
    await push(d, NUDGE)
    let answer = () => {}
    d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: new Promise<void>(resolve => (answer = resolve)) })
    await d.clock.advance(2 * WAIT_MS)
    expect(d.world.apiHolds).toEqual([])
    await $.turn.start(START)
    answer()
    await d.clock.settle()
    expect(texts(d)).toEqual([])
    await $.tool.call(CARD_READ)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  test('a nudge behind another prompt just sent to an idle session waits for the turn that prompt starts, and is dropped when that turn leaves a sub-agent running', async ($, on) => {
    const d = await started($, on)
    await push(d, { cursor: 'c0', text: 'digest' }, NUDGE)
    expect(texts(d)).toEqual(['[50 Arms plan event] digest'])
    await $.turn.start(START)
    await $.classic.SubagentStart(SUB)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual(['[50 Arms plan event] digest'])
  })

  test('a prompt still queued when the turn ends starts its own turn within one wait, and the nudge waits for that one too', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.turn.complete(TURN)
    await d.clock.advance(WAIT_MS)
    await $.turn.start(START)
    await $.classic.SubagentStart(SUB)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  test('the records behind a held nudge are delivered at once, an urgent one into the running turn', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, NUDGE, { cursor: 'c2', text: 'digest' }, { cursor: 'c3', text: 'critical pacing stop', urgent: true })
    expect(texts(d)).toEqual(['[50 Arms plan event] digest'])
    expect(d.relay.told).toEqual(['[50 Arms plan event] critical pacing stop'])
    expect(d.stored.get(KEY)).toMatchObject({ planId: 23, cursor: 'c3' })
  })

  // CP-342: the nudge names the job the session held when it came; the session's row, read as the nudge is submitted, decides whether it still holds it
  test('a nudge for a card job the session gives back before it stays idle is never submitted', async ($, on) => {
    const d = await started($, on)
    await $.tool.call(CONNECT_JOB)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.tool.call(LEAVE_JOB)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  test('a nudge held before a /clear is not submitted into the next conversation once the session no longer holds the job', async ($, on) => {
    answerEngineClear(on)
    // the /clear empties $.state, as the engine does
    const d = await started($, on, () => {}, { stateSteps: true })
    await $.tool.call(CONNECT_JOB)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.turn.complete(TURN)
    // the job ended and the clear's report left it: the dashboard's row holds no card
    d.world.card = null
    await engineClears($, d)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  test('a nudge held before a /clear is submitted into the next conversation while the session still holds the job', async ($, on) => {
    answerEngineClear(on)
    // the /clear empties $.state, as the engine does
    const d = await started($, on, () => {}, { stateSteps: true })
    await $.tool.call(CONNECT_JOB)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.turn.complete(TURN)
    await engineClears($, d)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  test('a nudge held when the hook module reloads is delivered once the session stays idle', async ($, on) => {
    const d = await started($, on, d => d.seedState('heldNudge', { planId: 23, text: NUDGE.text, holds: 'plan:23', countsFrom: 0 }))
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  test('a nudge the session refuses is told to the person and tried again', async ($, on) => {
    const d = await started($, on)
    d.relay.dropPrompts('busy')
    await push(d, NUDGE)
    await d.clock.advance(LONG_IDLE_MS)
    expect(d.toasts).toContain('Nudge not delivered, tried again: the session did not take the event: busy')
    d.relay.acceptPrompts()
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
  })

  // CP-457: 50 Arms counts a nudge as delivered only once the plugin reports that the session was shown it
  const SHOWN = '/api/plan-sessions/me/pacing-tickets/7/shown'
  const REPORTED = { ...NUDGE, shownReport: SHOWN }
  const posted = (d: any, path = SHOWN) => d.reports.filter((r: any) => r.method === 'POST' && r.path === path)
  const TURN_REPORT = 'PUT /api/plan-sessions/me/turn-activity'
  // the turn the nudge's prompt begins, as the session raises it
  const nudgeTurnStarts = async ($: any, d: any) => {
    await $.turn.start({ text: NUDGED, turnId: 't2' } as any)
    await d.clock.settle()
  }

  test('CHK-128230: a held nudge that names a shown report has it made once, after its prompt entered the session', async ($, on) => {
    const d = await started($, on)
    await push(d, REPORTED)
    expect(texts(d)).toEqual([])
    expect(posted(d)).toEqual([])
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
    await nudgeTurnStarts($, d)
    await d.clock.advance(LONG_IDLE_MS)
    expect(posted(d)).toHaveLength(1)
  })

  for (const order of ['before', 'after'] as const) {
    test(`CHK-128262: a shown nudge is reported only once the start of its own turn was tried, when the turn starts ${order} the prompt settles`, async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies[TURN_REPORT] = { delayMs: 5_000 }
      const held = order === 'before' ? d.relay.holdPrompts() : null
      await push(d, REPORTED)
      await d.clock.advance(LONG_IDLE_MS)
      await nudgeTurnStarts($, d)
      held?.release()
      await d.clock.settle()
      expect(texts(d)).toEqual([NUDGED])
      expect(d.turnActivity.at(-1)).toMatchObject({ activity: 'in_turn' })
      expect(posted(d)).toEqual([])
      await d.clock.advance(5_000)
      expect(posted(d)).toHaveLength(1)
    })
  }

  test('CHK-128262: a start report that fails does not hold the shown report back', async ($, on) => {
    const d = await started($, on)
    d.world.reportReplies[TURN_REPORT] = { status: 503 }
    await push(d, REPORTED)
    await d.clock.advance(LONG_IDLE_MS)
    await nudgeTurnStarts($, d)
    expect(posted(d)).toHaveLength(1)
  })

  test('a shown nudge whose turn the session never starts is still reported', async ($, on) => {
    const d = await started($, on)
    await push(d, REPORTED)
    await d.clock.advance(2 * LONG_IDLE_MS)
    expect(posted(d)).toHaveLength(1)
  })

  test('CHK-128233: a nudge that names no shown report is shown and reports nothing', async ($, on) => {
    const d = await started($, on)
    await push(d, NUDGE)
    await d.clock.advance(LONG_IDLE_MS)
    await nudgeTurnStarts($, d)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
    expect(d.reports.filter((r: any) => r.method === 'POST' && r.path.endsWith('/shown'))).toEqual([])
  })

  test('CHK-128231: a nudge dropped for running work never reports itself shown', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, REPORTED)
    await $.classic.SubagentStart(SUB)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
    expect(posted(d)).toEqual([])
  })

  test('CHK-128231: a nudge the session refuses reports itself shown only once a later try is taken', async ($, on) => {
    const d = await started($, on)
    d.relay.dropPrompts('busy')
    await push(d, REPORTED)
    await d.clock.advance(LONG_IDLE_MS)
    expect(posted(d)).toEqual([])
    d.relay.acceptPrompts()
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
    await nudgeTurnStarts($, d)
    expect(posted(d)).toHaveLength(1)
  })

  test('CHK-128232: a nudge held across a /clear reports itself once shown in the next conversation', async ($, on) => {
    answerEngineClear(on)
    const d = await started($, on, () => {}, { stateSteps: true })
    await $.tool.call(CONNECT_JOB)
    await $.turn.start(START)
    await push(d, REPORTED)
    await $.turn.complete(TURN)
    await engineClears($, d)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
    await nudgeTurnStarts($, d)
    expect(posted(d)).toHaveLength(1)
  })

  test('CHK-128232: a nudge held when the hook module reloads reports itself once shown', async ($, on) => {
    const d = await started($, on, d => d.seedState('heldNudge', { planId: 23, text: NUDGE.text, holds: 'plan:23', countsFrom: 0, shownReport: SHOWN }))
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
    await nudgeTurnStarts($, d)
    expect(posted(d)).toHaveLength(1)
  })

  test('CHK-128232: a newer nudge with the same words that replaces a held one reports only its own path', async ($, on) => {
    const newer = '/api/plan-sessions/me/pacing-tickets/8/shown'
    const d = await started($, on)
    await push(d, REPORTED)
    await push(d, { ...REPORTED, cursor: 'c2', shownReport: newer })
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
    await nudgeTurnStarts($, d)
    expect(posted(d)).toEqual([])
    expect(posted(d, newer)).toHaveLength(1)
  })

  test('only an accepted call on a card, a plan or a connect is one the dashboard is sure to count', () => {
    const counted = (call: object, isOk = true) => isCountedCall({ tool: API, ...call }, isOk)
    expect(counted({ method: 'GET', path: '/api/issues' })).toBe(true)
    expect(counted({ method: 'GET', path: '/api/issues/CP-7' })).toBe(true)
    expect(counted({ method: 'PATCH', path: '/api/issues/CP-7/edit' })).toBe(true)
    expect(counted({ method: 'POST', path: '/api/issues/CP-7/comments/12/reply' })).toBe(true)
    expect(counted({ method: 'GET', path: '/api/plans/25' })).toBe(true)
    expect(counted(CONNECT_JOB)).toBe(true)
    expect(counted({ method: 'GET', path: '/api/issues/CP-7' }, false)).toBe(false)
    expect(counted({ method: 'GET', path: '/api/issues/CP-7/usage-series' })).toBe(false)
    expect(counted({ method: 'GET', path: '/api/plan-sessions/me/pause' })).toBe(false)
    expect(counted({ method: 'GET', path: '/api/behavior-policies' })).toBe(false)
    expect(counted({ tool: 'mcp__plugin_50arms_platform__docs_search' })).toBe(false)
  })

  test('a mark that is no boolean is a malformed answer', () => {
    const events = [{ cursor: 'c1', text: 'x', urgent: false, idleOnly: 'yes', acks: [] }]
    expect(readWaitAnswer({ content: [{ type: 'text', text: JSON.stringify({ events }) }], isError: false })).toMatchObject({ kind: 'failed' })
  })
})
