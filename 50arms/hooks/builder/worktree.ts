// A builder sub-agent starts inside its card's worktree. The worktree is made BEFORE the launch, by the orchestrator calling the plugin's
// `prepare_builder_worktree` tool; the `agent.spawn` hook (guard.ts) only looks the prepared folder up and rewrites the start's `cwd`, because a spawn hook that runs past 10 s is skipped
// with no error to the launcher (measured on the desktop build). The plugin names no command of its own: the repo declares one (`worktree_card_command` on its dashboard row), an argument list with
// a `{card}` token that exits 0 and prints the worktree's absolute path as its last line, the contract `worktree_command` has for a branch job (ready/offer.ts `worktreePathOf`).
// The pure part is here; every `$` call is in the hooks module.

export const PREPARE_TOOL = 'prepare_builder_worktree'

// A builder's brief names its card on its first line: `work <card id>`. Any other start is not a builder start.
export function builderCardOf(prompt: unknown): string | null {
  if (typeof prompt !== 'string') return null
  const first = prompt.trimStart().split(/\r?\n/, 1)[0] ?? ''
  const m = /^work ([A-Z][A-Z0-9]*-[0-9]+)(?:\s|$)/.exec(first)
  return m === null ? null : m[1]
}

// What a repo declares: nothing (its builder starts are left as they are), or the argument list that makes a card's worktree.
export type CardCommand = { kind: 'none' } | { kind: 'declared'; template: string[] }

// The card form of the repo's worktree command, as `GET /api/repos/:repo` answers it. null is no declaration; anything else that is not an argument list naming `{card}` is a failure, never no declaration.
export function cardCommandOf(row: unknown): CardCommand {
  const declared = (row as { worktree_card_command?: unknown } | null)?.worktree_card_command
  if (declared === null) return { kind: 'none' }
  const isText = (x: unknown): x is string => typeof x === 'string' && x !== ''
  if (!Array.isArray(declared) || declared.length === 0 || !declared.every(isText) || !declared.some(arg => arg.includes('{card}'))) {
    throw new Error('bad_response: the repo row answered no worktree_card_command (null, or an argument list naming {card})')
  }
  return { kind: 'declared', template: declared }
}

export const cardArgv = (template: readonly string[], card: string): string[] => template.map(arg => arg.replaceAll('{card}', card))

// The prepared worktrees of this session, by card, the newest PREPARED_KEPT. A card prepared again keeps its place as the newest.
export type PreparedWorktrees = Record<string, string>
export const PREPARED_KEPT = 50
export function preparedWith(cur: PreparedWorktrees, card: string, path: string): PreparedWorktrees {
  const { [card]: _replaced, ...rest } = cur
  const entries = Object.entries({ ...rest, [card]: path })
  return Object.fromEntries(entries.slice(Math.max(entries.length - PREPARED_KEPT, 0)))
}

// The refusals of a builder start. Each names the step that fixes it: the preparing tool.
export const noWorktreeReason = (card: string) =>
  `This builder start is refused: its card ${card} has no prepared worktree, and a builder must start inside its card's worktree, never the shared checkout. Call the 50arms plugin's ${PREPARE_TOOL} tool with {"card": "${card}"} (mcp__50arms__${PREPARE_TOOL}), then start the builder again.`
export const worktreeGoneReason = (card: string, path: string) =>
  `This builder start is refused: the prepared worktree of ${card} (${path}) is no longer there. Call the 50arms plugin's ${PREPARE_TOOL} tool with {"card": "${card}"} again, then start the builder again.`
export const declarationFailedReason = (card: string, failure: string) =>
  `This builder start is refused: the repo's card worktree declaration could not be read (${failure}), so it cannot be told whether ${card} needs a prepared worktree. Fix the cause, call the 50arms plugin's ${PREPARE_TOOL} tool with {"card": "${card}"}, then start the builder again.`

// The tool's answers
export const preparedText = (card: string, path: string) =>
  `The worktree of ${card} is ready at ${path}. A builder started now with a brief whose first line is \`work ${card}\` starts inside it, so a command it runs with no path runs there. The worktree is never removed by this step.`
export const nothingToPrepareText = (card: string) =>
  `This repo declares no card worktree command, so ${card} has nothing to prepare: a builder start is left as it is.`
export const badCardText = (given: unknown) => `${PREPARE_TOOL} takes {"card": "<card id>"}, such as ABC-12; it was given ${JSON.stringify(given)}.`
export const isCardId = (x: unknown): x is string => typeof x === 'string' && /^[A-Z][A-Z0-9]*-[0-9]+$/.test(x)
