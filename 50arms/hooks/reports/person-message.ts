// What the session's person typed, as 50 Arms is told it (pure; every `$` call is in register.tsx). Only the plugin sees what is typed, so it reports each typed message: `ready` when that one word
// is the whole message, `other` for anything else. Never the words themselves. The report changes one thing at 50 Arms: `other` takes back the agent's agreement to clear the conversation while that clear has not run, so it cannot wipe what was just typed.
// 50 Arms can answer it with a text for the model to read beside that message.
//
// The newest message is kept until 50 Arms has it: a later one replaces it, since only the last one says whether that clear may still run.

import type { Item } from '../bundle/fit'
import { ENTRY_MAX_CHARS, splitText } from '../bundle/bundle'
import type { PersonReport } from '../../types'

export type { PersonReport }
export type PersonMessage = NonNullable<PersonReport['owed']>

export const PERSON_MESSAGE_PATH = '/api/plan-sessions/me/person-message'
// the longest a typed message waits for its report: a dashboard that answers is told before the turn begins, and one that does not holds nobody up
export const PERSON_REPORT_WAIT_MS = 3_000
export const PERSON_REPORT_PREFIX = 'person-message:'
export const personReportKey = (hostSessionId: string): string => `${PERSON_REPORT_PREFIX}${hostSessionId}`

export const NO_PERSON_REPORT: PersonReport = { owed: null, seq: 0, told: false, tries: 0, saved: null }

// The origins that are the person: their own Enter (a message typed in the desktop app arrives as `composer` too) and their phone or web client. Every other kind the engine names is a message somebody or something else sent: the desktop
// app's own notes and another session's messages arrive as `sdk` or `unclassified`, and a plugin, a background task and a schedule each have a kind of their own.
const PERSON_ORIGINS: readonly unknown[] = ['composer', 'bridge']

// the notes the desktop app puts in front of (or after) the words typed, in the same message
const APP_NOTES = /<system-reminder>[\s\S]*?<\/system-reminder>/g
const READY_WORD = /^ready[.!]*$/i

// Whether a person sent the prompt, told by where it came from and never by its words
export const fromPerson = (origin: { kind?: unknown } | undefined): boolean => PERSON_ORIGINS.includes(origin?.kind)

// What a prompt reports, or null when no person typed it.
export function personMessageOf(origin: { kind?: unknown } | undefined, text: unknown): PersonMessage | null {
  if (!fromPerson(origin)) return null
  return READY_WORD.test(String(text).replace(APP_NOTES, '').trim()) ? 'ready' : 'other'
}

export const personTyped = (s: PersonReport, message: PersonMessage): PersonReport => ({ ...s, owed: message, seq: s.seq + 1, told: false, tries: 0 })

// The report an earlier process of this session still owed, unless its person typed something since.
export const personReportRestored = (s: PersonReport, message: PersonMessage): PersonReport => (s.seq === 0 ? { ...personTyped(s, message), saved: message } : s)

// 50 Arms took the report of message `seq`, or did not: neither touches the report of a message typed meanwhile.
export const personReportTaken = (s: PersonReport, seq: number): PersonReport => (s.seq === seq ? { ...s, owed: null, tries: 0 } : s)
export const personReportRefused = (s: PersonReport, seq: number): PersonReport => (s.seq === seq ? { ...s, tries: s.tries + 1 } : s)

// The stored copy's message: what a process that starts after this one finds. Anything unreadable is none.
export const storedMessageOf = (record: unknown): PersonMessage | null => {
  const message = (record as { message?: unknown } | null | undefined)?.message
  return message === 'ready' || message === 'other' ? message : null
}

// The text 50 Arms answers a report with for the model to read beside the message (what changed on the screen the agent guides, say), already worded for it; null when it has nothing to tell.
export const contextAnswered = (body: unknown): string | null => {
  const context = (body as { context?: unknown } | null | undefined)?.context
  return typeof context === 'string' && context !== '' ? context : null
}

// The texts that wait for a message, as the entries that message carries
export const contextItems = (texts: readonly string[]): Item[] => texts.flatMap(text => splitText(text, ENTRY_MAX_CHARS)).map(text => ({ text, role: false }))

// The texts still waiting once a message carried `told`: one that came meanwhile stays
export const contextsLeft = (waiting: string[], told: readonly string[]): string[] => waiting.filter(text => !told.includes(text))

// What the person is told once per message while 50 Arms has not taken its report.
export const personNotToldLine = (message: PersonMessage, why: string): string =>
  message === 'other'
    ? `50 Arms does not know yet that you wrote to this session, so it may still clear this conversation if the agent agreed to that before you wrote (${why}). The plugin keeps trying.`
    : `50 Arms does not know yet that you typed ready (${why}). The plugin keeps trying.`
