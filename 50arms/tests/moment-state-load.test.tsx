import "./run-tests-with-npm-test.generated"
// CP-236 (AC 100436, 100242): the start state an earlier release left in `$.state` (the main conversation's start owed by one of the four session events, a pending start with no occurrence id) is rewritten into this release's shape
// when the module loads: its plain function on exact inputs, and the whole module loading onto such state (a hot reload), where the first hook after the load, whichever it is, reads the moment and tells its texts, never the bundle's.
import { describe, expect, test as plain } from 'claude-code/testing'

import { NO_BEHAVIOR, startStateOfEarlierRelease } from '../hooks/bundle/state'
import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, momentText, startSession, said } from './plan-kit'

// the state as that release kept it: none of what this release knows of moments (the start to be told had a value of its own)
const earlier = (owed: Record<string, string[]>) => {
  const { held, told, holds, queue, floorLoud, roleTold, partsTold } = NO_BEHAVIOR
  return { held, told, holds, queue, floorLoud, roleTold, partsTold, owed }
}

describe('the start state an earlier release left, in its plain function', () => {
  let n = 0
  const mint = () => `id-${++n}`
  const PENDING = { sessionId: 's', source: 'compact', transcriptPath: null, predecessorId: null }

  plain('each owed start naming one of the four session events becomes its owed moment, each with an id of its own; other owed events are kept', () => {
    n = 0
    const r = startStateOfEarlierRelease(earlier({ main: ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear'], a1: ['subagent.start'] }), null, {}, mint)
    expect(r.owedMoments).toEqual([
      { moment: 'start', momentId: 'id-1' },
      { moment: 'resume', momentId: 'id-2' },
      { moment: 'compaction', momentId: 'id-3' },
      { moment: 'clear', momentId: 'id-4' },
    ])
    expect(r.owed).toEqual({ a1: ['subagent.start'] })
    expect(r.pendingStart).toBeNull()
  })

  plain('a main conversation that owes another event keeps it, and one that owes none gains an empty list of moments', () => {
    n = 0
    expect(startStateOfEarlierRelease(earlier({ main: ['subagent.stop', 'session.start'] }), null, {}, mint).owed).toEqual({ main: ['subagent.stop'] })
    expect(startStateOfEarlierRelease(earlier({}), null, {}, mint)).toEqual(NO_BEHAVIOR)
  })

  plain('the start to be told moves in with an id of its own, also beside a state the earlier release never wrote', () => {
    n = 0
    expect(startStateOfEarlierRelease(earlier({}), PENDING, {}, mint).pendingStart).toEqual({ ...PENDING, momentId: 'id-1' })
    expect(startStateOfEarlierRelease(NO_BEHAVIOR, PENDING, {}, mint).pendingStart).toEqual({ ...PENDING, momentId: 'id-2' })
  })

  // a revert to the earlier release and a release after it: that plugin kept this release's fields as it found them, and owed and recorded starts its own way beside them
  plain('what the earlier release owed or recorded beside the fields of this one is converted too, and its start is newer than one left waiting from before it', () => {
    n = 0
    const left = { ...NO_BEHAVIOR, pendingStart: { ...PENDING, momentId: 'before the revert' }, owedMoments: [{ moment: 'resume' as const, momentId: 'owed before' }], owed: { main: ['session.start'] } }
    const r = startStateOfEarlierRelease(left, PENDING, {}, mint)
    expect(r.owed).toEqual({})
    expect(r.owedMoments).toEqual([{ moment: 'resume', momentId: 'owed before' }, { moment: 'start', momentId: 'id-1' }])
    expect(r.pendingStart).toEqual({ ...PENDING, momentId: 'id-2' })
    expect(startStateOfEarlierRelease({ ...NO_BEHAVIOR, owed: { main: ['session.start'] } }, null, {}, mint)).toEqual({ ...NO_BEHAVIOR, owedMoments: [{ moment: 'start', momentId: 'id-3' }] })
  })

  plain('what a compaction or a clear emptied is forgotten for one still untold, and for no other start', () => {
    const told = { roleTold: 'plan:23', partsTold: 'plan:23' }
    const forgotten = { roleTold: null, partsTold: null, emptied: true }
    expect(startStateOfEarlierRelease({ ...earlier({ main: ['session.after_clear'] }), ...told }, null, {}, mint)).toMatchObject(forgotten)
    expect(startStateOfEarlierRelease({ ...earlier({}), ...told }, PENDING, {}, mint)).toMatchObject(forgotten)
    expect(startStateOfEarlierRelease({ ...earlier({ main: ['session.resume'] }), ...told }, { ...PENDING, source: 'startup' }, {}, mint)).toMatchObject({ ...told, emptied: false })
  })

  plain('the entries kept for a next hook move in; a compaction still to be told drops the role among them, and keeps the rest', () => {
    const overflow = { main: [{ text: 'a text', role: false }, { text: 'the role', role: true }], a1: [{ text: 'for the sub-agent', role: false }] }
    expect(startStateOfEarlierRelease(earlier({}), null, overflow, mint).kept).toEqual(overflow)
    expect(startStateOfEarlierRelease(earlier({}), PENDING, overflow, mint).kept).toEqual({ main: [{ text: 'a text', role: false }], a1: overflow.a1 })
  })

  plain('running it on its own output changes nothing and mints no id', () => {
    n = 0
    const once = startStateOfEarlierRelease(earlier({ main: ['session.after_compaction'] }), PENDING, {}, mint)
    const minted = n
    expect(startStateOfEarlierRelease(once, null, {}, mint)).toBe(once)
    expect(n).toBe(minted)
  })
})

const MIN = 60_000
const ROLE_TEXT = 'Your role: work the plan.'
const EARLIER = [
  ['session.start', 'start'],
  ['session.resume', 'resume'],
  ['session.after_compaction', 'compaction'],
  ['session.after_clear', 'clear'],
] as const
const PENDING = { sessionId: OWN_SESSION.session_id, source: 'compact', transcriptPath: '/work/main.jsonl', predecessorId: null }

for (const surface of SURFACES) {
  describe(`a module loaded onto the state an earlier release left on ${surface}`, () => {
    // `stateSteps` hooks the state reads before the session starts, so a test can seed what a reload of the module finds
    async function loaded($: any, on: any) {
      on('classic.SessionStart', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, { stateSteps: true })
      d.world.role = { key: 'role', mechanism: 'plugin.context', frequency: 'every', text: ROLE_TEXT, chars: ROLE_TEXT.length, rules: [] }
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [])
      for (const [event] of EARLIER) d.world.bundle.events[event] = bundleEvent(event, [`BUNDLE ${event}`], { id: 8000, reads: [] })
      for (const [, moment] of EARLIER) d.world.momentTexts[moment] = [momentText(`${moment} moment text`)]
      return d
    }
    // the role and the policy parts of the kit's plan, told before the reload
    const ROLE_TOLD = { roleTold: 'plan:23', partsTold: 'plan:23' }

    for (const [event, moment] of EARLIER) {
      test(`an owed ${event} is read as the ${moment} moment with an id by the first prompt, which tells the moment's texts once and the bundle's none`, async ($, on) => {
        const d = await loaded($, on)
        d.seedState('behavior', { ...earlier({ main: [event] }), ...ROLE_TOLD })
        await startSession($, d, surface)
        const told = ((await $.prompt.submit({ text: 'hello' })).context ?? []) as string[]
        await d.clock.settle()
        // the role was told before the event: the conversation a compaction or a clear left holds it no more
        expect(told.filter(l => l === ROLE_TEXT)).toHaveLength(moment === 'compaction' || moment === 'clear' ? 1 : 0)
        expect(d.world.momentReads).toEqual([{ moment, moment_id: expect.any(String), plugin_version: expect.any(String), reply_to_file: true }])
        expect(told.filter(l => l.includes(`${moment} moment text`))).toHaveLength(1)
        expect(told.join('\n')).not.toContain('BUNDLE')
        expect((((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []).join('\n')).not.toContain(`${moment} moment text`)
      })

      test(`the same owed ${event} met first by a tool result, or by a start, is read once the same way`, async ($, on) => {
        const d = await loaded($, on)
        d.seedState('behavior', earlier({ main: [event] }))
        await startSession($, d, surface)
        expect(said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any))).toContain(`${moment} moment text`)
        expect(d.world.momentReads.map((m: any) => m.moment)).toEqual([moment])
      })

      test(`an owed ${event} whose read fails stays owed with its id: it is never lost and the retry reads the same id`, async ($, on) => {
        const d = await loaded($, on)
        d.seedState('behavior', earlier({ main: [event] }))
        d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
        await startSession($, d, surface)
        const held = ((await $.prompt.submit({ text: 'hello' })).context ?? []) as string[]
        expect(held.join('\n')).toMatch(/loading/)
        expect(held.join('\n')).not.toContain('BUNDLE')
        d.world.momentOverride = undefined
        await d.clock.advance(MIN)
        expect(said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any))).toContain(`${moment} moment text`)
        const ids = d.world.momentReads.map((m: any) => m.moment_id)
        expect(ids.length).toBeGreaterThanOrEqual(2)
        expect(new Set(ids).size).toBe(1)
      })
    }

    test('a pending compaction the earlier release held with no id is given one: its first read names the moment and the id, and tells the role again', async ($, on) => {
      const d = await loaded($, on)
      d.seedState('pendingStart', PENDING)
      d.seedState('behavior', { ...earlier({}), ...ROLE_TOLD })
      await startSession($, d, surface)
      const told = ((await $.prompt.submit({ text: 'hello' })).context ?? []) as string[]
      expect(told.filter(l => l === ROLE_TEXT)).toHaveLength(1)
      expect(told.filter(l => l.includes('compaction moment text'))).toHaveLength(1)
      expect(told.join('\n')).not.toContain('BUNDLE')
      expect(d.world.momentReads).toEqual([{ moment: 'compaction', moment_id: expect.any(String), plugin_version: expect.any(String), reply_to_file: true }])
    })

    test('the entries the earlier release kept for the next hook are told by it, once', async ($, on) => {
      const d = await loaded($, on)
      d.seedState('overflow', { main: [{ text: 'A text kept before the reload.', role: false }] })
      d.seedState('behavior', { ...earlier({}), ...ROLE_TOLD })
      await startSession($, d, surface)
      const told = said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) + said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any))
      expect(told.split('A text kept before the reload.')).toHaveLength(2)
    })

    test('a conversion whose write the host refuses is made by the next hook: what was owed is told, once', async ($, on) => {
      const d = await loaded($, on)
      d.seedState('behavior', earlier({ main: ['session.resume'] }))
      d.beforeWriteWhere('behavior', (v: any) => v?.owedMoments?.length > 0, async () => d.refuseNextWrite('behavior'))
      await startSession($, d, surface)
      const told: string[] = []
      for (let hook = 0; hook < 3; hook++) told.push(...(((await $.prompt.submit({ text: 'hello' }).catch(() => null)) as any)?.context ?? []))
      expect(told.filter(l => l.includes('resume moment text'))).toHaveLength(1)
    })

    test('an owed event of another kind stays owed and is told as before, beside the moment read', async ($, on) => {
      const d = await loaded($, on)
      d.world.bundle.events['subagent.stop'] = bundleEvent('subagent.stop', ['Sub stop.'], { id: 8100 })
      d.seedState('behavior', earlier({ main: ['subagent.stop', 'session.start'] }))
      await startSession($, d, surface)
      const told = ((await $.prompt.submit({ text: 'hello' })).context ?? []) as string[]
      expect(told.join('\n')).toContain('start moment text')
      expect(d.world.momentReads.map((m: any) => m.moment)).toEqual(['start'])
      const next = said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any))
      expect(next).toContain('Sub stop.')
      expect(next).not.toContain('BUNDLE')
    })

    test('a hook arriving before the session start ran, a prompt or a tool result, never meets the old shape', async ($, on) => {
      const d = await loaded($, on)
      d.seedState('behavior', earlier({ main: ['session.after_clear'] }))
      // the session start and the tool result land together: the tool result runs before the start's own load has settled the state
      const [, result] = await Promise.all([startSession($, d, surface), $.tool.call({ tool: 'Bash', command: 'ls' } as any)])
      const told = said(result) + said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any))
      expect(told).toContain('clear moment text')
      expect(told).not.toContain('BUNDLE')
      expect(d.world.momentReads.map((m: any) => m.moment)).toEqual(['clear'])
    })
  })
}
