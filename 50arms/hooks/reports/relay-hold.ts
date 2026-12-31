// the relay's hold for the person's input, reported to the dashboard (`PUT /api/plan-sessions/me/relay-hold`) so a session that waits for
// its person to type shows as waiting, alerts that person, and gets no more events or idle nudges until the hold clears. Pure: register.tsx decides when and calls the dashboard.
//
// A report of a held state names its start (the first refusal of this hold), how many events wait and the code of the hold, never Claude Code's own refusal; sending it again renews the
// count and keeps the start. The clear carries `held: false` and nothing else.

import { STOPPED_WITHOUT_INPUT } from './failure-codes'

export const RELAY_HOLD_PATH = '/api/plan-sessions/me/relay-hold'

export type RelayHoldBody = { held: true; since: string; waiting: number; reason: typeof STOPPED_WITHOUT_INPUT } | { held: false }

export const relayHoldBody = (sinceMs: number, waiting: number): RelayHoldBody => ({
  held: true,
  since: new Date(sinceMs).toISOString(),
  waiting,
  reason: STOPPED_WITHOUT_INPUT,
})

export const relayHoldClearBody = (): RelayHoldBody => ({ held: false })
