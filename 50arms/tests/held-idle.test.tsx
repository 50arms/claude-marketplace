import "./run-tests-with-npm-test.generated"
// CP-34 / DEC-116: the held-idle Stop check, in the same Stop registration as the ready-cards check. A plan session's stop is blocked once while it
// holds a card nothing is working (GET /api/plans/<id>/connected-session/detail: `activity` null, and no sub-agent of the session briefed on it, running or ended in the last few minutes);
// a failed or slow read never blocks.
import { describe, expect } from 'claude-code/testing'

import { NO_BRIEFS, NO_RECENT, RECENT_BRIEF_MS, briefEnded, briefRecent, briefResumed, briefSpawned, briefedCards, cardShapedRefsIn, cardsAmong, workedCards, heldIdleOf } from '../hooks/reports/held-idle'
import { READY_CARDS_DEADLINE_MS, cardListSlots } from '../hooks/reports/ready-cards'
import { workflowText } from '../hooks/bundle/floor'
import { test, SURFACES, answerReportEvents, dashboard, startSession } from './plan-kit'

const BOARD = 7
const DETAIL = '/api/plans/23/connected-session/detail'
const API = 'mcp__plugin_50arms_platform__50arms_api'
const held = (id: string, activity: string | null, title = `Card ${id}`) => ({ id, title, activity })
// the stand-in bundle carries no policy for these events, so a Stop reason is the event's floor line with the plugin's slots filled
const heldIdleReason = (cards: { id: string; title: string }[]) => workflowText({ event: 'turn.stop.held_idle', slots: cardListSlots(cards) }, null)
const blockReason = (cards: { id: string; title: string }[]) => workflowText({ event: 'turn.stop.ready_cards', slots: cardListSlots(cards) }, null)

describe('held idle (pure)', () => {
  test("a held card with no activity and no sub-agent briefed on it is idle; a sub-agent or tool on it, or a card the session has worked, makes it active", () => {
    const rows = [held('DX-1', null), held('DX-2', 'Agent: Build'), held('DX-3', 'Bash'), held('DX-4', null)]
    expect(heldIdleOf({ detail: { cards: rows } }, new Set())).toEqual({ ok: true, value: [{ id: 'DX-1', title: 'Card DX-1' }, { id: 'DX-4', title: 'Card DX-4' }] })
    expect(heldIdleOf({ detail: { cards: rows } }, new Set(['DX-1']))).toEqual({ ok: true, value: [{ id: 'DX-4', title: 'Card DX-4' }] })
  })

  test('a malformed answer is a bad_response, never a guess', () => {
    for (const body of [null, {}, { detail: {} }, { detail: { cards: [held('DX-1', 7 as any)] } }, { detail: { cards: [{ id: 'DX-1', activity: null }] } }]) {
      expect(heldIdleOf(body, new Set())).toMatchObject({ ok: false, reason: expect.stringMatching(/^bad_response/) })
    }
  })

  test("a Job card's JOB-<prefix>-<n> ref in a brief is one card, never the <prefix>-<n> inside it", () => {
    expect(cardShapedRefsIn('Fix JOB-DX-5, then DX-6 and JOB-DX-5 again')).toEqual(['JOB-DX-5', 'DX-6'])
    expect(cardShapedRefsIn('work DX-5')).toEqual(['DX-5'])
  })

  test("a card a running sub-agent was briefed on is worked; an agent that ended covers nothing (CP-49)", () => {
    expect(cardShapedRefsIn('Build DX-1 and CP-49, then DX-1 again; not xDX-2y or 12')).toEqual(['DX-1', 'CP-49'])
    expect(cardShapedRefsIn(undefined)).toEqual([])
    let b = briefSpawned(NO_BRIEFS, 'a1', 'work DX-1')
    b = briefSpawned(b, 'a2', 'explore the repo')
    expect([...briefedCards(b, ['a1'])]).toEqual(['DX-1'])
    expect([...briefedCards(b, ['a2'])]).toEqual([])
    expect([...briefedCards(b, [])]).toEqual([])
    expect([...briefedCards(briefEnded(b, 'a1'), ['a1'])]).toEqual([])
  })

  test("CP-360: a brief's refs to 50 Arms' other records (behavior policies and rules, checklist items, comments, designs and the rest) are no cards", () => {
    expect(cardShapedRefsIn('Sign BP-17 rules BPR-439 and BPRC-2 of BPC-3 and BPG-4 / BPGC-5; see CHK-99682, CMNT-32485, PBLM-2757, SLN-2210, DSGN-575, DEC-9, EV-455, FB-30, BRD-10, PLAN-151 GOAL-2 RULE-1 CAV-3 and DLVR-BTCH-233 for CP-15 and JOB-DX-5')).toEqual(['CP-15', 'JOB-DX-5'])
  })

  test("CP-365: the cards among a brief's refs are those 50 Arms answers a row for, in the brief's order", () => {
    const refs = ['UTF-8', 'CP-15', 'JOB-DX-5']
    expect(cardsAmong(refs, { issues: [{ id: 'JOB-DX-5' }, { id: 'CP-15' }], not_found: ['UTF-8'] })).toEqual({ ok: true, value: ['CP-15', 'JOB-DX-5'] })
    expect(cardsAmong(refs, { issues: [], not_found: refs })).toEqual({ ok: true, value: [] })
  })

  test('CP-365: an answer with no list of cards is a bad_response, never an empty list', () => {
    for (const body of [null, {}, { issues: [{ title: 'no id' }] }, { issues: [null] }]) expect(cardsAmong(['CP-15'], body)).toMatchObject({ ok: false, reason: expect.stringMatching(/^bad_response/) })
  })

  test("CP-360: a spawn's brief is kept under the agent its answer names, whenever that agent's start comes, and a resume's spawn adds its cards", () => {
    let b = briefSpawned(NO_BRIEFS, 'a1', 'work DX-1')
    b = briefSpawned(b, 'a2', 'work DX-5')
    expect([...briefedCards(b, ['a1'])]).toEqual(['DX-1'])
    expect([...briefedCards(b, ['a2'])]).toEqual(['DX-5'])
    expect([...briefedCards(briefSpawned(b, 'a1', 'carry on with DX-1 and DX-7'), ['a1'])]).toEqual(['DX-1', 'DX-7'])
  })

  test('the cards of a sub-agent that ended stay worked for five minutes, then fall away (DX-7388)', () => {
    const b = briefSpawned(NO_BRIEFS, 'a1', 'work DX-1')
    const recent = briefRecent(NO_RECENT, b, 'a1', 1000)
    expect([...workedCards(briefEnded(b, 'a1'), [], recent, 1000 + RECENT_BRIEF_MS - 1)]).toEqual(['DX-1'])
    expect([...workedCards(briefEnded(b, 'a1'), [], recent, 1000 + RECENT_BRIEF_MS)]).toEqual([])
    expect(briefRecent(recent, b, 'a1', 1000 + RECENT_BRIEF_MS)).toEqual([{ ids: ['DX-1'], at: 1000 + RECENT_BRIEF_MS }])
  })

  test('a resume names the cards a sub-agent works, replaced by its next resume (CP-191)', () => {
    let b = briefSpawned(NO_BRIEFS, 'a1', 'work DX-1')
    b = briefSpawned(b, 'a2', 'work DX-5')
    b = briefResumed(b, 'a1', ['DX-2'])
    expect([...briefedCards(b, ['a1'])].sort()).toEqual(['DX-1', 'DX-2'])
    b = briefResumed(b, 'a1', ['DX-3'])
    expect([...briefedCards(b, ['a1'])].sort()).toEqual(['DX-1', 'DX-3'])
    expect(briefResumed(b, 'a1', [])).toBe(b)
    expect([...briefedCards(b, [], ['a1'])].sort()).toEqual(['DX-1', 'DX-3'])
  })
})

for (const surface of SURFACES) {
  describe(`the held-idle check on ${surface}`, () => {
    const STOP = { stop_hook_active: false, background_tasks: [] } as any
    async function started($: any, on: any) {
      answerReportEvents(on)
      const d = dashboard(on)
      on('tool.call', { tool: API }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }) as any)
      await startSession($, d, surface)
      return d
    }
    const skipped = (d: any) => d.toasts.filter((t: string) => t.startsWith('50 Arms held-cards'))
    const reason = (id: string, title = `Card ${id}`) => heldIdleReason([{ id, title }])

    test("an idle held card blocks the stop, naming it and the release call; the detail is read from the plan's own path", async ($, on) => {
      const d = await started($, on)
      d.world.heldRows = [held('DX-1', null, 'Idle one'), held('DX-2', 'Agent: Build')]
      const blocked = (await $.classic.Stop(STOP)).block
      expect(blocked).toBe(reason('DX-1', 'Idle one'))
      expect(blocked).toContain('DX-1 Idle one')
      expect(blocked).toContain('assigned-agent')
      expect(d.reports.filter((x: any) => x.path === DETAIL)).toHaveLength(1)
    })

    test('nothing held idle: the stop goes on silently', async ($, on) => {
      const d = await started($, on)
      d.world.heldRows = [held('DX-2', 'Agent: Build')]
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      d.world.heldRows = []
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(skipped(d)).toEqual([])
    })

    test('a stop the hook already forced reads no detail and goes on', async ($, on) => {
      const d = await started($, on)
      d.world.heldRows = [held('DX-1', null)]
      expect((await $.classic.Stop({ ...STOP, stop_hook_active: true })).block).toBeUndefined()
      expect(d.reports.filter((x: any) => x.path === DETAIL)).toEqual([])
    })

    test('a card a sub-agent was briefed on does not block the stop while it runs or for five minutes after; then it does (CP-49, DX-7388)', async ($, on) => {
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      const d = await started($, on)
      d.world.heldRows = [held('DX-1', null), held('DX-2', null)]
      await $.agent.spawn({ prompt: 'Build DX-1 on its branch', subagentType: 'general-purpose' })
      await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'general-purpose' })
      expect((await $.classic.Stop(STOP)).block).toBe(reason('DX-2'))
      await $.classic.SubagentStop({ agent_id: 'a1', agent_type: 'general-purpose', background_tasks: [] })
      expect((await $.classic.Stop(STOP)).block).toBe(reason('DX-2'))
      await d.clock.advance(RECENT_BRIEF_MS)
      expect((await $.classic.Stop(STOP)).block).toBe(heldIdleReason([{ id: 'DX-1', title: 'Card DX-1' }, { id: 'DX-2', title: 'Card DX-2' }]))
    })

    test('the ready-cards report leaves out a card a running sub-agent was briefed on, and says nothing when none is left; once none runs it names it (CP-49)', async ($, on) => {
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      const d = await started($, on)
      const row = (id: string) => ({ id, type: 'Story', title: `Ready ${id}`, assigned_agent: null, dispatch: null, blocked: null, open_problem_count: 0, waiting_on: false, conflict_on_active_count: 0, review_runnable: false, next_pre_gate: null, queued_build: false })
      d.world.readyRows[BOARD] = [row('DX-9'), row('DX-8')]
      await $.agent.spawn({ prompt: 'gate-reviewer DX-9 code-quality', subagentType: 'general-purpose' })
      await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'general-purpose' })
      expect((await $.classic.Stop(STOP)).block).toBe(blockReason([{ id: 'DX-8', title: 'Ready DX-8' }]))
      d.world.readyRows[BOARD] = [row('DX-9')]
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await $.classic.SubagentStop({ agent_id: 'a1', agent_type: 'general-purpose', background_tasks: [] })
      expect((await $.classic.Stop(STOP)).block).toBe(blockReason([{ id: 'DX-9', title: 'Ready DX-9' }]))
    })

    test('a gate reviewer running a card whose review can start keeps the ready-cards check quiet; a card nobody works still fires (CP-191)', async ($, on) => {
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      const d = await started($, on)
      const row = (id: string) => ({ id, type: 'Story', title: `Card ${id}`, assigned_agent: null, dispatch: null, blocked: null, open_problem_count: 0, waiting_on: true, conflict_on_active_count: 0, review_runnable: true, next_pre_gate: 'plan-architecture', queued_build: false })
      d.world.readyRows[BOARD] = [row('DX-9'), row('DX-8')]
      await $.agent.spawn({ prompt: 'gate-reviewer DX-9 plan-architecture', subagentType: 'general-purpose' })
      await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'general-purpose' })
      const block = (await $.classic.Stop(STOP)).block as string
      expect(block).toContain('DX-8')
      expect(block).not.toContain('DX-9')
    })

    test('a sub-agent resumed by SendMessage works the card its message names, whether it was running or had ended (CP-191)', async ($, on) => {
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      const d = await started($, on)
      d.world.heldRows = [held('DX-1', null), held('DX-2', null)]
      await $.agent.spawn({ prompt: 'Build DX-1', subagentType: 'general-purpose' })
      await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'general-purpose' })
      await $.classic.SubagentStop({ agent_id: 'a1', agent_type: 'general-purpose', background_tasks: [] })
      await d.clock.advance(RECENT_BRIEF_MS)
      await $.session.send({ to: 'a1', text: 'deliver DX-2 now' })
      await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'general-purpose' })
      expect((await $.classic.Stop(STOP)).block).toBe(reason('DX-1'))
    })

    test('a background sub-agent waiting on its own task between turns still works its card (CP-191)', async ($, on) => {
      on('agent.spawn', () => ({ model: 'm', agentId: 'bg1' }) as any)
      const d = await started($, on)
      d.world.heldRows = [held('DX-1', null), held('DX-2', null)]
      await $.agent.spawn({ prompt: 'Run the tests for DX-1', subagentType: 'general-purpose', background: true } as any)
      await $.classic.SubagentStart({ agent_id: 'bg1', agent_type: 'general-purpose' })
      await $.classic.SubagentStop({ agent_id: 'bg1', agent_type: 'general-purpose', background_tasks: [] })
      await d.clock.advance(RECENT_BRIEF_MS)
      expect((await $.classic.Stop(STOP)).block).toBe(reason('DX-2'))
    })

    test('a failed detail read allows the stop with one line and leaves the ready-cards check working', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [{ id: 'DX-9', type: 'Story', title: 'Ready', assigned_agent: null, dispatch: null, blocked: null, open_problem_count: 0, waiting_on: false, conflict_on_active_count: 0, review_runnable: false, next_pre_gate: null, queued_build: false }]
      d.world.reportReplies[`GET ${DETAIL}`] = { status: 404, body: { error: 'Not found' } }
      expect((await $.classic.Stop(STOP)).block).toBe(blockReason([{ id: 'DX-9', title: 'Ready' }]))
      await d.clock.settle()
      expect(skipped(d)).toEqual(['50 Arms held-cards check skipped (the stop is allowed): 404: Not found'])
    })

    test('a dashboard that does not answer within the deadline never blocks the stop', async ($, on) => {
      const d = await started($, on)
      d.world.heldRows = [held('DX-1', null)]
      d.world.reportReplies[`GET ${DETAIL}`] = { delayMs: READY_CARDS_DEADLINE_MS * 3 }
      const stopping = $.classic.Stop(STOP)
      await d.clock.advance(READY_CARDS_DEADLINE_MS)
      expect((await stopping).block).toBeUndefined()
    })

    test('idle held cards and ready cards ride the one block', async ($, on) => {
      const d = await started($, on)
      d.world.heldRows = [held('DX-1', null)]
      d.world.readyRows[BOARD] = [{ id: 'DX-9', type: 'Story', title: 'Ready', assigned_agent: null, dispatch: null, blocked: null, open_problem_count: 0, waiting_on: false, conflict_on_active_count: 0, review_runnable: false, next_pre_gate: null, queued_build: false }]
      expect((await $.classic.Stop(STOP)).block).toBe(`${reason('DX-1')}\n\n${blockReason([{ id: 'DX-9', title: 'Ready' }])}`)
    })
  })
}
