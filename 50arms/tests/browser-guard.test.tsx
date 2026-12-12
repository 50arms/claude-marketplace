import "./run-tests-with-npm-test.generated"
// CP-65: a sub-agent acts only on Browser pane tabs it opened itself. The answers are the desktop app's own, as real transcripts hold them (Claude desktop 19.9903.1).
import { describe, expect } from 'claude-code/testing'

import { BATCH_CREATE_REFUSAL, FRONT_REFUSAL, NO_BROWSER_TABS, OWN_TAB_REFUSAL, PANE_OPENED_LINE, PANE_OPENING_REFUSAL, paneVerdict, tabsAfter, type BrowserTabs } from '../hooks/relay/browser-guard'
import { subagentOf } from '../hooks/relay/refusal'
import { test, dashboard, startSession } from './plan-kit'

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

test("a call a plugin raised is no sub-agent's, though a hook in a sub-agent's loop raised it", () => {
  expect(subagentOf({ agentId: 'a1' }, { plugin: '50arms' })).toBeNull()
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

describe('the tool-call hook', () => {
  // the pane beneath the plugin: the calls that reached it, and its answers
  const pane = (on: any, answer: (e: any) => string = () => 'ok') => {
    const reached: string[] = []
    on('tool.call', { tool: /^mcp__Claude_Browser__/ }, (_$: any, e: any) => (reached.push(`${String(e.tool).slice(PANE.length)} ${e.tabId ?? '-'}`), { result: {}, text: answer(e), isError: false }) as any)
    return reached
  }
  const call = ($: any, tool: string, input: object = {}, agentId?: string) => $.tool.call({ tool: PANE + tool, ...input, ...(agentId === undefined ? {} : { agentId }) } as any)

  test("a sub-agent's call with no tab never reaches the pane, and goes through on the tab it then opens; another sub-agent's does not", async ($, on) => {
    const d = dashboard(on)
    d.world.browser.tabs = ['https://person.example', 'https://example.com']
    const reached = pane(on, e => (e.tool.endsWith('tabs_create') ? created('tab-1') : 'ok'))
    await startSession($, d, 'desktop')
    const denied = await call($, 'computer', { action: 'screenshot' }, 'a1')
    for (const named of ['`tabs_create`', '`tabId`']) expect(denied.deny).toContain(named)
    expect(reached).toEqual([])
    await call($, 'tabs_create', {}, 'a1')
    expect((await call($, 'computer', { action: 'screenshot', tabId: 'tab-1' }, 'a1')).deny).toBeUndefined()
    expect((await call($, 'computer', { action: 'screenshot', tabId: 'tab-1' }, 'a2')).deny).toContain(OWN_TAB_REFUSAL)
    expect(reached).toEqual(['tabs_create -', 'computer tab-1'])
  })

  test('a sub-agent keeps its tab across a reload of the hook module', async ($, on) => {
    const d = dashboard(on)
    d.world.browser.tabs = ['https://person.example', 'https://example.com']
    const reached = pane(on)
    d.seedState('browserTabs', TABS)
    await startSession($, d, 'desktop')
    await call($, 'find', { query: 'Save', tabId: 'tab-1' }, 'a1')
    expect(reached).toEqual(['find tab-1'])
  })

  test("a sub-agent is refused on its tab's id once the person closed the pane, and stays refused when a tab of theirs gets that id", async ($, on) => {
    const d = dashboard(on)
    const reached = pane(on)
    d.seedState('browserTabs', TABS)
    await startSession($, d, 'desktop')
    d.world.browser.open = false
    expect((await call($, 'navigate', { url: 'https://example.com', tabId: 'tab-1' }, 'a1')).deny).toContain(OWN_TAB_REFUSAL)
    d.world.browser.open = true
    d.world.browser.tabs = ['https://person.example', 'https://person.example']
    expect((await call($, 'navigate', { url: 'https://example.com', tabId: 'tab-1' }, 'a1')).deny).toContain(OWN_TAB_REFUSAL)
    expect(reached).toEqual([])
  })

  test("the main conversation's calls always run", async ($, on) => {
    const d = dashboard(on)
    const reached = pane(on)
    await startSession($, d, 'desktop')
    await call($, 'navigate', { url: 'https://example.com' })
    await call($, 'tabs_select', { tabId: 'seed' })
    await call($, 'preview_start', { name: 'dev' })
    expect(reached).toEqual(['navigate -', 'tabs_select seed', 'preview_start -'])
  })

  test("a sub-agent's navigate with no tab opens a closed pane and gives it no tab", async ($, on) => {
    const d = dashboard(on)
    d.world.browser.open = false
    const reached = pane(on, () => created('seed'))
    await startSession($, d, 'desktop')
    const opened = await call($, 'navigate', { url: 'https://example.com' }, 'a1')
    expect(opened.context).toContain(PANE_OPENED_LINE)
    expect((await call($, 'find', { query: 'x', tabId: 'seed' }, 'a1')).deny).toContain(OWN_TAB_REFUSAL)
    expect(reached).toEqual(['navigate -'])
  })

  test("a sub-agent's navigate with no tab is refused while the pane is open", async ($, on) => {
    const d = dashboard(on)
    const reached = pane(on)
    await startSession($, d, 'desktop')
    expect((await call($, 'navigate', { url: 'https://example.com' }, 'a1')).deny).toContain(OWN_TAB_REFUSAL)
    expect(reached).toEqual([])
  })

  test('of two sub-agents that find the pane closed at once, only one opens it', async ($, on) => {
    const d = dashboard(on)
    d.world.browser.open = false
    const reached = pane(on, () => created('seed'))
    await startSession($, d, 'desktop')
    // the first one's look at the pane is still out when the second one calls
    d.world.browser.delayMs = 1000
    const calls = ['a1', 'a2'].map(id => call($, 'navigate', { url: 'https://example.com' }, id))
    await d.clock.advance(1000)
    const answers = await Promise.all(calls)
    expect(answers.map((r: any) => r.deny !== undefined && String(r.deny).includes(PANE_OPENING_REFUSAL))).toEqual([false, true])
    expect(reached).toEqual(['navigate -'])
  })

  test("a sub-agent's call whose check fails is refused with the cause, never run unjudged", async ($, on) => {
    const d = dashboard(on)
    d.world.browser.rejects = 'the pane did not answer'
    const reached = pane(on)
    await startSession($, d, 'desktop')
    expect((await call($, 'navigate', { url: 'https://example.com' }, 'a1')).deny).toContain('the pane did not answer')
    expect(reached).toEqual([])
  })
})
