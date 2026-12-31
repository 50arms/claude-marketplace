import type { TurnState } from '../../types'
import { RELAY_MARKER } from './config'

// The texts and the turn state of how one relayed event reaches the session (the note-or-prompt choice itself is `issueLine` in register.tsx). The server decides urgency, by the record's kind (the MCP server's urgent-records rule); the plugin only
// follows it, through the shared worker core's `useActiveTurn` (hooks/worker-core.ts), the one decision every host makes:
//   not urgent -> a submitted prompt ($.prompt.submit): it waits behind a running turn and wakes an idle session, so it is read as the
//                 next prompt, after the turn
//   urgent, a turn running -> a note ($.session.append) the model reads with the turn's next model request
//   urgent, no turn running -> a prompt like any other (nothing would read a note)
// A sub-agent's report to the main conversation is told by the same rule, as urgent: the running turn reads it, and an idle session is woken by it.
// A note is READ when a model request of the turn carried it: a main-loop tool result carries every note appended before it, and so does the turn's next
// request after a note appended later. A note appended after the turn's final request is not read: Claude Code holds it and adds it beside the next
// prompt. So the session is woken by a short prompt that points at the notes no request carried (unreadNotesLine), never one that repeats their text, which
// would put the same text into the conversation twice. The engine's own store says which notes a request carried (onTurnComplete reads it).
// An ask of the dispatch queue is over within a minute (its time passed, another agent took the card, or it was withdrawn), and a turn started for one that is over is
// wasted. So when every unread note is such an ask, the session is woken only while its own row still names one of their cards (`pointAtNotes`).

// the text of an event, as a note or as a prompt
export const relayLine = (text: string) => `${RELAY_MARKER} ${text}`

// the prompt that wakes the session for the notes a turn ended without reading: it points at them and carries none of their text
export const unreadNotesLine = (count: number) =>
  count === 1
    ? `${RELAY_MARKER} The last turn ended before it read the note added above in this conversation: read it now and act on it.`
    : `${RELAY_MARKER} The last turn ended before it read the ${count} notes added above in this conversation: read them now and act on them.`

// The turn: whether the main loop's turn is running now (turn.start .. turn.complete), and the uuids the engine answered the appends of the notes with, for the
// notes no main-loop tool result has carried yet. A tool result clears every note appended before it, so the notes still pending when the turn ends are the few
// appended after its last tool result: the turn end asks the engine which of them a later request carried (`notesCarried` removes those), and one prompt wakes
// the session for the rest, never stranded and never repeated.
export const IDLE: TurnState = { isRunning: false, pending: [] }

export const turnStarted = (): TurnState => ({ isRunning: true, pending: [] })

// The notes a turn ended without reading: how many, and the cards they ask about when every one of them is an ask of the dispatch queue (else empty: a note that is no ask always wakes the session).
export type UnreadNotes = { count: number; askCards: string[] }

function unreadNotes(uuids: string[], asks: Record<string, string> = {}): UnreadNotes {
  const askCards = uuids.flatMap(uuid => asks[uuid] ?? [])
  return { count: uuids.length, askCards: askCards.length === uuids.length ? askCards : [] }
}

// A note was appended, and the engine answered the append with `uuid`; `askCard` is the card it asks about when it is an ask of the dispatch queue. When the turn ended between the decision and the append (turn.complete landed in
// between), no request of the turn will carry it: it is `unread` at once instead of a pending note.
// `shownReport` is the path to POST once the note was shown.
export function noteAppended(turn: TurnState, uuid: string, askCard?: string, shownReport?: string): { turn: TurnState; unread: UnreadNotes | null } {
  const asked = askCard === undefined ? turn.asks : { ...turn.asks, [uuid]: askCard }
  if (!turn.isRunning) return { turn, unread: unreadNotes([uuid], asked) }
  return { turn: { ...turn, pending: [...turn.pending, uuid], ...(asked === undefined ? {} : { asks: asked }), ...(shownReport === undefined ? {} : { shownReports: { ...turn.shownReports, [uuid]: shownReport } }) }, unread: null }
}

// The shown reports the notes with these uuids name: owed once those notes were shown to the main agent.
export const shownReportsOf = (turn: TurnState, uuids: readonly string[]): string[] => uuids.flatMap(uuid => turn.shownReports?.[uuid] ?? [])

// A main-loop tool result went out: every note appended so far rides it (the same state back when none is pending).
export const toolResultSent = (turn: TurnState): TurnState => (turn.pending.length === 0 ? turn : { isRunning: turn.isRunning, pending: [] })

// Model requests of the turn carried the notes with these uuids: they are read, and leave `pending`.
export const notesCarried = (turn: TurnState, carried: string[]): TurnState => ({ ...turn, pending: turn.pending.filter(uuid => !carried.includes(uuid)) })

// The main loop's turn ended: idle, and, when a request did not carry every note, the notes it left `unread`, for the one prompt that points at them (null when none). A turn
// the person ABORTED (Esc) sends none: their stop is not undone by a prompt that starts another turn, and the notes stay in the conversation,
// read with their next prompt.
export function turnEnded(turn: TurnState, isAborted: boolean): { turn: TurnState; unread: UnreadNotes | null } {
  return { turn: IDLE, unread: isAborted || turn.pending.length === 0 ? null : unreadNotes(turn.pending, turn.asks) }
}
