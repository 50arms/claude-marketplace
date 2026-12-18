import type { PlanView, RelayState, StatusBreakdown } from '../../types'
import { CARD_REF } from './card-ref'
import { STEP_WORDS, type StartupStatus } from './startup'
import { BAND_CONTROL_CHROME_COLS, BAND_GAP_COLS, BAND_INDICATOR_COLS, BAND_NAME_MIN_COLS, BAND_SPARE_COLS, BRAND, DANGER, NO_AGENT_LABEL, LOAD_FAILED_LABEL, PROBLEM_GLYPH, SUCCESS, WARNING, SIGNED_OUT_LABEL, KEY_REVOKED_FOOTER, NO_EVENT_STATUS, LISTENER_STARTING_REASON, BLOCKED_LABEL, keyRevokedLabel } from './config'

// the band badge's label: a warning glyph and the number of plan cards waiting on a person, the same number the plan's Needs You tab
// shows (cards, not problems), '' for none (the badge is then not drawn). It is a link, not label text: see band.tsx.
export function needsYouBadge(v: PlanView): string {
  const n = v.needsYou
  return n === null || n === 0 ? '' : `${PROBLEM_GLYPH} ${n}`
}

// the session title's lead while the band shows a Needs You count, so a session waiting on its person stands out in the session list; the
// emoji variation selector (U+FE0F) asks every surface for the emoji form of the hand, never its text form.
export const NEEDS_YOU_TITLE_MARK = '✋️ '
// whether the session reaches its plan or card: green while it does, red once it has lost it (titleConnection); one mark at most (sessionTitle)
export const CONNECTED_TITLE_MARK = '🟢 '
export const DISCONNECTED_TITLE_MARK = '🔴 '
// the session's agent has paused itself (PUT /api/plan-sessions/me/pause) and the dashboard holds its messages; the selector asks for the emoji form
export const PAUSED_TITLE_MARK = '⏸️ '
// one or more of the session's sub-agents is running (a hammer: the earlier building mark was unreadable at title size)
export const BUILDING_TITLE_MARK = '🔨 '
// the plan waits on a person and the session has nothing left running (no turn, no sub-agent): louder than the hand, which only says an answer is open
export const WAITING_TITLE_MARK = '⚠️ '
// the session waits for a sub-agent slot to free: its last sub-agent spawn was refused by usage pacing, or its pause waits on pacing (`waits_on`)
export const HOURGLASS_TITLE_MARK = '⏳️ '

// what the session is doing now, for its title: a sub-agent of it runs (`subAgents`), its main loop's turn runs (`turnRunning`)
// `slotRefused`: the last sub-agent spawn was refused by usage pacing and no spawn since was admitted, nor a read shown a free slot (pacing-line)
export type TitleActivity = { subAgents: boolean; turnRunning: boolean; slotRefused: boolean }
// every mark as any title may hold it, the selector or not, repeated or not, in any order (two plugin versions marking one title in turn stacked two)
const ANY_TITLE_MARK = /^(?:(?:✋️?|⏸️?|🔨️?|⚠️?|⏳️?|🟢|🔴)\s*)+/u

// the title without any leading mark: what the plugin keeps and hands to session_connect, since the marks are display only
export function unmarkedTitle(title: string): string {
  return title.replace(ANY_TITLE_MARK, '')
}

// the relay stopped for the plan the session is on (a relay left over from another plan says nothing about this one)
function relayStoppedFor(v: PlanView, relay: RelayState): boolean {
  return v.connected !== null && relay.phase === 'stopped' && relay.planId === v.connected.id
}

// what the connection mark says. `up`: the session holds a plan or card, has its team agent, its last load answered and (on a plan)
// its events relay has not stopped. `down`: a session that was signed in or on a plan or card lost it (a failed or refused load, a revoked
// or lapsed key, no team agent, a stopped relay). null: a session that never connected, or one signed in on nothing, carries no mark.
export function titleConnection(v: PlanView, relay: RelayState): 'up' | 'down' | null {
  if (v.phase === 'key-revoked') return 'down'
  const wasOn = v.connected !== null || v.card !== null || v.resumePlan !== null || v.agent !== null
  if (v.phase === 'unreachable' || v.phase === 'blocked' || v.phase === 'signed-out') return wasOn ? 'down' : null
  // a failed load says nothing of the connection: no mark claims it either way
  if (v.phase === 'load-failed') return null
  if (v.agentBlock !== null) return 'down'
  if (v.connected === null && v.card === null) return null
  if (relayStoppedFor(v, relay)) return 'down'
  return v.agent !== null ? 'up' : 'down'
}

// whether the title carries a Needs You mark (the hand or the waiting mark): exactly when the band draws its Needs You badge, which a failed
// load hides
export function needsYouShown(v: PlanView): boolean {
  return v.phase !== 'unreachable' && v.phase !== 'load-failed' && v.phase !== 'blocked' && needsYouBadge(v) !== ''
}

// Whether the band offers Sign in: always, while the session holds no working connection: signed out, the plugin's server unreachable, or the agent
// gate holding a signed-in session, or a key a person revoked (its stop text stays; the press asks for a new approval a person must give). The
// auto-mode block is not a sign-in fault (the key works; the fix is the permission rule BLOCKED_LINE names). A loading or loaded view has a connection.
// While the MCP tools are only not up yet (`start`) there is nothing to sign in to: the band waits.
export function signInOffered(v: PlanView, start: StartupStatus | null = null): boolean {
  if (start?.step === 'mcp' && start.state === 'waiting') return false
  return v.phase === 'signed-out' || v.phase === 'unreachable' || v.phase === 'key-revoked' || v.agentBlock !== null
}

// the session holds no team agent: key revoked, signed out, or an agent gate refusal (agent_not_held, agent_needed, agent_limit_reached); a failed load says nothing of the agent, so it keeps the name
function holdsNoAgent(v: PlanView): boolean {
  return v.phase === 'key-revoked' || v.phase === 'signed-out' || v.agentBlock !== null
}

// the title without its leading `{Agent}: ` (the agent's name, then a plan or card ref), which names an agent the session no longer holds; any other title is left alone
const AGENT_NAME_PREFIX = new RegExp(String.raw`^[^:\n]{1,60}:\s+(?=${CARD_REF.source})`, 'u')
export function withoutAgentName(title: string): string {
  return title.replace(AGENT_NAME_PREFIX, '')
}

// A connected session's title always names its agent: a title that opens on its plan or card ref with no `{Agent}: ` before it
// gets the held agent's name back. Any other title (one that already names someone, or a person's own) is left alone.
const REF_FIRST = new RegExp(`^(?=${CARD_REF.source})`, 'u')
export function withAgentName(title: string, agentName: string): string {
  return REF_FIRST.test(title) ? `${agentName}: ${title}` : title
}

// the title's agent name follows the connection: dropped once the session holds no agent, put back while it holds one on a plan or card
function namedForConnection(title: string, v: PlanView): string {
  if (holdsNoAgent(v)) return withoutAgentName(title)
  if (v.agent !== null && (v.connected !== null || v.card !== null)) return withAgentName(title, v.agent.name)
  return title
}

// the session title with ONE mark at most (operator, 2026-10-24): red when the connection is lost (titleConnection); else, while Needs You
// is shown (needsYouShown), the waiting mark when nothing of the session runs (no turn, no sub-agent: it has done all it can) and the hand
// while something still does; else the building mark while a sub-agent runs; else the hourglass while the session waits for a sub-agent slot
// (`slotRefused`, or an unexpired pause that waits on pacing: `pausedWaitsOn`); else the pause mark while the agent is in an unexpired pause
// (`paused`, which the load already left false for an expired one), else green when connected, else none. `title` is the title as the
// app holds it, marks included or not; '' stays ''. While the view is still loading nothing is known yet, so the title is left as it is.
export function sessionTitle(title: string, v: PlanView, relay: RelayState, activity: TitleActivity): string {
  if (v.phase === 'loading') return title
  const marked = unmarkedTitle(title)
  const base = namedForConnection(marked, v)
  if (base === '') return base
  const connection = titleConnection(v, relay)
  if (connection === 'down') return `${DISCONNECTED_TITLE_MARK}${base}`
  if (needsYouShown(v)) return `${activity.subAgents || activity.turnRunning ? NEEDS_YOU_TITLE_MARK : WAITING_TITLE_MARK}${base}`
  if (connection === 'up' && activity.subAgents) return `${BUILDING_TITLE_MARK}${base}`
  if (connection === 'up' && (activity.slotRefused || (v.paused && v.pausedWaitsOn === 'pacing'))) return `${HOURGLASS_TITLE_MARK}${base}`
  if (connection === 'up' && v.paused) return `${PAUSED_TITLE_MARK}${base}`
  return connection === 'up' ? `${CONNECTED_TITLE_MARK}${base}` : base
}

// `text` cut to `max` characters, the last one an ellipsis, so a cut name never reads as a whole one. A character of two units (an emoji) is never split.
export function ellipsize(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : text
}

// The longest title the desktop app takes, its mark included; it refuses a longer one.
const APP_TITLE_MAX = 200
// the title as the desktop app can hold it
export const appTitle = (title: string): string => ellipsize(title, APP_TITLE_MAX)

// The title the app's `held` one stands for: the app holds a title its mark pushed past the limit cut, so a `held` that is exactly `remembered` (the whole title without its
// mark) cut under held's own mark is that whole title, with the mark. Any other `held` is the title itself.
export function wholeTitle(held: string, remembered: string | null): string {
  if (remembered === null) return held
  const mark = held.slice(0, held.length - unmarkedTitle(held).length)
  const whole = `${mark}${remembered}`
  return appTitle(whole) === held ? whole : held
}

const NAME_SEP = ' · '
// a signed-in session that holds neither a plan nor a card
// what the band says of each agent-gate state: at a cap the member's or team's sessions signed in as an agent are full (agent_limit_reached), which is not the same as no agent being free
const AGENT_BLOCK_LABEL: Record<NonNullable<PlanView['agentBlock']>, string> = {
  agent_needed: 'waiting for a team agent',
  agent_limit_reached: 'agent session limit reached',
  agent_not_held: 'no team agent held (session_connect claims one)',
}
const NOTHING_HELD = 'not connected to a plan or card'

// the columns the band's label may take: its width less the indicator and each control. A Button draws `[ label ]`
// chrome on the terminal; a Markdown link none. The terminal's widths are the model (UNVERIFIED on the desktop's native buttons and 16px donut): the spare columns
// are the margin, and the label's own `truncate-end` is the second line of defence.
export function bandLabelCols(columns: number, controls: readonly { label: string; isButton: boolean }[]): number {
  const controlCols = controls.reduce((n, c) => n + c.label.length + (c.isButton ? BAND_CONTROL_CHROME_COLS : 0) + BAND_GAP_COLS, 0)
  // the row's gaps: one per control, one after the indicator, one after the label's spacer
  return columns - BAND_INDICATOR_COLS - 2 * BAND_GAP_COLS - controlCols - BAND_SPARE_COLS
}

export type BandParts = { ref: string; name: string }

// A held plan or card's band label as parts: the plan's `PLAN-NN` (or the card's id) that is the link, and the name or title after it.
// No agent name leads it: the footer names the agent. Null where nothing is held. `maxCols`: the columns the label may take (absent: no
// limit, the layout truncates); the name is cut to what `PLAN-NN · ` leaves, with an ellipsis.
function heldParts(v: PlanView, maxCols?: number): BandParts | null {
  const held = v.connected !== null ? { ref: v.connected.ref, name: v.connected.name } : v.card !== null ? { ref: v.card.id, name: v.card.title } : null
  if (held === null) return null
  const { ref, name } = held
  const sepCols = ref ? NAME_SEP.length : 0
  const nameCols = maxCols === undefined ? name.length : Math.max(BAND_NAME_MIN_COLS, maxCols - ref.length - sepCols)
  return { ref, name: ellipsize(name, nameCols) }
}

// the band's whole label for a state that names no plan or card, else null (then the label is the held plan's or card's parts).
function bandState(v: PlanView, start: StartupStatus | null): string | null {
  // a step down at its deadline names the step that did not come up (the MCP tools read Disconnected, below); a step not up yet names what the band waits for
  if (start?.state === 'failed' && start.step !== 'mcp') return `${BRAND}: ${STEP_WORDS[start.step]} did not come up`
  if (start?.state === 'waiting') return `${BRAND}: waiting for ${STEP_WORDS[start.step]}…`
  // a session with no key reads signed out, in the operator's words, whatever it was connected to before.
  if (v.phase === 'signed-out') return SIGNED_OUT_LABEL
  // a revoked key names who revoked it.
  if (v.phase === 'key-revoked') return keyRevokedLabel(v.revokedBy as string) // always set with the phase
  // auto mode blocks the plugin's own calls: never Disconnected. The plan the model connected is named when known; the band's second line says the fix.
  if (v.phase === 'blocked' && !v.connected) return BLOCKED_LABEL
  // the plugin's own server is not connected: the one failed load that reads Disconnected.
  if (v.phase === 'unreachable') return `${BRAND}: Disconnected`
  // any other failed load keeps its reason (the toast's), and never says Disconnected: the session's key was not in question.
  if (v.phase === 'load-failed') return `${BRAND}: plan load failed (${v.error as string})` // always set with the phase
  // a band that is not ready yet names the step it waits for (the first load waits for the dashboard)
  if (v.phase === 'loading' && !v.refreshedAt) return `${BRAND}: waiting for ${STEP_WORDS.dashboard}…`
  // a signed-in session the agent gate holds: no plan or card can be read until it holds a team agent
  if (v.agentBlock !== null) return `${BRAND}: ${AGENT_BLOCK_LABEL[v.agentBlock]}`
  if (v.connected === null && v.card === null) return v.agent === null ? `${BRAND}: ${NOTHING_HELD}` : `${BRAND}${NAME_SEP}${v.agent.name}: ${NOTHING_HELD}`
  return null
}

// The band's label, composed once for both the band and bandLabel: either the held plan's or card's parts, or the state's whole words.
// A state names no plan or card, so the two cases are told apart by type, never by a cast.
export function bandContent(v: PlanView, maxCols?: number, start: StartupStatus | null = null): { parts: BandParts } | { state: string } {
  const state = bandState(v, start)
  if (state !== null) return { state }
  const parts = heldParts(v, maxCols)
  // bandState is null only where a plan or card is held
  if (parts === null) throw new Error('bandContent: no state label and nothing held')
  return { parts }
}

// the text after the id: ` · name` after an id, else the bare name, '' for no name
export function bandNameText(parts: BandParts): string {
  if (parts.name === '') return ''
  return parts.ref === '' ? parts.name : `${NAME_SEP}${parts.name}`
}

// The band's label as one string (the held plan's or card's parts joined, or the state's words).
export function bandLabel(v: PlanView, maxCols?: number, start: StartupStatus | null = null): string {
  const c = bandContent(v, maxCols, start)
  return 'state' in c ? c.state : `${c.parts.ref}${bandNameText(c.parts)}`
}

// Percent complete, as the dashboard's plan header computes it. Mirrors the formula the dashboard's plan page uses:
// total = In Progress + ToDo + Backlog + Review + Done (Cancelled is NOT counted);
// percent = total > 0 ? Math.round(Done / total * 100) : 0. The two must never disagree.
export function planPercent(b: StatusBreakdown): number {
  const total = b['In Progress'] + b.ToDo + b.Backlog + b.Review + b.Done
  return total > 0 ? Math.round((b.Done / total) * 100) : 0
}

// The text donut for a percent: ○ 0, ◔ 1-37, ◑ 38-62, ◕ 63-99, ● 100.
export function donutGlyph(percent: number): string {
  if (percent <= 0) return '○'
  if (percent <= 37) return '◔'
  if (percent <= 62) return '◑'
  if (percent < 100) return '◕'
  return '●'
}

// A connected, LOADED view's percent; null otherwise. An error view keeps the last plan's fields, so only a
// ready view may draw a figure: nothing derived from loaded data shows under an error.
// A held card's checklist progress draws the same donut, and a card with no checklist items draws none.
export function viewPercent(v: PlanView): number | null {
  if (v.phase !== 'ready') return null
  if (v.connected && v.statusBreakdown) return planPercent(v.statusBreakdown)
  return v.card !== null ? v.cardPercent : null
}

// the footer indicator's text, read from `view.connected` and the team agent the session holds (`view.agent`, from the server):
// `<agent name> · PLAN-NN`, the agent's name alone on no plan, and `50 Arms disconnected` with no agent session. Null where the footer
// shows nothing (loading with no plan shown yet; a connect shows its plan at once). The signed-out, revoked and blocked states keep
// their own words. The plan flips off when a plan-list load fails: that error view carries no connected plan (the session is read from
// the same failed answer), so the footer cannot name one. An error built after the plan was read keeps it.
export function footerLabel(v: PlanView): string | null {
  if (v.phase === 'loading' && !(v.connected && v.refreshedAt)) return null
  if (v.phase === 'signed-out') return SIGNED_OUT_LABEL
  if (v.phase === 'key-revoked') return KEY_REVOKED_FOOTER
  if (v.phase === 'blocked' && !v.connected) return BLOCKED_LABEL
  if (v.agent === null) return v.phase === 'load-failed' ? LOAD_FAILED_LABEL : NO_AGENT_LABEL
  return v.connected ? `${v.agent.name}${NAME_SEP}${v.connected.ref}` : v.agent.name
}

// the footer text's colour, by the connection's state: red where the connection is lost or refused, yellow where it needs attention (the
// auto-mode block, the plan's failed load, a card waiting on a person), green when connected with an agent, none (the footer's own text colour) when disconnected.
export function footerTone(v: PlanView): string | undefined {
  if (v.phase === 'signed-out' || v.phase === 'key-revoked') return DANGER
  if (v.phase === 'blocked' || v.phase === 'unreachable' || v.phase === 'load-failed' || (v.needsYou ?? 0) > 0) return WARNING
  return v.agent !== null && v.connected ? SUCCESS : undefined
}

// the events warning (stored in the session and toasted once on the change into it; the band draws none of it): why the plan's events are not flowing, or null while they are.
// The plugin's own relay comes first: one that retries or stopped, or is not running for the plan the session is on, is never drawn healthy
// whatever the dashboard last read; then the dashboard's own view of the session's listener (no status at all is a warning, never healthy).
export function eventsWarning(v: PlanView, relay: RelayState): string | null {
  if (v.connected === null) return null
  // the relay's state belongs to the plan it serves: one left over from another plan says nothing about this one
  if (relayStoppedFor(v, relay)) return 'events: relay stopped'
  if (relay.phase === 'retrying' && relay.planId === v.connected.id) return 'events: relay retrying'
  if (relay.phase === 'held' && relay.planId === v.connected.id) return 'events: waiting for your message'
  if (relay.planId !== v.connected.id || relay.phase === 'off') return 'events: relay not running'
  if (v.listener === null) return NO_EVENT_STATUS
  if (v.listener.state === 'healthy' || listenerStarting(v)) return null
  return `events: ${v.listener.state}`
}

// whether the dashboard reads the connected session's listener as still starting: `unattached` inside its start-up grace, which it says is
// normal. That is no warning; the plan is loaded again until the reading changes (register.tsx `holdListenerRecheck`).
export function listenerStarting(v: PlanView): boolean {
  return v.connected !== null && v.listener?.state === 'unattached' && v.listener.reason === LISTENER_STARTING_REASON
}

// the reason behind the events warning, for the one toast the transition into it draws: the relay's own detail when the relay
// retries or has stopped, the server's next step when the listener is the fault, none when the relay simply is not running (its state
// is "off" on every connect, before the relay starts) or the events are flowing.
export function eventsReason(v: PlanView, relay: RelayState): string | null {
  const warning = eventsWarning(v, relay)
  if (warning === null || v.connected === null) return null
  if (relay.planId !== v.connected.id) return null
  if (relay.phase === 'off') return null
  // held: the detail is the whole call to action, already in plain words
  if (relay.phase === 'held') return relay.detail
  const detail = relay.phase === 'retrying' || relay.phase === 'stopped' ? relay.detail : (v.listener?.nextStep ?? null)
  return detail ? `${warning}. ${detail}` : null
}
