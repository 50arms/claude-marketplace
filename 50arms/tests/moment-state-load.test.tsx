import "./run-tests-with-npm-test.generated"
// CP-237 (AC 100535): the start state a release below 0.20.0 left in `$.state` holds the main conversation (PLAN-151 comment 31877): a start the main conversation owes by an event the bundle does not list, a pending start
// with no moment id, and a value with none of the moment fields each hold the main conversation with the reason (the loading line, then the hold line, every call running) and stay owed, so a session that slept through the release is told why and never goes on without its texts.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { NO_BEHAVIOR, UNREADABLE_START, owedAt } from '../hooks/bundle/state'
import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, firstPrompt, momentText, roleEntry, startSession, said } from './plan-kit'

const ROLE_TEXT = 'Your role: work the plan.'
const LEFT_EVENTS = ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear'] as const
const tool = async ($: any) => (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
// the behavior value the plugin last wrote
const lastBehavior = (d: any): any => d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value
// the call told the main conversation its hold: something rides its result, and the hold records the notice of `phase` as told (the loading line, then the hold line after the retry window)
const toldHeld = (d: any, r: any, phase: 'loading' | 'held') => {
  expect(r.deny).toBeUndefined()
  expect(said(r)).not.toBe('')
  expect(lastBehavior(d).holds.main).toMatchObject({ reason: 'fetch_failed', undelivered: true, noticed: phase })
}

for (const surface of SURFACES) {
  describe(`start state a release below 0.20.0 left, met on ${surface}`, () => {
    // `stored`: the whole behavior value the module finds, in place of this release's empty one with `seeded` over it
    async function loaded($: any, on: any, seeded: Record<string, unknown>, stored?: Record<string, unknown>) {
      on('classic.SessionStart', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, { stateSteps: true })
      d.world.role = roleEntry(ROLE_TEXT)
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [])
      // the bundle as 50 Arms serves it since DX-9951: its catalog no longer holds the four session events
      d.world.bundle.omitted = [...LEFT_EVENTS]
      for (const moment of ['start', 'resume', 'compaction', 'clear']) d.world.momentTexts[moment] = [momentText(`${moment} moment text`)]
      d.seedState('behavior', stored ?? { ...NO_BEHAVIOR, ...seeded })
      await startSession($, d, surface)
      return d
    }

    for (const event of LEFT_EVENTS) {
      test(`an owed ${event}, which the bundle does not list, holds the main conversation with the reason, then the hold line, and stays owed`, async ($, on) => {
        const d = await loaded($, on, { owed: { main: [owedAt(event)] } })
        toldHeld(d, await tool($), 'loading')
        await d.clock.advance(RETRY_WINDOW_MS + 1_000)
        toldHeld(d, await tool($), 'held')
        // never read as a moment, and still owed
        expect(d.world.momentReads).toEqual([])
        expect(lastBehavior(d).owed).toEqual({ main: [owedAt(event)] })
      })
    }

    test('a pending start with no moment id holds the main conversation with the reason at its first prompt, is never read, and stays owed', async ($, on) => {
      const d = await loaded($, on, { pendingStart: { sessionId: OWN_SESSION.session_id, source: 'compact', transcriptPath: '/work/main.jsonl', predecessorId: null } })
      toldHeld(d, await $.prompt.submit({ text: 'hello' }), 'loading')
      await d.clock.advance(RETRY_WINDOW_MS + 1_000)
      toldHeld(d, await tool($), 'held')
      expect(d.world.momentReads).toEqual([])
      expect(lastBehavior(d)).toMatchObject({ pendingStart: null, owedMoments: [{ moment: 'compaction' }] })
    })

    // CP-378: while an update waits the hold names the next compaction as the fix, so a compaction must end it
    for (const [left, seeded] of [
      ['an owed event the bundle does not list', { owed: { main: [owedAt('session.start')] } }],
      ['an owed moment with no id', { owedMoments: [{ moment: 'compaction' }] }],
    ] as const) {
      test(`${left} goes with the conversation a compaction replaces: the new one is told its own texts`, async ($, on) => {
        const d = await loaded($, on, seeded)
        toldHeld(d, await tool($), 'loading')
        expect((await firstPrompt($, 'compact')).context.join('\n')).toContain('compaction moment text')
        expect(lastBehavior(d)).toMatchObject({ owed: {}, owedMoments: [], holds: {} })
      })
    }

    // the value as that release wrote it: none of this release's moment fields (it kept the start to be told in a key of its own)
    const { held, told, holds, owed, queue, floorLoud, roleTold, partsTold } = NO_BEHAVIOR
    const BELOW_MOMENTS = { held, told, holds, owed, queue, floorLoud, roleTold, partsTold }

    test('a value with none of the moment fields is replaced, unread: a prompt runs, and the next tool call holds the main conversation with the reason, then the hold line, for good', async ($, on) => {
      const d = await loaded($, on, {}, BELOW_MOMENTS)
      expect((await $.prompt.submit({ text: 'hello' })).deny).toBeUndefined()
      toldHeld(d, await tool($), 'loading')
      await d.clock.advance(RETRY_WINDOW_MS + 1_000)
      toldHeld(d, await tool($), 'held')
      expect(d.world.momentReads).toEqual([])
      expect(lastBehavior(d)).toMatchObject({ telling: [], owedMoments: [], pendingStart: null, owed: { main: [owedAt(UNREADABLE_START)] } })
    })
  })
}
