// Reads the `task-notification` prompt Claude Code sends a session about a sub-agent it started. One comes each time the sub-agent stops: an interim one while a
// command of its own still runs, and another for the same task id when it really finishes. Both reach the model as they are; only a final one is a finish.

// the engine's own words in the interim notice's `<note>` (a closed sentence of the harness, the only signal it gives: the status stays `completed`)
export const INTERIM_NOTE = 'stopped with background work of its own still running'

/** `toolUseId`: the call that began the run whose first stop this is; a later stop of the run, which its own background work woke it for, names none. */
export type TaskNotice = { taskId: string; toolUseId?: string; interim: boolean }

// Whether a task notification's text says the sub-agent only waits for work of its own.
export const isInterimNotice = (text: string): boolean => new RegExp(`<note>[^<]*${INTERIM_NOTE}[^<]*</note>`).test(text)

// The notice a `prompt.submit` carries, or null when it is not a task notification or names no task.
export function taskNoticeOf(origin: { kind?: unknown } | undefined, text: string): TaskNotice | null {
  if (origin?.kind !== 'task-notification') return null
  const taskId = /<task-id>\s*([^<\s]+)\s*<\/task-id>/.exec(text)?.[1]
  if (taskId === undefined) return null
  const toolUseId = /<tool-use-id>\s*([^<\s]+)\s*<\/tool-use-id>/.exec(text)?.[1]
  return { taskId, ...(toolUseId === undefined ? {} : { toolUseId }), interim: isInterimNotice(text) }
}
