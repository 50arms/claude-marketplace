import "./run-tests-with-npm-test.generated"
// DX-4534 / DX-4235: the ready-cards Stop check, as a function hook. A plan-connected main session's stop is blocked once while its plan has
// ready cards nobody holds (GET /api/plans/mine, then GET /api/issues on each board the plan spans); with none, on a stop the hook already
// forced, for a sub-agent, or when the read fails, the stop goes on. Checked as the engine runs the hook, on both surfaces, plus the
// definition of "ready" (ported from the dashboard repo's packages/platform-mcp ready-cards tests).
import { describe, expect } from 'claude-code/testing'

import { PAUSE_PATH, pauseOf } from '../hooks/reports/pause'
import { READY_CARDS_DEADLINE_MS, isReadyCard, isReviewableCard, parseCardRow, planOf, cardListSlots, readyCardsOf, reviewCardSlots } from '../hooks/reports/ready-cards'
import { workflowText } from '../hooks/bundle/floor'
import type { CardRow } from '../hooks/reports/ready-cards'
import { test, CLOCK_START, SURFACES, answerReportEvents, bundleEvent, dashboard, forceRefresh, startSession } from './plan-kit'

const BOARD = 7
const GPT_BOARD = 9
// the stand-in bundle carries no policy for these events, so a Stop reason is the event's floor line with the plugin's slots filled
const blockReason = (cards: { id: string; title: string }[]) => workflowText({ event: 'turn.stop.ready_cards', slots: cardListSlots(cards) }, null)
const reviewReason = (cards: { id: string; title: string; gate: string }[]) => workflowText({ event: 'turn.stop.review_runnable', slots: reviewCardSlots(cards) }, null)

function card(over: Partial<CardRow> = {}): CardRow {
  return { id: 'DX-1', type: 'Story', title: 'A card', assigned_agent: null, dispatch: null, blocked: null, open_problem_count: 0, waiting_on: false, conflict_on_active_count: 0, review_runnable: false, next_pre_gate: null, queued_build: false, ...over }
}

describe('ready (pure)', () => {
  test('a free Story, Bug or Chore is ready', () => {
    for (const type of ['Story', 'Bug', 'Chore']) expect(isReadyCard(card({ type }))).toBe(true)
  })

  test('an Epic, Feature or Task never counts: it is never dispatched', () => {
    for (const type of ['Epic', 'Feature', 'Task']) expect(isReadyCard(card({ type }))).toBe(false)
  })

  test('each holder or obstacle disqualifies a card', () => {
    const cases: Partial<CardRow>[] = [
      { assigned_agent: 'some-session' },
      { dispatch: { started_at: 1 } },
      { blocked: { at: 1, reason: 'r', by: 'x' } },
      { open_problem_count: 1 },
      { waiting_on: true },
      { conflict_on_active_count: 1 },
      // DXUI-225: a card the dispatch queue already carries is dispatched, never listed again
      { queued_build: true },
    ]
    for (const over of cases) expect(isReadyCard(card(over))).toBe(false)
  })

  test('a row missing a judged field, or with one of the wrong type, is a bad_response, never counted on a guess', () => {
    const { dispatch, ...noDispatch } = card()
    expect(parseCardRow(noDispatch)).toBeNull()
    expect(parseCardRow(card({ open_problem_count: '0' as any }))).toBeNull()
    expect(parseCardRow(card({ waiting_on: 'false' as any }))).toBeNull()
    expect(parseCardRow(card({ conflict_on_active_count: '0' as any }))).toBeNull()
    expect(parseCardRow(card({ assigned_agent: 7 as any }))).toBeNull()
    expect(parseCardRow(card({ review_runnable: 'true' as any }))).toBeNull()
    expect(parseCardRow(card({ next_pre_gate: 7 as any }))).toBeNull()
    expect(parseCardRow(card())).toEqual(card())
    expect(readyCardsOf({ issues: [card(), noDispatch], total: 2 })).toEqual({ ok: false, reason: 'bad_response: a card row lacks a field the check judges' })
  })

  test("the plan read needs a numeric id and a list of numeric board ids", () => {
    expect(planOf({ id: 23, boards: [7, 9] })).toEqual({ ok: true, value: { planId: 23, boards: [7, 9] } })
    expect(planOf({ id: 23, boards: ['7'] }).ok).toBe(false)
    expect(planOf({ id: '23', boards: [] }).ok).toBe(false)
    for (const bad of [0, -1, 1.5, '7', null, NaN]) expect(planOf({ id: 23, boards: [7, bad] }).ok).toBe(false)
    expect(planOf({ id: 23 }).ok).toBe(false)
  })

  test('a held card whose review can run is reviewable, named with its gate; a ready card is listed only as ready', () => {
    const held = card({ id: 'DX-2', waiting_on: true, review_runnable: true, next_pre_gate: 'plan-dependency' })
    const ready = card({ id: 'DX-3', review_runnable: true, next_pre_gate: 'plan-architecture' })
    expect(readyCardsOf({ issues: [held, ready, card({ id: 'DX-4', waiting_on: true })], total: 3 })).toEqual({
      ok: true,
      value: { ready: [{ id: 'DX-3', title: 'A card' }], reviewable: [{ id: 'DX-2', title: 'A card', gate: 'plan-dependency' }] },
    })
  })

  test('a review-runnable card somebody holds or has a live dispatch on is not reviewable', () => {
    const runnable = { waiting_on: true, review_runnable: true, next_pre_gate: 'plan-dependency' }
    expect(isReviewableCard(card(runnable))).toBe(true)
    expect(isReviewableCard(card({ ...runnable, assigned_agent: 'some-session' }))).toBe(false)
    expect(isReviewableCard(card({ ...runnable, dispatch: { started_at: 1 } }))).toBe(false)
    expect(isReviewableCard(card({ ...runnable, review_runnable: false }))).toBe(false)
  })

  test('the review slots name at most five cards, each with its gate, and count the rest', () => {
    const cards = Array.from({ length: 6 }, (_, i) => ({ id: `DX-${i + 1}`, title: `Card ${i + 1}`, gate: 'plan-dependency' }))
    expect(reviewCardSlots(cards)).toEqual({
      card_count: '6',
      card_list: 'DX-1 Card 1 (plan-dependency); DX-2 Card 2 (plan-dependency); DX-3 Card 3 (plan-dependency); DX-4 Card 4 (plan-dependency); DX-5 Card 5 (plan-dependency), and 1 more',
    })
    expect(reviewCardSlots([cards[0]])).toEqual({ card_count: '1', card_list: 'DX-1 Card 1 (plan-dependency)' })
  })

  test('a truncated page fails loudly instead of missing cards', () => {
    expect(readyCardsOf({ issues: [card()], total: 2 })).toMatchObject({ ok: false, reason: expect.stringMatching(/^too_many_cards/) })
  })

  test('the ready slots name at most five cards, each title on one line and cut, and count the rest', () => {
    const cards = Array.from({ length: 7 }, (_, i) => ({ id: `DX-${i + 1}`, title: `Card ${i + 1}` }))
    expect(cardListSlots(cards)).toEqual({ card_count: '7', card_list: 'DX-1 Card 1; DX-2 Card 2; DX-3 Card 3; DX-4 Card 4; DX-5 Card 5, and 2 more' })
    expect(cardListSlots([{ id: 'DX-9', title: '  Fix\n  the   thing ' }])).toEqual({ card_count: '1', card_list: 'DX-9 Fix the thing' })
    expect(cardListSlots([{ id: 'DX-9', title: `${'x'.repeat(85)}` }]).card_list).toBe(`DX-9 ${'x'.repeat(80)}…`)
  })
})

describe('the pause (pure)', () => {
  const NOW = Date.parse('2026-10-13T21:00:00.000Z')
  const agent = (until: string | null) => ({ pause: { limit: 'agent', state: 'agent_waiting', reason: 'r', until } })

  test('a pause carries what it waits on (waits_on), null when it names none', () => {
    const waiting = { pause: { limit: 'agent', state: 'agent_waiting', reason: 'r', until: '2026-10-13T22:00:00.000Z', waits_on: 'pacing' } }
    expect(pauseOf(waiting, NOW)).toMatchObject({ kind: 'paused', waitsOn: 'pacing' })
  })

  test('only an unexpired agent pause is paused', () => {
    expect(pauseOf(agent('2026-10-13T22:00:00.000Z'), NOW)).toEqual({ kind: 'paused', reason: 'r', until: Date.parse('2026-10-13T22:00:00.000Z'), waitsOn: null })
    expect(pauseOf(agent('2026-10-13T21:00:00.000Z'), NOW)).toEqual({ kind: 'free' })
    expect(pauseOf({ pause: null }, NOW)).toEqual({ kind: 'free' })
    expect(pauseOf({ pause: { limit: 'weekly', until: '2026-10-14T00:00:00.000Z' } }, NOW)).toEqual({ kind: 'free' })
  })

  test('an untimed agent pause (until null, DX-6631) is paused with no end time, however long it lasts', () => {
    expect(pauseOf(agent(null), NOW)).toEqual({ kind: 'paused', reason: 'r', until: null, waitsOn: null })
    expect(pauseOf({ pause: { ...agent(null).pause, waits_on: 'dependency' } }, NOW)).toEqual({ kind: 'paused', reason: 'r', until: null, waitsOn: 'dependency' })
    expect(pauseOf({ pause: { limit: 'agent', until: null } }, NOW)).toMatchObject({ kind: 'failed', reason: expect.stringMatching(/^bad_response/) })
  })

  test('a malformed answer is a failure, never a guess', () => {
    for (const body of [{}, null, { pause: 'x' }, agent('not a date'), { pause: { limit: 'agent', until: '2026-10-13T22:00:00.000Z' } }]) {
      expect(pauseOf(body, NOW)).toMatchObject({ kind: 'failed', reason: expect.stringMatching(/^bad_response/) })
    }
  })
})

for (const surface of SURFACES) {
  describe(`the ready-cards check on ${surface}`, () => {
    async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}) {
      answerReportEvents(on)
      const d = dashboard(on, options)
      await startSession($, d, surface)
      return d
    }
    const reads = (d: any) => d.reports.filter((r: any) => r.method === 'GET' && r.path !== PAUSE_PATH)
    const pauseReads = (d: any) => d.reports.filter((r: any) => r.path === PAUSE_PATH)
    const CARD_BLOCK = blockReason([{ id: 'DX-1', title: 'A card' }])
    const STOP = { stop_hook_active: false, background_tasks: [] } as any

    // DX-8429 (DEC-3506): each Stop reason is the bundle's text of its own event, with the count and the card list as slots; the floor line is told only when none arrives
    test('the stop reasons are the bundle texts of their events, filled with the count and the card list', async ($, on) => {
      const d = await started($, on)
      const slots = ['card_count', 'card_list']
      d.world.bundle.events['turn.stop.ready_cards'] = bundleEvent('turn.stop.ready_cards', ['POLICY ready {{slot:card_count}}: {{slot:card_list}}', 'POLICY dispatch.'], { id: 2400, mechanism: 'plugin.stop_block', slots, hookSlots: slots })
      d.world.bundle.events['turn.stop.review_runnable'] = bundleEvent('turn.stop.review_runnable', ['POLICY review {{slot:card_count}}: {{slot:card_list}}'], { id: 2500, mechanism: 'plugin.stop_block', slots, hookSlots: slots })
      d.world.readyRows[BOARD] = [card({ id: 'DX-1', title: 'First' }), card({ id: 'DX-2', title: 'Waits', review_runnable: true, next_pre_gate: 'plan-dependency', waiting_on: true })]
      expect((await $.classic.Stop(STOP)).block).toBe('POLICY ready 1: DX-1 First\n\nPOLICY dispatch.\n\nPOLICY review 1: DX-2 Waits (plan-dependency)')
    })

    // a reason once worded is counted told and reported, so the block carries it whatever becomes of the next one
    test('a stop whose later reason cannot be delivered is still blocked by the reason worded before it', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['turn.stop.ready_cards'] = bundleEvent('turn.stop.ready_cards', ['POLICY ready.'], { id: 2400, mechanism: 'plugin.stop_block', cap: 10_000 })
      d.world.bundle.events['turn.stop.review_runnable'] = bundleEvent('turn.stop.review_runnable', ['x'.repeat(12_000)], { id: 2500, mechanism: 'plugin.stop_block', cap: 10_000 })
      d.world.carrierWriteFails = true
      d.world.readyRows[BOARD] = [card({ id: 'DX-1' }), card({ id: 'DX-2', review_runnable: true, next_pre_gate: 'plan-dependency', waiting_on: true })]
      expect((await $.classic.Stop(STOP)).block).toBe('POLICY ready.')
    })

    test('ready cards block the stop once, naming at most five and counting the rest', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = Array.from({ length: 6 }, (_, i) => card({ id: `DX-${i + 1}`, title: `Card ${i + 1}` }))
      d.world.readyRows[BOARD].push(card({ id: 'DX-50', assigned_agent: 'someone' }))
      const r = await $.classic.Stop(STOP)
      expect(r.block).toBe(blockReason(Array.from({ length: 6 }, (_, i) => ({ id: `DX-${i + 1}`, title: `Card ${i + 1}` }))))
      expect(r.block).toContain(', and 1 more.')
      // the issues read asks for the plan's ToDo cards with the judged fields, on its board (the stand-in answers only the fields named)
      expect(reads(d)[1]).toEqual({
        method: 'GET',
        path: '/api/issues',
        body: undefined,
        board: BOARD,
        query: {
          filter: { plan_id: 23, status_derived: 'ToDo' },
          fields: { dispatch: true, blocked: true, open_problem_count: true, waiting_on: true, conflict_on_active_count: true, review_runnable: true, next_pre_gate: true, queued_build: true },
          limit: 1000,
          sort: 'priority',
        },
      })
    })

    test('a held card with a runnable review blocks the stop, naming it and its gate; a held card with none, and a reviewable card already worked, do not', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [
        card({ id: 'DX-2', title: 'Waits on DX-1', waiting_on: true, review_runnable: true, next_pre_gate: 'plan-dependency' }),
        card({ id: 'DX-3', title: 'Waits, nothing to review', waiting_on: true }),
        card({ id: 'DX-4', title: 'Held by a session', waiting_on: true, review_runnable: true, next_pre_gate: 'plan-dependency', assigned_agent: 'someone' }),
        card({ id: 'DX-5', title: 'In dispatch', waiting_on: true, review_runnable: true, next_pre_gate: 'plan-dependency', dispatch: { started_at: 1 } }),
      ]
      expect((await $.classic.Stop(STOP)).block).toBe(reviewReason([{ id: 'DX-2', title: 'Waits on DX-1', gate: 'plan-dependency' }]))
      d.world.readyRows[BOARD] = [card({ id: 'DX-3', waiting_on: true }), card({ id: 'DX-4', waiting_on: true, review_runnable: true, next_pre_gate: 'plan-dependency', assigned_agent: 'someone' })]
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
    })

    test('ready cards and review-runnable cards share one block, ready first', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card(), card({ id: 'DX-2', waiting_on: true, review_runnable: true, next_pre_gate: 'plan-dependency' })]
      expect((await $.classic.Stop(STOP)).block).toBe(`${CARD_BLOCK}

${reviewReason([{ id: 'DX-2', title: 'A card', gate: 'plan-dependency' }])}`)
    })

    test('no ready card: the stop goes on', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card({ blocked: { at: 1, reason: 'r', by: 'x' } })]
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      expect(reads(d).map((r: any) => r.path)).toEqual(['/api/plans/mine', '/api/issues', '/api/plans/23/connected-session/detail'])
    })

    test('a stop the hook already forced (stop_hook_active) reads nothing and goes on', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      expect((await $.classic.Stop({ ...STOP, stop_hook_active: true })).block).toBeUndefined()
      expect(reads(d)).toEqual([])
    })

    test("a sub-agent's stop never blocks", async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      expect((await $.classic.Stop({ ...STOP, agent_id: 'a1' })).block).toBeUndefined()
      expect((await $.classic.SubagentStop({ ...STOP, agent_id: 'a1', agent_transcript_path: '/x/agent-a1.jsonl', agent_type: 'Explore' })).block).toBeUndefined()
      expect(reads(d)).toEqual([])
    })

    test('a plan spanning two boards reads both, and a ready card on the second counts', async ($, on) => {
      const d = await started($, on)
      d.world.planBoards = [BOARD, GPT_BOARD]
      d.world.readyRows[GPT_BOARD] = [card({ id: 'SG-7', title: 'Second board' })]
      const r = await $.classic.Stop(STOP)
      expect(reads(d).filter((x: any) => x.path === '/api/issues').map((x: any) => x.board)).toEqual([BOARD, GPT_BOARD])
      expect(r.block).toContain('SG-7 Second board')
    })

    for (const signedOut of ['lapsed', 'revoked'] as const) {
      test(`a session whose key is ${signedOut} allows the stop and says nothing`, async ($, on) => {
        const d = await started($, on)
        // the key goes while the band's view still holds the plan: the check runs, and the refusal is quiet
        d.world.signedOut = signedOut
        d.world.readyRows[BOARD] = [card()]
        expect((await $.classic.Stop(STOP)).block).toBeUndefined()
        await d.clock.settle()
        // the pause is read first and refused the same way: nothing else is read
        expect(pauseReads(d)).toHaveLength(1)
        expect(reads(d)).toEqual([])
        expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual([])
      })
    }

    test('any other failed read allows the stop with one line naming why: a refused plan read, a bad card row, a board read that fails', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies['GET /api/plans/mine'] = { status: 500, body: { error: 'plans boom' } }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      d.world.reportReplies['GET /api/plans/mine'] = {}
      d.world.readyRows[BOARD] = [{ id: 'DX-1', type: 'Story', title: 'no judged fields', assigned_agent: null }]
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      d.world.reportReplies['GET /api/issues'] = { deny: 'request timed out after 60000ms' }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual([
        '50 Arms ready-cards check skipped (the stop is allowed): 500: plans boom',
        '50 Arms ready-cards check skipped (the stop is allowed): bad_response: a card row lacks a field the check judges',
        '50 Arms ready-cards check skipped (the stop is allowed): mcp: 50arms: $.mcp.call: request timed out after 60000ms',
      ])
    })

    test('a dashboard that does not answer within the deadline allows the stop with one line', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      d.world.reportReplies['GET /api/plans/mine'] = { delayMs: READY_CARDS_DEADLINE_MS * 3 }
      const stopping = $.classic.Stop(STOP)
      await d.clock.advance(READY_CARDS_DEADLINE_MS)
      expect((await stopping).block).toBeUndefined()
      expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual(['50 Arms ready-cards check skipped (the stop is allowed): timeout: no answer within 8 s'])
    })

    test('while a plan refresh has failed (the plan state unknown) the check still runs: the dashboard says which plan the session is on', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      d.failList()
      await forceRefresh($, d)
      expect((await $.classic.Stop(STOP)).block).toBe(blockReason([{ id: 'DX-1', title: 'A card' }]))
    })

    test('any other 409 on the plan read is a failure the person sees, not "no plan"', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies['GET /api/plans/mine'] = { status: 409, body: { error: 'session_is_worker' } }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual(['50 Arms ready-cards check skipped (the stop is allowed): 409: session_is_worker'])
    })

    test('a session the dashboard has on no plan (409 session_not_connected) allows the stop quietly', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies['GET /api/plans/mine'] = { status: 409, body: { error: 'session_not_connected' } }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual([])
    })

    const AGENT_PAUSE = (until: string) => ({ limit: 'agent', state: 'agent_waiting', reason: 'waiting for a build', ends_when: null, since: '2026-10-13T20:00:00.000Z', until, held: 0 })

    test('a session in an unexpired agent pause is not reminded, and no card is read: only the pause read is made', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      d.world.pause = AGENT_PAUSE(new Date(CLOCK_START + 3_600_000).toISOString())
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      expect(pauseReads(d)).toHaveLength(1)
      expect(reads(d)).toEqual([])
    })

    test('an agent pause past its expiry, a usage pause and no pause all leave the reminder on', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      for (const pause of [null, AGENT_PAUSE(new Date(CLOCK_START - 60_000).toISOString()), { limit: 'five_hour', until: new Date(CLOCK_START + 3_600_000).toISOString() }]) {
        d.world.pause = pause
        expect((await $.classic.Stop(STOP)).block).toBe(CARD_BLOCK)
      }
    })

    test('a pause read that fails allows the stop with one line naming why, and reads no card', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      d.world.reportReplies[`GET ${PAUSE_PATH}`] = { status: 500, body: { error: 'pause boom' } }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(reads(d)).toEqual([])
      expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual(['50 Arms ready-cards check skipped (the stop is allowed): 500: pause boom'])
    })

    // CP-301: a 404 that is not the never-registered one is a failed read like any other, never read as a dashboard older than the plugin
    test('a pause read answered 404 is a failure: the check is skipped and says so, the stop is allowed', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      d.world.reportReplies[`GET ${PAUSE_PATH}`] = { status: 404, body: { error: 'Not found' } }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(reads(d)).toEqual([])
      expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual(['50 Arms ready-cards check skipped (the stop is allowed): 404: Not found'])
    })

    test('a session the dashboard has never seen (404 has never registered) is not paused', async ($, on) => {
      const d = await started($, on)
      d.world.readyRows[BOARD] = [card()]
      d.world.reportReplies[`GET ${PAUSE_PATH}`] = { status: 404, body: { error: 'Session s1 has never registered', message_id: 'issuesDb.sessionNeverRegistered' } }
      expect((await $.classic.Stop(STOP)).block).toBe(CARD_BLOCK)
      await d.clock.settle()
      expect(d.toasts.filter(t => t.startsWith('50 Arms ready-cards'))).toEqual([])
    })

    test('a session not on a plan finds no plan to read cards of, and its stop is never blocked', async ($, on) => {
      const d = await started($, on, { connected: false })
      d.world.readyRows[BOARD] = [card()]
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      // DX-5593: a signed-in session on no plan is reported on like any other, so the check runs: it asks for the pause and the plan, is told there is none,
      // and reads no card
      expect(d.reports.map(r => `${r.method} ${r.path}`)).toEqual(['GET /api/plan-sessions/me/pause', 'GET /api/plans/mine'])
    })
  })
}
