import type { AgentSpawnInput, AgentSpawnResult } from 'claude-code'

import { builderCardOf, declarationFailedReason, noCheckoutReason, worktreeFailedReason, type CardForm } from './worktree'

// The `agent.spawn` guard of a builder start. It acts only on a start whose brief's first line is `work <card id>`, and only at the start: it never sees a later tool call of the builder and restricts no path
// it reads or writes. It reads what the card's repo declares (the card's board names the repo); a repo that declares a card form makes the card's worktree with that command, in a checkout of that repo,
// and the start's `cwd` is rewritten to the folder the command printed, so every tool of the builder runs there. A repo that declares none, or a dashboard that serves no such field, leaves the start as it is.
// Nothing falls back to the shared checkout: a declaration that cannot be read, a session with no checkout of the repo and a failed command each refuse the start.
export type Declared = Extract<CardForm, { kind: 'declared' }>
export type BuilderEnv = {
  // what the card's repo declares; throws when it cannot be read
  declaration: (card: string) => Promise<CardForm>
  // whether this session's folder is a checkout of that repo
  hasCheckout: (form: Declared) => Promise<boolean>
  // runs the declared command for the card in the session's checkout: the folder it printed, or why it made none
  makeWorktree: (card: string, form: Declared) => Promise<{ path: string } | { error: string }>
}

export function builderGuard(env: BuilderEnv) {
  return async (e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> => {
    const card = builderCardOf(e.prompt)
    // a resumed or forked agent already has its folder, and a teammate runs in the session's: none of them is a builder start
    if (card === null || e.fork || e.resume !== undefined || e.isTeammate === true) return next(e)
    let form: CardForm
    try {
      form = await env.declaration(card)
    } catch (err) {
      return { deny: declarationFailedReason(card, err instanceof Error ? err.message : String(err)) }
    }
    if (form.kind === 'none') return next(e)
    if (!(await env.hasCheckout(form))) return { deny: noCheckoutReason(card, form.repo) }
    const made = await env.makeWorktree(card, form)
    if ('error' in made) return { deny: worktreeFailedReason(card, made.error) }
    return next({ ...e, cwd: made.path })
  }
}
