import "./run-tests-with-npm-test.generated"
// CP-138 / DX-8593 (PLAN-112): the Stop check is one read of `GET /api/plan-sessions/me/actionable-work`. A main session's stop is blocked once with the answer's
// `text` when its `state` is `work`; every other state, a stop the hook already forced, a sub-agent's stop and a failed read allow the stop. The plugin keeps no
// rule of its own for what work is: it never reads the plan, a board's cards, the connected-session detail or the pause. Checked as the engine runs the hook, on both surfaces.
import { describe, expect } from 'claude-code/testing'

import { ACTIONABLE_WORK_PATH, STOP_CHECK_DEADLINE_MS, skippedLine, stopCheckOf } from '../hooks/reports/stop-check'
import { PAUSE_PATH } from '../hooks/reports/pause'
import { test, SURFACES, answerReportEvents, dashboard, forceRefresh, startSession } from './plan-kit'

const STOP = { stop_hook_active: false, background_tasks: [] } as any
const TEXT = 'You have 2 cards to act on: DX-1 Build it (start); DX-2 Review it (review). Take your work from the top of the list.'
const WORK = { state: 'work', items: [{ card: { id: 'DX-1', title: 'Build it' }, action: { kind: 'start' } }], text: TEXT }

describe('the Stop check answer (pure)', () => {
  test('work blocks with its text; every other known state allows the stop', () => {
    expect(stopCheckOf(WORK)).toEqual({ kind: 'block', text: TEXT })
    for (const state of ['none', 'settling', 'paused', 'no_scope']) expect(stopCheckOf({ state, items: [], text: null })).toEqual({ kind: 'allow' })
  })

  test('an answer it cannot read is a failure, never a guess in either direction', () => {
    for (const body of [null, {}, { state: 7 }, { state: 'work' }, { state: 'work', text: '  ' }, { state: 'work', text: null }, { state: 'sleeping', items: [], text: null }]) {
      expect(stopCheckOf(body)).toMatchObject({ kind: 'failed', reason: expect.stringMatching(/^bad_response: GET \/api\/plan-sessions\/me\/actionable-work/) })
    }
  })

  test('the skipped line says the stop is allowed and why', () => {
    expect(skippedLine('500: boom')).toBe('50 Arms stop check skipped (the stop is allowed): 500: boom')
  })
})

for (const surface of SURFACES) {
  describe(`the Stop check on ${surface}`, () => {
    async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}) {
      answerReportEvents(on)
      const d = dashboard(on, options)
      await startSession($, d, surface)
      return d
    }
    const reads = (d: any) => d.reports.filter((r: any) => r.method === 'GET' && r.path === ACTIONABLE_WORK_PATH)
    const pauseReads = (d: any) => d.reports.filter((r: any) => r.path === PAUSE_PATH)
    const skips = (d: any) => d.toasts.filter((t: string) => t.startsWith('50 Arms stop check'))

    test("the work state blocks the stop once with the dashboard's own text, and it is the only read the check makes", async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = WORK
      const pauseBefore = pauseReads(d).length
      const reportsBefore = d.reports.length
      expect((await $.classic.Stop(STOP)).block).toBe(TEXT)
      expect(reads(d)).toHaveLength(1)
      // neither the pause, the plan, a board's cards nor the connected-session detail is read: the one route answers it all
      expect(d.reports.slice(reportsBefore).filter((r: any) => r.method === 'GET').map((r: any) => `${r.method} ${r.path}`)).toEqual([`GET ${ACTIONABLE_WORK_PATH}`])
      expect(pauseReads(d)).toHaveLength(pauseBefore)
    })

    for (const state of ['none', 'settling', 'paused', 'no_scope']) {
      test(`the ${state} state allows the stop, silently`, async ($, on) => {
        const d = await started($, on)
        d.world.actionableWork = { state, items: [], text: null }
        expect((await $.classic.Stop(STOP)).block).toBeUndefined()
        await d.clock.settle()
        expect(reads(d)).toHaveLength(1)
        expect(skips(d)).toEqual([])
      })
    }

    test('the same session is blocked again once the dashboard says work again (nothing is remembered between stops)', async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = { state: 'paused', items: [], text: null }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      d.world.actionableWork = WORK
      expect((await $.classic.Stop(STOP)).block).toBe(TEXT)
    })

    test('a stop the hook already forced (stop_hook_active) reads nothing and goes on', async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = WORK
      expect((await $.classic.Stop({ ...STOP, stop_hook_active: true })).block).toBeUndefined()
      expect(reads(d)).toEqual([])
    })

    test("a sub-agent's stop never blocks and reads nothing", async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = WORK
      expect((await $.classic.Stop({ ...STOP, agent_id: 'a1' })).block).toBeUndefined()
      expect((await $.classic.SubagentStop({ ...STOP, agent_id: 'a1', agent_transcript_path: '/x/agent-a1.jsonl', agent_type: 'Explore' })).block).toBeUndefined()
      expect(reads(d)).toEqual([])
    })

    for (const signedOut of ['lapsed', 'revoked'] as const) {
      test(`a session whose key is ${signedOut} allows the stop and says nothing`, async ($, on) => {
        const d = await started($, on)
        d.world.signedOut = signedOut
        d.world.actionableWork = WORK
        expect((await $.classic.Stop(STOP)).block).toBeUndefined()
        await d.clock.settle()
        expect(skips(d)).toEqual([])
      })
    }

    test('a refused read allows the stop with one line naming why', async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = WORK
      d.world.reportReplies[`GET ${ACTIONABLE_WORK_PATH}`] = { status: 500, body: { error: 'work boom' } }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      d.world.reportReplies[`GET ${ACTIONABLE_WORK_PATH}`] = { status: 404, body: { error: 'Not found' } }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      d.world.reportReplies[`GET ${ACTIONABLE_WORK_PATH}`] = { deny: 'request timed out after 60000ms' }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(skips(d)).toEqual([
        skippedLine('500: work boom'),
        skippedLine('404: Not found'),
        skippedLine('mcp: 50arms: $.mcp.call: request timed out after 60000ms'),
      ])
    })

    test('an answer the plugin cannot read allows the stop with one line', async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = { state: 'sleeping', items: [], text: null }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      d.world.actionableWork = { state: 'work', items: [], text: null }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(skips(d)).toHaveLength(2)
      expect(skips(d)[0]).toContain('bad_response')
    })

    test('a dashboard that does not answer within the deadline allows the stop with one line', async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = WORK
      d.world.reportReplies[`GET ${ACTIONABLE_WORK_PATH}`] = { delayMs: STOP_CHECK_DEADLINE_MS * 3 }
      const stopping = $.classic.Stop(STOP)
      await d.clock.advance(STOP_CHECK_DEADLINE_MS)
      expect((await stopping).block).toBeUndefined()
      expect(skips(d)).toEqual([skippedLine('timeout: no answer within 8 s')])
    })

    test("while a plan refresh has failed (the plan state unknown) the check still runs: the dashboard knows the session's scope", async ($, on) => {
      const d = await started($, on)
      d.world.actionableWork = WORK
      d.failList()
      await forceRefresh($, d)
      expect((await $.classic.Stop(STOP)).block).toBe(TEXT)
    })

    test('a session on no plan is asked too: the dashboard answers no_scope, and the stop goes on', async ($, on) => {
      const d = await started($, on, { connected: false })
      d.world.actionableWork = { state: 'no_scope', items: [], text: null }
      expect((await $.classic.Stop(STOP)).block).toBeUndefined()
      await d.clock.settle()
      expect(reads(d)).toHaveLength(1)
      expect(skips(d)).toEqual([])
    })
  })
}
