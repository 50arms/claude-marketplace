import "./run-tests-with-npm-test.generated"
// DX-4233 / DX-4721: how a relayed event reaches the session. One decision (relay/delivery.ts), made on the server's `urgent` flag and one turn
// fact (is a turn running now): a not-urgent event is ALWAYS a submitted prompt (it waits behind a running turn and wakes an idle session); an
// urgent event is a note ($.session.append) in a running turn and a prompt when none runs. A refused note is a failed delivery (told once, the
// stored cursor does not move, the event is issued again after the backoff while polling goes on, DX-5398), never a quiet prompt. DX-4793: the kit records each accepted note (d.relay.told). UNVERIFIED on
// Claude Code 2.1.293: that the live engine reads an accepted note with the next main-loop tool result; that is for a live session (the E2E items).
import { describe, expect } from 'claude-code/testing'

import { NOTE_MARKER } from '../hooks/plan/config'
import { IDLE, noteAppended, notesCarried, relayLine, toolResultSent, turnEnded, turnStarted, unreadNotesLine } from '../hooks/relay/delivery'
import { test, SURFACES, dashboard, startSession } from './plan-kit'

const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const START = { turnId: 't1' } as any

// whether the plugin holds the main loop's turn as running, read from its writes
const turnOf = (d: any) => d.stateWrites.filter((w: any) => w.key === 'turn').at(-1)?.value
const runningOf = (d: any) => turnOf(d)?.isRunning

describe('the delivery decision', () => {
  test('the event text is the marker, a space and the text, unchanged', () => {
    expect(relayLine('operator commented on problem 3')).toBe('[50 Arms plan event] operator commented on problem 3')
  })

  // DX-7976: Claude Code keeps a note the turn did not read and adds it beside the next prompt (a live transcript showed the note and a prompt
  // repeating its text reach the model in one message), so the prompt that wakes the session points at the notes and carries none of their text
  test('the prompt for unread notes carries the marker and, for several, their count', () => {
    expect(unreadNotesLine(1).startsWith(relayLine(''))).toBe(true)
    expect(unreadNotesLine(2).startsWith(relayLine(''))).toBe(true)
    expect(unreadNotesLine(2)).toContain('2 notes')
  })
})

describe('the notes a turn did not read', () => {
  test('a note appended in a running turn is pending, with no prompt', () => {
    expect(noteAppended(turnStarted(), 'u-a')).toEqual({ turn: { isRunning: true, pending: ['u-a'] }, unread: null })
  })

  test('a note appended after the turn ended (turn.complete landed between the decision and the append) is unread at once, not pending', () => {
    expect(noteAppended(IDLE, 'u-raced')).toEqual({ turn: IDLE, unread: { count: 1, askCards: [] } })
    expect(noteAppended(IDLE, 'u-raced', 'JOB-DX-1').unread).toEqual({ count: 1, askCards: ['JOB-DX-1'] })
  })

  test('a main-loop tool result reads every pending note; with none pending it hands back the very same state', () => {
    expect(toolResultSent(noteAppended(turnStarted(), 'a').turn)).toEqual(turnStarted())
    const t = turnStarted()
    expect(toolResultSent(t)).toBe(t)
  })

  test('the turn ends: the pending notes are unread; none after a tool result; none after an abort', () => {
    const one = noteAppended(turnStarted(), 'u-one').turn
    expect(turnEnded(one, false)).toEqual({ turn: IDLE, unread: { count: 1, askCards: [] } })
    const t = noteAppended(one, 'u-two').turn
    expect(turnEnded(t, false)).toEqual({ turn: IDLE, unread: { count: 2, askCards: [] } })
    expect(turnEnded(toolResultSent(t), false)).toEqual({ turn: IDLE, unread: null })
    expect(turnEnded(t, true)).toEqual({ turn: IDLE, unread: null })
  })

  test('the unread notes name the cards they ask about only when every one of them is an ask', () => {
    const ask = noteAppended(turnStarted(), 'u-ask', 'JOB-DX-1').turn
    expect(turnEnded(ask, false).unread).toEqual({ count: 1, askCards: ['JOB-DX-1'] })
    const both = noteAppended(ask, 'u-other').turn
    expect(turnEnded(both, false).unread).toEqual({ count: 2, askCards: [] })
    expect(turnEnded(notesCarried(both, ['u-other']), false).unread).toEqual({ count: 1, askCards: ['JOB-DX-1'] })
  })

  test('the notes a model request carried leave pending; the others stay', () => {
    const t = noteAppended(noteAppended(turnStarted(), 'u-1').turn, 'u-2').turn
    expect(notesCarried(t, ['u-1'])).toEqual({ isRunning: true, pending: ['u-2'] })
    expect(turnEnded(notesCarried(t, ['u-1', 'u-2']), false)).toEqual({ turn: IDLE, unread: null })
  })

  test('the transitions never change what they are given', () => {
    const t = { isRunning: true, pending: ['u-a'] }
    noteAppended(t, 'u-b')
    toolResultSent(t)
    turnEnded(t, false)
    expect(t).toEqual({ isRunning: true, pending: ['u-a'] })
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

    test('an urgent note appended after the last tool result is pointed at by one prompt when the turn ends, never told twice', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'critical pacing stop', urgent: true })
      await d.clock.settle()
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(1) }])
      // the note's text reached the conversation once: as the note, never again in the prompt
      expect(d.relay.told).toEqual([relayLine('critical pacing stop')])
      expect(d.relay.delivered.some(x => x.text.includes('critical pacing stop'))).toBe(false)
      // not told again by the next turn's end
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toHaveLength(1)
    })

    test('CHK-106950: a note a later model request of the turn carried sends no prompt when the turn ends', async ($, on) => {
      const d = dashboard(on)
      const reads: string[] = []
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('session.messages', (_$: any, e: any) => {
        reads.push(e.after)
        return { value: [{ uuid: 'final-answer' }] } as any
      })
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'critical pacing stop', urgent: true })
      await d.clock.settle()
      const [noted] = turnOf(d).pending
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(reads).toEqual([noted])
      expect(d.relay.delivered).toEqual([])
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
    })

    test('CHK-106951: a note with nothing stored after it still sends exactly one prompt', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('session.messages', () => ({ value: [] }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'critical pacing stop', urgent: true })
      await d.clock.settle()
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(1) }])
    })

    test('a read of the engine store that fails counts the note unread: the prompt goes and the failure is toasted once', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('session.messages', () => ({ deny: 'store unreadable' }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push({ cursor: 'c5', text: 'critical pacing stop', urgent: true })
      await d.clock.settle()
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(1) }])
      expect(d.toasts.filter(t => t.includes('store unreadable'))).toHaveLength(1)
    })

    test('an urgent note followed by a main-loop tool result is read: not told again when the turn ends', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('tool.call', () => ({ result: { ok: true }, text: 'done' }) as any)
      d.seedPending(['note-seed'])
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
      d.seedPending(['note-seed'])
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.tool.call({ tool: 'Bash', command: 'echo hi', agentId: 'agent-1' } as any)
      expect(turnOf(d)).toEqual({ isRunning: true, pending: ['note-seed'] })
    })

    test('two pending notes are pointed at by one prompt that names their count and repeats neither', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('session.messages', () => ({ value: [] }) as any)
      d.seedPending(['seed-1', 'seed-2'])
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(2) }])
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
    })

    test('a pointing prompt the session refuses is a toast, tried once', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('session.messages', () => ({ value: [] }) as any)
      d.seedPending(['seed-1', 'seed-2'])
      let attempts = 0
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.duringPrompt(async () => void attempts++)
      d.relay.dropPrompts('busy')
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(attempts).toBe(1)
      expect(d.toasts.filter(t => t.startsWith('Unread notes: the session was not woken to read them: the session did not take the event: busy'))).toHaveLength(1)
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
    })

    test('an aborted turn sends no prompt for its pending notes', async ($, on) => {
      const d = dashboard(on)
      on('turn.complete', () => ({ text: 'done' }) as any)
      let reads = 0
      on('session.messages', () => (reads++, { value: [] }) as any)
      d.seedPending(['note-seed'])
      await startSession($, d, surface)
      await $.turn.start(START)
      await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([])
      expect(reads).toBe(0)
      expect(turnOf(d)).toEqual({ isRunning: false, pending: [] })
    })

    // CP-363: the dispatch queue's ask to hold a Job card ends within a minute, and the session's own read names the one that still stands (`queue_ask`)
    const ASK = { cursor: 'c5', text: 'hold JOB-DX-1 beside your work', urgent: true, askCard: 'JOB-DX-1' }

    // a turn that ends with `events` appended to it as notes and read by no request of it
    async function endTurnUnread($: any, on: any, d: any, ...events: any[]) {
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('session.messages', () => ({ value: [] }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push(...events)
      await d.clock.settle()
      expect(d.relay.told).toHaveLength(events.length)
      await $.turn.complete(TURN)
      await d.clock.settle()
    }

    test('CHK-101323: a turn that ends with only an unread ask that is over starts no turn', async ($, on) => {
      const d = dashboard(on)
      await endTurnUnread($, on, d, ASK)
      expect(d.relay.delivered).toEqual([])
    })

    test('CHK-101323: an unread ask is over when the ask that stands is for another card', async ($, on) => {
      const d = dashboard(on)
      d.world.queueAsk = 'JOB-DX-2'
      await endTurnUnread($, on, d, ASK)
      expect(d.relay.delivered).toEqual([])
    })

    test('CHK-101324: a turn that ends with an unread ask that still stands wakes the session once', async ($, on) => {
      const d = dashboard(on)
      d.world.queueAsk = 'JOB-DX-1'
      await endTurnUnread($, on, d, ASK)
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(1) }])
    })

    test('CHK-101325: another unread note beside an ask that is over wakes the session', async ($, on) => {
      const d = dashboard(on)
      await endTurnUnread($, on, d, ASK, { cursor: 'c6', text: 'critical pacing stop', urgent: true })
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(2) }])
    })

    test('an unread ask that cannot be checked wakes the session, and the failure is toasted once', async ($, on) => {
      const d = dashboard(on)
      await endTurnUnread($, on, d, ASK, { ...ASK, cursor: 'c6' })
      expect(d.relay.delivered).toEqual([])
      await $.turn.start(START)
      d.relay.push({ ...ASK, cursor: 'c7' })
      await d.clock.settle()
      d.world.sessionReadStatus = 500
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(1) }])
      expect(d.toasts.filter(t => t.startsWith('An ask of the dispatch queue could not be checked'))).toHaveLength(1)
    })

    test('an ask found standing after another turn began sends no prompt: that turn carries the note', async ($, on) => {
      const d = dashboard(on)
      d.world.queueAsk = 'JOB-DX-1'
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('session.messages', () => ({ value: [] }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push(ASK)
      await d.clock.settle()
      d.holdApi(1_000)
      const ended = $.turn.complete(TURN)
      // the read of the ask is still open when the next turn begins
      await d.clock.advance(500)
      expect(runningOf(d)).toBe(false)
      await $.turn.start({ turnId: 't2' } as any)
      await d.clock.advance(10_000)
      await ended
      expect(d.relay.delivered).toEqual([])
    })

    // CP-402: a record that names a shown report has it made once the main agent was shown the record
    const SHOWN = '/api/plan-sessions/me/pacing-tickets/7/shown'
    const SLOT = { cursor: 'c5', text: 'Sub-agent slot is ready', urgent: true, shownReport: SHOWN }
    const shownReports = (d: any) => d.reports.filter((r: any) => r.path === SHOWN)

    // a running turn that was sent the slot-ready note
    async function noteSlot($: any, on: any, d: any) {
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('tool.call', () => ({ result: { ok: true }, text: 'done' }) as any)
      await startSession($, d, surface)
      await $.turn.start(START)
      d.relay.push(SLOT)
      await d.clock.settle()
      expect(d.relay.told).toEqual([relayLine(SLOT.text)])
    }

    test('CHK-104756: a note reports itself shown once, with the main-agent tool result that carries it', async ($, on) => {
      const d = dashboard(on)
      await noteSlot($, on, d)
      expect(shownReports(d)).toEqual([])
      await $.tool.call({ tool: 'Bash', command: 'echo hi' } as any)
      await $.tool.call({ tool: 'Bash', command: 'echo again' } as any)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(shownReports(d)).toEqual([{ method: 'POST', path: SHOWN, body: undefined, query: undefined, board: undefined }])
      expect(d.unmarked).toEqual([])
    })

    test("CHK-104756: a sub-agent's tool result reports no note shown", async ($, on) => {
      const d = dashboard(on)
      await noteSlot($, on, d)
      await $.tool.call({ tool: 'Bash', command: 'echo hi', agentId: 'agent-1' } as any)
      await d.clock.settle()
      expect(shownReports(d)).toEqual([])
    })

    test('CHK-104757: an idle session reports the record shown once its prompt is submitted', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.push(SLOT)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: relayLine(SLOT.text) }])
      expect(shownReports(d)).toHaveLength(1)
    })

    test('CHK-104757: a prompt the session refused reports nothing until a later try enters', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.rejectPrompts('busy')
      d.relay.push(SLOT)
      await d.clock.settle()
      expect(shownReports(d)).toEqual([])
      d.relay.acceptPrompts()
      await d.clock.advance(60_000)
      expect(d.relay.delivered).toEqual([{ text: relayLine(SLOT.text) }])
      expect(shownReports(d)).toHaveLength(1)
    })

    test('CHK-104757: a note the turn ended without reading is reported once the prompt that points at it is submitted', async ($, on) => {
      const d = dashboard(on)
      on('session.messages', () => ({ value: [] }) as any)
      await noteSlot($, on, d)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: unreadNotesLine(1) }])
      expect(shownReports(d)).toHaveLength(1)
    })

    test("a note the turn's last model request carried is reported at the turn's end", async ($, on) => {
      const d = dashboard(on)
      on('session.messages', () => ({ value: [{ uuid: 'final-answer' }] }) as any)
      await noteSlot($, on, d)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([])
      expect(shownReports(d)).toHaveLength(1)
    })

    test('a turn the person stopped reports its unread note not shown', async ($, on) => {
      const d = dashboard(on)
      await noteSlot($, on, d)
      await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true })
      await d.clock.settle()
      expect(shownReports(d)).toEqual([])
    })

    test('CHK-104758: a failed shown report is tried again until taken, and the tool call that carried the note never waits for it', async ($, on) => {
      const d = dashboard(on)
      await noteSlot($, on, d)
      d.world.reportReplies[`POST ${SHOWN}`] = { status: 503, delayMs: 5_000 }
      // answers with the clock standing still, while the report's own answer is five seconds away
      const r: any = await $.tool.call({ tool: 'Bash', command: 'echo hi' } as any)
      expect(r.text).toBe('done')
      await d.clock.advance(5_000)
      expect(shownReports(d)).toHaveLength(1)
      delete d.world.reportReplies[`POST ${SHOWN}`]
      await d.clock.advance(60_000)
      expect(shownReports(d)).toHaveLength(2)
      expect(d.toasts.filter((t: string) => t.startsWith('50 Arms shown report failed'))).toHaveLength(1)
    })

    test('a shown report 50 Arms refuses for good is told once and not tried again', async ($, on) => {
      const d = dashboard(on)
      d.world.reportReplies[`POST ${SHOWN}`] = { status: 400, body: { error: 'pacing_ticket_id_invalid' } }
      await startSession($, d, surface)
      d.relay.push(SLOT)
      await d.clock.settle()
      await d.clock.advance(120_000)
      expect(shownReports(d)).toHaveLength(1)
      expect(d.toasts.filter((t: string) => t.includes('pacing_ticket_id_invalid'))).toHaveLength(1)
    })

    test('a shown report still owed when the module reloads is sent by the next start', async ($, on) => {
      const d = dashboard(on)
      d.seedState('shownReportsOwed', [SHOWN])
      await startSession($, d, surface)
      await d.clock.settle()
      expect(shownReports(d)).toHaveLength(1)
    })

    test('a record taken before a reload keeps its shown report', async ($, on) => {
      const d = dashboard(on)
      d.seedState('relayOutbox', [{ planId: 23, cursor: 'c1', text: SLOT.text, urgent: true, acks: [], shownReport: SHOWN }])
      await startSession($, d, surface)
      await d.clock.settle()
      expect(d.relay.delivered).toEqual([{ text: relayLine(SLOT.text) }])
      expect(shownReports(d)).toHaveLength(1)
    })

    test('CHK-106663: a re-send the relay drops as already issued makes no report', async ($, on) => {
      const d = dashboard(on)
      await noteSlot($, on, d)
      d.relay.push({ ...SLOT, cursor: 'c6', shownReport: undefined, acks: [{ eventId: 5, attempt: 1 }] })
      await d.clock.settle()
      await $.tool.call({ tool: 'Bash', command: 'echo hi' } as any)
      await d.clock.settle()
      expect(shownReports(d)).toHaveLength(1)
      d.relay.push({ ...SLOT, cursor: 'c7', acks: [{ eventId: 5, attempt: 2 }] })
      await d.clock.settle()
      await $.tool.call({ tool: 'Bash', command: 'echo again' } as any)
      await d.clock.settle()
      expect(d.stored.get('relayCursor:sess-own')).toMatchObject({ cursor: 'c7' })
      expect(shownReports(d)).toHaveLength(1)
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
