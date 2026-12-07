// What the plugin keeps between hooks about the policy bundle: the bundle it holds, what each agent context was already told, the holds, the start still to be told, the moments being told, the start events and moments still owed, and the report queue.
// Its type, its empty value and the rules of what waits, what is being told and what is owed; the other rules that change it are in bundle.ts, hold.ts and reports.ts.

import { replacesConversation, startMoment } from '../context/events'
import { MOMENT_EVENTS, mainContext, rewindTold } from './bundle'
import { NO_HOLDS } from './hold'
import { EMPTY_QUEUE, enqueueDelivery } from './reports'
import type { Behavior, MomentAt, MomentTry, PendingStart, RoleClaim, SessionMoment } from '../../types'

export type { Behavior, MomentTry, RoleClaim }


export const NO_BEHAVIOR: Behavior = { held: null, told: {}, holds: NO_HOLDS, owed: {}, pendingStart: null, owedMoments: [], telling: [], conversation: 0, emptied: false, queue: EMPTY_QUEUE, floorLoud: false, roleTold: null, partsTold: null }

// The main conversation's moments. One occurrence is in one place at a time: waiting (`pendingStart`), being told by the one hook that took it (`telling`), owed (`owedMoments`), or told. All of it and the marks of the role told are in this one value, so
// each step below is one write, and it happens only while the try is still in `telling`: a try that was ended by anything else finds itself gone and changes nothing.

// A start that arrived. Every try still under way belongs to what was before it, so it ends here, with whatever it marked. One that replaces the conversation finds one that was told nothing: no role, no policy parts and no once-only text (`emptied`).
export const startArrived = (cur: Behavior, start: NonNullable<PendingStart>): Behavior => {
  const ended = triesPutBack(cur, () => true)
  return { ...ended, pendingStart: start, ...(replacesConversation(start.source) ? { ...NOTHING_TOLD, conversation: ended.conversation + 1 } : {}) }
}
const NOTHING_TOLD = { roleTold: null, partsTold: null, emptied: true }

// A start made or given back for the next hook: never over one that arrived meanwhile.
export const startWaits = (cur: Behavior, start: NonNullable<PendingStart>): Behavior => (cur.pendingStart !== null ? cur : { ...cur, pendingStart: start })

// The two takes: the waiting start, or the first of the owed moments, becomes the try `id`. With nothing to take, the value comes back as given.
export function takeStart(cur: Behavior, id: string): Behavior {
  const start = cur.pendingStart
  if (start === null) return cur
  const moment = startMoment(start)
  return { ...cur, pendingStart: null, telling: [...cur.telling, { id, at: moment === null ? null : { moment, momentId: start.momentId }, start, holds: null, marked: null }] }
}
export function takeOwedMoment(cur: Behavior, id: string): Behavior {
  const [at, ...rest] = cur.owedMoments
  return at === undefined ? cur : { ...cur, owedMoments: rest, telling: [...cur.telling, { id, at, start: null, holds: null, marked: null }] }
}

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

// The try `id` could not tell its moment: the occurrence is owed. A try that is gone, or a fork's, owes nothing.
export function tryOwed(cur: Behavior, id: string): Behavior {
  const t = cur.telling.find(x => x.id === id)
  if (t === undefined || t.at === null) return cur
  const left = undelivered(cur, t)
  return { ...left, owedMoments: oweMoment(left.owedMoments, t.at, t.start === null) }
}

// Each try that `ended` before its hook delivered goes back to where it was taken, the newest first, so the owed moments keep their order.
export const triesPutBack = (cur: Behavior, ended: (t: MomentTry) => boolean): Behavior =>
  cur.telling.filter(ended).reduceRight((acc, t) => {
    const left = undelivered(acc, t)
    if (t.start !== null) return startWaits(left, t.start)
    return t.at === null ? left : { ...left, owedMoments: oweMoment(left.owedMoments, t.at, true) }
  }, cur)

// The hook of these tries delivers now: each still in `telling` is told for good, and the role's delivery is queued to be reported.
export const triesDelivered = (cur: Behavior, ids: ReadonlySet<string>, now: number): Behavior => ({
  ...cur,
  telling: cur.telling.filter(t => !ids.has(t.id)),
  queue: cur.telling.filter(t => ids.has(t.id)).flatMap(t => t.marked?.reports ?? []).reduce((queue, item) => enqueueDelivery(queue, item, mainContext, now), cur.queue),
})

// Whether a moment is still to be told, or being told: its read answers the role, so no other read of the role is made. A fork's start reads at no moment.
export const momentOpen = (cur: Behavior): boolean => cur.owedMoments.length > 0 || cur.telling.some(t => t.at !== null) || (cur.pendingStart !== null && startMoment(cur.pendingStart) !== null)

// What of the role and the policy parts the main conversation was not told under this key, or null when it was told both; and the marks of such a claim, made and taken back. A mark is taken back only while it still names the claim's key, and is cleared,
// never set to what it named before: reads overlap, so the earlier key may name a text this conversation was never told, and one a connect to another plan or card set meanwhile stands.
export const unclaimedRole = (cur: Behavior, key: string, parts: boolean): RoleClaim | null => {
  const claim = { key, role: cur.roleTold !== key, parts: parts && cur.partsTold !== key }
  return claim.role || claim.parts ? claim : null
}
export const claimed = (cur: Behavior, claim: RoleClaim | null): Behavior => (claim === null ? cur : { ...cur, ...(claim.role ? { roleTold: claim.key } : {}), ...(claim.parts ? { partsTold: claim.key } : {}) })
export const unclaimed = (cur: Behavior, claim: RoleClaim | null): Behavior =>
  claim === null ? cur : { ...cur, ...(claim.role && cur.roleTold === claim.key ? { roleTold: null } : {}), ...(claim.parts && cur.partsTold === claim.key ? { partsTold: null } : {}) }

export const owe = (owed: Record<string, string[]>, key: string, event: string): Record<string, string[]> => {
  const list = owed[key] ?? []
  return list.includes(event) ? owed : { ...owed, [key]: [...list, event] }
}

// What a call that tells `event` does with the context's owed start events. `only`: it tells nothing but them (the refusal of the next tool call).
// Any other call leaves them owed: it has no right to use them up. An owed event the call tells itself is told once, so it leaves the list either way.
export type OwedTaking = 'none' | 'only'

export const settleOwed = (owed: Record<string, string[]>, key: string, event: string, taking: OwedTaking): { events: string[]; owed: Record<string, string[]> } => {
  const list = owed[key] ?? []
  const events = taking === 'none' ? [] : list
  const left = list.filter(o => !events.includes(o) && o !== event)
  if (left.length === list.length) return { events, owed }
  const { [key]: _taken, ...rest } = owed
  return { events, owed: left.length === 0 ? rest : { ...rest, [key]: left } }
}

// The start state an earlier release left in `$.state`: it owed the main conversation's start by the session event it was told as, knew no owed moments, and kept the start to be told in a value of its own (`pendingStart`), with no occurrence id.
type MomentState = 'pendingStart' | 'owedMoments' | 'telling' | 'conversation' | 'emptied'
export type EarlierBehavior = Omit<Behavior, MomentState> & Partial<Pick<Behavior, MomentState>>
export type EarlierPendingStart = Omit<NonNullable<PendingStart>, 'momentId'> | null

const momentOfEvent = (event: string): SessionMoment | null => (Object.keys(MOMENT_EVENTS) as SessionMoment[]).find(m => MOMENT_EVENTS[m] === event) ?? null

// That state in this release's shape. Each start the main conversation owes by one of the four session events becomes the owed moment it stands for, and the start to be told moves in here, each with an id of its own (`mint`), so every read of it names
// its occurrence. The earlier release forgot what a compaction or a clear emptied as it told it, so for one still untold it is forgotten here. An owed event of any other kind is kept, and a value with nothing of the earlier release in it comes back as given.
// After a revert to that release and a release that follows it, the earlier forms stand beside this release's fields, which that release kept as it found them: they are converted all the same, and the start it recorded is the newer one.
export function startStateOfEarlierRelease(behavior: EarlierBehavior, pending: EarlierPendingStart, mint: () => string): Behavior {
  const main = behavior.owed[mainContext] ?? []
  const moments = main.map(momentOfEvent).filter((m): m is SessionMoment => m !== null)
  if (behavior.telling !== undefined && moments.length === 0 && pending === null) return behavior as Behavior
  const left = main.filter(e => momentOfEvent(e) === null)
  const { [mainContext]: _was, ...rest } = behavior.owed
  const shaped: Behavior = {
    ...behavior,
    owed: left.length === 0 ? rest : { ...rest, [mainContext]: left },
    pendingStart: behavior.pendingStart ?? null,
    owedMoments: moments.reduce((acc, moment) => oweMoment(acc, { moment, momentId: mint() }), behavior.owedMoments ?? []),
    telling: behavior.telling ?? [],
    conversation: behavior.conversation ?? 0,
    emptied: behavior.emptied ?? false,
    ...(moments.some(m => m === 'compaction' || m === 'clear') ? NOTHING_TOLD : {}),
  }
  return pending === null ? shaped : startArrived(shaped, { ...pending, momentId: mint() })
}
