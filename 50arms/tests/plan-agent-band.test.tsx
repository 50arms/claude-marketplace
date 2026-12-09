import "./run-tests-with-npm-test.generated"
// DX-5554: the band names the team agent the session signs in as (GET /api/plan-sessions/me `session.agent`) and what it answers for: the plan, the stand-alone
// card it holds (`session.card_id` / `card_title`), or neither. A held card's id is the link to the card's own page (the plan's id is the plan's link); the footer names the agent.
import { describe, expect } from 'claude-code/testing'

import { EMPTY } from '../hooks/plan/config'
import { bandLabel, bandNameText, footerLabel, footerTone } from '../hooks/plan/words'
import { agentBlockOf } from '../hooks/plan/mcp'
import { test, AGENT_GATE_HALT, DASHBOARD_URL, SURFACES, dashboard, footerText, forceRefresh, linksOf, mountIndicator, startSession } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const AGENT = { id: 6, name: 'Tendai', avatar_url: 'https://cdn.example/tendai.png' }
const CARD = { id: 'DX-77', title: 'One-off fix' }
// the band's label read back: a held plan or card is the agent's name, the id as the link, then the name; every other state is one Text.
const labelOf = async (ui: any) => {
  const id = (await linksOf(ui)).find(l => l.key === 'open-plan' || l.key === 'open-card')
  if (id === undefined) return (await ui.find({ type: 'Text', text: /50 Arms:|50 Arms ·/ }))?.text as string
  return `${id.label}${((await ui.find({ type: 'Text', text: /^ · / }))?.text as string | undefined) ?? ''}`
}
const woken = (d: any): string[] => d.relay.delivered.map((x: any) => x.text)
const pageLinks = async (ui: any) => (await linksOf(ui)).filter(l => l.key === 'open-plan' || l.key === 'open-card' || l.key === 'open-tab')

describe('the agent and its association in the band label', () => {
  const agent = { name: 'Tendai' }
  const ready = { ...EMPTY, phase: 'ready' as const, dashboardUrl: DASHBOARD_URL }
  test('on a plan: the plan id, then its name; no agent name leads it', () => {
    const v = { ...ready, agent, connected: { id: 23, ref: 'PLAN-23', name: '50 Arms plugin', dashboardUrl: DASHBOARD_URL } }
    expect(bandLabel(v)).toBe('PLAN-23 · 50 Arms plugin')
    // the plan name is what a narrow band cuts, never the id
    expect(bandLabel(v, 20)).toBe('PLAN-23 · 50 Arms p…')
  })
  test('holding a card: the card id, then its title', () => {
    expect(bandLabel({ ...ready, agent, card: CARD })).toBe('DX-77 · One-off fix')
  })
  test('on neither: the agent, and that it is on neither', () => {
    expect(bandLabel({ ...ready, agent })).toBe('50 Arms · Tendai: not connected to a plan or card')
  })
  test('no agent held: the association alone', () => {
    expect(bandLabel({ ...ready, card: CARD })).toBe('DX-77 · One-off fix')
    expect(bandLabel(ready)).toBe('50 Arms: not connected to a plan or card')
  })
  test('DX-5549: a session the agent gate holds reads why it has no agent', () => {
    expect(bandLabel({ ...ready, agentBlock: 'agent_needed' })).toBe('50 Arms: waiting for a team agent')
    expect(bandLabel({ ...ready, agentBlock: 'agent_limit_reached' })).toBe('50 Arms: agent session limit reached')
    expect(bandLabel({ ...ready, agentBlock: 'agent_not_held' })).toBe('50 Arms: no team agent held (session_connect claims one)')
  })
  test('the agent gate is read from its own answer, and nothing else is', () => {
    const halted = (body: unknown) => ({ ok: false, status: 0, body: { error: JSON.stringify(body) } })
    expect(agentBlockOf(halted(AGENT_GATE_HALT('agent_needed')))).toBe('agent_needed')
    expect(agentBlockOf(halted(AGENT_GATE_HALT('agent_limit_reached')))).toBe('agent_limit_reached')
    // CP-255: the state alone says it, with or without an instruction
    expect(agentBlockOf(halted({ state: 'agent_needed' }))).toBe('agent_needed')
    expect(agentBlockOf(halted({ state: 'agent_limit_reached', policies: [{ key: 'k', text: 'Wait.' }] }))).toBe('agent_limit_reached')
    expect(agentBlockOf({ ok: false, status: 0, body: { error: 'not json' } })).toBe(null)
    // the dashboard's own refusal for a session whose agent was released: status 403, body {error, state, instruction}
    const refused = (status: number, body: unknown) => ({ ok: false, status, body })
    for (const state of ['agent_not_held', 'agent_needed', 'agent_limit_reached'] as const) {
      expect(agentBlockOf(refused(403, { error: state, state, instruction: 'Call session_connect.' }))).toBe(state)
    }
    expect(agentBlockOf(refused(403, { error: 'agent_not_held', state: 'agent_not_held' }))).toBe('agent_not_held')
    expect(agentBlockOf(refused(403, { error: 'forbidden', state: 'something_else', instruction: 'x' }))).toBe(null)
    expect(agentBlockOf(refused(409, { error: 'agent_not_held', state: 'agent_not_held', instruction: 'x' }))).toBe(null)
    expect(agentBlockOf({ ok: true, status: 200, body: { state: 'agent_not_held', instruction: 'x' } })).toBe(null)
    expect(agentBlockOf({ ok: false, status: 409, body: { error: JSON.stringify(AGENT_GATE_HALT('agent_needed')) } })).toBe(null)
  })
  test('the name follows an id with the separator, and stands alone with no id', () => {
    expect(bandNameText({ ref: 'DX-77', name: 'One-off fix' })).toBe(' · One-off fix')
    expect(bandNameText({ ref: '', name: 'One-off fix' })).toBe('One-off fix')
    expect(bandNameText({ ref: 'DX-77', name: '' })).toBe('')
  })
  test('the footer names the agent alone while it holds a card (no plan)', () => {
    expect(footerLabel({ ...ready, agent, card: CARD })).toBe('Tendai')
  })
  describe('the footer text colour', () => {
    const plan = { id: 23, ref: 'PLAN-23', name: '50 Arms plugin', dashboardUrl: DASHBOARD_URL }
    test('red where signed out or the key was revoked', () => {
      expect(footerTone({ ...ready, phase: 'signed-out' })).toBe('red')
      expect(footerTone({ ...ready, phase: 'key-revoked', revokedBy: 'Dan' })).toBe('red')
    })
    test('yellow for the auto-mode block, a failed load, and an open problem', () => {
      expect(footerTone({ ...ready, phase: 'blocked' })).toBe('yellow')
      expect(footerTone({ ...ready, phase: 'unreachable' })).toBe('yellow')
      expect(footerTone({ ...ready, agent, connected: plan, needsYou: 2 })).toBe('yellow')
    })
    test('green when connected with an agent and no problems', () => {
      expect(footerTone({ ...ready, agent, connected: plan, needsYou: 0 })).toBe('green')
    })
    test('no colour with no agent, or with an agent and no plan', () => {
      expect(footerTone({ ...ready, connected: plan })).toBeUndefined()
      expect(footerTone({ ...ready, agent })).toBeUndefined()
    })
  })
})

for (const surface of SURFACES) {
  describe(`the band reads the agent and the association on ${surface}`, () => {
    test('a plan-connected session holding an agent reads the agent and the plan', async ($, on) => {
      const d = dashboard(on)
      d.world.agent = AGENT
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await labelOf(band)).toBe('PLAN-23 · 50 Arms plugin')
    })

    test('a session holding a stand-alone card reads the card, and the card id is the link to its page', async ($, on) => {
      const d = dashboard(on, { connected: false })
      d.world.agent = AGENT
      d.world.card = CARD
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await labelOf(band)).toBe('DX-77 · One-off fix')
      expect(await pageLinks(band)).toEqual([{ key: 'open-card', label: 'DX-77', href: `${DASHBOARD_URL}/board/DX-77` }])
      // a held card is something to leave: Disconnect shows (tests/plan-disconnect-hold.test.tsx presses it)
      expect(await band.find({ key: 'disconnect' })).toBeDefined()
      expect(await footerText(await mountIndicator($, surface))).toBe('Tendai')
    })

    test('a signed-in session on neither reads the agent and has no page link', async ($, on) => {
      const d = dashboard(on, { connected: false })
      d.world.agent = AGENT
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await labelOf(band)).toBe('50 Arms · Tendai: not connected to a plan or card')
      expect(await pageLinks(band)).toEqual([])
    })

    test('a resumed session whose agent was released reads that it holds none (never Disconnected) from the dashboard own 403 refusal', async ($, on) => {
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      d.world.agentGate = 'agent_not_held'
      await forceRefresh($, d)
      expect(await labelOf(band)).toBe('50 Arms: no team agent held (session_connect claims one)')
    })

    test('a session row whose agent is not {id, name} fails the load, never a guessed name', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      d.world.agent = { id: 6, name: '' } as any
      await forceRefresh($, d)
      expect(await labelOf(band)).toContain('50 Arms: plan load failed')
    })

    test('DX-5549: while the agent gate holds the session, the band says so (never Disconnected), the relay runs on no plan and an event wakes it', async ($, on) => {
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      d.world.agentGate = 'agent_needed'
      await forceRefresh($, d)
      expect(await labelOf(band)).toBe('50 Arms: waiting for a team agent')
      expect(d.relay.calls.at(-1)?.plan_id).toBe(null)
      // the dashboard's wake once a person created the agent (the MCP turns the stream's team_agent_created into an urgent record)
      d.relay.push({ cursor: 'c1', text: 'A person created your team agent Mira: call session_connect again to take it.', urgent: true })
      await d.clock.settle()
      expect(woken(d).some(t => t.includes('call session_connect again to take it'))).toBe(true)
    })

    test('DX-5549: a session the agent gate holds frees nothing at its end, quietly (it holds no agent)', async ($, on) => {
      on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      d.world.agentGate = 'agent_limit_reached'
      await forceRefresh($, d)
      await $.session.end({ reason: 'logout', sessionId: 'sess-own' } as any)
      expect(d.releaseCalls).toEqual([])
      expect(d.toasts).toEqual([])
    })
  })
}
