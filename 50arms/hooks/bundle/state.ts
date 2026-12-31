// What the plugin keeps between hooks about the policy bundle: the bundle it holds, what each agent context was already told, the holds, the start still to be told, the moments being told, the start events and moments still owed, the entries kept for a
// context's next hook, and the report queue. Its type, its empty value and the rules of what waits, what is being told, what is owed and what is kept; the other rules that change it are in bundle.ts, hold.ts and reports.ts.

import { replacesConversation, startMoment } from '../context/events'
import { mainContext, rewindTold } from './bundle'
import { fitDelivery, type Item } from './fit'
import { isLateLine } from './floor'
import { NO_HOLDS, OWED_ARRIVED } from './hold'
import { EMPTY_QUEUE, enqueueDelivery, type Item as Report } from './reports'
import type { Behavior, MomentAt, MomentTry, OwedEvent, PendingStart, RoleClaim, Told } from '../../types'

export type { Behavior, MomentTry, RoleClaim }

export const NO_BEHAVIOR: Behavior = { held: null, told: {}, holds: NO_HOLDS, owed: {}, pendingStart: null, owedMoments: [], telling: [], kept: {}, conversation: 0, emptied: false, queue: EMPTY_QUEUE, floorLoud: false, roleTold: null, partsTold: null }

// Who tells a context something: one hook (or the plugin's own resume prompt), by the conversation it began in and whether the engine gave its dispatch up (`next.signal`: the person's Stop, a hook above that answered first, its time running out).
export type Teller = { conversation: number; isStopped: () => boolean }

// THE rule of telling the main conversation: a hook takes, marks and delivers only while somebody will read its answer, which is while the conversation it began in is the current one and its dispatch was not given up. Each step below that does one of the
// three asks it of the value it writes, so nothing falls between the question and the write. What a hook took before that ended is put back by its own last write or by the next hook, whichever comes first (register.tsx `hookEnded`).
export const isHeard = (cur: Behavior, by: Teller): boolean => cur.conversation === by.conversation && !by.isStopped()

// The main conversation's moments. One occurrence is in one place at a time: waiting (`pendingStart`), being told by the one hook that took it (`telling`), owed (`owedMoments`), or told. All of it, the marks of the role told and the entries kept for the next
// hook are in this one value, so each step below is one write, and it happens only while the try is still in `telling`: a try that was ended by anything else finds itself gone and changes nothing.

// A start that arrived. Every try still under way belongs to what was before it, so it ends here, with whatever it marked. One that replaces the conversation finds one that was told nothing. One that reads at no moment (a fork's) tells nothing, so it changes nothing.
export const startArrived = (cur: Behavior, start: NonNullable<PendingStart>): Behavior => {
  if (startMoment(start) === null) return cur
  const ended = triesPutBack(cur, () => true)
  return { ...(replacesConversation(start.source) ? { ...nothingTold(ended), conversation: ended.conversation + 1 } : ended), pendingStart: start }
}
// What an earlier release left that cannot be read (an event the main conversation owes, a moment with no id) goes with the conversation it was owed to. No role, no policy parts and no once-only text (`emptied`) was told. A role kept for the next hook goes: it is told afresh, whole. What else is kept was counted told and reported, so it is still told
const nothingTold = (cur: Behavior): Behavior => ({ ...cur, owed: Object.fromEntries(Object.entries(cur.owed).filter(([key]) => key !== mainContext)), owedMoments: cur.owedMoments.filter(o => hasMomentId(o)), roleTold: null, partsTold: null, emptied: true, kept: keptAs(cur.kept, mainContext, (cur.kept[mainContext] ?? []).filter(i => !i.role)) })

// An occurrence a release below 0.20.0 left has no id, so it can never be read.
export const hasMomentId = (at: { momentId?: unknown }): boolean => typeof at.momentId === 'string' && at.momentId !== ''

// A start made or given back for the next hook: never over one that arrived meanwhile.
export const startWaits = (cur: Behavior, start: NonNullable<PendingStart>): Behavior => (cur.pendingStart !== null ? cur : { ...cur, pendingStart: start })

// The three takes: the waiting start, the first of the owed moments, or the role alone becomes the try `id`. With nothing to take, or for a hook nobody hears, the value comes back as given.
export function takeStart(cur: Behavior, by: Teller, id: string): Behavior {
  const start = cur.pendingStart
  const moment = start === null ? null : startMoment(start)
  if (start === null || moment === null || !isHeard(cur, by)) return cur
  return { ...cur, pendingStart: null, telling: [...cur.telling, { id, at: { moment, momentId: start.momentId }, start, holds: null, marked: null }] }
}
export function takeOwedMoment(cur: Behavior, by: Teller, id: string): Behavior {
  const [at, ...rest] = cur.owedMoments
  return at === undefined || !isHeard(cur, by) ? cur : { ...cur, owedMoments: rest, telling: [...cur.telling, { id, at, start: null, holds: null, marked: null }] }
}
// The role told outside a moment, under the session's key: what was not told under it is marked with the take, before its read, so two hooks landing together read it once. `parts`: whether this hook can tell the policy parts. `besideMoment`: a connect reply
// carried the role already, so it is taken whatever else is open; a read of the role alone is not made while a moment's read will answer it.
export function takeRole(cur: Behavior, by: Teller, id: string, key: string, { parts, besideMoment }: { parts: boolean; besideMoment: boolean }): Behavior {
  const claim = isHeard(cur, by) && (besideMoment || !momentOpen(cur)) ? unclaimedRole(cur, key, parts) : null
  return claim === null ? cur : { ...claimed(cur, claim), telling: [...cur.telling, { id, at: null, start: null, holds: null, marked: { claim, emptied: false, before: {}, after: {}, reports: [] } }] }
}

// The moment of the try `id` was read while the session held `key`: all it tells is marked at once, and noted on the try. A replaced conversation's told list starts again, and the role and the policy parts not told under the key are claimed, unless the session
// moved to another plan or card while this was read: the answer may be the role of either, so it is left to be read for what the session holds now. `tell` decides from the claim and the list what is told; it is not called when the try is over or not heard.
export function momentTold(cur: Behavior, by: Teller, id: string, key: string, tell: (claim: RoleClaim | null, list: Told) => { told: Told; reports: Report[] }): Behavior {
  const mine = cur.telling.find(t => t.id === id)
  if (mine === undefined || !isHeard(cur, by)) return cur
  const before = cur.told[mainContext] ?? {}
  const claim = (mine.holds ?? key) === key ? unclaimedRole(cur, key, true) : null
  const { told, reports } = tell(claim, cur.emptied ? {} : before)
  const marked = { claim, emptied: cur.emptied, before, after: told, reports }
  return { ...claimed(cur, claim), emptied: false, told: { ...cur.told, [mainContext]: told }, telling: cur.telling.map(t => (t.id === id ? { ...t, marked } : t)) }
}
// ... and what the read of the role alone told, beside the claim its take marked
export const roleRead = (cur: Behavior, id: string, told: { before: Told; after: Told; reports: Report[] }): Behavior => ({ ...cur, telling: cur.telling.map(t => (t.id === id && t.marked !== null ? { ...t, marked: { ...t.marked, ...told } } : t)) })

// A connect changed what the session holds: the tries under way learn it, so none claims a role its read may have answered for what the session held before.
export const heldNow = (cur: Behavior, key: string): Behavior => (cur.telling.length === 0 ? cur : { ...cur, telling: cur.telling.map(t => ({ ...t, holds: key })) })

// A moment occurrence owed once. A new one waits behind those owed; `front`: one that was owed before goes back before the later ones.
export const oweMoment = (owed: MomentAt[], at: MomentAt, front = false): MomentAt[] => (owed.some(o => o.momentId === at.momentId) ? owed : front ? [at, ...owed] : [...owed, at])

// What each of these does with an undelivered try: it leaves `telling`, and what it marked is taken back.
const undelivered = (cur: Behavior, { id, marked }: MomentTry): Behavior => {
  const left = { ...cur, telling: cur.telling.filter(t => t.id !== id) }
  if (marked === null) return left
  const told = { ...left.told, [mainContext]: rewindTold(left.told[mainContext] ?? {}, marked.before, marked.after) }
  return { ...unclaimed(left, marked.claim), told, emptied: left.emptied || marked.emptied }
}

// The try `id` could not be told: a moment's occurrence is owed, and the role alone is told by a later hook, since nothing marks it now. A try that is gone changes nothing, and one nobody hears goes back where it was taken.
export function tryOwed(cur: Behavior, by: Teller, id: string): Behavior {
  const t = cur.telling.find(x => x.id === id)
  if (t === undefined) return cur
  if (!isHeard(cur, by)) return triesPutBack(cur, x => x.id === id)
  const left = undelivered(cur, t)
  return t.at === null ? left : { ...left, owedMoments: oweMoment(left.owedMoments, t.at, t.start === null) }
}

// The try's start found the session signed out: it is over, and its occurrence, which the deadline may have owed before this answer came, is owed no more. The value comes back as given when another hook has the occurrence now, or nobody hears this one.
export function tryForSignIn(cur: Behavior, by: Teller, { id, at }: MomentTry): Behavior {
  const telling = cur.telling.filter(t => t.id !== id)
  const owedMoments = cur.owedMoments.filter(o => o.momentId !== at?.momentId)
  const isMine = telling.length < cur.telling.length || owedMoments.length < cur.owedMoments.length
  return isMine && isHeard(cur, by) ? { ...cur, telling, owedMoments } : cur
}

// Each try that `ended` before its hook delivered goes back to where it was taken, the newest first, so the owed moments keep their order.
export const triesPutBack = (cur: Behavior, ended: (t: MomentTry) => boolean): Behavior =>
  cur.telling.filter(ended).reduceRight((acc, t) => {
    const left = undelivered(acc, t)
    if (t.start !== null) return startWaits(left, t.start)
    return t.at === null ? left : { ...left, owedMoments: oweMoment(left.owedMoments, t.at, true) }
  }, cur)

// The entries kept for a context's next hook, by context: none is no key.
const keptAs = (kept: Behavior['kept'], key: string, items: Item[]): Behavior['kept'] => {
  const { [key]: _was, ...rest } = kept
  return items.length === 0 ? rest : { ...rest, [key]: items }
}
export const keepItems = (cur: Behavior, key: string, items: readonly Item[]): Behavior => (items.length === 0 ? cur : { ...cur, kept: { ...cur.kept, [key]: [...(cur.kept[key] ?? []), ...items] } })

// What a hook told: the entries its answer carries, the tries told for good with them, and which of the entries an earlier hook had kept.
export type Delivered = { items: Item[]; tries: MomentTry[]; wereKept: Item[] }

// THE last write of a hook, for the context `key`, which has `fresh` to tell. Its tries (`ids`) that told something are told for good, and the role's delivery is queued to be reported; any other goes back where it was taken, and its entries are left out. The
// entries that were kept are fitted in with its own (fit.ts), and what does not fit is kept. `defers`: nothing is told now, all of it waits for the next hook.
// A hook the engine gave up tells nothing: what it counted told before its call ran (the entries that lead a result) waits for the next hook. One whose conversation was replaced takes nothing that was kept, since that is the new conversation's.
export function hookTold(cur: Behavior, by: Teller, ids: ReadonlySet<string>, { key, fresh, defers }: { key: string; fresh: readonly Item[]; defers: boolean }, now: number): Delivered & { next: Behavior } {
  const isRead = key === mainContext ? isHeard(cur, by) : !by.isStopped()
  const tries = isRead ? cur.telling.filter(t => ids.has(t.id) && t.marked !== null) : []
  const queue = tries.flatMap(t => t.marked?.reports ?? []).reduce((acc, item) => enqueueDelivery(acc, item, mainContext, now), cur.queue)
  const left = triesPutBack({ ...cur, queue, telling: cur.telling.filter(t => !tries.includes(t)) }, t => ids.has(t.id))
  const own = fresh.filter(i => i.tryId === undefined || tries.some(t => t.id === i.tryId))
  if (by.isStopped()) return { next: keepItems(left, key, own.filter(i => i.lead === true)), items: [], tries, wereKept: [] }
  if (defers) return { next: keepItems(left, key, own), items: [], tries, wereKept: [] }
  if (!isRead) return { next: left, items: oneState(trueNow(left, key, own)), tries, wereKept: [] }
  const before = trueNow(left, key, left.kept[key] ?? [])
  const fitted = fitDelivery(before, trueNow(left, key, own))
  return { next: { ...left, kept: keptAs(left.kept, key, fitted.keep) }, items: oneState(fitted.deliver), tries, wereKept: fitted.deliver.filter(i => before.includes(i)) }
}

// What one delivery says of a context's instructions is true as it is delivered, whichever hook worded it. A line that says they are late (an earlier hook's kept one too) is left out once the context is no longer held past this delivery
// (`trueNow`), and a delivery that still says they are late never also says they arrived (`oneState`): the texts that did arrive are told beside the late line alone.
const trueNow = (cur: Behavior, key: string, items: readonly Item[]): Item[] => (staysHeld(cur, key) ? [...items] : items.filter(i => !isLateLine(i.text)))
const oneState = (items: Item[]): Item[] => (items.some(i => isLateLine(i.text)) ? items.filter(i => i.text !== OWED_ARRIVED) : items)

// A hold placed for a text that could not be delivered ends once the context owes nothing more: no start event, no moment (one a hook is telling now may still fail) and no text to tell again (register.tsx `releaseWhenDelivered` ends it).
export const holdEndsDelivered = (cur: Behavior, key: string): boolean => cur.holds[key]?.undelivered === true && !textsWait(cur, key)
const staysHeld = (cur: Behavior, key: string): boolean => cur.holds[key] !== undefined && !holdEndsDelivered(cur, key)

// The prompt a hook told all this with did not enter: its tries and what had been kept go back as if it had not delivered, and what did not fit of its tries goes, since they are read again. A conversation replaced since is told only what was kept and is no role.
export function promptRefused(cur: Behavior, by: Teller, { tries, wereKept }: Delivered): Behavior {
  const kept = cur.kept[mainContext] ?? []
  if (cur.conversation !== by.conversation) return { ...cur, kept: keptAs(cur.kept, mainContext, [...wereKept.filter(i => !i.role), ...kept]) }
  const isRefused = (id: string | undefined): boolean => tries.some(t => t.id === id)
  return triesPutBack({ ...cur, kept: keptAs(cur.kept, mainContext, [...wereKept, ...kept.filter(i => !isRefused(i.tryId))]), telling: [...cur.telling, ...tries] }, t => isRefused(t.id))
}

// Whether a moment's read is still to answer: it answers the role too, so no other read of the role is made.
const momentOpen = (cur: Behavior): boolean => cur.owedMoments.length > 0 || cur.pendingStart !== null || cur.telling.some(t => t.at !== null && t.marked === null)

// Whether a text of this context waits to be told: a start event, a text whose delivery failed, or a moment of the main conversation (one a hook is telling now may still fail).
export const textsWait = (cur: Behavior, key: string): boolean => cur.owed[key] !== undefined || cur.holds[key]?.retell !== undefined || (key === mainContext && momentOpen(cur))

// Whether the main conversation was told the role and the policy parts of what it holds (`key`).
export const isRoleTold = (cur: Behavior, key: string): boolean => cur.roleTold === key && cur.partsTold === key

// What of the role and the policy parts the main conversation was not told under this key, or null when it was told both; and the marks of such a claim, made and taken back. A mark is taken back only while it still names the claim's key, and is cleared,
// never set to what it named before: reads overlap, so the earlier key may name a text this conversation was never told, and one a connect to another plan or card set meanwhile stands.
const unclaimedRole = (cur: Behavior, key: string, parts: boolean): RoleClaim | null => {
  const claim = { key, role: cur.roleTold !== key, parts: parts && cur.partsTold !== key }
  return claim.role || claim.parts ? claim : null
}
const claimed = (cur: Behavior, claim: RoleClaim | null): Behavior => (claim === null ? cur : { ...cur, ...(claim.role ? { roleTold: claim.key } : {}), ...(claim.parts ? { partsTold: claim.key } : {}) })
const unclaimed = (cur: Behavior, claim: RoleClaim | null): Behavior =>
  claim === null ? cur : { ...cur, ...(claim.role && cur.roleTold === claim.key ? { roleTold: null } : {}), ...(claim.parts && cur.partsTold === claim.key ? { partsTold: null } : {}) }

// A start event owed once per context, kept as its hook saw it.
export const owe = (owed: Record<string, OwedEvent[]>, key: string, at: OwedEvent): Record<string, OwedEvent[]> => {
  const list = owed[key] ?? []
  return list.some(o => o.event === at.event) ? owed : { ...owed, [key]: [...list, at] }
}

// What a call that tells `event` does with the context's owed start events. `only`: it tells nothing but them (the refusal of the next tool call).
// Any other call leaves them owed: it has no right to use them up. An owed event the call tells itself is told once, so it leaves the list either way.
export type OwedTaking = 'none' | 'only'

export const settleOwed = (owed: Record<string, OwedEvent[]>, key: string, event: string, taking: OwedTaking): { events: OwedEvent[]; owed: Record<string, OwedEvent[]> } => {
  const list = owed[key] ?? []
  const events = taking === 'none' ? [] : list
  const left = list.filter(o => !events.includes(o) && o.event !== event)
  if (left.length === list.length) return { events, owed }
  const { [key]: _taken, ...rest } = owed
  return { events, owed: left.length === 0 ? rest : { ...rest, [key]: left } }
}

// a value that lacks any of the main conversation's moment fields was not written by this release (a release below 0.20.0 wrote such values), so none of it is read. It is replaced by this release's empty value, in
// which the main conversation owes UNREADABLE_START, an event no bundle lists: its next tool call holds it with the reason (register.tsx `tellEvent`) and it stays held until the conversation is replaced (`nothingTold`).
export const UNREADABLE_START = 'state.below_0_20_0'
const MOMENT_FIELDS = ['pendingStart', 'owedMoments', 'telling', 'kept', 'conversation', 'emptied'] as const
export const lacksMoments = (v: Behavior): boolean => MOMENT_FIELDS.some(f => (v as Partial<Behavior>)[f] === undefined)
// ... and what starts the session over, in a session with no update under way
export const OLD_STATE_FIX = 'start a new session'
export const HELD_AS_UNREADABLE: Behavior = { ...NO_BEHAVIOR, owed: { [mainContext]: [owedAt(UNREADABLE_START)] } }

// An owed event with no matcher field and no slot: what a release that kept only the owed event's name knew of it.
export function owedAt(event: string): OwedEvent {
  return { event, matchers: {}, extra: {} }
}

// A value whose owed entries are bare event names was written by a release that kept no matcher field or slot of an owed start. Each is read as that event with none, as that release would have told it; any other value comes back as given.
export function owedOfEarlierRelease(v: Behavior): Behavior {
  const lists = Object.entries(v.owed as Record<string, (OwedEvent | string)[]>)
  if (!lists.some(([, list]) => list.some(o => typeof o === 'string'))) return v
  return { ...v, owed: Object.fromEntries(lists.map(([key, list]) => [key, list.map(o => (typeof o === 'string' ? owedAt(o) : o))])) }
}
