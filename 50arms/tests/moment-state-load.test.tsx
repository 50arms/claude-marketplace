import "./run-tests-with-npm-test.generated"
// CP-237 (AC 100535): the start state a release below 0.20.0 left in `$.state` is never converted at load (PLAN-151 comment 31877) and never dropped: a start the main conversation owes by an event the bundle does not list, and a pending start
// with no moment id, each hold the main conversation with the reason (the loading line, then the hold line, every call running) and stay owed, so a session that slept through the release is told why and never goes on without its texts.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { NO_BEHAVIOR, UNREADABLE_START } from '../hooks/bundle/state'
import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, momentText, roleEntry, startSession, said } from './plan-kit'

const ROLE_TEXT = 'Your role: work the plan.'
const LEFT_EVENTS = ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear'] as const
const tool = async ($: any) => (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
// the behavior value the plugin last wrote
const lastBehavior = (d: any): any => d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value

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
        const d = await loaded($, on, { owed: { main: [event] } })
        const first = await tool($)
        expect(first.deny).toBeUndefined()
        expect(said(first)).toMatch(/are loading/)
        expect(said(first)).toContain(`owes "${event}"`)
        await d.clock.advance(RETRY_WINDOW_MS + 1_000)
        const held = await tool($)
        expect(held.deny).toBeUndefined()
        expect(said(held)).toMatch(/CRITICAL/)
        expect(said(held)).toContain(`owes "${event}"`)
        // never read as a moment, never told from the bundle, never dropped
        expect(d.world.momentReads).toEqual([])
        expect(said(held)).not.toContain('moment text')
        expect(lastBehavior(d).owed).toEqual({ main: [event] })
        expect(lastBehavior(d).holds.main).toMatchObject({ reason: 'fetch_failed', undelivered: true })
      })
    }

    test('a pending start with no moment id holds the main conversation with the reason at its first prompt, is never read, and stays owed', async ($, on) => {
      const d = await loaded($, on, { pendingStart: { sessionId: OWN_SESSION.session_id, source: 'compact', transcriptPath: '/work/main.jsonl', predecessorId: null } })
      const told = (((await $.prompt.submit({ text: 'hello' })).context ?? []) as string[]).join('\n')
      expect(told).toMatch(/are loading/)
      expect(told).toContain('compaction start this session holds has no moment id')
      expect(told).not.toContain('compaction moment text')
      await d.clock.advance(RETRY_WINDOW_MS + 1_000)
      const held = await tool($)
      expect(held.deny).toBeUndefined()
      expect(said(held)).toMatch(/CRITICAL/)
      expect(said(held)).toContain('has no moment id')
      expect(d.world.momentReads).toEqual([])
      const left = lastBehavior(d)
      expect(left.pendingStart).toBeNull()
      expect(left.owedMoments).toEqual([{ moment: 'compaction' }])
      expect(left.holds.main).toMatchObject({ reason: 'fetch_failed', undelivered: true })
    })

    // the value as that release wrote it: none of this release's moment fields (it kept the start to be told in a key of its own)
    const { held, told, holds, owed, queue, floorLoud, roleTold, partsTold } = NO_BEHAVIOR
    const BELOW_MOMENTS = { held, told, holds, owed, queue, floorLoud, roleTold, partsTold }

    test('a value with none of the moment fields is never read as this one: a prompt runs, and the next tool call holds the main conversation with the reason, then the hold line, for good', async ($, on) => {
      const d = await loaded($, on, {}, BELOW_MOMENTS)
      const prompted = await $.prompt.submit({ text: 'hello' })
      expect(prompted.deny).toBeUndefined()
      const first = await tool($)
      expect(first.deny).toBeUndefined()
      expect(said(first)).toMatch(/are loading/)
      expect(said(first)).toContain('written by a 50arms release below 0.20.0 and cannot be read')
      await d.clock.advance(RETRY_WINDOW_MS + 1_000)
      const heldCall = await tool($)
      expect(heldCall.deny).toBeUndefined()
      expect(said(heldCall)).toMatch(/CRITICAL/)
      expect(said(heldCall)).toContain('cannot be read')
      expect(d.world.momentReads).toEqual([])
      const left = lastBehavior(d)
      expect(left).toMatchObject({ telling: [], owedMoments: [], pendingStart: null, owed: { main: [UNREADABLE_START] } })
      expect(left.holds.main).toMatchObject({ reason: 'fetch_failed', undelivered: true })
      expect(said(await tool($))).not.toContain('moment text')
    })
  })
}
