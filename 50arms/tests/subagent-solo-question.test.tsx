import "./run-tests-with-npm-test.generated"
// CP-437: a main conversation that has made 15 tool calls of its own for one person request and started no sub-agent is told the bundle's `session.worked_alone` text once. Written for the kit's stand-in dashboard (`plan-kit.tsx`).
import { describe, expect } from 'claude-code/testing'

import { test, SURFACES, bundleEvent, dashboard, said, startSession } from './plan-kit'

const QUESTION = (calls: number) => `You made ${calls} calls alone: split what is left, or say why it cannot be split.`
const NOTICE = '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent finished</summary>\n<result>done</result>\n</task-notification>'
const PACING = (over: Record<string, unknown> = {}) => ({
  account: 'uuid:u1',
  level: 'on_pace',
  budget: null,
  resets_at: '2026-10-16T15:00:00.000Z',
  main_agents: 1,
  sub_agents: 0,
  reserved_agents: 0,
  line: 'Pacing line.',
  spend: null,
  limits: [],
  worst_limit: null,
  reason: null,
  ...over,
})
const LATER_MS = 61_000

for (const surface of SURFACES) {
  describe(`the question about working alone on ${surface}`, () => {
    async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, options)
      await startSession($, d, surface)
      d.world.bundle.events['session.worked_alone'] = bundleEvent('session.worked_alone', ['You made {{slot:tool_call_count}} calls alone: split what is left, or say why it cannot be split.'], { id: 4100, slots: ['tool_call_count'], hookSlots: ['tool_call_count'] })
      return d
    }
    const ask = ($: any, text = 'do the work') => $.prompt.submit({ text, origin: { kind: 'composer' } } as any)
    // what `n` calls told the model, one entry per call that told it something
    const calls = async ($: any, n: number, over: Record<string, unknown> = {}): Promise<string[]> => {
      const told: string[] = []
      for (let i = 0; i < n; i++) {
        const text = said(await $.tool.call({ tool: 'Bash', command: 'ls', ...over } as any))
        if (text.includes('calls alone')) told.push(text)
      }
      return told
    }
    const spawn = ($: any) => $.agent.spawn({ prompt: 'Build it', description: 'Build it', subagentType: 'general-purpose', background: true } as any)

    test('the 15th call of a request is asked, once', async ($, on) => {
      await started($, on)
      await ask($)
      expect(await calls($, 14)).toEqual([])
      expect(await calls($, 1)).toEqual([QUESTION(15)])
      expect(await calls($, 15)).toEqual([])
    })

    test('the count starts again with each prompt a person sends, and only with one', async ($, on) => {
      await started($, on)
      await ask($)
      expect(await calls($, 10)).toEqual([])
      await ask($, 'something else')
      expect(await calls($, 10)).toEqual([])
      await $.prompt.submit({ text: NOTICE, origin: { kind: 'task-notification' } } as any)
      await $.prompt.submit({ text: 'A card was assigned to you.', origin: { kind: 'plugin' } } as any)
      expect(await calls($, 5)).toEqual([QUESTION(15)])
      await ask($)
      expect(await calls($, 15)).toEqual([QUESTION(15)])
    })

    test('a request a sub-agent was started for is never asked', async ($, on) => {
      await started($, on)
      await ask($)
      await calls($, 14)
      expect((await spawn($)).deny).toBeUndefined()
      expect(await calls($, 20)).toEqual([])
    })

    test('an Agent call that was refused started none and is no call of the count', async ($, on) => {
      await started($, on)
      await ask($)
      await calls($, 14)
      expect((await $.tool.call({ tool: 'Agent', description: 'd', prompt: 'p' } as any)).deny).toBeDefined()
      expect(await calls($, 1)).toEqual([QUESTION(15)])
    })

    test('a sub-agent’s calls are not counted, and a sub-agent is never asked', async ($, on) => {
      await started($, on)
      await ask($)
      expect(await calls($, 14)).toEqual([])
      expect(await calls($, 20, { agentId: 'a9' })).toEqual([])
      expect(await calls($, 1)).toEqual([QUESTION(15)])
    })

    for (const [name, full] of [
      ['the budget is taken by running sub-agents and reserved places', PACING({ budget: 3, sub_agents: 2, reserved_agents: 1 })],
      ['the account is not on pace', PACING({ level: 'over_pace' })],
    ] as const) {
      test(`nothing is asked while ${name}, and the next call after a slot frees asks, once`, async ($, on) => {
        const options = { pacingLine: { body: full as unknown } }
        const d = await started($, on, options)
        await ask($)
        expect(await calls($, 20)).toEqual([])
        options.pacingLine = { body: PACING({ budget: 3, sub_agents: 2 }) }
        await d.clock.advance(LATER_MS)
        expect(await calls($, 5)).toEqual([QUESTION(21)])
      })
    }

    test('an account with no cap is asked', async ($, on) => {
      await started($, on, { pacingLine: { body: PACING() } })
      await ask($)
      expect(await calls($, 15)).toEqual([QUESTION(15)])
    })

    test('an account usage pacing cannot see is asked', async ($, on) => {
      await started($, on, { pacingLine: { status: 500 } })
      await ask($)
      expect(await calls($, 15)).toEqual([QUESTION(15)])
    })
  })
}
