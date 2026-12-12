// A sub-agent acts only on Browser pane tabs it opened itself. The pane also holds the person's own tabs, a call that names no `tabId` lands on the tab in
// front, and a written rule against both was broken (a sub-agent changed the viewport and theme of the tab the person was reading). So each pane call of a sub-agent
// is judged before it runs. Nothing here tells which tab is the person's: a tab no sub-agent is known to have opened is never a sub-agent's to use.
import { BROWSER_SERVER, createdTab, paneState, type BrowserResult, type PaneState } from './browser'

const PANE_TOOL_PREFIX = `mcp__${BROWSER_SERVER}__`
// every tool of the pane's server, one the app adds later included
export const PANE_TOOLS = new RegExp(`^${PANE_TOOL_PREFIX}`)

// The tabs sub-agents opened: the agent that opened each, by tab id. The app numbers tabs from 1 again in every pane it opens, and names the pane by a random
// `paneGeneration` in the answer of each call that opens a tab: an answer naming another generation means every tab recorded here is gone, and its id may be the person's now.
// The list of open tabs names no generation, so a record also ends as soon as a look at the pane finds it closed or without the tab (`tabsSeen`), and a sub-agent's call is
// run only after such a look. Left over: a person who closes the pane, opens it and opens a tab that gets the same id, all between two calls of one sub-agent.
export type BrowserTabs = { generation: string | null; owners: Record<string, string> }
export const NO_BROWSER_TABS: BrowserTabs = { generation: null, owners: {} }

type PaneCall = { tool: string; input: Record<string, unknown> }

// the pane tools that act on no tab. A tool missing from every list here is judged as one that acts on a tab, so one the app adds later is held too.
const TABLESS_TOOLS = new Set(['tabs_context', 'preview_list', 'preview_logs', 'preview_stop', 'request_access'])
const FRONTING_TOOLS = new Set(['preview_start', 'tabs_select'])

export const OWN_TAB_REFUSAL =
  "A sub-agent acts only on Browser pane tabs it opened itself: any other tab may be the person's, and a call with no `tabId` lands on the tab they have in front. Call `tabs_create` on its own (it opens a tab in the background), then pass the `tabId` it answers on every browser call, each action of a `browser_batch` included. A tab you opened before the pane was closed is gone: open a new one."

export const FRONT_REFUSAL =
  "`preview_start`, `tabs_select` and `tabs_create` with `foreground` bring a tab to the front of the person's Browser pane, so a sub-agent never calls them. Call `tabs_create` with no `foreground`, then `navigate` with the `tabId` it answers. Start a dev server you need with a background shell command."

export const BATCH_CREATE_REFUSAL = "a sub-agent's `tabs_create` is a call of its own, made before the batch: the actions after it need the `tabId` it answers."

export const PANE_OPENING_REFUSAL = 'Another sub-agent is opening the Browser pane right now, so this call did not run. Call `tabs_create` in a moment to open your own tab.'

// Told beside the answer of the one call with no `tabId` a sub-agent may make: the `navigate` that opens the closed pane.
export const PANE_OPENED_LINE =
  "This opened the Browser pane. The tab it made is the pane's own first tab, not yours: call `tabs_create` now and pass the `tabId` it answers on every browser call."

export const guardFailedRefusal = (why: string): string => `Whose Browser pane tab this call acts on could not be checked (${why}), so it did not run. Try it again; if it is refused the same way again, report that to the session that started you.`

const paneToolOf = (name: string): string => (name.startsWith(PANE_TOOL_PREFIX) ? name.slice(PANE_TOOL_PREFIX.length) : name)

// the actions of a `browser_batch` (`{name, input}` each), or null for a list that cannot be read
function actionsOf(e: Record<string, unknown>): PaneCall[] | null {
  if (!Array.isArray(e.actions)) return null
  return e.actions.map((action: any) => ({ tool: paneToolOf(String(action?.name)), input: action?.input !== null && typeof action?.input === 'object' ? action.input : {} }))
}

function refusalOf({ tool, input }: PaneCall, agentId: string, tabs: BrowserTabs): string | null {
  if (TABLESS_TOOLS.has(tool)) return null
  if (FRONTING_TOOLS.has(tool)) return FRONT_REFUSAL
  if (tool === 'tabs_create') return input.foreground === undefined || input.foreground === false ? null : FRONT_REFUSAL
  return typeof input.tabId === 'string' && tabs.owners[input.tabId] === agentId ? null : OWN_TAB_REFUSAL
}

export type PaneVerdict = { kind: 'run' } | { kind: 'acts-on-pane' } | { kind: 'opens-pane' } | { kind: 'refused'; why: string }

// What a sub-agent's pane call does, by the record `tabs`. `run`: it acts on no tab. `acts-on-pane`: it runs if this still holds by the record a look at the pane leaves. `opens-pane`: a `navigate` with no `tabId`, which runs only while the pane is closed (the app's `tabs_create` opens no tab then
// and answers that `navigate` opens the pane), where there is no tab of the person's to touch.
export function paneVerdict(e: Record<string, unknown>, agentId: string, tabs: BrowserTabs): PaneVerdict {
  const tool = paneToolOf(String(e.tool))
  if (tool === 'browser_batch') {
    const actions = actionsOf(e)
    if (actions === null) return { kind: 'refused', why: 'The `actions` of this `browser_batch` are not a list, so it did not run.' }
    for (const [i, action] of actions.entries()) {
      const why = action.tool === 'tabs_create' ? BATCH_CREATE_REFUSAL : refusalOf(action, agentId, tabs)
      if (why !== null) return { kind: 'refused', why: `No action of this \`browser_batch\` ran, because of action ${i + 1} (\`${action.tool}\`): ${why}` }
    }
    return { kind: 'acts-on-pane' }
  }
  if (TABLESS_TOOLS.has(tool)) return { kind: 'run' }
  if (tool === 'navigate' && e.tabId === undefined) return { kind: 'opens-pane' }
  const why = refusalOf({ tool, input: e }, agentId, tabs)
  return why === null ? { kind: 'acts-on-pane' } : { kind: 'refused', why }
}

// The record after a look at the pane: a tab recorded before the look began (`before`) that the look did not find is gone. One recorded while the look was out is not judged by it.
function tabsSeen(cur: BrowserTabs, before: BrowserTabs, pane: PaneState): BrowserTabs {
  if (pane.kind === 'unreadable' || cur.generation !== before.generation) return cur
  const open = pane.kind === 'open' ? pane.tabIds : []
  const owners = Object.entries(cur.owners).filter(([id]) => open.includes(id) || before.owners[id] === undefined)
  return { ...cur, owners: Object.fromEntries(owners) }
}

const GENERATION = /"paneGeneration":\s*"([^"]+)"/g
// the calls whose answer names the pane's generation. A page whose own text imitates one in a batch's answer only makes its sub-agent open a new tab.
const GENERATION_TOOLS = new Set(['tabs_create', 'navigate', 'preview_start', 'browser_batch'])

// The record after a pane call ran, whoever made it (`agentId` null: the main conversation or a plugin, which own no tab here but whose answers also tell which tabs are gone).
// `before`: the record as the call began.
export function tabsAfter(cur: BrowserTabs, before: BrowserTabs, e: Record<string, unknown>, agentId: string | null, ran: { text?: unknown; isError?: unknown; deny?: unknown }): BrowserTabs {
  if (ran.deny !== undefined) return cur
  const tool = paneToolOf(String(e.tool))
  const answer = typeof ran.text === 'string' ? ran.text : ''
  const result: BrowserResult = { content: [{ type: 'text', text: answer }], isError: ran.isError === true }
  if (tool === 'tabs_context') return tabsSeen(cur, before, paneState(result))
  const generation = GENERATION_TOOLS.has(tool) ? ([...answer.matchAll(GENERATION)].at(-1)?.[1] ?? null) : null
  const tabs: BrowserTabs = generation === null || generation === cur.generation ? cur : { generation, owners: {} }
  if (agentId === null || result.isError) return tabs
  if (tool === 'tabs_create') {
    const made = createdTab(result)
    return made.kind === 'created' ? { ...tabs, owners: { ...tabs.owners, [made.tabId]: agentId } } : tabs
  }
  const closed = (tool === 'browser_batch' ? (actionsOf(e) ?? []) : [{ tool, input: e }]).filter(call => call.tool === 'tabs_close').map(call => call.input.tabId)
  return closed.length === 0 ? tabs : { ...tabs, owners: Object.fromEntries(Object.entries(tabs.owners).filter(([id]) => !closed.includes(id))) }
}

// What the guard needs of the session: the record, one step on it, and a look at the pane, which throws when the pane cannot be asked.
export type PaneGuardEnv = {
  read: () => Promise<BrowserTabs>
  update: (step: (cur: BrowserTabs) => BrowserTabs) => Promise<unknown>
  look: () => Promise<PaneState>
}
type Ran = { text?: unknown; isError?: unknown; deny?: unknown; context?: string[] }
type Run = (e: any) => Promise<any>

// a sub-agent's `navigate` is opening the closed pane: a second one meanwhile would land on the tab the first one's made
let paneOpening = false

// One call to a pane tool. A sub-agent's (`agentId`) is judged before it runs; the main conversation's and a plugin's own (null) always run, and their answers are
// read all the same, since they tell which recorded tabs are gone.
export async function guardPaneCall(env: PaneGuardEnv, e: Record<string, unknown>, agentId: string | null, next: Run): Promise<any> {
  if (agentId === null) return runPaneCall(env, e, null, next)
  const verdict = paneVerdict(e, agentId, await env.read())
  if (verdict.kind === 'refused') return { deny: verdict.why }
  if (verdict.kind === 'opens-pane') return openClosedPane(env, e, next)
  if (verdict.kind === 'acts-on-pane') {
    const now = paneVerdict(e, agentId, (await lookForGuard(env)).tabs)
    if (now.kind === 'refused') return { deny: now.why }
  }
  return runPaneCall(env, e, agentId, next)
}

async function runPaneCall(env: PaneGuardEnv, e: Record<string, unknown>, agentId: string | null, next: Run): Promise<Ran> {
  const before = await env.read()
  const ran: Ran = await next(e)
  await env.update(cur => tabsAfter(cur, before, e, agentId, ran))
  return ran
}

// the pane as it is now, and the record without the tabs it no longer holds; a pane that cannot be read throws, so the call it was asked for is refused
async function lookForGuard(env: PaneGuardEnv): Promise<{ pane: PaneState; tabs: BrowserTabs }> {
  const before = await env.read()
  const pane = await env.look()
  if (pane.kind === 'unreadable') throw new Error(pane.why)
  let tabs = before
  await env.update(cur => {
    tabs = tabsSeen(cur, before, pane)
    return tabs
  })
  return { pane, tabs }
}

// a sub-agent's `navigate` with no `tabId` runs only when the pane, asked just before, is closed, and it makes no tab the sub-agent's
async function openClosedPane(env: PaneGuardEnv, e: Record<string, unknown>, next: Run): Promise<Ran> {
  if (paneOpening) return { deny: PANE_OPENING_REFUSAL }
  paneOpening = true
  try {
    if ((await lookForGuard(env)).pane.kind === 'open') return { deny: OWN_TAB_REFUSAL }
    const ran = await runPaneCall(env, e, null, next)
    return ran.deny !== undefined || ran.isError === true ? ran : { ...ran, context: [...(ran.context ?? []), PANE_OPENED_LINE] }
  } finally {
    paneOpening = false
  }
}
