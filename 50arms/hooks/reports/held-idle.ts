// The held-idle Stop check. A plan session HOLDS a card when the card's assigned agent is the session. Holding should mean someone
// is working the card right now; a card the session holds that nobody is working is assigned to no agent (DEC-116). At turn end, for a
// plan-connected session, a card it holds that nothing is working blocks the stop once: work it now, or release it. Pure: register.tsx reads
// `GET /api/plans/<plan id>/connected-session/detail` and asks these functions what the answer means. This file is the plugin's ONE
// definition of "held idle", as ready-cards.ts is of "ready".
import { CARD_REF } from '../plan/card-ref'

export type HeldCard = { id: string; title: string }

// A card of the detail's `cards` (every card this session holds), as `heldIdleOf` judges it.
type DetailCard = { id: string; title: string; activity: string | null }

export function detailPath(planId: number): string {
  return `/api/plans/${planId}/connected-session/detail`
}

// The sub-agents' briefs. A running sub-agent of the session that was briefed on a card is working it, even before it has
// claimed it or between its tool calls, when the dashboard shows no activity on the card. The spawn's answer names the new agent's id, so its brief is kept under that id at once:
// the engine may raise the agent's start before the spawn answers, so the start never has to match a brief to an agent.
// `resumed` holds the cards named by each agent's latest SendMessage resume: a resume is no spawn, so its cards join the agent's brief here, replaced by the next resume.
export type Briefs = { byAgent: Record<string, string[]>; resumed?: Record<string, string[]> }
export const NO_BRIEFS: Briefs = { byAgent: {}, resumed: {} }

const CARD_ID = new RegExp(String.raw`\b${CARD_REF.source}`, 'gu')
// The refs 50 Arms gives its other records, which a brief names beside its cards and which are never a card: 50 Arms reserves each of these prefixes, so no board's cards take one.
// A plan, a plan record (goal, rule, caveat), a problem, a solution, a decision record, a design, an Evidence record, a behavior policy, rule or group (catalog or custom), feedback, a comment,
// a board, a checklist item and a delivery batch (`DLVR-BTCH-<n>`, read as its `BTCH-<n>`). A prefix 50 Arms reserves later and this list lacks reads as a card here.
const RECORD_REF = /^(?:PLAN|GOAL|RULE|CAV|PBLM|SLN|DEC|DSGN|EV|BP|BPC|BPR|BPRC|BPG|BPGC|FB|CMNT|BRD|CHK|DLVR|BTCH)-\d+$/u

// The card ids a brief names, each once.
export function cardIdsIn(text: unknown): string[] {
  return typeof text === 'string' ? [...new Set((text.match(CARD_ID) ?? []).filter(ref => !RECORD_REF.test(ref)))] : []
}

// A spawn the engine admitted for agent `agentId`, briefed with `prompt`: its cards join that agent's brief (a resume's spawn adds its message's cards to the brief it has).
export function briefSpawned(b: Briefs, agentId: string, prompt: unknown): Briefs {
  return { ...b, byAgent: { ...b.byAgent, [agentId]: [...new Set([...(b.byAgent[agentId] ?? []), ...cardIdsIn(prompt)])] } }
}

// A SendMessage to `to`: the agent resumes on the cards its message names, which replace those of its earlier resume. A message naming no card changes nothing.
export function briefResumed(b: Briefs, to: string, message: unknown): Briefs {
  const ids = cardIdsIn(message)
  return ids.length === 0 ? b : { ...b, resumed: { ...b.resumed, [to]: ids } }
}

// A sub-agent ended.
export function briefEnded(b: Briefs, agentId: string): Briefs {
  const { [agentId]: _gone, ...rest } = b.byAgent
  const { [agentId]: _resumed, ...resumed } = b.resumed ?? {}
  return { ...b, byAgent: rest, resumed }
}

// The cards a sub-agent that ended a moment ago was briefed on stay worked for a few minutes: the session reads the agent's report and acts on it
// between that agent's end and its next spawn, and the dashboard shows no activity on the card in that gap.
export const RECENT_BRIEF_MS = 5 * 60_000
export type RecentBriefs = { ids: string[]; at: number }[]
export const NO_RECENT: RecentBriefs = []

// The ended sub-agent `agentId`'s brief joins the recent ones (older ones fall away).
export function briefRecent(recent: RecentBriefs, b: Briefs, agentId: string, now: number): RecentBriefs {
  return [...recent.filter(r => now - r.at < RECENT_BRIEF_MS), { ids: cardsOf(b, agentId), at: now }]
}

// The cards an agent works: its brief and the cards of its latest resume.
export function cardsOf(b: Briefs, agentId: string): string[] {
  return [...new Set([...(b.byAgent[agentId] ?? []), ...(b.resumed?.[agentId] ?? [])])]
}

// The card ids a still-running sub-agent was briefed on. `waiting` are agents that are not running but still work (a background agent waiting on its own background task keeps its brief until its final notice).
export function briefedCards(b: Briefs, running: readonly string[], waiting: readonly string[] = []): Set<string> {
  return new Set([...running, ...waiting].flatMap(id => cardsOf(b, id)))
}

// The cards the held-idle check counts as worked: those of a running sub-agent, and those of one that ended in the last few minutes. Only this check has the grace window.
export function workedCards(b: Briefs, running: readonly string[], recent: RecentBriefs, now: number, waiting: readonly string[] = []): Set<string> {
  return new Set([...briefedCards(b, running, waiting), ...recent.filter(r => now - r.at < RECENT_BRIEF_MS).flatMap(r => r.ids)])
}

// Whether a held card is idle: nothing is on it right now (`activity` is null: no sub-agent of this session and no tool call) and no sub-agent
// of the session was briefed on it while running or in the last few minutes (`worked`).
export function isHeldIdle(card: DetailCard, worked: ReadonlySet<string>): boolean {
  return card.activity === null && !worked.has(card.id)
}

export type Read<T> = { ok: true; value: T } | { ok: false; reason: string }

// The detail's body: the held cards that are idle, in the order read. A card row it cannot judge fails the whole read.
export function heldIdleOf(body: unknown, worked: ReadonlySet<string>): Read<HeldCard[]> {
  const cards = (body as { detail?: { cards?: unknown } } | null)?.detail?.cards
  if (!Array.isArray(cards)) return { ok: false, reason: 'bad_response: GET connected-session/detail answered no detail.cards list' }
  const idle: HeldCard[] = []
  for (const raw of cards) {
    const c = raw as { id?: unknown; title?: unknown; activity?: unknown } | null
    if (c === null || typeof c !== 'object' || typeof c.id !== 'string' || typeof c.title !== 'string' || !(c.activity === null || typeof c.activity === 'string')) {
      return { ok: false, reason: 'bad_response: a held card row lacks a field the check judges' }
    }
    if (isHeldIdle({ id: c.id, title: c.title, activity: c.activity }, worked)) idle.push({ id: c.id, title: c.title })
  }
  return { ok: true, value: idle }
}

export function heldSkippedLine(reason: string): string {
  return `50 Arms held-cards check skipped (the stop is allowed): ${reason}`
}
