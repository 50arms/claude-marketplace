// What 50 Arms hears of a failure on this machine: one code of a closed set, with the failed program's exit status where the code takes one (`command_failed:2`). What the failure said (a command line, its output,
// Claude Code's own refusal) stays on the machine: the session tells it to its agent. The types are the guard: a report is one of these codes, so no text can be put in its place.
//
// The sets are the ones 50 Arms reads; it keeps any other value as `unknown`.

import type { UpdateFailureReport } from '../../types'

export type { UpdateFailureReport }

// Why a job's worktree could not be prepared (`worktree_error` of the connect's give-back).
export type WorktreeFailureReport = 'command_failed' | `command_failed:${number}` | 'command_not_run' | 'unusable_worktree' | 'unsupported_command' | 'checkout_unverified'

// Why Claude Code holds the relay's messages (`reason` of the relay hold): a person stopped the session, and only their own message lifts that. It is the one hold the plugin reports.
export const STOPPED_WITHOUT_INPUT = 'stopped_without_input'

type CodeWithExitStatus = 'command_failed' | 'install_failed' | 'server_start_failed' | 'server_not_replaced'
// the longest status 50 Arms reads: 10 digits
const EXIT_STATUS_MAX = 9_999_999_999

// `code` with the exit status of the program that failed. A program that did not run has none, and neither 0 nor a negative number says how one failed.
export const withExitStatus = <C extends CodeWithExitStatus>(code: C, exitStatus: number | null | undefined): C | `${C}:${number}` =>
  typeof exitStatus === 'number' && Number.isInteger(exitStatus) && exitStatus > 0 && exitStatus <= EXIT_STATUS_MAX ? `${code}:${exitStatus}` : code
