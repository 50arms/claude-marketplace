// The sub-agents' briefs: the card-shaped refs each sub-agent was briefed on. They have one reader, the finish of a sub-agent, which names the cards it worked. Pure: register.tsx keeps them in `$.state`.
import { CARD_REF } from '../plan/card-ref'

export type Read<T> = { ok: true; value: T } | { ok: false; reason: string }

// The spawn's answer names the new agent's id, so its brief is kept under that id at once: the engine may raise the agent's start before the spawn answers, so the start never has to match a brief to an agent.
// A brief stays after its agent's run ends, so a resumed agent's finish names its cards too. `resumed` holds the cards named by the latest SendMessage to each agent, replaced by the next one and gone when the run ends.
export type Briefs = { byAgent: Record<string, string[]>; resumed?: Record<string, string[]> }
export const NO_BRIEFS: Briefs = { byAgent: {}, resumed: {} }

const CARD_SHAPED = new RegExp(String.raw`\b${CARD_REF.source}`, 'gu')
// The refs 50 Arms gives its other records, which a brief names beside its cards and which are never a card: 50 Arms reserves each of these prefixes, so no board's cards take one.
// A plan, a plan record (goal, rule, caveat), a problem, a solution, a decision record, a design, an Evidence record, a behavior policy, rule or group (catalog or custom), feedback, a comment,
// a board, a checklist item and a delivery batch (`DLVR-BTCH-<n>`, read as its `BTCH-<n>`). Leaving them out here spares the read below for a brief that names nothing else.
const RECORD_REF = /^(?:PLAN|GOAL|RULE|CAV|PBLM|SLN|DEC|DSGN|EV|BP|BPC|BPR|BPRC|BPG|BPGC|FB|CMNT|BRD|CHK|DLVR|BTCH)-\d+$/u

// The refs a brief names that may be cards, each once. A technical term (`UTF-8`) has the same shape, and only 50 Arms knows which are cards: whatever names
// them as cards, or lets them replace cards, asks first (`BRIEFED_CARDS_PATH`).
export function cardShapedRefsIn(text: unknown): string[] {
  return typeof text === 'string' ? [...new Set((text.match(CARD_SHAPED) ?? []).filter(ref => !RECORD_REF.test(ref)))] : []
}

// The read that says which refs are cards: it answers a row for each ref that is a card of the team, whatever its board, type or status, and lists every other one in `not_found`.
export const BRIEFED_CARDS_PATH = '/api/issues/batch'
// The longest a hook waits for that read before it goes on without it.
export const BRIEFED_CARDS_DEADLINE_MS = 3_000

// The cards among `refs`, in the brief's order, from that read's body.
export function cardsAmong(refs: readonly string[], body: unknown): Read<string[]> {
  const rows = (body as { issues?: unknown } | null)?.issues
  if (!Array.isArray(rows) || !rows.every(row => typeof row?.id === 'string')) return { ok: false, reason: `bad_response: GET ${BRIEFED_CARDS_PATH} answered no list of cards` }
  const cards = new Set(rows.map(row => row.id))
  return { ok: true, value: refs.filter(ref => cards.has(ref)) }
}

// A spawn the engine admitted for agent `agentId`, briefed with `prompt`: its cards join that agent's brief (a resume's spawn adds its message's cards to the brief it has).
export function briefSpawned(b: Briefs, agentId: string, prompt: unknown): Briefs {
  return { ...b, byAgent: { ...b.byAgent, [agentId]: [...new Set([...(b.byAgent[agentId] ?? []), ...cardShapedRefsIn(prompt)])] } }
}

// A SendMessage to `to`: the agent resumes on the cards its message names (`ids`), which replace those of its earlier resume. A message naming no card changes nothing.
export function briefResumed(b: Briefs, to: string, ids: string[]): Briefs {
  return ids.length === 0 ? b : { ...b, resumed: { ...b.resumed, [to]: ids } }
}

// A sub-agent's run ended: the cards of the latest message to it are done with. Its own brief stays.
export function briefEnded(b: Briefs, agentId: string): Briefs {
  const { [agentId]: _resumed, ...resumed } = b.resumed ?? {}
  return { ...b, resumed }
}

// The agents the plugin keeps no record of any more (`spawnedAfter` pushed them out): their briefs go with them.
export function briefsDropped(b: Briefs, agentIds: readonly string[]): Briefs {
  const kept = (refs: Record<string, string[]>) => Object.fromEntries(Object.entries(refs).filter(([id]) => !agentIds.includes(id)))
  return { byAgent: kept(b.byAgent), resumed: kept(b.resumed ?? {}) }
}

// The card-shaped refs of an agent's brief and of its latest resume.
export function briefRefsOf(b: Briefs, agentId: string): string[] {
  return [...new Set([...(b.byAgent[agentId] ?? []), ...(b.resumed?.[agentId] ?? [])])]
}
