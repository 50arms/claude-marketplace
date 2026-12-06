import "./run-tests-with-npm-test.generated"
// CP-236 (AC 100238): at a session's start, resume, compaction and clear the plugin makes ONE role read that names the moment (`moment`) and its occurrence (`moment_id`), also when a connect reply already carried the role, and the role that
// read answers is the role the moment tells, never a second one. A start whose source maps to no moment (a fork) reads nothing. The stand-in role route (`plan-kit.tsx`) answers `{computed, moment_texts}` made up per case.
import { describe, expect } from 'claude-code/testing'

import { test, EVENT_TEXT, OWN_SESSION, SURFACES, bundleEvent, dashboard, deliveredReports, firstPrompt, momentText, startSession } from './plan-kit'

const ROLE = (text: string) => ({ key: 'role', mechanism: 'plugin.context', frequency: 'every', text, chars: [...text].length, rules: [{ ref: 'BPR-9', content_hash: 'e'.repeat(64) }] })
const BOUND = (d: any) => (d.world.bundle.events['session.bind'] = bundleEvent('session.bind', []))
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23', title: 'Tendai: PLAN-23 a plan' } as any
const envelope = (role: unknown) => JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'A plan' } }, ...(role === undefined ? {} : { role }) })
const ROLE_TEXT = 'Your role: work the plan.'
const told = (lines: string[] | undefined, text: string) => (lines ?? []).filter(l => l === text)

// what each source reads at, and the text the stand-in made up for that moment
const MOMENTS = [
  ['startup', 'start'],
  ['resume', 'resume'],
  ['compact', 'compaction'],
  ['clear', 'clear'],
] as const

for (const surface of SURFACES) {
  describe(`the role read at a moment on ${surface}`, () => {
    let connectReply = envelope(undefined)
    async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}) {
      connectReply = envelope(undefined)
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('tool.call', { tool: CONNECT.tool }, () => ({ result: {}, text: connectReply, isError: false }) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, options)
      BOUND(d)
      d.world.role = ROLE(ROLE_TEXT)
      for (const [, moment] of MOMENTS) d.world.momentTexts[moment] = [momentText(`The ${moment} moment text.`)]
      await startSession($, d, surface)
      return d
    }

    for (const [source, moment] of MOMENTS) {
      test(`a ${source} reads once with moment ${moment} and a moment id, and tells the moment's text with the role`, async ($, on) => {
        const d = await started($, on)
        const first = await firstPrompt($, source)
        await d.clock.settle()
        expect(d.world.momentReads).toEqual([{ moment, moment_id: expect.any(String), plugin_version: expect.any(String), reply_to_file: true }])
        expect(d.world.momentReads[0].moment_id.length).toBeGreaterThan(0)
        expect(first.startLines).toEqual([`The ${moment} moment text.`, ROLE_TEXT])
        expect(d.world.roleReads).toEqual([])
      })
    }

    test("a person's start (a startup the person opened) and the ready loop's fresh start both read as a start", async ($, on) => {
      const d = await started($, on, { stateSteps: true })
      await firstPrompt($, 'startup')
      // the ready loop's own /clear: the loop is resetting when the cleared conversation starts
      d.seedState('readyLoop', { phase: 'resetting', rejoining: false, told: null, agentName: null, agentBlockTold: null })
      await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: `${OWN_SESSION.session_id}-loop`, transcript_path: '/work/loop.jsonl' })
      await $.prompt.submit({ text: 'again' })
      await d.clock.settle()
      expect(d.world.momentReads.map(m => m.moment)).toEqual(['start', 'start'])
      expect(new Set(d.world.momentReads.map(m => m.moment_id)).size).toBe(2)
    })

    test('a start whose source maps to no moment reads nothing, tells nothing and reports nothing', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      await d.clock.settle()
      d.world.momentReads.length = 0
      const reported = deliveredReports(d, 'session.bind').length
      expect((await firstPrompt($, 'fork')).startLines).toBeUndefined()
      await d.clock.settle()
      expect(d.world.momentReads).toEqual([])
      expect(d.world.roleReads).toEqual([])
      expect(deliveredReports(d, 'session.bind')).toHaveLength(reported)
    })

    for (const [source, moment] of MOMENTS) {
      test(`a ${source} after a connect reply that carried the role still makes the moment read, exactly one, and no plain role read follows`, async ($, on) => {
        const d = await started($, on)
        connectReply = envelope({ computed: ROLE('Your role: from the connect reply.') })
        await $.tool.call(CONNECT)
        await d.clock.settle()
        d.world.momentReads.length = 0
        const first = await firstPrompt($, source)
        await d.clock.settle()
        expect(d.world.momentReads.map(m => m.moment)).toEqual([moment])
        expect(d.world.roleReads).toEqual([])
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        const result = (((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []) as string[]
        expect(d.world.roleReads).toEqual([])
        expect(d.world.momentReads).toHaveLength(1)
        // the role is told once across the moment's delivery and what follows
        const all = [...(first.context ?? []), ...next, ...result]
        expect(all.filter(l => l.startsWith('Your role')).length).toBeLessThanOrEqual(1)
      })
    }

    test('the role a moment read answers is told once with the moment texts, in an entry of its own: the next prompt and tool result tell no second role and make no role read', async ($, on) => {
      const d = await started($, on)
      const first = await firstPrompt($, 'startup')
      expect(first.startLines).toEqual(['The start moment text.', ROLE_TEXT])
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      const result = (((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []) as string[]
      expect(told(next, ROLE_TEXT)).toEqual([])
      expect(told(result, ROLE_TEXT)).toEqual([])
      expect(d.world.roleReads).toEqual([])
      expect(d.world.momentReads).toHaveLength(1)
    })

    test('a plain role read from a concurrent hook tells the role once: the moment read claims the role key first', async ($, on) => {
      const d = await started($, on)
      await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      const [prompt, result] = await Promise.all([$.prompt.submit({ text: 'a' }), $.tool.call({ tool: 'Bash', command: 'ls' } as any)])
      await d.clock.settle()
      const all = [...((prompt.context ?? []) as string[]), ...(((result as any).context ?? []) as string[])]
      expect(told(all, ROLE_TEXT)).toHaveLength(1)
      expect(d.world.roleReads).toEqual([])
      expect(d.world.momentReads).toHaveLength(1)
    })

    test('a role read with no moment is made at a change of plan, and the role is told again after a compaction', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.planId = 24
      d.world.role = ROLE('Your role: plan 24.')
      await startSession($, d, surface)
      await d.clock.settle()
      const changed = ((await $.prompt.submit({ text: 'changed' })).context ?? []) as string[]
      expect(told(changed, 'Your role: plan 24.')).toHaveLength(1)
      expect(d.world.roleReads).toHaveLength(1)
      expect(d.world.momentReads.map(m => m.moment)).toEqual(['start'])
      const compacted = await firstPrompt($, 'compact')
      expect(told(compacted.context, 'Your role: plan 24.')).toHaveLength(1)
      expect(d.world.momentReads.map(m => m.moment)).toEqual(['start', 'compaction'])
    })

    test('the kit tells the default texts of a moment the case made none up for', async ($, on) => {
      const d = await started($, on)
      delete d.world.momentTexts.resume
      expect((await firstPrompt($, 'resume')).startLines).toEqual([EVENT_TEXT('session_resume'), ROLE_TEXT])
    })
  })
}
