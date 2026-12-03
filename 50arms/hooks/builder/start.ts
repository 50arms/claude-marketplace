import type { AgentSpawnInput } from 'claude-code'

import { firstLine } from '../plan/pacing-guard'

// CP-190 (AC 96122): the ONE recognition of a card orchestrator's build start. A later card (CP-200, its AC 95937) names and reuses it; the worktree check of every sub-agent start does not depend on it.
// It answers the card the session holds when the spawn is a build start, else null. A build start is:
//  - a spawn of the main conversation: no `parentAgentId`, and not a fork, a resume, a teammate or a workflow agent;
//  - by a session whose role key is a card (`card:<id>`, the key `roleKeyNow` in register.tsx answers), the card the answer names;
//  - of one of the plugin's worker types (`50arms:worker-<model>-<effort>`, the agent files under `50arms/agents/`);
//  - whose brief's first line does not name an agent profile and a card (`<profile> <card id>`, the form of a gate reviewer's or designer's brief, read as `isDesignerBrief` reads a designer's).
// No brief wording marks a build start: the brief is read only to rule out a profile's, so retiring the `work <card id>` brief (DEC-4231, CP-203) changes nothing here.
const HELD_CARD = /^card:([A-Z][A-Z0-9]*-[0-9]+)$/
const WORKER_TYPE = /^50arms:worker-[a-z]+-[a-z]+$/
const PROFILE_AND_CARD = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)* [A-Z][A-Z0-9]*-[0-9]+(?:\s|$)/

export function buildStartCardOf(e: AgentSpawnInput, roleKey: string): string | null {
  if (e.parentAgentId !== undefined || e.fork || e.resume !== undefined || e.isTeammate === true || e.workflow !== undefined) return null
  const held = HELD_CARD.exec(roleKey)
  if (held === null || !WORKER_TYPE.test(e.subagentType)) return null
  const first = firstLine(e.prompt)
  if (first !== null && PROFILE_AND_CARD.test(first)) return null
  return held[1]
}
