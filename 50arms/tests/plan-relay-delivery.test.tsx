import "./run-tests-with-npm-test.generated"
// DX-4233 / DX-4721: how a relayed event reaches the session. One decision (relay/delivery.ts), made on the server's `urgent` flag and one turn
// fact (is a turn running now): a not-urgent event is ALWAYS a submitted prompt (it waits behind a running turn and wakes an idle session); an
// urgent event is a note ($.session.append) in a running turn and a prompt when none runs. A refused note is a failed delivery (told once, the
// stored cursor does not move, the event is issued again after the backoff while polling goes on, DX-5398), never a quiet prompt. DX-4793: the kit records each accepted note (d.relay.told). UNVERIFIED on
// Claude Code 2.1.293: that the live engine reads an accepted note with the next main-loop tool result; that is for a live session (the E2E items).
import { describe, expect } from 'claude-code/testing'

import { NOTE_MARKER } from '../hooks/plan/config'
import { IDLE, deliveryMode, noteAppended, relayLine, repeatLine, toolResultSent, turnEnded, turnStarted } from '../hooks/relay/delivery'
import { test, SURFACES, dashboard, startSession } from './plan-kit'

const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const START = { turnId: 't1' } as any

// whether the plugin holds the main loop's turn as running, read from its writes
const turnOf = (d: any) => d.stateWrites.filter((w: any) => w.key === 'turn').at(-1)?.value
const runningOf = (d: any) => turnOf(d)?.isRunning

describe('the delivery decision', () => {
  test('only an urgent event in a running turn is a note; everything else is a prompt', () => {
    expect(deliveryMode(true, true)).toBe('note')
    expect(deliveryMode(true, false)).toBe('prompt')
    expect(deliveryMode(false, true)).toBe('prompt')
    expect(deliveryMode(false, false)).toBe('prompt')
  })

  test('the event text is the marker, a space and the text, unchanged', () => {
    expect(relayLine('operator commented on problem 3')).toBe('[50 Arms plan event] operator commented on problem 3')
    expect(repeatLine('key revoked')).toBe('[50 Arms plan event] (repeat of an urgent note already added to this conversation: you have already seen it, so act on it once, never twice) key revoked')
  })
})

describe('the notes a turn did not read', () => {
  test('a note appended in a running turn is pending, with no prompt', () => {
    expect(noteAppended(turnStarted(), 'a')).toEqual({ turn: { isRunning: true, pending: ['a'] }, prompt: null })
  })

  test('a note appended after the turn ended (turn.complete landed between the decision and the append) is a prompt at once, not pending', () => {
    expect(noteAppended(IDLE, 'raced')).toEqual({ turn: IDLE, prompt: 'raced' })
  })

  test('a main-loop tool result reads every pending note; with none pending it hands back the very same state', () => {
    expect(toolResultSent(noteAppended(turnStarted(), 'a').turn)).toEqual(turnStarted())
    const t = turnStarted()
    expect(toolResultSent(t)).toBe(t)
  })

  test('the turn ends: pending notes are prompts, in order, once; none after a tool result; none after an abort', () => {
    let t = noteAppended(turnStarted(), 'one').turn
    t = noteAppended(t, 'two').turn
    expect(turnEnded(t, false)).toEqual({ turn: IDLE, prompts: ['one', 'two'] })
    expect(turnEnded(toolResultSent(t), false)).toEqual({ turn: IDLE, prompts: [] })
    expect(turnEnded(t, true)).toEqual({ turn: IDLE, prompts: [] })
  })

  test('the transitions never change what they are given', () => {
    const t = { isRunning: true, pending: ['a'] }
    noteAppended(t, 'b')
    toolResultSent(t)
    turnEnded(t, false)
    expect(t).toEqual({ isRunning: true, pending: ['a'] })
  })
})

for (const surface of SURFACES) {
  describe(`delivery on ${surface}`, () => {
    test('an idle session gets a submitted prompt, which wakes it', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.push({ cursor: 'c5', text: 'operator commented on problem 3' })
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: '[50 Arms plan event] operator commented on problem 3' }])
    })

    test('a not-urgent event during a running turn is one prompt (queued behind the turn by the engine), never a note', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.turn.start(START)
      expect(runningOf(d)).toBe(true)
      d.relay.push({ cursor: 'c5', text: 'a comment during the turn' })
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: '[50 Arms plan event] a comment during the turn' }])
      expect(d.relay.told).toEqual([])
      expect(d.stored.get('relayCursor:sess-own')).toMatchObject({ cursor: 'c5' })
    })

    test('an urgent event during a running turn is one note and no prompt', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'critical pacing stop', urgent: true })
      await d.clock.settle()
      expect(d.relay.told).toEqual([relayLine('critical pacing stop')])
      expect(d.relay.delivered).toEqual([])
      expect(d.stored.get('relayCursor:sess-own')?.cursor).toBe('c5')
    })

    test('a refused note is a failed delivery: told once, the event is put back for a retry (its cursor was stored at the call), and polling goes on', async ($, on) => {
      const d = dashboard(on)
      d.relay.rejectAppends('append refused')
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'critical pacing stop', urgent: true })
      await d.clock.settle()
      expect(d.relay.told).toEqual([])
      const toasts = d.toasts.filter(t => t.startsWith('Could not tell the model'))
      expect(toasts).toHaveLength(1)
      expect(toasts[0]).toContain(`${NOTE_MARKER}${relayLine('events delayed: the session did not take the event: append refused')}`)
      expect(d.stored.get('relayCursor:sess-own')).toMatchObject({ cursor: 'c5' })
      await d.clock.advance(1_000)
      // DX-5398: the poll carries the refused record's cursor (it is queued for a retry, never asked for again)
      expect(d.relay.calls.at(-1)?.cursor).toBe('c5')
      expect(d.relay.delivered).toEqual([])
    })

    test('an urgent event while idle is a prompt', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.push({ cursor: 'c5', text: 'key revoked', urgent: true })
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: '[50 Arms plan event] key revoked' }])
      expect(d.relay.told).toEqual([])
    })

    test('turn.complete ends the turn: an urgent event is a prompt again', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(runningOf(d)).toBe(false)
      d.relay.push({ cursor: 'c5', text: 'after the turn', urgent: true })
      await d.clock.settle()
      expect(d.relay.delivered.map(x => x.text)).toEqual(['[50 Arms plan event] after the turn'])
    })

    test('an urgent note appended after the last tool result is told once as a prompt when the turn ends', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'critical pacing stop', urgent: true })
      await d.clock.settle()
      expect(turnOf(d)).toEqual({ isRunning: true, pending: ['critical pacing stop'] })
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: repeatLine('critical pacing stop') }])
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
      // not told again by the next turn's end
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toHaveLength(1)
    })

    test('an urgent note followed by a main-loop tool result is read: not told again when the turn ends', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('tool.call', () => ({ result: { ok: true }, text: 'done' }) as any)
      d.seedPending(['critical pacing stop'])
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.tool.call({ tool: 'Bash', command: 'echo hi' } as any)
      expect(turnOf(d)).toEqual({ isRunning: true, pending: [] })
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([])
    })

    test("a sub-agent's tool result does not read the main loop's notes", async ($, on) => {
      const d = dashboard(on)
      on('tool.call', () => ({ result: { ok: true }, text: 'done' }) as any)
      d.seedPending(['critical pacing stop'])
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.tool.call({ tool: 'Bash', command: 'echo hi', agentId: 'agent-1' } as any)
      expect(turnOf(d)).toEqual({ isRunning: true, pending: ['critical pacing stop'] })
    })

    test('two pending notes are each told once, in order', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      d.seedPending(['first stop', 'second stop'])
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: repeatLine('first stop') }, { text: repeatLine('second stop') }])
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
    })

    test('a note the session refuses is a toast, and the next note is still tried', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      d.seedPending(['first stop', 'second stop'])
      let attempts = 0
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.duringPrompt(async () => void attempts++)
      d.relay.dropPrompts('busy')
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(attempts).toBe(2)
      expect(d.toasts.filter(t => t.startsWith('Plan events not told to the session: the session did not take the event: busy'))).toHaveLength(2)
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
    })

    test('an aborted turn tells no pending note as a prompt', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      d.seedPending(['critical pacing stop'])
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([])
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
    })

    test("a sub-agent's turn.complete does not end the main loop's turn", async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.turn.complete({ ...TURN, agentId: 'agent-1' })
      await d.clock.settle()
      expect(runningOf(d)).toBe(true)
    })

    test('a burst of not-urgent events pushed during a turn and after it arrives in order with none lost', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'one' })
      await d.clock.settle()
      await $.turn.complete(TURN)
      d.relay.push({ cursor: 'c6', text: 'two' }, { cursor: 'c7', text: 'three' }, { cursor: 'c8', text: 'four' })
      await d.clock.settle()
      expect(d.relay.delivered.map(x => x.text)).toEqual(['[50 Arms plan event] one', '[50 Arms plan event] two', '[50 Arms plan event] three', '[50 Arms plan event] four'])
      expect(d.stored.get('relayCursor:sess-own')).toMatchObject({ cursor: 'c8' })
    })

    test('a prompt does not mark a turn: a slash command may start none', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.prompt.submit({ text: '/some-local-command' } as any)
      await d.clock.settle()
      expect(runningOf(d)).toBeUndefined()
      d.relay.push({ cursor: 'c5', text: 'still idle' })
      await d.clock.settle()
      expect(d.relay.delivered.map(x => x.text)).toEqual(['[50 Arms plan event] still idle'])
    })

    test('events of one answer are delivered in order, a relay-made record (a digest) too', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.push({ cursor: 'c5', text: 'first' }, { cursor: 'c6', text: 'second' }, { cursor: 'c6.5', text: 'a digest' })
      await d.clock.settle()
      expect(d.relay.delivered.map(x => x.text)).toEqual(['[50 Arms plan event] first', '[50 Arms plan event] second', '[50 Arms plan event] a digest'])
    })
  })
}
