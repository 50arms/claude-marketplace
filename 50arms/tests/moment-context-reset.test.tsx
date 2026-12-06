import "./run-tests-with-npm-test.generated"
// CP-236 (AC 100242, 100336): a compaction or a clear moment starts the main conversation again BEFORE anything of the moment is delivered: a once-per-session text of any other event is told again, the role is told again and a
// role kept waiting for the next hook is dropped, and the sub-agents' own told lists are left alone. A start and a resume do none of this. A moment read that fails undoes the reset, so what was told stays told while the
// context is held, and the retry makes it once.
import { describe, expect } from 'claude-code/testing'

import { test, SURFACES, bundleEvent, dashboard, firstPrompt, momentText, startSession } from './plan-kit'

const MIN = 60_000
const ROLE_TEXT = 'Your role: work the plan.'
const ROLE = (text: string) => ({ key: 'role', mechanism: 'plugin.context', frequency: 'every', text, chars: [...text].length, rules: [] })
const SUB = { agent_id: 'a1', agent_type: '50arms:worker-sonnet-high' }
// a text of `n` lines of 99 characters and a line break each, so a split has line breaks to cut at
const lines = (label: string, n: number): string => Array.from({ length: n }, (_, i) => `${label} ${String(i).padStart(6, '0')} ${'.'.repeat(80)}`).join('\n')
const bash = async ($: any): Promise<string[]> => (((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []) as string[]
const read = async ($: any): Promise<string[]> => (((await $.tool.call({ tool: 'Read', path: '/work/a.ts' } as any)) as any).context ?? []) as string[]
const said = (r: any): string => [...(typeof r?.deny === 'string' ? [r.deny] : []), ...((r?.context ?? []) as string[])].join('\n\n')
const count = (lines: string[], text: string) => lines.filter(l => l.includes(text)).length

// the ways the main conversation starts again: a compaction, a clear, and a compaction by clear (the plugin's own /clear for a session that still held work)
const AGAIN = [
  ['a compaction', { source: 'compact' }, 'compaction'],
  ['a clear', { source: 'clear' }, 'clear'],
  ['a compaction by clear', { source: 'clear', compactionClear: true }, 'clear'],
] as const

for (const surface of SURFACES) {
  describe(`the context a moment starts again on ${surface}`, () => {
    async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, { stateSteps: true, ...options })
      d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['Once.'], { id: 310, frequency: 'once_per_session' })
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['Mantra.'], { id: 300, frequency: 'once_per_session' })
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [])
      d.world.role = ROLE(ROLE_TEXT)
      await startSession($, d, surface)
      return d
    }
    // the engine's own start of the conversation the moment is made for; a compaction by clear is the plugin's own start state (`compactionClear`)
    async function begin($: any, d: any, start: Record<string, unknown>) {
      const { compactionClear, ...source } = start
      if (compactionClear === true) d.seedState('pendingStart', { sessionId: 'sess-own', source: 'clear', transcriptPath: '/work/main.jsonl', predecessorId: null, momentId: 'kept-by-clear', compactionClear: true })
      return firstPrompt($, source.source as string)
    }

    for (const [label, start, moment] of AGAIN) {
      test(`${label} tells a once-per-session text again, tells the role again, and leaves a sub-agent's told list alone`, async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        expect(count(await bash($), 'Once.')).toBe(1)
        expect(count(await bash($), 'Once.')).toBe(0)
        expect((await $.classic.SubagentStart(SUB)).additionalContext).toEqual(['Mantra.'])
        d.world.momentTexts[moment] = [momentText(`${moment} text`)]
        const first = await begin($, d, start)
        expect(first.context).toContain(ROLE_TEXT)
        expect(count(await bash($), 'Once.')).toBe(1)
        expect(count(await bash($), 'Once.')).toBe(0)
        // the sub-agent's context is its own: it was told its once-per-session text before and is not told it again
        expect((await $.classic.SubagentStart(SUB)).additionalContext).toBeUndefined()
        expect(d.world.momentReads.map((m: any) => m.moment)).toEqual(['start', moment])
      })
    }

    for (const [label, source] of [['a start', 'startup'], ['a resume', 'resume']] as const) {
      test(`${label} does none of it: what was told stays told, the role is told once`, async ($, on) => {
        const d = await started($, on)
        const first = await firstPrompt($, 'startup')
        expect(first.context).toContain(ROLE_TEXT)
        expect(count(await bash($), 'Once.')).toBe(1)
        const again = await firstPrompt($, source)
        expect(again.context).not.toContain(ROLE_TEXT)
        expect(count(await bash($), 'Once.')).toBe(0)
      })
    }

    test("a role kept waiting for the context's next hook is dropped by the next compaction: the role is told afresh and whole, once", async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [], { cap: 99_000 })
      const role = lines('ROLE', 1_300)
      d.world.role = ROLE(role)
      d.world.momentTexts.start = [momentText(lines('START', 150))]
      // the start's text and the role together pass what one delivery carries: the role waits for the next hook
      const first = await firstPrompt($, 'startup')
      expect(first.context.some(c => c.startsWith('ROLE'))).toBe(false)
      // a compaction before that hook: the kept role is dropped, and the compaction's read tells it afresh
      d.world.momentTexts.compaction = [momentText('Compacted.')]
      const compacted = await firstPrompt($, 'compact')
      const after = [...compacted.context, ...(((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]), ...(await bash($))]
      expect(after.filter(c => c.startsWith('ROLE')).join('')).toBe(role)
    })

    describe('a read that fails', () => {
      test('undoes the reset: what was told before stays told while the context is held, a text told in the held window is told once there, and the retry makes the reset once', async ($, on) => {
        const d = await started($, on)
        d.world.bundle.events['tool.before'] = bundleEvent('tool.before', ['Late.'], { id: 311, frequency: 'once_per_session', matcher: { tool_name: 'Read' } })
        await firstPrompt($, 'startup')
        expect(count(await bash($), 'Once.')).toBe(1)
        d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
        const held = await firstPrompt($, 'compact')
        expect(held.context.join('\n')).toMatch(/loading/)
        // the told list is what it was before the moment: the text told before the compaction is not told again while the context is held
        expect(count(await bash($), 'Once.')).toBe(0)
        // a text told in the held window is told once there
        expect(count(await read($), 'Late.')).toBe(1)
        expect(count(await read($), 'Late.')).toBe(0)
        d.world.momentOverride = undefined
        await d.clock.advance(MIN)
        // the retry succeeds: the reset is made once, and each once-per-session text is told again exactly once afterwards
        const arrived = said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any))
        expect(arrived.split('Once.').length - 1).toBe(1)
        expect(count(await bash($), 'Once.')).toBe(0)
        expect(count(await read($), 'Late.')).toBe(1)
        expect(count(await read($), 'Late.')).toBe(0)
        // every try at the compaction names its one occurrence, which the dashboard recorded once
        expect(new Set(d.world.momentReads.filter((m: any) => m.moment === 'compaction').map((m: any) => m.moment_id)).size).toBe(1)
        expect(d.world.momentsRecorded.filter((m: any) => m.moment === 'compaction')).toHaveLength(1)
      })
    })
  })
}
