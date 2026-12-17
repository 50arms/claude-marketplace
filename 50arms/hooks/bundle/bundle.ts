// The policy bundle 50 Arms renders for one session (`GET /api/behavior-events/bundle`) and how the plugin evaluates one plugin event from it.
// Pure: every `$` call stays in register.tsx. The bundle is the ONE source of every text an agent is told at a hook moment (the mantra, the
// start, resume, compaction and sub-agent texts, the plan's own event text); this file composes none of them, it only
// decides which attachments apply to a moment, fills the slots the plugin owns, and keeps a once-only text from being told twice.

import type { Bundle, BundleAttachment, BundleComputed, BundleEvent, BundleMechanism, BundleReadSpec, BundleRule, BundleSection, Frequency, Held, MomentAt, RelayState, SessionMoment, Told } from '../../types'

export type { Bundle, BundleAttachment, BundleComputed, BundleEvent, BundleMechanism, BundleReadSpec, BundleRule, BundleSection, Frequency, Held, Told }


// every frequency this plugin knows, keyed by the contract's `Frequency` union (types/index.d.ts): a member of the union missing here is a type error, so the list can never drift from it
const KNOWN_FREQUENCIES: Record<Frequency, true> = { every: true, once_per_session: true, once_per_card_per_session: true }
const isFrequency = (v: unknown): v is Frequency => typeof v === 'string' && Object.prototype.hasOwnProperty.call(KNOWN_FREQUENCIES, v)

// What a bundle read answered: the bundle, or `{unchanged: true}` for the `known_version` the call sent.
export type BundleRead = { kind: 'bundle'; bundle: Bundle } | { kind: 'unchanged'; version: string; floorLinesPluginVersion: string | null }

// The path and query of the read; the plugin names its own version (a call below the floor is refused 426) and, once it holds a bundle, that bundle's version.
export const BUNDLE_PATH = '/api/behavior-events/bundle'
export const REPORTS_PATH = '/api/plan-sessions/me/behavior-events'
export const FLOOR_PATH = '/api/plan-sessions/me/plugin-floor'
export const bundleQuery = (pluginVersion: string, knownVersion: string | null): Record<string, string> =>
  knownVersion === null ? { plugin_version: pluginVersion } : { plugin_version: pluginVersion, known_version: knownVersion }

// The numeric parts of a plain dotted version, trailing zeros dropped (`0.17` equals `0.17.0`); compared by parts, never as strings.
export function versionParts(version: string): number[] {
  const parts = version.split('.').map(Number)
  while (parts.length > 1 && parts[parts.length - 1] === 0) parts.pop()
  return parts
}

export function compareVersions(a: string, b: string): number {
  const x = versionParts(a)
  const y = versionParts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

// The floor lines are sent when the team holds none or holds an older plugin version's set.
export const floorIsStale = (teamVersion: string | null, own: string): boolean => teamVersion === null || compareVersions(teamVersion, own) < 0

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isString = (v: unknown): v is string => typeof v === 'string'
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
const HEX64 = /^[0-9a-f]{64}$/

export class BundleShapeError extends Error {}

function shape(why: string): never {
  throw new BundleShapeError(`bad_response: the bundle ${why}`)
}

const list = (v: unknown, where: string): unknown[] => (Array.isArray(v) ? v : shape(`${where} is not a list`))
const record = (v: unknown, where: string): Record<string, unknown> => (isRecord(v) ? v : shape(`${where} is not an object`))

function rulesOf(v: unknown, where: string): BundleRule[] {
  return list(v, `${where}.rules`).map(r => {
    const o = record(r, `${where}.rules[]`)
    if (!isString(o.ref) || !isString(o.content_hash)) shape(`${where}.rules[] has no ref and content_hash`)
    return { ref: o.ref, content_hash: o.content_hash }
  })
}

function frequencyOf(v: unknown, where: string): Frequency {
  // an unknown frequency is refused: guessing "every" would tell a once-only text on every call
  return isFrequency(v) ? v : shape(`${where} has the frequency ${JSON.stringify(v)}, which this plugin does not know`)
}

function sectionOf(v: unknown, where: string): BundleSection {
  const o = record(v, where)
  if (!isString(o.text) || !isCount(o.chars)) shape(`${where} has no text and chars`)
  return { label: isString(o.label) ? o.label : '', kind: isString(o.kind) ? o.kind : '', text: o.text, chars: o.chars, rules: rulesOf(o.rules, where), slots: list(o.slots, `${where}.slots`).map(s => (isString(s) ? s : shape(`${where}.slots holds a non-text`))) }
}

function attachmentOf(v: unknown, where: string): BundleAttachment {
  const o = record(v, where)
  if (!isCount(o.attachment_id) || !isString(o.mechanism)) shape(`${where} has no attachment_id and mechanism`)
  let matcher: Record<string, string> | null = null
  if (o.matcher !== null && o.matcher !== undefined) {
    const m = record(o.matcher, `${where}.matcher`)
    matcher = {}
    for (const [k, g] of Object.entries(m)) matcher[k] = isString(g) ? g : shape(`${where}.matcher.${k} is not a glob`)
  }
  return { attachment_id: o.attachment_id, mechanism: o.mechanism, frequency: frequencyOf(o.frequency, where), matcher, section_ids: list(o.section_ids, `${where}.section_ids`).map(id => (isString(id) ? id : shape(`${where}.section_ids holds a non-text`))) }
}

function computedOf(v: unknown, where: string): BundleComputed {
  const o = record(v, where)
  if (!isString(o.key) || !isString(o.mechanism) || !isString(o.text) || !isCount(o.chars)) shape(`${where} has no key, mechanism, text and chars`)
  return { key: o.key, mechanism: o.mechanism, frequency: frequencyOf(o.frequency, where), text: o.text, chars: o.chars, rules: rulesOf(o.rules, where) }
}

function mechanismListed(v: unknown, where: string): BundleMechanism {
  const mo = record(v, where)
  if (!isString(mo.mechanism)) shape(`${where} has no mechanism`)
  const cap = mo.cap === null || mo.cap === undefined ? null : isCount(mo.cap) ? mo.cap : shape(`${where}.cap is not a count`)
  const pointer = mo.over_cap_pointer === null || mo.over_cap_pointer === undefined ? null : isString(mo.over_cap_pointer) ? mo.over_cap_pointer : shape(`${where}.over_cap_pointer is not text`)
  // a sub-agent's first context's own cap and pointer, or null where that context is served as the rest
  if (mo.sub_agent === undefined) shape(`${where} has no sub_agent`)
  let subAgent: BundleMechanism['sub_agent'] = null
  if (mo.sub_agent !== null) {
    const so = record(mo.sub_agent, `${where}.sub_agent`)
    if (!isCount(so.cap)) shape(`${where}.sub_agent.cap is not a count`)
    const subPointer = so.over_cap_pointer === null || so.over_cap_pointer === undefined ? null : isString(so.over_cap_pointer) ? so.over_cap_pointer : shape(`${where}.sub_agent.over_cap_pointer is not text`)
    subAgent = { cap: so.cap, over_cap_pointer: subPointer }
  }
  return { mechanism: mo.mechanism, cap, over_cap_pointer: pointer, sub_agent: subAgent }
}

function eventOf(v: unknown, where: string): BundleEvent {
  const o = record(v, where)
  if (!isString(o.event)) shape(`${where} has no event key`)
  const strings = (x: unknown, name: string) => list(x, `${where}.${name}`).map(s => (isString(s) ? s : shape(`${where}.${name} holds a non-text`)))
  return {
    event: o.event,
    matchers: strings(o.matchers, 'matchers'),
    hook_slots: strings(o.hook_slots, 'hook_slots'),
    mechanism_keys: strings(o.mechanism_keys, 'mechanism_keys'),
    attachments: list(o.attachments, `${where}.attachments`).map((a, i) => attachmentOf(a, `${where}.attachments[${i}]`)),
    computed: list(o.computed, `${where}.computed`).map((c, i) => computedOf(c, `${where}.computed[${i}]`)),
    // The call-time reads the bundle names for this event; an event without the field is a bundle shape error, never read as no reads
    reads: list(o.reads, `${where}.reads`).map((r, i) => readSpecOf(r, `${where}.reads[${i}]`)),
  }
}

function readSpecOf(v: unknown, where: string): BundleReadSpec {
  const o = record(v, where)
  if (!isString(o.key) || !isString(o.path) || !o.path.startsWith('/api/') || !isString(o.mechanism)) shape(`${where} has no key, an /api/ path and mechanism`)
  return { key: o.key, path: o.path, mechanism: o.mechanism }
}

// The body of a bundle read as the contract words it. Anything else throws a BundleShapeError naming what is wrong: a bundle the plugin cannot read is a failed fetch, never a guess.
export function readBundleBody(body: unknown): BundleRead {
  const o = record(body, 'answer')
  if (!isString(o.version) || !HEX64.test(o.version)) shape('answer has no version of 64 hex characters')
  if (o.floor_lines_plugin_version !== null && !isString(o.floor_lines_plugin_version)) shape('answer has no floor_lines_plugin_version (a version or null)')
  const floor = o.floor_lines_plugin_version as string | null
  if (o.unchanged === true) return { kind: 'unchanged', version: o.version, floorLinesPluginVersion: floor }
  if (!isString(o.min_plugin_version)) shape('answer has no min_plugin_version')
  const sections: Record<string, BundleSection> = {}
  for (const [id, section] of Object.entries(record(o.sections, 'answer.sections'))) sections[id] = sectionOf(section, `sections.${id}`)
  const mechanisms = list(o.mechanisms, 'answer.mechanisms').map((m, i) => mechanismListed(m, `mechanisms[${i}]`))
  const events = list(o.events, 'answer.events').map((e, i) => eventOf(e, `events[${i}]`))
  // every name an event or an attachment gives must be listed: a delivery that cannot find its text or its cap is a bundle the plugin cannot read
  for (const e of events) {
    for (const r of e.reads) if (!e.mechanism_keys.includes(r.mechanism)) shape(`event "${e.event}" reads "${r.key}" through the mechanism "${r.mechanism}", which the event does not name`)
    for (const key of e.mechanism_keys) if (!mechanisms.some(m => m.mechanism === key)) shape(`event "${e.event}" names the mechanism "${key}", which the bundle does not list`)
    for (const a of e.attachments) for (const id of a.section_ids) if (!Object.prototype.hasOwnProperty.call(sections, id)) shape(`event "${e.event}" names the section "${id}", which the bundle does not list`)
  }
  return { kind: 'bundle', bundle: { version: o.version, min_plugin_version: o.min_plugin_version, floor_lines_plugin_version: floor, sections, mechanisms, events } }
}

// The query of a call-time read the bundle names for an event (`BundleEvent.reads`): the plugin names its own version (a call below the floor is refused 426) and, for a sub-agent's event, that sub-agent's `agent_id`.
export const callTimeReadQuery = (pluginVersion: string, agentId: string | null): Record<string, string> => (agentId === null ? { plugin_version: pluginVersion } : { plugin_version: pluginVersion, agent_id: agentId })

// The body of a call-time read: `{computed}`, the one computed text of the read, or `computed: null` when it has nothing to tell (a session that read no spec). The text carries the read's own key. Anything else is a BundleShapeError.
export function readCallTimeBody(body: unknown, read: BundleReadSpec): BundleComputed | null {
  const o = record(body, `${read.key} answer`)
  if (!Object.prototype.hasOwnProperty.call(o, 'computed')) shape(`${read.key} answer has no computed (a text or null)`)
  if (o.computed === null) return null
  const computed = computedOf(o.computed, 'computed')
  if (computed.key !== read.key) shape(`${read.key} answer's computed entry has the key "${computed.key}", not "${read.key}"`)
  return computed
}

// The session's role: fetched when `session.bind` is told, as a file like the bundle. The plugin names its own version (a call below the floor is refused 426).
export const ROLE_PATH = '/api/plan-sessions/me/role'
export const ROLE_COMPUTED_KEY = 'role'
export const roleQuery = (pluginVersion: string): Record<string, string> => ({ plugin_version: pluginVersion })

// What a role read or a connect reply's `role` answers: the role (null for a session on neither a plan nor a card) and the card's Behavior Policies block as its own computed texts, `parts` (cut at policy boundaries; empty for a
// plan session or a card with no block). Every dashboard the plugin's floor admits answers the key, so a role answer without it is malformed.
export type RoleRead = { role: BundleComputed | null; parts: BundleComputed[] }

export const PARTS_KEY = 'card_policies'

function roleComputedOf(o: Record<string, unknown>): BundleComputed | null {
  if (!Object.prototype.hasOwnProperty.call(o, 'computed')) shape('role answer has no computed (a text or null)')
  if (o.computed === null) return null
  const computed = computedOf(o.computed, 'computed')
  if (computed.key !== ROLE_COMPUTED_KEY) shape(`role answer's computed entry has the key "${computed.key}", not "${ROLE_COMPUTED_KEY}"`)
  return computed
}

// the parts a role answer lists; an answer without the key is a BundleShapeError, never read as a card with no policies
function partsOf(o: Record<string, unknown>): BundleComputed[] {
  if (!Object.prototype.hasOwnProperty.call(o, PARTS_KEY)) shape(`role answer has no ${PARTS_KEY} (a list, empty when the session holds no card or its card has no policies)`)
  return list(o[PARTS_KEY], `role answer.${PARTS_KEY}`).map((p, i) => computedOf(p, `${PARTS_KEY}[${i}]`))
}

// The body of a role read: `{computed, card_policies}`. Anything else is a BundleShapeError.
export function readRoleBody(body: unknown): RoleRead {
  const o = record(body, 'role answer')
  return { role: roleComputedOf(o), parts: partsOf(o) }
}

// The role read made at a session moment names the moment and its occurrence (`moment`, `moment_id`): it answers that moment's texts beside the role, and a read repeating an occurrence's id is answered that occurrence's texts again.
export const momentQuery = (pluginVersion: string, at: MomentAt): Record<string, string> => ({ ...roleQuery(pluginVersion), moment: at.moment, moment_id: at.momentId })

// What a role read made at a moment answers: what any role read answers (the role and the card's policy parts) and the moment's texts, in the order they are told, each in the bundle's computed form (`moment_texts`: the moment's own texts, the plan's
// text for it and its call-time sections). Anything else is a BundleShapeError.
export type MomentAnswer = RoleRead & { texts: BundleComputed[] }

export function readMomentBody(body: unknown): MomentAnswer {
  const o = record(body, 'role answer')
  return { ...readRoleBody(o), texts: list(o.moment_texts, 'role answer.moment_texts').map((t, i) => computedOf(t, `moment_texts[${i}]`)) }
}

// The plugin event a moment's texts were told as before the role read carried them. A line that names an event (a slot the plugin could not fill) names a moment's text by it.
export const MOMENT_EVENTS: Readonly<Record<SessionMoment, string>> = { start: 'session.start', resume: 'session.resume', compaction: 'session.after_compaction', clear: 'session.after_clear' }

// What a `session_connect` reply says of the card's policy parts (`card_policies` of its `role`, or `card_policies_error` beside it): `whole` (every part complete: its text as long as its own `chars`), `left_out` (the dashboard left them out for the
// reply's size, or a part is cut or cannot be read: the next hook tells them).
export type ConnectParts = { kind: 'whole'; parts: BundleComputed[] } | { kind: 'left_out' }
export type ConnectRole = { role: BundleComputed; parts: ConnectParts }

// The role a `session_connect` reply carries (`role` of the reply's envelope, in the shape the role read answers), when it carries it WHOLE: the computed text with the characters it counts. Anything else (no role, a role that cannot be read, a text shorter
// than its own count: a cut preview, a role with neither `card_policies` nor `card_policies_error`) is null, and the role is then told as it always was, by the next hook, whose role read reports a malformed answer. The policy parts are told or not on their own (`ConnectParts`), so a reply that carried the role whole and left the parts out has the next hook tell the parts alone.
export function roleOfConnectReply(reply: unknown): ConnectRole | null {
  const roleBody = isRecord(reply) ? reply.role : undefined
  if (!isRecord(roleBody)) return null
  let role: BundleComputed | null
  try {
    role = roleComputedOf(roleBody)
  } catch (err) {
    if (err instanceof BundleShapeError) return null
    throw err
  }
  if (role === null || length(role.text) !== role.chars) return null
  const error = (reply as Record<string, unknown>).card_policies_error
  const leftOut = error !== undefined && error !== null
  if (!leftOut && !Object.prototype.hasOwnProperty.call(roleBody, PARTS_KEY)) return null
  return { role, parts: leftOut ? { kind: 'left_out' } : connectPartsOf(roleBody) }
}

function connectPartsOf(roleBody: Record<string, unknown>): ConnectParts {
  let parts: BundleComputed[]
  try {
    parts = partsOf(roleBody)
  } catch (err) {
    if (err instanceof BundleShapeError) return { kind: 'left_out' }
    throw err
  }
  return parts.every(p => length(p.text) === p.chars) ? { kind: 'whole', parts } : { kind: 'left_out' }
}

// ---- when a held bundle may be used ----

// The relay writes the session file `behavior-bundle/<session id>.json` (`{v: 1, sessionId, version}`) naming the bundle's current version. A file the plugin cannot read is a failure the caller tells, never "no file".
export type BundleFile = { kind: 'version'; version: string } | { kind: 'absent' } | { kind: 'unreadable'; reason: string }

export function bundleFileOf(text: string | null, sessionId: string): BundleFile {
  if (text === null) return { kind: 'absent' }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { kind: 'unreadable', reason: 'the session file is not JSON' }
  }
  if (!isRecord(parsed) || parsed.v !== 1 || !isString(parsed.sessionId) || !isString(parsed.version) || !HEX64.test(parsed.version)) return { kind: 'unreadable', reason: 'the session file is not a behavior bundle file' }
  // a file written for another session is not this session's: refused like any unreadable one
  if (parsed.sessionId !== sessionId) return { kind: 'unreadable', reason: 'the session file was written for another session' }
  return { kind: 'version', version: parsed.version }
}

// While the relay cannot tell this session its bundle changed, a held bundle is current for BUNDLE_CONFIRM_MS after the last answer that confirmed it, and the plugin asks again every BUNDLE_POLL_MS in the background.
export const BUNDLE_CONFIRM_MS = 90_000
export const BUNDLE_POLL_MS = 60_000


// The plugin's relay is up only while it streams (or is held for a person's input, its stream still open): any other phase, including `off` (no plan), leaves the session file a copy nobody keeps current, since the MCP never removes it when its stream stops.
export const relayStreams = (phase: RelayState['phase']): boolean => phase === 'streaming' || phase === 'held'

// What tells this session its bundle changed: the session file naming the version the relay says is current (`file`), or nothing (`down`, with why when the file could not be read, a failure the person is told).
export type ChangeSignal = { kind: 'file'; version: string } | { kind: 'down'; why: string | null }

export function changeSignalOf(relayLive: boolean, file: BundleFile): ChangeSignal {
  if (!relayLive) return { kind: 'down', why: null }
  if (file.kind === 'version') return { kind: 'file', version: file.version }
  return { kind: 'down', why: file.kind === 'unreadable' ? file.reason : null }
}

// Whether the bundle held is current: while the relay streams and its session file names its version (the relay says when a policy changes), else, with no change signal, for BUNDLE_CONFIRM_MS after the answer that confirmed it. A bundle that is not current is no bundle (the agent is not run on it).
export function isCurrent(held: Held | null, signal: ChangeSignal, now: number): boolean {
  if (held === null) return false
  if (signal.kind === 'file') return signal.version === held.bundle.version
  return now - held.confirmedAt < BUNDLE_CONFIRM_MS
}

// ---- evaluating one event ----

export const NO_TOLD: Told = {}
export const mainContext = 'main'
export const contextKey = (agentId: string | null): string => agentId ?? mainContext

// The events that start a new context for the conversation they fire in: a sub-agent's own compaction leaves it holding none of what it was told before. The main conversation's compaction and clear are moments (state.ts `startArrived`).
export const CONTEXT_STARTS = ['subagent.compacted'] as const
export const startsNewContext = (event: string): boolean => (CONTEXT_STARTS as readonly string[]).includes(event)

// The moment as the hook saw it: the matcher fields (`tool_name`, `tool_command`, `tool_path` at a tool call; `profile`, the sub-agent's type, at a sub-agent's start), the slots the plugin fills, the session's current card (for `once_per_card_per_session`) and the mechanisms the hook can carry (`null`: every one).
// A text of a mechanism the hook does not carry is never decided: deciding it would count it told and report it delivered.
export type Moment = { event: string; matchers: Record<string, string>; slots: Record<string, string>; card: string | null; mechanisms: readonly string[] | null }

// `*` any run of characters, `?` one character; everything else literal. A leading `!` negates the glob after it, so a matcher can name every value but one (a sub-agent start for every type but a fork).
export function globMatches(glob: string, value: string): boolean {
  if (glob.startsWith('!')) return !globMatches(glob.slice(1), value)
  const re = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
  return new RegExp(`^${re}$`, 's').test(value)
}

// An attachment's matcher holds when every field it names is on the moment and its glob matches; no matcher matches every call.
export function matcherHolds(matcher: Record<string, string> | null, fields: Record<string, string>): boolean {
  if (matcher === null) return true
  return Object.entries(matcher).every(([field, glob]) => fields[field] !== undefined && globMatches(glob, fields[field] as string))
}

const length = (text: string): number => [...text].length

const SLOT_NAMED = /\{\{slot:([a-z_][a-z0-9_]*)\}\}/g

// The section an attachment names by id; readBundleBody has proved every id is listed, so a miss here is a bundle that was not read through it.
const sectionOfId = (bundle: Bundle, id: string): BundleSection => bundle.sections[id] ?? shape(`names the section "${id}", which it does not list`)

// The slots texts name by their `{{slot:<name>}}` markers, each once, in the order of first use.
export function slotNames(texts: readonly string[]): string[] {
  const names = new Set<string>()
  for (const text of texts) for (const m of text.matchAll(SLOT_NAMED)) names.add(m[1] as string)
  return [...names]
}

// The slots an event's texts name (its attachments' sections and its computed sections), so the plugin reads only what a text needs.
export function namedSlots(bundle: Bundle, event: string): string[] {
  const e = bundle.events.find(x => x.event === event)
  if (e === undefined) return []
  const names = new Set<string>()
  for (const a of e.attachments) for (const id of a.section_ids) for (const n of sectionOfId(bundle, id).slots) names.add(n)
  for (const n of slotNames(e.computed.map(c => c.text))) names.add(n)
  return [...names]
}

// A text with each slot filled; a slot the plugin cannot fill is named inline and in `missing`, never left blank.
export function fillSlots(text: string, slots: Record<string, string>): { text: string; missing: string[] } {
  const missing: string[] = []
  const filled = text.replace(SLOT_NAMED, (_all, name: string) => {
    const value = slots[name]
    if (value !== undefined) return value
    if (!missing.includes(name)) missing.push(name)
    return `[${name} unavailable]`
  })
  return { text: filled, missing }
}

export const missingSlotsLine = (event: string, missing: string[]): string => `⚠ 50 Arms: the plugin could not fill the slot${missing.length === 1 ? '' : 's'} ${missing.map(m => `"${m}"`).join(', ')} of the "${event}" event, so a value above is missing. Tell the person.`

// One text to tell on a moment: one per mechanism for the attachments (their sections joined), one per computed section. Whether what one hook tells through a mechanism is over that mechanism's cap is decided on the joined entry (`entriesOf`), never on one delivery.
export type Delivery = {
  event: string
  mechanism: string
  text: string
  // the characters the bundle named for what is delivered (reported back as the bundle gave them)
  chars: number
  attachmentIds: number[]
  rules: BundleRule[]
  computedKey: string | null
  missingSlots: string[]
  // a text of its own group: never joined with another text of its mechanism (the role and each policy part)
  own: boolean
}

export type Decision = { deliveries: Delivery[]; told: Told }

// a delivery's mechanism is looked up on its event: an event that does not name it fails the delivery
const mechanismOf = (bundle: Bundle, event: BundleEvent, key: string): BundleMechanism => {
  if (!event.mechanism_keys.includes(key)) shape(`event "${event.event}" names no mechanism "${key}"`)
  return bundle.mechanisms.find(m => m.mechanism === key) ?? shape(`mechanism "${key}" is not listed`)
}

function applies(frequency: Frequency, key: string, card: string | null, told: Told): boolean {
  const seen = told[key]
  if (frequency === 'every') return true
  if (frequency === 'once_per_session') return seen === undefined
  return seen === undefined || !seen.includes(card ?? '')
}

function noted(told: Told, key: string, frequency: Frequency, card: string | null): void {
  if (frequency === 'every') return
  const seen = told[key] ?? []
  told[key] = frequency === 'once_per_session' || seen.includes(card ?? '') ? seen : [...seen, card ?? '']
}

// A text with its slots filled and, when one could not be, the line naming the slots it misses
function filledText(event: string, text: string, slots: Record<string, string>): { text: string; missing: string[] } {
  const filled = fillSlots(text, slots)
  return { text: filled.missing.length === 0 ? filled.text : `${filled.text}\n${missingSlotsLine(event, filled.missing)}`, missing: filled.missing }
}

function delivery(bundle: Bundle, event: BundleEvent, mechanism: string, parts: { text: string; chars: number; rules: BundleRule[] }[], attachmentIds: number[], computedKey: string | null, slots: Record<string, string>, own = false): Delivery {
  const filled = filledText(event.event, parts.map(p => p.text).join('\n\n'), slots)
  mechanismOf(bundle, event, mechanism)
  const seen = new Set<string>()
  const rules = parts.flatMap(p => p.rules).filter(r => (seen.has(`${r.ref}@${r.content_hash}`) ? false : (seen.add(`${r.ref}@${r.content_hash}`), true)))
  return { event: event.event, mechanism, text: filled.text, chars: parts.reduce((n, p) => n + p.chars, 0), attachmentIds, rules, computedKey, missingSlots: filled.missing, own }
}

// What a moment tells: every text its read answered, in order, each by its own mechanism with its slots filled. None is dropped by what the context was told before: the read has already recorded each as delivered, and every text of a moment is told
// every time. `event` is the name the moment's lines give it (`MOMENT_EVENTS`).
export const momentDeliveries = (texts: readonly BundleComputed[], slots: Record<string, string>, event: string): Delivery[] =>
  texts.map(t => {
    const filled = filledText(event, t.text, slots)
    return { event, mechanism: t.mechanism, text: filled.text, chars: t.chars, attachmentIds: [], rules: t.rules, computedKey: t.key, missingSlots: filled.missing, own: false }
  })

// What a sub-agent's or a tool's event delivers from the bundle, and what each context has now been told. A sub-agent's compaction starts its context again BEFORE the event is decided, so a once-only text is told again after one. (The main conversation's start, resume, compaction and clear are `momentDeliveries`, never decided here.)
// Decisions are made one at a time by the caller (two hooks firing together never both deliver a once-only text): this function only reads `told` and returns the next.
// `fetched`: computed texts the plugin fetched itself for this event (a sub-agent's open refs after its compaction), delivered like the event's own computed sections, after them.
// `own`: the session's role (place 0) and the card's policy parts (place 1 on), each a delivery of its own group (`entriesOf`) and counted told under its own place, so parts that share a key are never taken for one text.
export function decide(bundle: Bundle, moment: Moment, told: Told, fetched: readonly BundleComputed[] = [], own: readonly { computed: BundleComputed; place: number }[] = []): Decision {
  const event = bundle.events.find(e => e.event === moment.event)
  const base = startsNewContext(moment.event) ? NO_TOLD : told
  if (event === undefined) return { deliveries: [], told: base }
  const next: Told = { ...base }
  const deliveries: Delivery[] = []
  const groups = new Map<string, { parts: { text: string; chars: number; rules: BundleRule[] }[]; ids: number[] }>()
  const carried = (mechanism: string): boolean => moment.mechanisms === null || moment.mechanisms.includes(mechanism)
  for (const a of event.attachments) {
    if (!carried(a.mechanism) || !matcherHolds(a.matcher, moment.matchers)) continue
    const key = `att:${a.attachment_id}`
    if (!applies(a.frequency, key, moment.card, next)) continue
    noted(next, key, a.frequency, moment.card)
    const group = groups.get(a.mechanism) ?? { parts: [], ids: [] }
    const sections = a.section_ids.map(id => sectionOfId(bundle, id))
    group.parts.push({ text: sections.map(s => s.text).join('\n\n'), chars: sections.reduce((n, s) => n + s.chars, 0), rules: sections.flatMap(s => s.rules) })
    group.ids.push(a.attachment_id)
    groups.set(a.mechanism, group)
  }
  for (const [mechanism, group] of groups) deliveries.push(delivery(bundle, event, mechanism, group.parts, group.ids, null, moment.slots))
  // after the event's attachments: its computed sections (the plan's own text for it), then the call-time texts fetched for it, each by the mechanism and frequency the bundle names
  for (const c of [...event.computed, ...fetched]) {
    const key = `computed:${c.key}`
    if (!carried(c.mechanism) || !applies(c.frequency, key, moment.card, next)) continue
    noted(next, key, c.frequency, moment.card)
    deliveries.push(delivery(bundle, event, c.mechanism, [{ text: c.text, chars: c.chars, rules: c.rules }], [], c.key, moment.slots))
  }
  for (const { computed: c, place } of own) {
    const key = `computed:${c.key}#${place}`
    if (!carried(c.mechanism) || !applies(c.frequency, key, moment.card, next)) continue
    noted(next, key, c.frequency, moment.card)
    deliveries.push(delivery(bundle, event, c.mechanism, [{ text: c.text, chars: c.chars, rules: c.rules }], [], c.key, moment.slots, true))
  }
  return { deliveries, told: next }
}

// The mechanism whose entries are split, never saved to a file: a plugin is a different kind of extension from a settings hook, and Claude Code delivers one of its context entries whole well past the
// settings hook's 10,000 characters.
export const PLUGIN_CONTEXT = 'plugin.context'

// What Claude Code was MEASURED to deliver whole, on Claude Code 2.1.330, on a prompt and on a tool result: one context entry up to 99,000 characters and the entries of one delivery together up to 132,000 (B36, B37; a cut
// lies somewhere between 140,000 and 210,000). The documented 100,000 and 200,000 are not what was measured and are not used. Counted in characters (code points), as EV-455 counted them, never bytes.
export const ENTRY_MAX_CHARS = 99_000
export const DELIVERY_MAX_CHARS = 132_000

// What one hook tells through one mechanism: every delivery it joins there, attachments and computed texts together, as ONE entry (a delivery of its own, the role and each policy part, is an entry of its own). The cap is the mechanism's, applied to that whole entry (never to a delivery, so
// three texts under the cap cannot add up past it). Over it, the entry's whole text goes to a file and the entry told is the bundle's pointer sentence (`overCap` is set, the caller writes `text` to the file), except the
// plugin context mechanism: its entry is split into consecutive entries, each within the mechanism's cap (and never over `ENTRY_MAX_CHARS`), in order and whole, with no file and no pointer. A text over
// `DELIVERY_MAX_CHARS` is split the same way: `fitDelivery` tells the pieces over consecutive hooks, each delivery within the bound, and never drops one. `group` numbers the entry the pieces were cut from, so a reader that needs one text (the resume prompt) joins the pieces of a group with nothing.
export type Entry = { mechanism: string; text: string; overCap: { cap: number; pointer: string; fullChars: number } | null; group: number }

// `text` cut into consecutive pieces of at most `limit` characters whose concatenation is `text`: each cut at the last line break in its window (kept with the piece before it) when that is past the window's half, so a rule is not cut
// mid-sentence between two entries, else at the limit. A cut never falls inside a surrogate pair: the count is in code points.
export function splitText(text: string, limit: number): string[] {
  const points = [...text]
  if (points.length <= limit) return [text]
  const pieces: string[] = []
  for (let at = 0; at < points.length; ) {
    const end = Math.min(at + limit, points.length)
    let cut = end
    if (end < points.length) {
      // only the window's second half is searched: a search back to the start of the text for every piece takes seconds on a long text with no line break
      let lastBreak = end - 1
      while (lastBreak >= at + limit / 2 && points[lastBreak] !== '\n') lastBreak -= 1
      if (lastBreak >= at + limit / 2) cut = lastBreak + 1
    }
    pieces.push(points.slice(at, cut).join(''))
    at = cut
  }
  return pieces
}

// `subAgentStart`: the entries go into a sub-agent's first context (its SubagentStart hook), where a mechanism's `sub_agent` cap and pointer apply instead of its own (the plugin context keeps 10,000 with a pointer there, the
// settings-hook limit never measured past). Everywhere else, and for a mechanism with no `sub_agent`, the mechanism's own.
export function entriesOf(bundle: Bundle, deliveries: readonly Delivery[], subAgentStart = false): Entry[] {
  // the texts one entry is made of: the deliveries of one mechanism joined (the first of them places the entry), except a delivery of its own, which is an entry (a group) of its own
  const units: { mechanism: string; parts: string[] }[] = []
  const shared = new Map<string, { mechanism: string; parts: string[] }>()
  for (const d of deliveries) {
    const unit = d.own ? undefined : shared.get(d.mechanism)
    if (unit !== undefined) unit.parts.push(d.text)
    else {
      const made = { mechanism: d.mechanism, parts: [d.text] }
      units.push(made)
      if (!d.own) shared.set(d.mechanism, made)
    }
  }
  return units.flatMap(({ mechanism, parts }, group): Entry[] => {
    const text = parts.join('\n\n')
    const listed = bundle.mechanisms.find(m => m.mechanism === mechanism) ?? shape(`mechanism "${mechanism}" is not listed`)
    const sub = subAgentStart ? listed.sub_agent : null
    const fullChars = length(text)
    // the plugin context is split (a pointer today's bundle still names for it is ignored), unless a sub-agent's first context has a pointer of its own
    if (mechanism === PLUGIN_CONTEXT && (sub === null || sub.over_cap_pointer === null)) {
      return splitText(text, Math.min(sub?.cap ?? listed.cap ?? ENTRY_MAX_CHARS, ENTRY_MAX_CHARS)).map(piece => ({ mechanism, text: piece, overCap: null, group }))
    }
    const cap = sub === null ? listed.cap : sub.cap
    const pointer = sub === null ? listed.over_cap_pointer : sub.over_cap_pointer
    if (cap === null || fullChars <= cap) return [{ mechanism, text, overCap: null, group }]
    if (pointer === null) shape(`mechanism "${mechanism}" has a cap and no over_cap_pointer`)
    return [{ mechanism, text, overCap: { cap, pointer, fullChars }, group }]
  })
}

// The text an over-cap entry tells: the bundle's pointer sentence with the length and the file the full text was written to.
export const pointerText = (e: Entry, file: string): string => {
  if (e.overCap === null) throw new Error('pointerText of an entry that is not over its cap')
  return e.overCap.pointer.replace(/\{\{slot:chars\}\}/g, String(e.overCap.fullChars)).replace(/\{\{slot:carrier_file\}\}/g, file)
}

// What is told of an entry once its full text, if it was over the cap, sits in `file`.
export const deliveredText = (e: Entry, file: string | null): string => (e.overCap === null ? e.text : pointerText(e, file ?? shape('needs a file for an over-cap text')))

// `told` as it stands after a call whose deliveries were never made: the keys `mine` (the call's decisions) moved are put back to `before`, unless another hook moved them since. A once-only text counted told but never delivered would otherwise be lost when the owed event is told again.
export function rewindTold(current: Told, before: Told, mine: Told): Told {
  const next: Told = { ...current }
  for (const key of new Set([...Object.keys(before), ...Object.keys(mine)])) {
    if (JSON.stringify(mine[key]) === JSON.stringify(before[key]) || JSON.stringify(current[key]) !== JSON.stringify(mine[key])) continue
    if (before[key] === undefined) delete next[key]
    else next[key] = before[key] as string[]
  }
  return next
}
