import "./run-tests-with-npm-test.generated"
// CP-236 (AC 100239, 100240): every text a moment read answers is delivered, through the path a start's texts took: joined per mechanism within the mechanism's cap, in the answer's order, once, split when over the cap and
// told at the context's next hook when it passes what one delivery carries. Nothing is dropped by what the context was told, the plugin-only slots are filled from the markers the texts themselves carry, a moment makes no
// call-time read and reports no text it read, and a bundle that still serves an event's own attachments adds none beside the read's.
import { describe, expect } from 'claude-code/testing'

import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, deliveredReports, firstPrompt, momentText, retireSessionEvents, startSession } from './plan-kit'

const MOMENTS = [
  ['startup', 'start'],
  ['resume', 'resume'],
  ['compact', 'compaction'],
  ['clear', 'clear'],
] as const
const ROLE = (text: string) => ({ key: 'role', mechanism: 'plugin.context', frequency: 'every', text, chars: [...text].length, rules: [] })
const BOUND = (d: any, cap: number | undefined = 10_000) => (d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [], cap === undefined ? {} : { cap }))
// a text of `n` lines of 99 characters and a line break each, so a split has line breaks to cut at
const lines = (label: string, n: number): string => Array.from({ length: n }, (_, i) => `${label} ${String(i).padStart(6, '0')} ${'.'.repeat(80)}`).join('\n')
const sum = (c: readonly string[]) => c.reduce((n, x) => n + [...x].length, 0)
const tool = async ($: any) => ((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context as string[]
// the four kinds of text a moment's answer holds, each with its own key
const answerOf = (moment: string, mechanism = 'plugin.context') => [
  momentText(`${moment} own text`, { mechanism }),
  momentText(`${moment} plan text`, { key: 'plan_event_text', mechanism }),
  momentText(`${moment} requested endpoints`, { key: 'requested_endpoints', mechanism }),
  momentText(`${moment} open refs`, { key: 'open_refs', mechanism }),
]

for (const surface of SURFACES) {
  describe(`the texts a moment read answers on ${surface}`, () => {
    async function started($: any, on: any) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on)
      await startSession($, d, surface)
      return d
    }

    for (const [source, moment] of MOMENTS) {
      test(`a ${moment} tells every text of its answer, the call-time sections included, joined in the answer's order, once, on the next prompt`, async ($, on) => {
        const d = await started($, on)
        d.world.momentTexts[moment] = answerOf(moment)
        const first = await firstPrompt($, source)
        expect(first.startLines).toEqual([answerOf(moment).map(t => t.text).join('\n\n')])
        expect(((await $.prompt.submit({ text: 'again' })).context ?? []).filter((l: string) => l.startsWith(moment))).toEqual([])
        expect(await tool($)).toEqual([])
      })

      test(`a ${moment} that arrives mid-turn is told beside the next tool result, once`, async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        d.world.momentTexts[moment] = answerOf(moment)
        await $.classic.SessionStart({ source, cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
        expect(await tool($)).toEqual([answerOf(moment).map(t => t.text).join('\n\n')])
        expect(await tool($)).toEqual([])
      })
    }

    test('a plugin.prompt text of the answer is told the way a start told one, beside the plugin.context texts', async ($, on) => {
      const d = await started($, on)
      d.world.momentTexts.start = [momentText('context text'), momentText('prompt text', { mechanism: 'plugin.prompt' })]
      const first = await firstPrompt($, 'startup')
      expect(first.startLines).toEqual(['context text', 'prompt text'])
      expect(((await $.prompt.submit({ text: 'again' })).context ?? []).filter((l: string) => l.endsWith(' text'))).toEqual([])
    })

    test('a plugin.context text over the served cap arrives as consecutive entries each within it, in order and whole: no file is written and no pointer is told', async ($, on) => {
      const d = await started($, on)
      BOUND(d)
      const text = lines('MOMENT', 250)
      d.world.momentTexts.compaction = [momentText(text)]
      await firstPrompt($, 'startup')
      const first = await firstPrompt($, 'compact')
      const told = first.context.filter(c => c.startsWith('MOMENT'))
      expect(told.length).toBeGreaterThan(1)
      expect(told.every(c => [...c].length <= 10_000)).toBe(true)
      expect(told.join('')).toBe(text)
      expect(first.context.join('\n')).not.toMatch(/behavior-text/)
      expect(Object.keys(d.world.files).filter(f => f.includes('/behavior-text/'))).toEqual([])
    })

    test('a delivery over 132,000 characters keeps the rest and tells it at the context\'s next hook, in order, whole and never dropped', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      const role = lines('ROLE', 1_300)
      const moment = lines('MOMENT', 150)
      d.world.role = ROLE(role)
      d.world.momentTexts.compaction = [momentText(moment)]
      await firstPrompt($, 'startup')
      const first = await firstPrompt($, 'compact')
      expect(first.context.filter(c => c.startsWith('MOMENT')).join('')).toBe(moment)
      expect(first.context.some(c => c.startsWith('ROLE'))).toBe(false)
      const second = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      expect(second.filter(c => c.startsWith('ROLE')).join('')).toBe(role)
      expect(sum(second)).toBeLessThanOrEqual(132_000)
      expect((((await $.prompt.submit({ text: 'again' })).context ?? []) as string[]).some(c => c.startsWith('ROLE'))).toBe(false)
    })

    test('a moment text told by the previous moment is told again: two compactions in a row tell the same text twice, each once', async ($, on) => {
      const d = await started($, on)
      d.world.momentTexts.compaction = [momentText('Compacted.')]
      await firstPrompt($, 'startup')
      expect((await firstPrompt($, 'compact')).startLines).toEqual(['Compacted.'])
      expect((await firstPrompt($, 'compact')).startLines).toEqual(['Compacted.'])
      expect((((await $.prompt.submit({ text: 'again' })).context ?? []) as string[]).filter(l => l === 'Compacted.')).toEqual([])
    })

    test('a start whose text equals one already told in the context is told, and a key repeated inside one answer arrives both times', async ($, on) => {
      const d = await started($, on)
      d.world.momentTexts.start = [momentText('Same.'), momentText('Same.')]
      d.world.momentTexts.resume = [momentText('Same.')]
      expect((await firstPrompt($, 'startup')).startLines).toEqual(['Same.\n\nSame.'])
      expect((await firstPrompt($, 'resume')).startLines).toEqual(['Same.'])
    })

    describe('plugin-only slots', () => {
      test('a text whose markers name plugin-only slots arrives with each filled from the session; one the plugin cannot fill arrives as the line naming it, never blank and never the raw marker', async ($, on) => {
        const d = await started($, on)
        retireSessionEvents(d)
        d.world.momentTexts.compaction = [momentText('Owed: {{slot:owed_list}}. Plan: {{slot:plan_name}}. Cards: {{slot:card_list}}. At {{slot:clock_time}}. Other: {{slot:no_such_slot}}.')]
        await firstPrompt($, 'startup')
        const told = (await firstPrompt($, 'compact')).startLines?.join('\n') ?? ''
        expect(told).toContain('Owed: none.')
        expect(told).toContain('Plan: 50 Arms plugin.')
        expect(told).toContain('Cards: 1 open: DX-9')
        expect(told).toMatch(/At \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d/)
        expect(told).not.toContain('{{slot:')
        expect(told).toContain('[no_such_slot unavailable]')
        expect(told).not.toContain('Other: .')
      })
    })

    for (const [source, moment] of MOMENTS) {
      test(`a ${moment} makes no separate call-time read and reports no text it read`, async ($, on) => {
        const d = await started($, on)
        d.world.requestedEndpoints = momentText('Requested endpoints.', { key: 'requested_endpoints' })
        d.world.openRefs = momentText('Open refs.', { key: 'open_refs' })
        d.world.momentTexts[moment] = answerOf(moment)
        d.contextReads.length = 0
        const first = await firstPrompt($, source)
        await d.clock.settle()
        expect(d.world.requestedEndpointReads).toEqual([])
        // the policy bundle is read as at every start; no call-time section is read beside the moment's read
        expect(d.contextReads.filter((p: string) => p !== '/api/behavior-events/bundle')).toEqual([])
        expect(first.startLines).toEqual([`${moment} own text\n\n${moment} plan text\n\n${moment} requested endpoints\n\n${moment} open refs`])
        for (const event of ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear']) expect(deliveredReports(d, event)).toEqual([])
        const sent = d.world.deliveryReports.flatMap((r: any) => r.body.reports as any[])
        expect(sent.filter(r => r.kind === 'report_failed')).toEqual([])
        expect(sent.filter(r => JSON.stringify(r).includes(`${moment} own text`))).toEqual([])
        await d.clock.advance(5 * 60_000)
        expect(d.world.deliveryReports.flatMap((r: any) => r.body.reports as any[]).filter(r => r.kind === 'report_failed')).toEqual([])
      })
    }

    test('a bundle that still serves attachments on the four session events tells none of them: each moment delivers exactly the read\'s texts and reports no attachment of those events', async ($, on) => {
      const d = await started($, on)
      for (const event of ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear']) d.world.bundle.events[event] = bundleEvent(event, [`BUNDLE ${event}`], { id: 5000, reads: [] })
      for (const [, moment] of MOMENTS) d.world.momentTexts[moment] = [momentText(`${moment} read text`)]
      for (const [source, moment] of MOMENTS) {
        const first = await firstPrompt($, source)
        expect(first.startLines).toEqual([`${moment} read text`])
        expect(first.context.join('\n')).not.toContain('BUNDLE')
      }
      await d.clock.settle()
      for (const event of ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear']) expect(deliveredReports(d, event)).toEqual([])
    })

    test("a sub-agent's start and stop tell their bundle texts as before beside a moment", async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['Sub start.'], { id: 6000 })
      await firstPrompt($, 'startup')
      const r = await $.classic.SubagentStart({ agent_id: 'a1', agent_type: '50arms:worker-sonnet-high' })
      expect(r.additionalContext).toEqual(['Sub start.'])
    })
  })
}
