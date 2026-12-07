// What the plugin keeps between hooks about the policy bundle: the bundle it holds, what each agent context was already told, the holds, the start still to be told, the start events and moments still owed, and the report queue.
// Its type, its empty value and the rules of what waits and what is owed; the other rules that change it are in bundle.ts, hold.ts and reports.ts.

import { emptiesConversation, startMoment } from '../context/events'
import { MOMENT_EVENTS, mainContext } from './bundle'
import { NO_HOLDS } from './hold'
import { EMPTY_QUEUE } from './reports'
import type { Behavior, MomentAt, PendingStart, SessionMoment } from '../../types'

export type { Behavior }


export const NO_BEHAVIOR: Behavior = { held: null, told: {}, holds: NO_HOLDS, owed: {}, pendingStart: null, owedMoments: [], emptied: false, queue: EMPTY_QUEUE, floorLoud: false, roleTold: null, partsTold: null }

// The main conversation's moments. One occurrence is in one place at a time: waiting (`pendingStart`), being told by the one hook that took it (register.tsx `telling`), owed (`owedMoments`), or told. Both waiting places and the marks of the role
// told are in this one value, so each step below is one write, and a claim of the role is refused or made on exactly what is waiting then.

// The start of a conversation the hook of a SessionStart saw. One that follows a compaction or a clear finds a conversation that holds nothing it was told: no role, no policy parts, and no once-only text (`emptied`, which the moment's read takes up).
export const startArrived = (cur: Behavior, start: NonNullable<PendingStart>): Behavior => ({ ...cur, pendingStart: start, ...(emptiesConversation(start.source) ? NOTHING_TOLD : {}) })
const NOTHING_TOLD = { roleTold: null, partsTold: null, emptied: true }

// A start made or given back for the next hook: never over one that arrived meanwhile, and never one already owed, which would be told from both places.
export const startWaits = (cur: Behavior, start: NonNullable<PendingStart>): Behavior => (cur.pendingStart !== null || cur.owedMoments.some(o => o.momentId === start.momentId) ? cur : { ...cur, pendingStart: start })

// Whether a moment is still to be told: its read answers the role, so no other read of the role is made. A fork's start reads at no moment.
export const momentWaits = (cur: Behavior): boolean => cur.owedMoments.length > 0 || (cur.pendingStart !== null && startMoment(cur.pendingStart) !== null)

// A moment occurrence owed once: an occurrence already owed (the same id) stays where it is. A new one waits behind those owed; `front`: an occurrence whose retry failed goes back to the front, before the later ones.
export const oweMoment = (owed: MomentAt[], at: MomentAt, front = false): MomentAt[] => (owed.some(o => o.momentId === at.momentId) ? owed : front ? [at, ...owed] : [...owed, at])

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

// The start state an earlier release left in `$.state`: it owed the main conversation's start by the session event it was told as, kept no owed moments, and kept the start to be told in a value of its own (`pendingStart`), with no occurrence id.
export type EarlierBehavior = Omit<Behavior, 'pendingStart' | 'owedMoments' | 'emptied'> & Partial<Pick<Behavior, 'pendingStart' | 'owedMoments' | 'emptied'>>
export type EarlierPendingStart = Omit<NonNullable<PendingStart>, 'momentId'> | null

const momentOfEvent = (event: string): SessionMoment | null => (Object.keys(MOMENT_EVENTS) as SessionMoment[]).find(m => MOMENT_EVENTS[m] === event) ?? null

// That state in this release's shape. Each start the main conversation owes by one of the four session events becomes the owed moment it stands for, and the start to be told moves in here, each with an id of its own (`mint`), so every read of it names
// its occurrence. The earlier release forgot what a compaction or a clear emptied as it told it, so for one still untold it is forgotten here. An owed event of any other kind is kept, and what is already in this shape comes back as given.
export function startStateOfEarlierRelease(behavior: EarlierBehavior, pending: EarlierPendingStart, mint: () => string): Behavior {
  if (behavior.owedMoments !== undefined && pending === null) return behavior as Behavior
  const main = behavior.owed[mainContext] ?? []
  const left = main.filter(e => momentOfEvent(e) === null)
  const { [mainContext]: _was, ...rest } = behavior.owed
  const moments = main.map(momentOfEvent).filter((m): m is SessionMoment => m !== null)
  const shaped: Behavior = {
    ...behavior,
    owed: left.length === 0 ? rest : { ...rest, [mainContext]: left },
    pendingStart: behavior.pendingStart ?? null,
    owedMoments: moments.reduce((acc, moment) => oweMoment(acc, { moment, momentId: mint() }), behavior.owedMoments ?? []),
    emptied: behavior.emptied ?? false,
    ...(moments.some(m => m === 'compaction' || m === 'clear') ? NOTHING_TOLD : {}),
  }
  return pending === null || shaped.pendingStart !== null ? shaped : startArrived(shaped, { ...pending, momentId: mint() })
}
