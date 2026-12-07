// What the plugin keeps between hooks about the policy bundle: the bundle it holds, what each agent context was already told, the holds, the start events and moments still owed, and the report queue.
// Its type, its empty value and the rules of what is owed; the other rules that change it are in bundle.ts, hold.ts and reports.ts.

import { MOMENT_EVENTS, mainContext } from './bundle'
import { NO_HOLDS } from './hold'
import { EMPTY_QUEUE } from './reports'
import type { Behavior, MomentAt, PendingStart, SessionMoment } from '../../types'

export type { Behavior }


export const NO_BEHAVIOR: Behavior = { held: null, told: {}, holds: NO_HOLDS, owed: {}, owedMoments: [], queue: EMPTY_QUEUE, floorLoud: false, roleTold: null, partsTold: null }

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

// The start state an earlier release left in `$.state`: it owed the main conversation's start by the session event it was told as, kept no owed moments, and kept a pending start with no occurrence id.
export type EarlierBehavior = Omit<Behavior, 'owedMoments'> & { owedMoments?: MomentAt[] }
export type EarlierPendingStart = (Omit<NonNullable<PendingStart>, 'momentId'> & { momentId?: string }) | null

const momentOfEvent = (event: string): SessionMoment | null => (Object.keys(MOMENT_EVENTS) as SessionMoment[]).find(m => MOMENT_EVENTS[m] === event) ?? null

// That state in this release's shape. Each start the main conversation owes by one of the four session events becomes the owed moment it stands for, with an id of its own (`mint`), so its retry reads that moment; a pending start with no id is
// given one, so its first read names its occurrence. An owed event of any other kind, and what is already in this shape, is kept as it is, so running it on its own output changes nothing. Unchanged values come back as given.
export function startStateOfEarlierRelease(behavior: EarlierBehavior, pending: EarlierPendingStart, mint: () => string): { behavior: Behavior; pending: PendingStart } {
  const main = behavior.owed[mainContext] ?? []
  const named = main.filter(e => momentOfEvent(e) !== null)
  let next = behavior as Behavior
  if (named.length > 0 || behavior.owedMoments === undefined) {
    const left = main.filter(e => momentOfEvent(e) === null)
    const { [mainContext]: _was, ...rest } = behavior.owed
    const owed = named.length === 0 ? behavior.owed : left.length === 0 ? rest : { ...rest, [mainContext]: left }
    next = { ...behavior, owed, owedMoments: named.reduce((acc, e) => oweMoment(acc, { moment: momentOfEvent(e) as SessionMoment, momentId: mint() }), behavior.owedMoments ?? []) }
  }
  const nextPending = pending === null || pending.momentId !== undefined ? (pending as PendingStart) : { ...pending, momentId: mint() }
  return { behavior: next, pending: nextPending }
}
