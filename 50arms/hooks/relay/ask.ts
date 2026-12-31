// The dispatch queue's ask: 50 Arms offers a ready agent a card for about a minute, then asks another agent. Claude Code keeps a prompt submitted during a turn until that turn ends, out of the plugin's
// reach, so an ask is held in the plugin instead (register.tsx `lookAtHeldAsk`) and submitted only while the session is idle and 50 Arms still names its card as the session's standing ask.
export type HeldAsk = { planId: number | null; cursor: string; text: string; card: string }

// The card of the ask that stands for the session, off `GET /api/plan-sessions/me` (`queue_ask`: `{card_id}`, or null for none). An answer in no such shape is a fault, never read as "no ask".
export function standingAskOf(body: any): { card: string | null } | { error: string } {
  const ask = body?.queue_ask
  if (ask === null) return { card: null }
  if (typeof ask?.card_id === 'string' && ask.card_id !== '') return { card: ask.card_id }
  return { error: 'GET /api/plan-sessions/me answered a queue_ask that is neither {card_id} nor null' }
}
