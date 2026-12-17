import { toolName } from '../plan/config'

// Which of the session's own 50 Arms calls the dashboard is sure to count as the session at work: an accepted call that connects it, or that reads or changes a card or a plan. The dashboard answers
// many other routes without counting them (a session's own row, a usage chart, the policies), so a call not listed here proves nothing, and is taken as not counted: the held nudge is then kept, which costs a
// reminder too many, where the other mistake costs a session its reminder for good.
const COUNTED_CARD_PARTS = 'edit|transition|retro|comments|checklists|problems|designs|quality-gates|evidence-records|evidence-findings|dependencies|behavior-rule-signoffs'
const COUNTED_PATH = new RegExp(`^/api/(?:plans(?:/[^/]+)?|issues(?:/[^/]+(?:/(?:${COUNTED_CARD_PARTS})(?:/.*)?)?)?)$`)

export function isCountedCall(call: { tool?: unknown; target?: unknown; path?: unknown }, isAccepted: boolean): boolean {
  if (!isAccepted) return false
  if (call.tool === toolName('session_connect')) return typeof call.target === 'string' && call.target !== ''
  return call.tool === toolName('50arms_api') && typeof call.path === 'string' && COUNTED_PATH.test(call.path)
}
