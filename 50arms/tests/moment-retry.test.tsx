import "./run-tests-with-npm-test.generated"
// CP-236 (AC 100241, 100490): a moment read that fails holds the main context and is retried with the same occurrence id, never told through the bundle. The hold is the one a failed bundle read makes (the loading line, then the
// hold line after 2 minutes, every call running); the moment stays owed, its texts are told once the read answers, and a read the server finished after the hook gave up is read again by id, so the dashboard records it once.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, deliveredReports, firstPrompt, forceRefresh, momentText, startSession } from './plan-kit'

const MIN = 60_000
const MOMENTS = [
  ['startup', 'start'],
  ['resume', 'resume'],
  ['compact', 'compaction'],
  ['clear', 'clear'],
] as const
const ROLE_TEXT = 'Your role: work the plan.'
const ROLE = { key: 'role', mechanism: 'plugin.context', frequency: 'every', text: ROLE_TEXT, chars: ROLE_TEXT.length, rules: [] }
const tool = async ($: any) => (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
// a held context's calls run; what it is told rides beside the result (a call another hook denied carries it in the denial)
const said = (r: any): string => [...(typeof r?.deny === 'string' ? [r.deny] : []), ...((r?.context ?? []) as string[])].join('\n\n')
const holdReports = (d: any) => d.world.deliveryReports.flatMap((r: any) => r.body.reports as any[]).filter((r: any) => r.kind === 'hold')

for (const surface of SURFACES) {
  describe(`a moment read that fails on ${surface}`, () => {
    async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}, prepare: (d: any) => void = () => {}) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, options)
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [])
      d.world.role = ROLE
      for (const [, moment] of MOMENTS) d.world.momentTexts[moment] = [momentText(`${moment} moment text`)]
      // the bundle carries each event's own text too: none may be told for a failed moment
      for (const event of ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear']) d.world.bundle.events[event] = bundleEvent(event, [`BUNDLE ${event}`], { id: 7000, reads: [] })
      prepare(d)
      await startSession($, d, surface)
      return d
    }

    for (const failure of ['status', 'throws'] as const) {
      for (const [source, moment] of MOMENTS) {
        test(`a ${moment} whose read ${failure === 'status' ? 'answers an error status' : 'is refused by the engine'} holds the context: the loading line, then the hold line, and its texts once the read answers, never the bundle's`, async ($, on) => {
          const d = await started($, on)
          if (moment !== 'start') {
            await firstPrompt($, 'startup')
            await d.clock.settle()
          }
          const fail = () => (failure === 'status' ? (d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }) : (d.world.momentThrows = 'the call was refused'))
          const mend = () => (failure === 'status' ? (d.world.momentOverride = undefined) : (d.world.momentThrows = undefined))
          fail()
          const r = await firstPrompt($, source)
          expect(r.context.join('\n')).toMatch(/loading/)
          expect(r.context.join('\n')).not.toContain(`${moment} moment text`)
          expect(r.context.join('\n')).not.toContain('BUNDLE')
          // every call runs; the loading line was told once
          const during = await tool($)
          expect(during.deny).toBeUndefined()
          expect(said(during)).not.toMatch(/loading/)
          await d.clock.advance(RETRY_WINDOW_MS + 1_000)
          const held = await tool($)
          expect(held.deny).toBeUndefined()
          expect(said(held)).toMatch(/CRITICAL/)
          expect(said(held)).toContain('/api/plan-sessions/me/role')
          mend()
          await d.clock.advance(MIN)
          const arrived = said(await tool($))
          expect(arrived).toContain(`${moment} moment text`)
          expect(arrived).not.toContain('BUNDLE')
          expect(arrived.split(`${moment} moment text`)).toHaveLength(2)
          // the hold ends with the delivery and is reported once, naming the main conversation's start
          await d.clock.settle()
          expect(holdReports(d).map((h: any) => h.event)).toEqual(['session.start'])
          expect(said(await tool($))).not.toContain(`${moment} moment text`)
          expect(said(await tool($))).not.toMatch(/CRITICAL|loading/)
          expect(((await $.prompt.submit({ text: 'next' })).context ?? []).join('\n')).not.toContain(`${moment} moment text`)
        })
      }
    }

    test('a read that passes the 8 s deadline is retried with the same moment id; the server recorded it once, and the retry delivers its texts once, the open refs the answer holds among them', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      await d.clock.settle()
      d.world.momentTexts.compaction = [momentText('Compacted.'), momentText('The open refs: DX-9.', { key: 'open_refs' })]
      // the server finishes after the deadline: it records the occurrence, the hook has given up waiting
      d.world.momentDelayMs = CONTEXT_DEADLINE_MS + 2_000
      const pending = firstPrompt($, 'compact')
      await d.clock.advance(CONTEXT_DEADLINE_MS)
      const r = await pending
      expect(r.context.join('\n')).toMatch(/loading/)
      expect(r.context.join('\n')).not.toContain('Compacted.')
      await d.clock.advance(5_000)
      d.world.momentDelayMs = 0
      await d.clock.advance(MIN)
      const told = said(await tool($))
      expect(told).toContain('Compacted.\n\nThe open refs: DX-9.')
      const compactionReads = d.world.momentReads.filter((m: any) => m.moment === 'compaction')
      expect(compactionReads).toHaveLength(2)
      expect(new Set(compactionReads.map((m: any) => m.moment_id)).size).toBe(1)
      expect(d.world.momentsRecorded.filter((m: any) => m.moment === 'compaction')).toHaveLength(1)
      expect(said(await tool($))).not.toContain('Compacted.')
    })

    // CP-236: the deadline hands the occurrence over. A concurrent tool result takes the owed moment while the first read is still running; that read ends later and must change nothing
    for (const ending of ['answers', 'fails'] as const) {
      test(`a read that ends ${ending === 'answers' ? 'with its answer' : 'in an error'} after the deadline and after a concurrent tool result took the owed moment changes nothing: the moment and the role are told once, nothing is owed or held again`, async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        await d.clock.settle()
        d.world.momentDelayMs = CONTEXT_DEADLINE_MS + 4_000
        const pending = firstPrompt($, 'compact')
        await d.clock.advance(CONTEXT_DEADLINE_MS)
        expect((await pending).context.join('\n')).toMatch(/loading/)
        // the first read is still running; the next hook takes the owed moment and reads it at once
        d.world.momentDelayMs = 0
        const taken = said(await tool($))
        expect(taken).toContain('compaction moment text')
        expect(taken).toContain(ROLE_TEXT)
        if (ending === 'fails') d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
        await d.clock.advance(10_000)
        d.world.momentOverride = undefined
        await d.clock.settle()
        const later = [said(await tool($)), said(await tool($)), ((await $.prompt.submit({ text: 'next' })).context ?? []).join('\n')].join('\n')
        expect(later).not.toContain('compaction moment text')
        expect(later).not.toContain(ROLE_TEXT)
        expect(later).not.toMatch(/loading|CRITICAL/)
        const behavior = d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any
        expect(behavior.owedMoments).toEqual([])
        expect(behavior.holds.main).toBeUndefined()
        // one occurrence: every read of it names the same id
        expect(new Set(d.world.momentReads.filter((m: any) => m.moment === 'compaction').map((m: any) => m.moment_id)).size).toBe(1)
      })
    }

    // CP-236: the deadline passes while the try is still changing state, before its read: the plan read answered just in time and the role claim's write lands after the deadline. The hand-over waits for that write
    // and gives the claim back, so the owed start tells the role (a claim left held would make the retry find the role told and tell it never)
    test('a deadline that passes while the role claim is being written gives the claim back: the owed start then tells the role and its texts once', async ($, on) => {
      const d = await started($, on)
      d.beforeWriteWhere('behavior', (v: any) => typeof v?.roleTold === 'string', () => d.clock.sleep(CONTEXT_DEADLINE_MS + 1_000))
      const pending = firstPrompt($, 'startup')
      await d.clock.advance(CONTEXT_DEADLINE_MS + 1_000)
      const r = await pending
      expect(r.context.join('\n')).toMatch(/loading/)
      expect(r.context.join('\n')).not.toContain(ROLE_TEXT)
      await d.clock.settle()
      const told = [said(await tool($)), said(await tool($)), ((await $.prompt.submit({ text: 'next' })).context ?? []).join('\n')].join('\n')
      expect(told.split(ROLE_TEXT)).toHaveLength(2)
      expect(told.split('start moment text')).toHaveLength(2)
      expect(new Set(d.world.momentReads.map((m: any) => m.moment_id)).size).toBe(1)
    })

    // CP-236: the deadline passes during a slot read of the role, which the engine's agent list answers only after it. The try checks the deadline once every read is made, so it tells and reports nothing of the role;
    // the owed start tells the role once and reports its delivery once (a late try that wrote its told list and queued its report would report it twice)
    test('a role slot read that answers after the deadline tells and reports nothing: the owed start then tells the role once and reports it once', async ($, on) => {
      const d = await started($, on, {}, d => {
        d.world.bundle.events['session.bind'] = bundleEvent('session.bind', ['Sub-agents running: {{slot:agent_list}}.'], { id: 9100, slots: ['agent_list'] })
      })
      d.world.agentListDelayMs = CONTEXT_DEADLINE_MS + 2_000
      const pending = firstPrompt($, 'startup')
      await d.clock.advance(CONTEXT_DEADLINE_MS)
      const r = await pending
      expect(r.context.join('\n')).toMatch(/loading/)
      expect(r.context.join('\n')).not.toContain(ROLE_TEXT)
      // the late slot read answers; the try it belonged to was handed over
      await d.clock.advance(5_000)
      d.world.agentListDelayMs = 0
      await d.clock.settle()
      const told = [said(await tool($)), said(await tool($)), ((await $.prompt.submit({ text: 'next' })).context ?? []).join('\n')].join('\n')
      await d.clock.settle()
      expect(told.split(ROLE_TEXT)).toHaveLength(2)
      expect(told.split('Sub-agents running:')).toHaveLength(2)
      expect(deliveredReports(d, 'session.bind').filter((x: any) => x.attachment_ids.includes(9100))).toHaveLength(1)
    })

    // CP-236 (100533): a state write of the try's own changes throws (the host refuses the role claim's write, after a compaction's reset landed): the hook fails loudly, but the try settles, puts the reset back and owes the
    // occurrence, so the next hook tells the compaction's text and the role once instead of the moment being dropped
    test('a state write that throws while the try changes state owes the moment again: the next hook tells its texts and the role once', async ($, on) => {
      // a once-per-session text told before the compaction: the reset empties the told list, and the put-back restores it
      const d = await started($, on, {}, d => void (d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['Once.'], { id: 310, frequency: 'once_per_session' })))
      await firstPrompt($, 'startup')
      await d.clock.settle()
      expect(said(await tool($))).toContain('Once.')
      await d.clock.settle()
      const toldBefore = (d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any).told
      expect(Object.keys(toldBefore.main).length).toBeGreaterThan(0)
      // the claim write is the first one with a role told after the compaction's reset (the one with none)
      let reset = false
      d.beforeWriteWhere('behavior', (v: any) => (reset ||= v?.roleTold === null) && typeof v?.roleTold === 'string', async () => d.refuseNextWrite('behavior'))
      // the hook says the instructions are loading, naming the failed write
      expect((await firstPrompt($, 'compact')).context.join(' ')).toMatch(/loading.*behavior write refused/)
      await d.clock.settle()
      const behavior = d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any
      expect(behavior.owedMoments.map((m: any) => m.moment)).toEqual(['compaction'])
      // the compaction's reset was put back: what the conversation was told before it is told still
      expect(behavior.told.main).toEqual(toldBefore.main)
      const told = [said(await tool($)), said(await tool($)), ((await $.prompt.submit({ text: 'next' })).context ?? []).join('\n')].join('\n')
      expect(told.split('compaction moment text')).toHaveLength(2)
      expect(told.split(ROLE_TEXT)).toHaveLength(2)
      expect(new Set(d.world.momentReads.filter((m: any) => m.moment === 'compaction').map((m: any) => m.moment_id)).size).toBe(1)
    })

    test('a failed retry goes back to the front of the owed moments, before a later one', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      await firstPrompt($, 'resume')
      await firstPrompt($, 'compact')
      await tool($)
      const behavior = d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any
      expect(behavior.owedMoments.map((m: any) => m.moment)).toEqual(['resume', 'compaction'])
    })

    test('an occurrence has its own id: two compactions in a row, and a startup then a compaction, carry different ids', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      await firstPrompt($, 'compact')
      await firstPrompt($, 'compact')
      await d.clock.settle()
      expect(d.world.momentReads.map((m: any) => m.moment)).toEqual(['start', 'compaction', 'compaction'])
      expect(new Set(d.world.momentReads.map((m: any) => m.moment_id)).size).toBe(3)
    })

    test("a sign-in's start sends an id on its first read and the same id on its retry; the id is kept in the state the session keeps, where a reload finds it", async ($, on) => {
      const d = await started($, on, { signedOut: 'signed-out', connected: false })
      expect((await firstPrompt($, 'startup')).startLines).toBeDefined()
      d.world.signedOut = null
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      await forceRefresh($, d)
      await $.prompt.submit({ text: 'next' })
      await d.clock.settle()
      expect(d.world.momentReads).toHaveLength(1)
      const first = d.world.momentReads[0]
      expect(first.moment_id).toEqual(expect.any(String))
      // what a reloaded module reads: the owed moment, with its id
      const kept = (d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any).owedMoments
      expect(kept).toEqual([{ moment: 'start', momentId: first.moment_id }])
      d.world.momentOverride = undefined
      await d.clock.advance(MIN)
      expect(said(await tool($))).toContain('start moment text')
      expect(d.world.momentReads.map((m: any) => m.moment_id)).toEqual([first.moment_id, first.moment_id])
      expect(d.world.momentsRecorded).toHaveLength(1)
    })

    test('one owner per occurrence: a plain role read from a concurrent hook does not run while the moment read is in flight, and the role is told once', async ($, on) => {
      const d = await started($, on)
      d.world.momentDelayMs = 1_000
      await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      const pending = Promise.all([$.prompt.submit({ text: 'a' }), $.tool.call({ tool: 'Bash', command: 'ls' } as any), $.prompt.submit({ text: 'b' })])
      await d.clock.advance(2_000)
      const results = (await pending) as any[]
      await d.clock.settle()
      const all = results.flatMap(r => (r.context ?? []) as string[])
      expect(all.filter(l => l === ROLE_TEXT)).toHaveLength(1)
      expect(all.filter(l => l === 'start moment text')).toHaveLength(1)
      expect(d.world.roleReads).toEqual([])
      expect(d.world.momentReads).toHaveLength(1)
    })

    test('a failed read gives the role key back: the next successful read tells the role once, never twice and never zero times', async ($, on) => {
      const d = await started($, on)
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      const failed = await firstPrompt($, 'startup')
      expect(failed.context).not.toContain(ROLE_TEXT)
      d.world.momentOverride = undefined
      await d.clock.advance(MIN)
      const told = [said(await tool($)), said(await tool($)), ((await $.prompt.submit({ text: 'next' })).context ?? []).join('\n')].join('\n')
      expect(told.split(ROLE_TEXT)).toHaveLength(2)
      expect(told.split('start moment text')).toHaveLength(2)
    })
  })
}
