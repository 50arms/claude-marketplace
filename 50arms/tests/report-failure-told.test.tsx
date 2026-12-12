import "./run-tests-with-npm-test.generated"
// CP-273: the engine refuses a plugin prompt submitted by anything a still running hook started (a detached task and a timer included), the test engine as Claude Code does (EV-1169). A report the dashboard
// refuses is found by exactly such a task, so its telling is handed to the courier, which no hook started.
import { describe, expect } from 'claude-code/testing'
import { test, SURFACES, bundleEvent, dashboard, firstPrompt, startSession, woken } from './plan-kit'

const reportKinds = (d: any): string[] => d.world.deliveryReports.flatMap((r: any) => r.body.reports.map((x: any) => x.kind))

// each runs a hook of the plugin whose delivery report is refused while the hook has not returned
const HOOKS: Record<string, { event: string; run: ($: any) => Promise<unknown> }> = {
  'prompt.submit': { event: 'prompt.submit', run: $ => $.prompt.submit({ text: 'work' }) },
  'tool.call': { event: 'tool.after', run: $ => $.tool.call({ tool: 'Bash', command: 'ls' }) },
}

for (const surface of SURFACES) {
  describe(`a report refused while a hook runs on ${surface}`, () => {
    for (const [hook, { event, run }] of Object.entries(HOOKS)) {
      test(`the agent is told once, with no toast, when a ${hook} hook's report is refused`, async ($, on) => {
        on('classic.SessionStart', () => ({}) as any)
        on('tool.call', () => ({ result: {}, text: 'done' }) as any)
        const d = dashboard(on)
        d.world.bundle.events[event] = bundleEvent(event, ['A text.'], { id: 310 })
        await startSession($, d, surface)
        await firstPrompt($, 'startup')
        await d.clock.settle()
        d.world.deliveryReports.length = 0
        d.world.reportReplies['POST /api/plan-sessions/me/behavior-events'] = { status: 400, body: { error: 'bad_report' } }
        // a running turn: a prompt enters the session only when it ends
        const turn = d.relay.holdPrompts()
        const ran = run($)
        await d.clock.settle()
        // the report that says a report failed goes out a second later: the telling that waits for the turn holds up no report
        await d.clock.advance(2_000)
        expect(reportKinds(d)).toEqual(['delivery', 'report_failed'])
        turn.release()
        await ran
        await d.clock.settle()
        expect(d.toasts.filter((t: string) => t.includes('Could not tell the model'))).toEqual([])
        expect(woken(d).filter(text => text.includes('a 50 Arms report failed'))).toHaveLength(1)
      })
    }
  })
}
