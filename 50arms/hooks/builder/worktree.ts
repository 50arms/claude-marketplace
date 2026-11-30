// A builder sub-agent starts inside its card's worktree. The `agent.spawn` guard (guard.ts) makes the worktree itself, at the start, with the command its card's repo declares: a process run
// through `$` inside a spawn hook does not count against the hook's 10 s budget (measured on the desktop build: a 113 s `make add-worktree` finished and its `cwd` rewrite applied), so a repo's
// real worktree setup fits. The plugin names no command of its own: the repo declares one (`worktree_card_command` on its dashboard row), an argument list with a `{card}` token that exits 0 and
// prints the worktree's absolute path as its last line, the contract `worktree_command` has for a branch job (ready/offer.ts `worktreePathOf`). Running it again for a card that already has
// its worktree prints the same path, so a second builder for the card re-enters it. The pure part is here; every `$` call is in the hooks module.

// A builder's brief names its card on its first line: `work <card id>`. Any other start is not a builder start.
export function builderCardOf(prompt: unknown): string | null {
  if (typeof prompt !== 'string') return null
  const first = prompt.trimStart().split(/\r?\n/, 1)[0] ?? ''
  const m = /^work ([A-Z][A-Z0-9]*-[0-9]+)(?:\s|$)/.exec(first)
  return m === null ? null : m[1]
}

// The board prefix of a card id (`ABC` of `ABC-12`)
export const prefixOf = (card: string): string => card.slice(0, card.lastIndexOf('-'))

// The repo of a card: its board's `repo_name`, from `GET /api/boards`, found by the board's `issue_prefix`. A prefix no board has is a failure, never a default repo.
export function repoOfCard(boards: unknown, card: string): string {
  if (!Array.isArray(boards)) throw new Error('bad_response: GET /api/boards answered no boards list')
  const prefix = prefixOf(card)
  const board = boards.find(b => b?.issue_prefix === prefix)
  if (typeof board?.repo_name !== 'string' || board.repo_name === '') throw new Error(`no board of this team has the card prefix ${prefix}, so the repo of ${card} cannot be told`)
  return board.repo_name
}

// What a card's repo declares: nothing (its builder starts are left as they are), or the argument list that makes a card's worktree, and the repo's GitHub remote that the session's checkout is matched with.
export type CardForm = { kind: 'none' } | { kind: 'declared'; repo: string; template: string[]; remote: { owner: string; repo: string } | null }

const isText = (x: unknown): x is string => typeof x === 'string' && x !== ''

// The card form of the repo's worktree command, as `GET /api/repos/:repo` answers it. null is no declaration; anything else that is not an argument list naming `{card}` is a failure, never no declaration.
export function cardFormOf(repo: string, row: unknown): CardForm {
  const declared = (row as { worktree_card_command?: unknown } | null)?.worktree_card_command
  if (declared === null) return { kind: 'none' }
  if (!Array.isArray(declared) || declared.length === 0 || !declared.every(isText) || !declared.some(arg => arg.includes('{card}'))) {
    throw new Error('bad_response: the repo row answered no worktree_card_command (null, or an argument list naming {card})')
  }
  const remote = (row as { github_remote?: { owner?: unknown; repo?: unknown } | null }).github_remote
  return { kind: 'declared', repo, template: declared, remote: isText(remote?.owner) && isText(remote?.repo) ? { owner: remote.owner, repo: remote.repo } : null }
}

// A dashboard that does not serve `worktree_card_command` refuses the read: that dashboard knows no card form, which is a repo that declares none.
export const isUnservedField = (status: number, body: unknown): boolean => status === 400 && String((body as { error?: unknown } | null)?.error ?? '').includes('unknown_field')

export const cardArgv = (template: readonly string[], card: string): string[] => template.map(arg => arg.replaceAll('{card}', card))

// The refusals of a builder start. Each says what failed; none starts the builder anywhere else.
// Refusal (section 565 "Refusals" of the event-system plan): a builder start is fail-closed, so each of these refusals stays code.
export const declarationFailedReason = (card: string, failure: string) =>
  `This builder start is refused: the card worktree declaration of ${card}'s repo could not be read (${failure}), so it cannot be told whether ${card} needs its own worktree, and a builder is never started in the shared checkout on a guess. Fix the cause and start the builder again.`
// Refusal (section 565 "Refusals" of the event-system plan): no checkout of the card's repo, so no command can make its worktree; stays code.
export const noCheckoutReason = (card: string, repo: string) =>
  `This builder start is refused: ${card}'s repo (${repo}) declares a card worktree command, which runs in a checkout of that repo, and this session's folder is not one. Start the builder from a session opened in a checkout of ${repo}.`
// Refusal (section 565 "Refusals" of the event-system plan): the repo's command failed or printed no path; stays code.
export const worktreeFailedReason = (card: string, failure: string) =>
  `This builder start is refused: the worktree of ${card} could not be made: ${failure}. A builder never starts in the shared checkout instead: fix the cause and start the builder again.`
// Refusal (section 565 "Refusals" of the event-system plan): the guard itself failed or ran past its budget; stays code.
export const guardFailedReason = (card: string) =>
  `This builder start is refused: the check that starts ${card}'s builder in its own worktree failed or ran past its budget, so the builder is not started in the shared checkout. Start the builder again; if it keeps failing, tell the person.`
