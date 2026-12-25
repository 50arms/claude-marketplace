// the session's turn activity, reported to the dashboard (`PUT /api/plan-sessions/me/turn-activity`) so a card's
// Comments drawer can say why a comment is waiting: the agent is finishing a step (in a turn) or compacting (about 2 minutes). Pure:
// register.tsx decides when and calls the dashboard.
//
// The server keeps only the NEWEST start (`since`): an equal or older one answers `unchanged` or `stale`. So two changes in the same
// millisecond would drop the second; `nextSince` makes each start strictly later than the last one's.
//
// The newest word is owed until the server takes it: lost, a working agent reads as idle, or an idle one as working. A newer word replaces it, and a copy sent again keeps the start it had, so it
// never lands over a newer one.

import type { TurnReport } from '../../types'

export type { TurnReport }

export const TURN_ACTIVITY_PATH = '/api/plan-sessions/me/turn-activity'

export type TurnActivity = NonNullable<TurnReport['owed']>

export type TurnActivityBody = { activity: TurnActivity; since: string }

// A change of activity at `nowMs`, never before or equal to `lastMs` (the start of the last one, null before the first).
export function nextSince(nowMs: number, lastMs: number | null): number {
  return lastMs !== null && nowMs <= lastMs ? lastMs + 1 : nowMs
}

// The body as the route parses it: an ISO-8601 UTC instant, as Date#toISOString writes it.
export const turnActivityBody = (activity: TurnActivity, sinceMs: number): TurnActivityBody => ({ activity, since: new Date(sinceMs).toISOString() })

// What the session is doing when a compaction ends: still in its turn when one was running (an automatic compaction mid-turn), else idle.
export const afterCompaction = (turnRunning: boolean): TurnActivity => (turnRunning ? 'in_turn' : 'idle')

export const NO_TURN_REPORT: TurnReport = { owed: null, since: null, tries: 0, told: false }

// The session's activity changed at `nowMs`: the word now owed, whatever was owed before.
export const turnWord = (s: TurnReport, activity: TurnActivity, nowMs: number): TurnReport => ({ owed: activity, since: nextSince(nowMs, s.since), tries: 0, told: false })

// The server took the word that began at `since`, or did not (`tells`: the person hears of it): neither touches a newer word.
export const turnWordTaken = (s: TurnReport, since: number): TurnReport => (s.since === since ? { ...s, owed: null } : s)
export const turnWordRefused = (s: TurnReport, since: number, tells: boolean): TurnReport => (s.since === since ? { ...s, tries: s.tries + 1, told: s.told || tells } : s)
