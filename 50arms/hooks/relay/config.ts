import type { RelayState } from '../../types'

// the plan event relay's constants. The relay is the module's own loop on the session's dashboard MCP server's
// `plan_events_wait` tool ("Event relay in-process"): no spawned process, no state file.

// The tag every relayed row starts with, so the model knows what kind of message it is. How to handle each kind lives in
// the plan policy text ("Live events"), never repeated per message. No hook field names a row's source, so the text is the marker.
export const RELAY_MARKER = '[50 Arms plan event]'

export const RELAY_TOOL = 'plan_events_wait'

// One call waits this long on the server for an event (the server's contract: 1000..30000). Short, so a call orphaned by a
// plugin reload ends fast on the server.
export const WAIT_MS = 20_000

// Claude Code starts no turn from its queue while a plugin's call to an MCP server is open, and the relay always has one open: a message waiting as a turn ended entered only when that call
// was over (measured: up to WAIT_MS later). So as a main turn ends, the open wait is replaced by a short one (the shortest the server takes; a newer wait ends the older at once), and after it the relay
// makes no call for QUEUE_PAUSE_MS, in which the queue is served: a next wait made at once would hold it again. The plugin's other calls of a turn's end hold the queue as well, so
// TURN_END_WAITS short waits, each with its pause, pass before the relay waits long again; a turn that starts ends them.
export const TURN_END_WAIT_MS = 1_000
export const QUEUE_PAUSE_MS = 500
export const TURN_END_WAITS = 3

// The dashboard counts a session's calls at most once a minute, so only a call made at least this long after the one before it is sure to be counted (the minute, and a margin for the way there).
export const COUNTED_AGAIN_MS = 65_000

// How long after its start a background command counts as running work of the session. The dashboard counts it for the same 30 minutes, then sends its nudges again: a command left up on purpose
// (a preview server) never ends, and counted for longer here it would drop every one of them.
export const COMMAND_COUNTS_MS = 30 * 60_000

// The wait before a retry of a failed call, one schedule for every failure (the last step repeats). The server keeps heartbeating the
// dashboard for 40 s after the last call it saw (HEARTBEAT_ACTIVITY_WINDOW_MS in the MCP server's relay)
// and a pending call counts as activity, so the longest gap between two calls is the
// largest step here plus a turnaround: far inside that window. A dead or unloaded module reads not-healthy once the window passes.
export const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000] as const

// The wait before try number `failures` (1 for the first): the schedule's last step repeats.
export function backoffMs(failures: number): number {
  return BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1]
}

// the light read of the session's plan that starts a relay at session start (and by the watchdog) answers within this or is a failure.
export const RELAY_READ_DEADLINE_MS = 8_000

// the start's own retries while that read fails (the plugin's server not connected yet, a session not bound, a dashboard fault): after each
// wait in turn, on the clock, then the watchdog (a turn's end, a sub-agent's start or stop) is what is left. About five minutes.
export const RELAY_START_RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000, 60_000, 60_000, 60_000] as const

// the server's tool list is dynamic (it changes at sign-in, at a permission grant and at a key loss, and the engine refetches it a while
// after), so "the plugin server lists tools, none is plan_events_wait" on ONE failed wait proves nothing. A wait failing so is judged (the
// dashboard is asked whether the session is still signed in and on the run's plan) only once it has failed so this many times in a row, over at
// least this long (longer than a refetch).
export const TOOL_GONE_AFTER_FAILURES = 3
export const TOOL_GONE_AFTER_MS = 8_000

// the stall watch. The loop makes a step at least every WAIT_MS + the longest backoff + the server's turnaround; a run that has made none
// for RELAY_STALL_MS is stuck on a call that never settles, and is told to the person and the session and started again. Checked every
// RELAY_STALL_CHECK_MS.
export const RELAY_STALL_MS = 90_000
export const RELAY_STALL_CHECK_MS = 30_000

// The outbox's host calls (a state read or write, the clock, the model note, the plugin's own leave of the ready loop) each answer within
// RELAY_CALL_MS or are a failure: a call that never settles must not leave the head of the outbox held or the pump unable to run. A timed-out issue
// puts the head back for the backoff; a timed-out step after a refusal is toasted and the head is released by the backoff all the same.
export const RELAY_CALL_MS = 10_000

// The head of the outbox undelivered for longer than this is told to the session (once per event) and the person, with how long and what it waits on. Judged
// by the stall watch's tick, so the telling is late by at most RELAY_STALL_CHECK_MS.
export const OUTBOX_DELAY_MS = 120_000

// A head held longer than this has outlasted its backoff and every bounded step after the refusal (the backoff's wait itself never returned): the stall watch
// releases it, with a toast.
export const OUTBOX_HELD_MAX_MS = 60_000

// An answer that comes back sooner than this with no events is not a wait: the loop sleeps the rest, so a server that answers an
// empty list at once cannot make it spin.
export const MIN_ROUND_MS = 1_000

// the resume cursor, per session, in $.store (it outlives a restart); the oldest records past CURSOR_KEEP are dropped.
export const CURSOR_PREFIX = 'relayCursor:'
export const CURSOR_KEEP = 40

// One line of a failure, at most this long (a server's detail is cut).
export const FAILURE_MAX = 400

export const RELAY_OFF: RelayState = { phase: 'off', planId: null, detail: null }
