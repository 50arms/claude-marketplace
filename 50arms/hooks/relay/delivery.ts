import type { TurnState } from '../../types'
import { RELAY_MARKER } from './config'

// The texts and the turn state of how one relayed event reaches the session (the note-or-prompt choice itself is `issueLine` in register.tsx). The server decides urgency, by the record's kind (the MCP server's urgent-records rule); the plugin only
// follows it, through the shared worker core's `useActiveTurn` (hooks/worker-core.ts), the one decision every host makes:
//   not urgent -> a submitted prompt ($.prompt.submit): it waits behind a running turn and wakes an idle session, so it is read as the
//                 next prompt, after the turn
//   urgent, a turn running -> a note ($.session.append) the model reads with the next main-loop tool result
//   urgent, no turn running -> a prompt like any other (nothing would read a note)
// A sub-agent's report to the main conversation is told by the same rule, as urgent: the running turn reads it, and an idle session is woken by it.
// A note nothing read (the turn ended with no tool result after it) stays in the conversation: Claude Code holds it and adds it beside the next
// prompt. So the session is woken by a short prompt that points at the note (unreadNotesLine), never one that repeats its text, which would put
// the same text into the conversation twice.

// the text of an event, as a note or as a prompt
export const relayLine = (text: string) => `${RELAY_MARKER} ${text}`

// the prompt that wakes the session for the notes a turn ended without reading: it points at them and carries none of their text
export const unreadNotesLine = (count: number) =>
  count === 1
    ? `${RELAY_MARKER} The last turn ended before it read the note added above in this conversation: read it now and act on it.`
    : `${RELAY_MARKER} The last turn ended before it read the ${count} notes added above in this conversation: read them now and act on them.`

// The turn: whether the main loop's turn is running now (turn.start .. turn.complete), and the texts of the notes appended into it that no
// tool result has carried yet. A main-loop tool result carries every note appended so far; one still pending when the turn ends was appended
// after its last tool result, so no tool result will carry it: one prompt wakes the session to read it, never stranded and never repeated.
export const IDLE: TurnState = { isRunning: false, pending: [] }

export const turnStarted = (): TurnState => ({ isRunning: true, pending: [] })

// A note was appended. When the turn ended between the decision and the append (turn.complete landed in between), no tool result will carry it: the
// prompt that points at it (`prompt`) goes at once instead of a pending note.
export function noteAppended(turn: TurnState, text: string): { turn: TurnState; prompt: string | null } {
  if (!turn.isRunning) return { turn, prompt: unreadNotesLine(1) }
  return { turn: { ...turn, pending: [...turn.pending, text] }, prompt: null }
}

// A main-loop tool result went out: every note appended so far rides it (the same state back when none is pending).
export const toolResultSent = (turn: TurnState): TurnState => (turn.pending.length === 0 ? turn : { ...turn, pending: [] })

// The main loop's turn ended: idle, and, when it did not read every note, the one prompt that points at the notes it left (null when none). A turn
// the person ABORTED (Esc) sends none: their stop is not undone by a prompt that starts another turn, and the notes stay in the conversation,
// read with their next prompt.
export function turnEnded(turn: TurnState, isAborted: boolean): { turn: TurnState; prompt: string | null } {
  return { turn: IDLE, prompt: isAborted || turn.pending.length === 0 ? null : unreadNotesLine(turn.pending.length) }
}
