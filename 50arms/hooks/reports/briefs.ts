// The sub-agents' briefs: the card ids each sub-agent was briefed on. They exist for one reader, the finish label of a sub-agent ("DX-1 ... finished"), which names the cards the
// agent worked. The Stop check reads none of it: what a session can act on now is 50 Arms' own calculation (reports/stop-check.ts).
//
// The plugin sees a spawn's prompt (`agent.spawn`) and its answer, which already carries the new agent's id, so each brief is kept under that id the moment it is made. No sub-agent start
// "claims" a brief by its position in a queue: a start that arrives out of order, or a resumed agent's, can never take another agent's brief (CP-138).

// `byAgent` is each spawned agent's own brief, kept after it ends so a SendMessage resume still works those cards. `resumed` is the cards of an agent's latest resume, replaced by its next resume and
// cleared when the agent ends.
export type Briefs = { byAgent: Record<string, string[]>; resumed: Record<string, string[]> }
export const NO_BRIEFS: Briefs = { byAgent: {}, resumed: {} }

const CARD_ID = /\b[A-Z][A-Z0-9]*-\d+\b/g

// The card ids a brief names, each once.
export function cardIdsIn(text: unknown): string[] {
  return typeof text === 'string' ? [...new Set(text.match(CARD_ID) ?? [])] : []
}

// A spawn the engine admitted for `agentId`, briefed with `prompt`.
export function briefSpawned(b: Briefs, agentId: string, prompt: unknown): Briefs {
  return { ...b, byAgent: { ...b.byAgent, [agentId]: cardIdsIn(prompt) } }
}

// A SendMessage to `to`: the agent resumes on the cards its message names, which replace those of its earlier resume. A message naming no card changes nothing.
export function briefResumed(b: Briefs, to: string, message: unknown): Briefs {
  const ids = cardIdsIn(message)
  return ids.length === 0 ? b : { ...b, resumed: { ...b.resumed, [to]: ids } }
}

// A sub-agent ended: the cards of its latest resume are done with. Its own brief stays, for a later resume.
export function briefEnded(b: Briefs, agentId: string): Briefs {
  const { [agentId]: _resumed, ...resumed } = b.resumed
  return { ...b, resumed }
}

// Agents the plugin no longer keeps a record of (`spawnedAfter` evicted them): their briefs go with them.
export function briefsDropped(b: Briefs, agentIds: readonly string[]): Briefs {
  const gone = new Set(agentIds)
  const keep = (rec: Record<string, string[]>) => Object.fromEntries(Object.entries(rec).filter(([id]) => !gone.has(id)))
  return { byAgent: keep(b.byAgent), resumed: keep(b.resumed) }
}

// The cards an agent works: its brief and the cards of its latest resume.
export function cardsOf(b: Briefs, agentId: string): string[] {
  return [...new Set([...(b.byAgent[agentId] ?? []), ...(b.resumed[agentId] ?? [])])]
}
