// A question the main agent asks its person inside the session, as 50 Arms is told it (pure; every `$` call is in register.tsx). Only the plugin sees what an agent writes, so it reports the
// question: the last paragraph of a turn's final answer that asks the person something, or a call of Claude Code's question dialog. 50 Arms answers with a message for the agent, or none.
// Nothing else of the conversation leaves the computer.

export const QUESTION_PATH = '/api/plan-sessions/me/question-asked'
// the most the report's `question` takes, counted as code points
export const QUESTION_MAX_CHARS = 1_000
// how long the question dialog waits for the answer before it opens
export const DIALOG_WAIT_MS = 5_000
export const PERSON_WROTE_PREFIX = 'person-wrote:'
export const personWroteKey = (hostSessionId: string): string => `${PERSON_WROTE_PREFIX}${hostSessionId}`

export type AskedThrough = 'text' | 'dialog'

// ---- which final answers ask the person ----------------------------------------------------------------------------------------------------------------------------

const FENCE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm

const paragraphsOf = (answer: string): string[] =>
  answer
    .replace(/\r\n/g, '\n')
    .replace(FENCE, '')
    .split(/\n[ \t]*\n/)
    .map(p => p.trim())
    .filter(p => p !== '')

// A question mark inside a quotation or a name asks nobody: quoted lines, code, quoted words and a link's text are taken out before the sentences are read.
const unquoted = (text: string): string =>
  text
    .split('\n')
    .filter(line => !/^\s*>/.test(line))
    .join('\n')
    .replace(/`[^`\n]*`/g, 'X')
    .replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/g, 'X')
    .replace(/(?<![\p{L}\p{N}])['‘][^'‘’\n]*['’](?![\p{L}\p{N}])/gu, 'X')
    .replace(/\[[^\]\n]*\]\([^)\n]*\)/g, 'X')

// A question as a heading, with its answer below it: `## Why did it fail?`, or a bold lead-in that does not speak to the person
const answeredHeadings = (text: string): string =>
  text
    .replace(/^[ \t]*#{1,6}[ \t][^\n]*\?[ \t#]*\n(?=[\s\S]*\S)/gm, '')
    .replace(/^([ \t]*(?:[-*+][ \t]+|\d+\.[ \t]+)?)(\*\*|__)([^*_\n]*\?)\2(?=\s*\S)/gm, (whole, lead: string, _mark, question: string) => (/\byou(r)?\b|\b(should|shall|may|can|could|do) I\b/i.test(question) ? whole : lead))

const OTHER_AGENT = '(?:agent|sub-?agent|builder|reviewer|orchestrator|designer)'
const FOR_ANOTHER_AGENT = new RegExp(
  `^(?:(?:(?:a )?questions? )?(?:for|to) (?:the |my |a )?(?:[\\w-]+ )?${OTHER_AGENT}\\b[^.?!:,]{0,30}[:,]|${OTHER_AGENT}\\s*[,:]|I (?:asked|told|messaged|sent) (?:the |my |a )?(?:[\\w-]+ )?${OTHER_AGENT}\\b|CHK-\\d+\\b|(?:blocking |review )?finding\\b[^:]{0,20}:)`,
  'i',
)

const bare = (line: string): string => line.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?/, '').replace(/^[*_]+/, '')

const sentencesOf = (paragraph: string): string[] =>
  paragraph
    .split('\n')
    .flatMap(line => bare(line).split(/(?<=[.?!][)\]*_]{0,3})\s+/))
    .map(s => s.trim())
    .filter(s => s !== '')

const ASKS = /\?[)\]*_]*$/

const PERSONS = "(?:your|the (?:person|operator|user)(?:'s|’s)?|a person(?:'s|’s)?)"
const GIVEN = '(?:go[- ]?ahead|answer|decision|approval|confirmation|sign[- ]?off|reply|ok(?:ay)?|yes|word|call)'
const WAITS_FOR = '(?:wait(?:s|ing)?|await(?:s|ing)?|holding|held|blocked|paused|on hold|pending|stopped|need(?:s|ed|ing)?|require(?:s|d)?)'
const WAITING = [
  new RegExp(`\\b${WAITS_FOR}\\b[^.?!\\n]{0,60}\\b${PERSONS}\\s+(?:[\\w-]+\\s+)?${GIVEN}\\b`, 'i'),
  new RegExp(`\\b${PERSONS}\\s+${GIVEN}\\b[^.?!\\n]{0,40}\\b(?:is|are) (?:needed|required|pending)\\b`, 'i'),
  /\b(?:waiting|waits?|awaiting|holding|blocked|paused|on hold)\b[^.?!\n]{0,40}\b(?:on|for) you\b/i,
  /\b(?:waiting (?:on|for)|awaiting|holding for|on hold (?:for|until))\s+(?:a |the )?(?:go[- ]?ahead|approval|decision)\b/i,
  /\b(?:once|until|when) you(?:'ve| have|’ve)? (?:approve[ds]?|confirm(?:ed)?|decided?|answer(?:ed)?|g[ai]ve[ns]? (?:me )?(?:the )?go[- ]?ahead|say (?:so|yes|the word|go))\b/i,
  /\bsay the word\b/i,
]

const asksPerson = (paragraph: string): boolean => {
  const read = answeredHeadings(unquoted(paragraph))
  if (FOR_ANOTHER_AGENT.test(bare(read))) return false
  return sentencesOf(read).some(s => !FOR_ANOTHER_AGENT.test(s) && (ASKS.test(s) || WAITING.some(w => w.test(s))))
}

// The last paragraph of a final answer when it asks the person something, whole; else null
export function questionOf(answer: unknown): string | null {
  if (typeof answer !== 'string') return null
  const last = paragraphsOf(answer).at(-1)
  return last !== undefined && asksPerson(last) ? last : null
}

// ---- the words sent ------------------------------------------------------------------------------------------------------------------------------------------------

const REF = /PBLM-\d+/g

// The last `max` code points of a text, never beginning inside a problem's ref
function tailOf(text: string, max: number): string {
  const points = [...text]
  if (points.length <= max) return text
  const cut = points.slice(points.length - Math.max(max, 0)).join('')
  const start = text.length - cut.length
  const split = [...text.matchAll(REF)].find(m => m.index! < start && m.index! + m[0].length > start)
  return split === undefined ? cut : cut.slice(split.index! + split[0].length - start)
}

// The question as it is sent: at most QUESTION_MAX_CHARS, holding every problem ref the answer names anywhere, each whole
export function questionText(question: string, answer: string): string {
  const refs = [...new Set(answer.match(REF) ?? [])]
  let suffix = ''
  for (;;) {
    const body = tailOf(question, QUESTION_MAX_CHARS - [...suffix].length).trim()
    const held = new Set(body.match(REF) ?? [])
    const listed: string[] = []
    for (const ref of refs.filter(r => !held.has(r))) if ([...`\n(${[...listed, ref].join(', ')})`].length <= QUESTION_MAX_CHARS) listed.push(ref)
    const next = listed.length === 0 ? '' : `\n(${listed.join(', ')})`
    // the list only grows as the body shrinks, so this ends
    if ([...next].length <= [...suffix].length) return `${body}${suffix}`
    suffix = next
  }
}

// The words of a question dialog call, or null when it holds none
export function dialogQuestionOf(input: { questions?: unknown }): string | null {
  if (!Array.isArray(input.questions)) return null
  const asked = input.questions.map(q => (q as { question?: unknown } | null)?.question).filter((q): q is string => typeof q === 'string' && q.trim() !== '')
  return asked.length === 0 ? null : asked.join('\n')
}

// ---- when the person last wrote, and whether the turn answers them -------------------------------------------------------------------------------------------------

// `wroteAt`: when the person last wrote (epoch ms; null: none held). `answers`: the running turn answers a message of theirs. `next`: a message of theirs waits to start the next turn.
// `queued`: the words of one submitted over a running turn, which may yet start a turn of its own.
export type PersonPresence = { wroteAt: number | null; answers: boolean; next: boolean; queued: string | null }
export const NO_PRESENCE: PersonPresence = { wroteAt: null, answers: false, next: false, queued: null }

const later = (a: number | null, b: number): number => (a === null || b > a ? b : a)

export const personWrote = (s: PersonPresence, at: number, text: string, overTurn: boolean): PersonPresence =>
  overTurn ? { ...s, wroteAt: later(s.wroteAt, at), answers: true, queued: text.trim() } : { ...s, wroteAt: later(s.wroteAt, at), next: true }

// words of theirs that reached the running turn another way (spoken on a voice call, passed on by another session)
export const personSpoke = (s: PersonPresence, at: number): PersonPresence => ({ ...s, wroteAt: later(s.wroteAt, at), answers: true })

export const presenceRestored = (s: PersonPresence, at: number): PersonPresence => (s.wroteAt === null ? { ...s, wroteAt: at } : s)

export const presenceTurnStarted = (s: PersonPresence, text: string): PersonPresence => {
  const queued = s.queued !== null && s.queued === text.trim()
  return { ...s, answers: s.next || queued, next: false, queued: queued ? null : s.queued }
}

// a message that started no turn (refused, or a local command) no longer waits to start one
export const presenceNoTurn = (s: PersonPresence): PersonPresence => (s.next ? { ...s, next: false } : s)

export const secondsSince = (at: number | null, now: number): number | null => (at === null ? null : Math.max(0, Math.floor((now - at) / 1000)))

// The time of the newest words of the person spoken on a voice call that a ReadNotifications result passes on, or null. The person's own words are the unindented `cited` tags of theirs that an
// unindented line of the envelope names as from a voice call; the sending session's note, and anything indented, never count.
export function voiceWordsAt(result: unknown): number | null {
  const notifications = (result as { notifications?: unknown } | null | undefined)?.notifications
  if (!Array.isArray(notifications)) return null
  let newest: number | null = null
  for (const n of notifications) {
    const content = (n as { content?: unknown } | null)?.content
    if (typeof content !== 'string' || !content.includes('<cross-session-message')) continue
    const spoken = content
      .split('\n')
      .filter(line => /^The messages? above\b.*\bvoice call\b/.test(line))
      .join('\n')
    for (const m of content.matchAll(/^<cited id="([^"]+)" author="user" at="([^"]+)"/gm)) {
      const at = Date.parse(m[2]!)
      if (!Number.isNaN(at) && new RegExp(`(?<![\\w-])${m[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(spoken)) newest = later(newest, at)
    }
  }
  return newest
}

// When the person last wrote, by a transcript's rows: a message of theirs (a `user` row, or one queued into a running turn), or voice-call words passed on to it. Null: they never did.
export function lastWroteIn(transcriptText: string): number | null {
  let newest: number | null = null
  const take = (at: unknown): void => {
    const ms = typeof at === 'string' ? Date.parse(at) : NaN
    if (!Number.isNaN(ms)) newest = later(newest, ms)
  }
  for (const line of transcriptText.split('\n')) {
    if (!line.includes('"human"') && !line.includes('<cross-session-message')) continue
    let row: any
    try {
      row = JSON.parse(line)
    } catch {
      // the last line of a transcript being written may be half a row
      continue
    }
    if (row?.isSidechain === true) continue
    if (row?.type === 'user' && row.origin?.kind === 'human') take(row.timestamp)
    else if (row?.type === 'attachment' && row.attachment?.type === 'queued_command' && row.attachment.origin?.kind === 'human') take(row.attachment.timestamp ?? row.timestamp)
    const spoke = row?.type === 'user' ? voiceWordsAt(row.toolUseResult) : null
    if (spoke !== null) newest = later(newest, spoke)
  }
  return newest
}

// ---- the answer ----------------------------------------------------------------------------------------------------------------------------------------------------

// The message for the agent: the answer's `text`, whatever it says about `asked_in_wrong_place`
export const messageAnswered = (body: unknown): string | null => {
  const text = (body as { text?: unknown } | null | undefined)?.text
  return typeof text === 'string' && text !== '' ? text : null
}

export const questionNotToldLine = (why: string): string => `50 Arms could not be told of a question this session asked (${why}).`
export const timeUnknownLine = (why: string): string => `50 Arms was not told of a question this session asked, since when you last wrote is not known (${why}).`
