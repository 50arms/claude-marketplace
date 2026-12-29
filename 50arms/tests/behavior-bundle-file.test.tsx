import "./run-tests-with-npm-test.generated"
// A policy bundle of the hosted size, read as a file and checked against its sha256; a text or moment read that cannot be had holds the context.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { MIN, SUB, tool, holdsNow, reports, starterOn } from './behavior-bundle-kit'
import { test, EVENT_TEXT, SURFACES, bundleEvent, deliveredReports, firstPrompt, momentText, sha256Hex, said } from './plan-kit'

// the mechanism whose over-cap entry still goes to a file with a pointer (CP-197: the plugin context mechanism's is split instead)
const SAVED = 'plugin.subagent_start'

for (const surface of SURFACES) {
  describe(`the policy bundle as a file on ${surface}`, () => {
    const started = starterOn(surface)

    // DX-8226, DX-8225: the bundle the plugin published 0.17.167 on was 72,000 to 83,000 characters, which Claude Code refuses as a tool result. These cases serve a bundle of that size through the kit's stand-in dashboard with the host-limit stand-in on
    // (`hostLimited` refuses any tool result over its limit, as Claude Code does) and the stand-in MCP answering `reply_to_file` with the file form.
    describe('a bundle of the hosted size and the requested endpoints', () => {
      const HOSTED_CHARS = 83_059
      const filler = (n: number) => `${String(n)} `.repeat(Math.ceil(10_000 / (String(n).length + 1))).slice(0, 10_000)
      const hostedSize = (d: any) => {
        // nine more events, each of ten thousand characters that are its own: the bundle lists each once, so it is the sum of what its events say
        for (let n = 1; n <= 9; n++) d.world.bundle.events[`filler.${n}`] = bundleEvent(`filler.${n}`, [filler(n)], { id: 5000 + n * 10 })
      }
      const fileRead = (d: any): string => {
        const path = d.world.fsReads.find((p: string) => p.includes('/tmp/danx-api/'))
        expect(path).toBeDefined()
        return d.world.files[path]
      }

      test('a session start and a sub-agent start each deliver their texts from a file, with no loading or hold line, and the sub-agent start reports its delivery', async ($, on) => {
        const d = await started($, on)
        hostedSize(d)
        const start = await firstPrompt($, 'startup')
        expect(start.startLines).toEqual([EVENT_TEXT('session_start')])
        expect(fileRead(d).length).toBeGreaterThanOrEqual(HOSTED_CHARS)
        const sub = await $.classic.SubagentStart(SUB)
        expect(sub.additionalContext).toEqual([EVENT_TEXT('sub_agent_start')])
        await d.clock.settle()
        // CP-236: the start's texts came from its moment's role read, which records them
        expect(deliveredReports(d, 'session.start')).toEqual([])
        expect(d.world.momentReads.map(m => m.moment)).toEqual(['start'])
        expect(deliveredReports(d, 'subagent.start')).toHaveLength(1)
        expect(reports(d).filter(r => r.kind === 'hold')).toEqual([])
        // the bundle came only as a file: the host would have refused it as a tool result
        expect(d.world.repliedAsFile).toContain('/api/behavior-events/bundle')
        expect(start.context.join('\n')).not.toMatch(/exceeds maximum allowed tokens/)
      })

      test('the bundle is asked for as a file, and the file is checked against the sha256 the answer names: a bundle of the hosted size is read whole', async ($, on) => {
        const d = await started($, on)
        hostedSize(d)
        await firstPrompt($, 'startup')
        const body = fileRead(d)
        expect(sha256Hex(body)).toMatch(/^[0-9a-f]{64}$/)
        expect(JSON.parse(body).sections).toBeDefined()
        expect(Object.keys(JSON.parse(body).sections).length).toBeGreaterThan(9)
      })

      test('an answer to a reply_to_file call that carries its body inline is a failed fetch: the session is held, never told from it', async ($, on) => {
        const d = await started($, on)
        d.world.inlineReplies = true
        const first = await firstPrompt($, 'startup')
        expect(first.context.join('\n')).toMatch(/loading/)
        expect(first.context.join('\n')).not.toContain(EVENT_TEXT('session_start'))
        expect(deliveredReports(d, 'session.start')).toEqual([])
        d.world.inlineReplies = false
        await d.clock.advance(60 * MIN)
        expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain(EVENT_TEXT('session_start'))
      })

      test('an answer whose file differs from the sha256 it names is a failed fetch: the session is held, never told from it', async ($, on) => {
        const d = await started($, on)
        d.world.replySha256 = 'f'.repeat(64)
        const first = await firstPrompt($, 'startup')
        expect(first.context.join('\n')).toMatch(/loading/)
        expect(first.context.join('\n')).not.toContain(EVENT_TEXT('session_start'))
        expect(deliveredReports(d, 'session.start')).toEqual([])
        d.world.replySha256 = undefined
        await d.clock.advance(60 * MIN)
        expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain(EVENT_TEXT('session_start'))
      })

      // CP-236: a moment answer the plugin cannot read is a failed read: the context is held and the moment owed
      test('a moment read answering a body that is not {computed, moment_texts} holds the context, as a failed read does', async ($, on) => {
        const d = await started($, on)
        d.world.momentTexts.clear = [momentText('Cleared.')]
        d.world.momentOverride = { status: 200, body: { computed: null, text: 'no moment texts here' } }
        const first = await firstPrompt($, 'clear')
        expect(first.context.join('\n')).not.toContain('Cleared.')
        expect(first.context.join('\n')).toMatch(/loading/)
        d.world.momentOverride = undefined
        expect(said(await tool($))).toContain('Cleared.')
      })

      test('a tool text no start owes whose file cannot be written is told as the hold line, kept on the hold and told again at the next tool call, and the hold is reported once when it is delivered', async ($, on) => {
        const d = await started($, on)
        d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['y'.repeat(12_000)], { id: 310, mechanism: SAVED, cap: 10_000 })
        await firstPrompt($, 'startup')
        d.world.carrierWriteFails = true
        // the call that met the failure shows the hold line with its result, never nothing
        const first = (await tool($)) as any
        expect((first.context ?? []).join('\n')).toMatch(/are loading/)
        expect(holdsNow(d)).toEqual(['main'])
        // past the window the next call runs and is told the hold line, the text still owed to the agent
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        const refused = said(await tool($))
        expect(refused).not.toMatch(/are loading/)
        expect(refused).toContain('could not be saved to a file')
        expect(reports(d).filter(r => r.kind === 'hold')).toEqual([])
        d.world.carrierWriteFails = false
        const arrived = said(await tool($))
        expect(arrived).toMatch(/have arrived/)
        expect(arrived).toMatch(/It is \d+ characters: read \/home\/u\/\.config\/danxbot\/behavior-text\/\S+\.txt/)
        await d.clock.settle()
        const holdReports = reports(d).filter(r => r.kind === 'hold')
        expect(holdReports).toHaveLength(1)
        expect(holdReports[0]).toMatchObject({ reason: 'fetch_failed', event: 'session.bind', agent_id: null })
        expect(typeof holdReports[0].ended_at).toBe('string')
        expect(holdsNow(d)).toEqual([])
        expect((await tool($)).deny).toBeUndefined()
      })

      test('when a later retell fails, the texts this call already told come with the hold line: nothing counted delivered is dropped', async ($, on) => {
        const d = await started($, on)
        d.world.bundle.events['tool.before'] = bundleEvent('tool.before', ['b'.repeat(12_000)], { id: 311, mechanism: SAVED, cap: 10_000 })
        d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['a'.repeat(12_000)], { id: 312, mechanism: SAVED, cap: 10_000 })
        await firstPrompt($, 'startup')
        d.world.carrierWriteFails = true
        await tool($)
        // both events failed and are kept; now only the file of tool.after cannot be written
        d.world.carrierWriteFails = false
        d.world.carrierWriteFailsFor = '-tool.after-'
        const refused = said(await tool($))
        // tool.before was told on this call (a pointer to its file, reported delivered), and tool.after failed after it; the loading line was told on the first call, so it is not told again
        expect(refused).toMatch(/have arrived/)
        expect(refused).toMatch(/read \/home\/u\/\.config\/danxbot\/behavior-text\/\S+-tool\.before-\S+\.txt/)
        expect(refused).not.toMatch(/are loading/)
        await d.clock.settle()
        // the retold tool.before, and the call's own: the call ran, so its own tool.before is told beside its result
        expect(deliveredReports(d, 'tool.before')).toHaveLength(2)
        // the one that failed is still owed, and the retold one is not told again: only this call's own tool.before
        d.world.carrierWriteFailsFor = null
        const rest = said(await tool($))
        expect(rest).toMatch(/read \/home\/u\/\.config\/danxbot\/behavior-text\/\S+-tool\.after-\S+\.txt/)
        expect(rest.match(/-tool\.before-/g) ?? []).toHaveLength(1)
        expect((await tool($)).deny).toBeUndefined()
      })

      // CP-236: a moment read that keeps failing while the bundle is current leaves a hold no bundle answer drops: it reaches the hold line, and is reported once, with its end, when the moment is delivered
      test('a moment read that keeps failing while the bundle is current is held past the loading line, not dropped by each bundle answer: the hold line comes, and the hold is reported once, with its end, when the moment is delivered', async ($, on) => {
        const d = await started($, on)
        d.world.momentTexts.compaction = [momentText('Compacted.')]
        d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
        const first = await firstPrompt($, 'compact')
        expect(first.context.join('\n')).toMatch(/are loading/)
        // the plugin keeps asking for the bundle through the window; each unchanged answer must leave the hold in place
        const reads = d.world.bundleReads.length
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        expect(d.world.bundleReads.length).toBeGreaterThan(reads)
        const refused = said(await tool($))
        expect(refused).not.toMatch(/are loading/)
        expect(refused).toContain('the read of the compaction texts (GET /api/plan-sessions/me/role) answered 500')
        await d.clock.settle()
        expect(reports(d).filter(r => r.kind === 'hold')).toEqual([])
        d.world.momentOverride = undefined
        expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain('Compacted.')
        await d.clock.settle()
        const holdReports = reports(d).filter(r => r.kind === 'hold')
        expect(holdReports).toHaveLength(1)
        expect(holdReports[0]).toMatchObject({ reason: 'relay_broken', event: 'session.bind', agent_id: null })
        expect(typeof holdReports[0].ended_at).toBe('string')
        expect((await tool($)).deny).toBeUndefined()
        // the kit's relay does not stream, so a failed role read is the failed check for a change, as a failed role fetch is (`answerFailure`)
      })

      test('a moment text over its mechanism\'s cap whose file cannot be written was not delivered: the context is held, never told a warning in its place, and the moment is told once the file can be written', async ($, on) => {
        const d = await started($, on)
        // the bundle lists the mechanism with its cap; the start moment's text goes through it
        d.world.bundle.events['session.start'] = bundleEvent('session.start', [], { mechanism: SAVED, cap: 10_000 })
        d.world.momentTexts.start = [momentText('x'.repeat(12_000), { mechanism: SAVED })]
        d.world.carrierWriteFails = true
        const first = await firstPrompt($, 'startup')
        expect(first.context.join('\n')).toMatch(/loading/)
        // the hold line states why it holds; the text itself is not told, whole or cut, and no warning line stands in for it
        expect(first.context.join('\n')).not.toContain('x'.repeat(100))
        expect(first.context.join('\n')).not.toContain('Tell the person')
        d.world.carrierWriteFails = false
        await d.clock.advance(60 * MIN)
        const told = ((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')
        expect(told).toMatch(/It is \d+ characters: read \/home\/u\/\.config\/danxbot\/behavior-text\/\S+\.txt/)
        // the retry named the occurrence the first read did
        expect(new Set(d.world.momentReads.map(m => m.moment_id)).size).toBe(1)
      })
    })
  })
}
