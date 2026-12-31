import "./run-tests-with-npm-test.generated"
// CP-65: a sub-agent acts only on Browser pane tabs it opened itself. The answers are the desktop app's own, as real transcripts hold them (Claude desktop 19.9903.1).
import { describe, expect } from 'claude-code/testing'

import { BATCH_CREATE_REFUSAL, FRONT_REFUSAL, NO_BROWSER_TABS, OWN_TAB_REFUSAL, PANE_OPENED_LINE, PANE_OPENING_REFUSAL, guardPaneCall, paneVerdict, tabsAfter, type BrowserTabs } from '../hooks/relay/browser-guard'
import type { PaneState } from '../hooks/relay/browser'
import { subagentOf } from '../hooks/relay/refusal'
import { test, dashboard } from './plan-kit'

const PANE = 'mcp__Claude_Browser__'
const created = (tabId: string, paneGeneration = 'gen-a', reused = false) =>
  `${JSON.stringify({ serverId: 'preview-local_x', tabId, paneGeneration, reused, type: 'browser' }, null, 2)}\nOpened tab ${tabId} in the background`
const NOT_OPEN = 'No tab was created. The Browser pane isn\'t open yet, so there are no tabs. Call preview_start or navigate with {"url": "https://…"} to open it.'

// the tabs of a pane where sub-agent a1 opened tab-1 and a2 opened tab-2; every other tab is the person's
const TABS: BrowserTabs = { generation: 'gen-a', owners: { 'tab-1': 'a1', 'tab-2': 'a2' } }
const verdict = (tool: string, input: object = {}) => paneVerdict({ tool: PANE + tool, ...input }, 'a1', TABS)
const refused = (why: string) => ({ kind: 'refused', why })
// the record after a call that began and ended on the same record
const after = (tabs: BrowserTabs, e: object, agentId: string | null, ran: object) => tabsAfter(tabs, tabs, e as any, agentId, ran)

describe("a sub-agent's call is judged by the tab it names", () => {
  test('a call on the tab it opened may run once the pane was looked at', () => {
    expect(verdict('computer', { action: 'screenshot', tabId: 'tab-1' })).toEqual({ kind: 'acts-on-pane' })
  })

  test("a call that names no tab, another agent's tab or a tab no sub-agent opened is refused", () => {
    for (const input of [{}, { tabId: '' }, { tabId: 'tab-2' }, { tabId: 'seed' }, { tabId: 'constructor' }]) expect(verdict('resize_window', { preset: 'mobile', ...input })).toEqual(refused(OWN_TAB_REFUSAL))
  })

  test('a pane tool the guard does not know is held to its own tab too', () => {
    expect(verdict('a_tool_added_later')).toEqual(refused(OWN_TAB_REFUSAL))
  })

  test('a call that brings a tab to the front is refused, on its own tab too', () => {
    expect(verdict('preview_start', { name: 'dev' })).toEqual(refused(FRONT_REFUSAL))
    expect(verdict('tabs_select', { tabId: 'tab-1' })).toEqual(refused(FRONT_REFUSAL))
    expect(verdict('tabs_create', { foreground: true })).toEqual(refused(FRONT_REFUSAL))
  })

  test('a call that acts on no tab runs with no look at the pane', () => {
    for (const tool of ['tabs_context', 'preview_logs']) expect(verdict(tool)).toEqual({ kind: 'run' })
  })
})

describe("a sub-agent's browser_batch is judged by every action", () => {
  const navigate = (tabId?: string) => ({ name: 'navigate', input: { url: 'https://example.com', ...(tabId === undefined ? {} : { tabId }) } })

  test('a batch whose every action names its own tab may run', () => {
    expect(verdict('browser_batch', { actions: [navigate('tab-1'), { name: `${PANE}computer`, input: { action: 'screenshot', tabId: 'tab-1' } }] })).toEqual({ kind: 'acts-on-pane' })
  })

  test('one refused action refuses the whole batch and is named', () => {
    const cases: [object, string][] = [
      [navigate(), OWN_TAB_REFUSAL],
      [navigate('seed'), OWN_TAB_REFUSAL],
      [{ name: 'tabs_select', input: { tabId: 'tab-1' } }, FRONT_REFUSAL],
      [{ name: 'tabs_create', input: {} }, BATCH_CREATE_REFUSAL],
    ]
    for (const [action, why] of cases) {
      const judged = verdict('browser_batch', { actions: [navigate('tab-1'), action] }) as { kind: string; why: string }
      expect(judged.kind).toBe('refused')
      expect(judged.why).toContain('action 2')
      expect(judged.why).toContain(why)
    }
  })

  test('a batch whose actions are no list is refused', () => {
    expect(verdict('browser_batch', { actions: '[]' }).kind).toBe('refused')
  })
})

describe('which tabs are a sub-agent\'s', () => {
  const create = { tool: `${PANE}tabs_create` }

  test('a tab its own tabs_create answered as new is its own', () => {
    expect(after(NO_BROWSER_TABS, create, 'a1', { text: created('tab-1') })).toEqual({ generation: 'gen-a', owners: { 'tab-1': 'a1' } })
  })

  test('a reused tab, an answer that does not say the tab is new, and a closed pane make none', () => {
    const unsaid = JSON.stringify({ tabId: 'tab-3', type: 'browser' })
    for (const text of [created('tab-3', 'gen-a', true), unsaid, NOT_OPEN]) expect(after(TABS, create, 'a1', { text }).owners).toEqual(TABS.owners)
  })

  test('a tabs_create that failed or was refused makes none', () => {
    for (const outcome of [{ isError: true }, { deny: 'no' }]) expect(after(TABS, create, 'a1', { text: created('tab-3'), ...outcome }).owners).toEqual(TABS.owners)
  })

  test('a pane opened again numbers its tabs from 1, so an answer naming the new pane, whoever made the call, ends every earlier tab', () => {
    expect(after(TABS, { tool: `${PANE}preview_start` }, null, { text: created('seed', 'gen-b') })).toEqual({ generation: 'gen-b', owners: {} })
    expect(after(TABS, create, 'a1', { text: created('tab-2', 'gen-b') })).toEqual({ generation: 'gen-b', owners: { 'tab-2': 'a1' } })
  })

  test('a tab it closed is no longer its own', () => {
    expect(after(TABS, { tool: `${PANE}tabs_close`, tabId: 'tab-1' }, 'a1', { text: 'Closed tab tab-1.' }).owners).toEqual({ 'tab-2': 'a2' })
    expect(after(TABS, { tool: `${PANE}browser_batch`, actions: [{ name: 'tabs_close', input: { tabId: 'tab-1' } }] }, 'a1', { text: 'Closed tab tab-1.' }).owners).toEqual({ 'tab-2': 'a2' })
  })
})

test("a call a plugin raised is no sub-agent's, though a hook in a sub-agent's loop raised it; a sub-agent the plugin started is a sub-agent (CP-330)", () => {
  expect(subagentOf({ agentId: 'a1' }, { plugin: '50arms', pluginId: '50arms@inline' })).toBeNull()
  expect(subagentOf({ agentId: 'a1' }, { plugin: '50arms' })).toBe('a1')
  expect(subagentOf({ agentId: 'a1' }, { plugin: 'engine' })).toBe('a1')
})

describe('a look at the pane', () => {
  const look = { tool: `${PANE}tabs_context` }
  const answer = (open: boolean, ids: string[]) => ({ text: `${JSON.stringify({ browserOpen: open, tabs: ids.map(tabId => ({ tabId, origin: 'https://example.com', isActive: false })) }, null, 2)}\nThe Browser pane is currently hidden.` })

  test('that finds it closed, whoever looked, ends every recorded tab', () => {
    expect(after(TABS, look, null, answer(false, [])).owners).toEqual({})
  })

  test('that finds it without a recorded tab ends that one', () => {
    expect(after(TABS, look, 'a2', answer(true, ['seed', 'tab-2'])).owners).toEqual({ 'tab-2': 'a2' })
  })

  test('keeps a tab another sub-agent opened while the look was out', () => {
    const during = { ...TABS, owners: { ...TABS.owners, 'tab-3': 'a3' } }
    expect(tabsAfter(during, TABS, look, null, answer(true, ['tab-1', 'tab-2']))).toEqual(during)
  })
})

describe('one pane call', () => {
  // a session whose pane holds `tabIds` (null: closed), and the calls that reached the pane
  const session = (tabs: BrowserTabs, tabIds: string[] | null, answer: (e: any) => string = () => 'ok') => {
    const world = { tabs, tabIds, reached: [] as string[], lookFails: undefined as string | undefined, held: Promise.resolve() }
    const env = {
      read: async () => world.tabs,
      update: async (step: (cur: BrowserTabs) => BrowserTabs) => (world.tabs = step(world.tabs)),
      look: async (): Promise<PaneState> => {
        await world.held
        if (world.lookFails !== undefined) throw new Error(world.lookFails)
        return world.tabIds === null ? { kind: 'closed' } : { kind: 'open', origins: world.tabIds.map(() => 'https://example.com'), tabIds: world.tabIds }
      },
    }
    const call = (agentId: string | null, tool: string, input: object = {}) =>
      guardPaneCall(env, { tool: PANE + tool, ...input }, agentId, async e => (world.reached.push(`${e.tool.slice(PANE.length)} ${e.tabId ?? '-'}`), { text: answer(e), isError: false }))
    return { world, call }
  }
  const go = { url: 'https://example.com' }

  test('a sub-agent works in the tab its tabs_create answered, and another sub-agent does not', async () => {
    const { world, call } = session(NO_BROWSER_TABS, ['seed', 'tab-1'], e => (e.tool.endsWith('tabs_create') ? created('tab-1') : 'ok'))
    await call('a1', 'tabs_create')
    await call('a1', 'navigate', { ...go, tabId: 'tab-1' })
    expect((await call('a2', 'navigate', { ...go, tabId: 'tab-1' })).deny).toBe(OWN_TAB_REFUSAL)
    expect(world.reached).toEqual(['tabs_create -', 'navigate tab-1'])
  })

  test("a sub-agent is refused on its tab's id once the person closed the pane, and stays refused when a tab of theirs gets that id", async () => {
    const { world, call } = session(TABS, null)
    expect((await call('a1', 'navigate', { ...go, tabId: 'tab-1' })).deny).toBe(OWN_TAB_REFUSAL)
    world.tabIds = ['seed', 'tab-1']
    expect((await call('a1', 'navigate', { ...go, tabId: 'tab-1' })).deny).toBe(OWN_TAB_REFUSAL)
    expect(world.reached).toEqual([])
  })

  test("the main conversation's calls always run", async () => {
    const { world, call } = session(TABS, ['seed'])
    await call(null, 'navigate', go)
    await call(null, 'tabs_select', { tabId: 'seed' })
    await call(null, 'preview_start', { name: 'dev' })
    expect(world.reached).toEqual(['navigate -', 'tabs_select seed', 'preview_start -'])
  })

  test("a sub-agent's navigate with no tab opens a closed pane and gives it no tab", async () => {
    const { world, call } = session(NO_BROWSER_TABS, null, () => created('seed'))
    expect((await call('a1', 'navigate', go)).context).toEqual([PANE_OPENED_LINE])
    world.tabIds = ['seed']
    expect((await call('a1', 'find', { query: 'x', tabId: 'seed' })).deny).toBe(OWN_TAB_REFUSAL)
    expect(world.reached).toEqual(['navigate -'])
  })

  test("a sub-agent's navigate with no tab is refused while the pane is open", async () => {
    const { world, call } = session(NO_BROWSER_TABS, ['seed'])
    expect((await call('a1', 'navigate', go)).deny).toBe(OWN_TAB_REFUSAL)
    expect(world.reached).toEqual([])
  })

  test('of two sub-agents that find the pane closed at once, only one opens it', async () => {
    const { world, call } = session(NO_BROWSER_TABS, null, () => created('seed'))
    let release = () => {}
    world.held = new Promise<void>(resolve => (release = resolve))
    const first = call('a1', 'navigate', go)
    await Promise.resolve()
    expect((await call('a2', 'navigate', go)).deny).toBe(PANE_OPENING_REFUSAL)
    release()
    expect((await first).deny).toBeUndefined()
    expect(world.reached).toEqual(['navigate -'])
  })

  test("a sub-agent's call never runs when the pane cannot be asked", async () => {
    const { world, call } = session(TABS, ['seed', 'tab-1'])
    world.lookFails = 'the pane did not answer'
    await expect(call('a1', 'navigate', { ...go, tabId: 'tab-1' })).rejects.toThrow('the pane did not answer')
    expect(world.reached).toEqual([])
  })
})

describe('the tool-call hook', () => {
  // the calls that reached the pane beneath the plugin
  const pane = (on: any) => {
    const reached: string[] = []
    on('tool.call', { tool: /^mcp__Claude_Browser__/ }, (_$: any, e: any) => (reached.push(String(e.tabId)), { result: {}, text: 'ok', isError: false }) as any)
    return reached
  }
  const find = ($: any, tabId?: string) => $.tool.call({ tool: `${PANE}find`, query: 'Save', tabId, agentId: 'a1' } as any)

  test('refuses a sub-agent with the way to open its own tab, and lets it work in the tab $.state records as its own, which a module reload keeps', async ($, on) => {
    const d = dashboard(on)
    d.world.browser.tabs = ['https://person.example', 'https://example.com']
    d.seedState('browserTabs', TABS)
    const reached = pane(on)
    const denied = (await find($)).deny
    for (const named of ['`tabs_create`', '`tabId`']) expect(denied).toContain(named)
    expect((await find($, 'tab-1')).deny).toBeUndefined()
    expect(reached).toEqual(['tab-1'])
  })

  test('refuses a sub-agent whose tab could not be checked, with the cause', async ($, on) => {
    const d = dashboard(on)
    d.world.browser.rejects = 'the pane did not answer'
    d.seedState('browserTabs', TABS)
    const reached = pane(on)
    expect((await find($, 'tab-1')).deny).toContain('the pane did not answer')
    expect(reached).toEqual([])
  })
})
