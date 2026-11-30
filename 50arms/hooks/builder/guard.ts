import type { AgentSpawnInput, AgentSpawnResult } from 'claude-code'

import { builderCardOf, declarationFailedReason, noWorktreeReason, worktreeGoneReason, type CardCommand } from './worktree'

// The `agent.spawn` guard of a builder start. It acts only on a start whose brief's first line is `work <card id>`, and only at the start: it never sees a later tool call of the
// builder and restricts no path it reads or writes. It does fast work only (a spawn hook past 10 s is skipped with no error): it looks up the card's prepared worktree and rewrites the
// start's `cwd` to it. It never makes the worktree and never runs the repo's command: that is the orchestrator's `prepare_builder_worktree` call, made before the launch. A start with none
// prepared is refused with a reason naming that tool, and nothing falls back to the shared checkout. A repo that declares no card form is left as it is.
export type BuilderEnv = {
  // what the session's repo declares; throws when it cannot be read
  declaration: () => Promise<CardCommand>
  // the folder prepared for the card in this session, null when none
  prepared: (card: string) => Promise<string | null>
  exists: (path: string) => Promise<boolean>
}

export function builderGuard(env: BuilderEnv) {
  return async (e: AgentSpawnInput, next: (e: AgentSpawnInput) => Promise<AgentSpawnResult>): Promise<AgentSpawnResult> => {
    const card = builderCardOf(e.prompt)
    // a resumed or forked agent already has its folder, and a teammate runs in the session's: none of them is a builder start
    if (card === null || e.fork || e.resume !== undefined || e.isTeammate === true) return next(e)
    let declared: CardCommand
    try {
      declared = await env.declaration()
    } catch (err) {
      return { deny: declarationFailedReason(card, err instanceof Error ? err.message : String(err)) }
    }
    if (declared.kind === 'none') return next(e)
    const path = await env.prepared(card)
    if (path === null) return { deny: noWorktreeReason(card) }
    if (!(await env.exists(path))) return { deny: worktreeGoneReason(card, path) }
    return next({ ...e, cwd: path })
  }
}
