import "./run-tests-with-npm-test.generated"
// CP-210 (PBLM-5957): the end of a main session's turn asks for no work. Every reminder about open cards comes from 50 Arms, so the plugin's Stop hook never blocks and reads nothing from the dashboard.
import { describe, expect } from 'claude-code/testing'

import { test, SURFACES, answerReportEvents, dashboard, startSession } from './plan-kit'

const STOP = { stop_hook_active: false, background_tasks: [] } as any
const FREE_CARD = {
  id: 'DX-1', type: 'Story', title: 'A ready card', status: 'ToDo', assigned_agent: null, dispatch: null, blocked: null, open_problem_count: 0, waiting_on: false,
  conflict_on_active_count: 0, review_runnable: false, next_pre_gate: null, queued_build: false,
}

for (const surface of SURFACES) {
  describe(`the end of a main turn on ${surface}`, () => {
    // what 50 Arms answers about the session's plan: its ready cards, and the cards the session holds
    async function onPlan($: any, on: any, plan: { ready: unknown[]; held: unknown[] }) {
      answerReportEvents(on)
      const d = dashboard(on)
      d.world.routeAnswers['GET /api/plans/mine'] = { status: 200, body: { id: 23, boards: [7] } }
      d.world.routeAnswers['GET /api/issues'] = { status: 200, body: { issues: plan.ready, total: plan.ready.length } }
      d.world.routeAnswers['GET /api/plans/23/connected-session/detail'] = { status: 200, body: { detail: { cards: plan.held } } }
      await startSession($, d, surface)
      await d.clock.settle()
      return d
    }
    // the event relay's own waits go on beside a stop: only calls to the dashboard's routes count
    const callsMade = (d: any) => d.calls.filter((c: any) => c.tool === '50arms_api').length + d.reports.length

    for (const [what, plan] of [
      ['holds a card nobody works', { ready: [], held: [{ id: 'DX-2', title: 'An idle card', activity: null }] }],
      ['has ready cards on its plan', { ready: [FREE_CARD], held: [] }],
    ] as const) {
      test(`a session that ${what} ends its turn with no block and no dashboard read`, async ($, on) => {
        const d = await onPlan($, on, plan as any)
        const before = callsMade(d)
        const toasts = d.toasts.length
        expect((await $.classic.Stop(STOP)).block).toBeUndefined()
        await d.clock.settle()
        expect(callsMade(d)).toBe(before)
        expect(d.toasts.slice(toasts)).toEqual([])
      })
    }
  })
}
