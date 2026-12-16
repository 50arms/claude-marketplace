import "./run-tests-with-npm-test.generated"
// CP-284: 50 Arms marks a record meant only for an idle session (`idleOnly`: the idle nudge and the queued-job nudge, which say "nothing of yours is running"). Claude Code queues a submitted prompt behind a running
// turn, where the plugin cannot look at it again, so the plugin holds such a record until the session has stayed idle for one whole wait of the relay (20 s), then drops it when a sub-agent or a background command of
// the session runs and delivers it otherwise. The surface makes no difference to any of it, so one is tested.
import { describe, expect } from 'claude-code/testing'

import { readWaitAnswer } from '../hooks/relay/answer'
import { WAIT_MS } from '../hooks/relay/config'
import { OUTDATED_SERVER_FIX, outdatedServerDetail } from '../hooks/relay/text'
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
// longer than the waits the plugin needs to see the session idle
const LONG_IDLE_MS = 5 * WAIT_MS

describe('a record meant only for an idle session', () => {
  async function started($: any, on: any, seed: (d: any) => void = () => {}, options: Record<string, unknown> = {}) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SubagentStop', () => ({}) as any)
    on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' }, text: 'running' }) as any)
    // the model's own connect holds the card on the dashboard's row, and its leave ends that hold
    on('tool.call', { tool: CONNECT_JOB.tool }, (_$: any, e: any) => {
      d.world.card = e.disconnect ? null : { id: e.target, title: 'A queued job' }
      const body = e.disconnect ? { session: { cardId: null }, leftCard: { id: e.target, title: 'A queued job' } } : { session: { cardId: e.target } }
      return { result: {}, text: JSON.stringify({ ok: true, status: 200, body }), isError: false } as any
    })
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

  test('a nudge is dropped while a background command of the session runs', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, NUDGE)
    await $.tool.call({ tool: 'Bash', command: 'make build', run_in_background: true } as any)
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
  })

  test('a nudge that arrives in a turn is delivered once, after the turn, when nothing of the session runs', async ($, on) => {
    const d = await started($, on)
    await $.turn.start(START)
    await push(d, NUDGE)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([])
    await $.turn.complete(TURN)
    await d.clock.advance(LONG_IDLE_MS)
    expect(texts(d)).toEqual([NUDGED])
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
    const d = await started($, on, d => d.seedState('heldNudge', { planId: 23, text: NUDGE.text, holds: 'plan:23' }))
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

  // CP-301: a server too old to mark the records is refused loudly, never served on a degraded path that delivers unmarked nudges
  test('a server too old to mark the records stops the relay with the restart to load the current platform MCP, and delivers none of them', async ($, on) => {
    const d = await started($, on)
    await push(d, { cursor: 'c1', text: 'one', idleOnly: undefined })
    expect(texts(d)).toEqual([])
    expect(d.relay.told).toEqual([`[50 Arms plan event] events stopped: events are NOT reaching this session: ${outdatedServerDetail('its events carry no idleOnly')}. Fix: ${OUTDATED_SERVER_FIX}.`])
    expect(d.relay.told[0]).toContain('restart the session to load the current platform MCP')
  })

  test('a mark that is no boolean is a malformed answer', () => {
    const events = [{ cursor: 'c1', text: 'x', urgent: false, idleOnly: 'yes', acks: [] }]
    expect(readWaitAnswer({ content: [{ type: 'text', text: JSON.stringify({ events }) }], isError: false })).toMatchObject({ kind: 'failed' })
  })
})
