import "./run-tests-with-npm-test.generated"
// CP-362: the model's session_connect starts the relay from inside its own tool.call hook, and the engine refuses a prompt submitted by anything a still running hook started (EV-1169), the test engine
// as Claude Code does. An event that arrives meanwhile is handed to the courier, which no hook started; and a refusal that does need telling is told once, however often the event is tried again.
import { describe, expect } from 'claude-code/testing'

import { BACKOFF_MS } from '../hooks/relay/config'
import { toolName } from '../hooks/plan/config'
import { test, SURFACES, answerPlanConnect, dashboard, startSession, woken } from './plan-kit'

const EVENT = '[50 Arms plan event] digest'
const delayed = (d: any): string[] => d.relay.told.filter((t: string) => t.includes('events delayed'))
// the wait before each of the first retries, so every one of them has been made
const RETRIES_MS = BACKOFF_MS.slice(0, 3).reduce((sum, ms) => sum + ms, 0)

for (const surface of SURFACES) {
  describe(`an event the session cannot take at once on ${surface}`, () => {
    test("an event that arrives while the connect's hook runs is delivered exactly once, and the agent is told nothing", async ($, on) => {
      const d = dashboard(on, { connected: false })
      answerPlanConnect(on, d)
      await startSession($, d, surface)
      // the hook's first write after it started the plan's relay waits, so the hook is still running when the event comes
      let finishHook!: () => void
      d.beforeNextWrite('modelPlan', () => new Promise<void>(resolve => (finishHook = resolve)))
      let hasReturned = false
      const connect = $.tool.call({ tool: toolName('session_connect'), target: 'PLAN-23' } as any).then(() => void (hasReturned = true))
      await d.clock.settle()
      d.relay.push({ cursor: 'c1', text: 'digest' })
      await d.clock.advance(RETRIES_MS)
      expect(hasReturned).toBe(false)
      finishHook()
      await connect
      await d.clock.advance(BACKOFF_MS[BACKOFF_MS.length - 1])
      expect(delayed(d)).toEqual([])
      expect(woken(d).filter(text => text === EVENT)).toHaveLength(1)
    })

    test('a refused event is told to the agent once, however often it is tried again', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.dropPrompts('busy')
      d.relay.push({ cursor: 'c1', text: 'digest' })
      await d.clock.settle()
      await d.clock.advance(RETRIES_MS)
      expect(d.relay.attempts.filter((a: any) => a.text === EVENT).length).toBeGreaterThan(2)
      expect(delayed(d)).toHaveLength(1)
    })

    test('a refusal after a delivery that worked is told again', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.dropPrompts('busy')
      d.relay.push({ cursor: 'c1', text: 'digest' })
      await d.clock.settle()
      d.relay.acceptPrompts()
      await d.clock.advance(BACKOFF_MS[0])
      expect(woken(d)).toEqual([EVENT])
      d.relay.dropPrompts('busy')
      d.relay.push({ cursor: 'c2', text: 'second digest' })
      await d.clock.settle()
      expect(delayed(d)).toHaveLength(2)
    })
  })
}
