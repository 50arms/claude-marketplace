// every session of the computer shares one store file, and Claude Code takes a lock on it for each write (`set`, `delete`; `get` and `keys` take none). While another session holds that lock the host
// tries for about 0.7 s and then refuses the write (measured, claude.exe 2.1.345). A busy lock is no fault: the write waits for it, up to STORE_LOCK_WAIT_MS, and only then fails.

// The host's wording: `<plugin>@<marketplace>: $.store.<op> failed: Lock file is already being held`.
export function isStoreLocked(err: unknown): boolean {
  const message = String((err as { message?: unknown } | null | undefined)?.message ?? err)
  return /\$\.store\.(set|delete) failed: Lock file is already being held$/.test(message)
}

// How long a store write waits for the lock in all. With the first and the last try's own 0.7 s it stays inside the relay's bound of one host call (RELAY_CALL_MS), so a lock that stays held is told with its own cause, never as a call that did
// not answer.
export const STORE_LOCK_WAIT_MS = 7_000

// The pause between two tries, on top of the host's own.
export const STORE_LOCK_PAUSE_MS = 250
