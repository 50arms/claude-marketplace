// CP-184: the relay's hold for the person's input, reported to the dashboard (`PUT /api/plan-sessions/me/relay-hold`, DX-8647) so a session that waits for
// its person to type shows as waiting, alerts that person, and gets no more events or idle nudges until the hold clears. Pure: register.tsx decides when and calls the dashboard.
//
// A report of a held state names its start (the first refusal of this hold), how many events wait and the refusal's reason; sending it again renews the
// count and reason and keeps the start. The clear carries `held: false` and nothing else.

export const RELAY_HOLD_PATH = '/api/plan-sessions/me/relay-hold'

// the longest reason the route takes
export const RELAY_HOLD_REASON_MAX = 300

export type RelayHoldBody = { held: true; since: string; waiting: number; reason: string } | { held: false }

export const relayHoldBody = (sinceMs: number, waiting: number, reason: string): RelayHoldBody => ({
  held: true,
  since: new Date(sinceMs).toISOString(),
  waiting,
  reason: reason.slice(0, RELAY_HOLD_REASON_MAX),
})

export const relayHoldClearBody = (): RelayHoldBody => ({ held: false })
