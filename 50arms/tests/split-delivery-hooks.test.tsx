import "./run-tests-with-npm-test.generated"
// CP-197 (RULE-11), written first: a text the plugin context mechanism carries over its per-entry cap is split into consecutive entries (no file, no pointer), the entries one hook returns stay within what one delivery carries
// (132,000, EV-455 round 2 on DX-8589) with the overflow told by the next hook, the role is never put in one delivery with other texts when together they would pass it, a connect reply that carries the role whole counts
// as the role told, and a text no delivery can carry is told once and reported, never held. The kit's stand-in dashboard is `plan-kit.tsx`.
import { describe, expect } from 'claude-code/testing'

import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, firstPrompt, startSession } from './plan-kit'

const ROLE = (text: string) => ({ key: 'role', mechanism: 'plugin.context', frequency: 'every', text, chars: [...text].length, rules: [] })
const BOUND = (d: any, cap: number | undefined = 10_000) => (d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [], cap === undefined ? {} : { cap }))
// a text of `lines` lines of 99 characters and a line break each, so a split has line breaks to cut at
const lines = (label: string, n: number): string => Array.from({ length: n }, (_, i) => `${label} ${String(i).padStart(6, '0')} ${'.'.repeat(80)}`).join('\n')
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23', title: 'Tendai: PLAN-23 a plan' } as any
// the MCP's connect reply: the envelope with the role beside `body` (DX-8589 connectReplyWithRole)
const envelope = (role: unknown, planId = 23) => JSON.stringify({ ok: true, status: 200, body: { session: { planId, planName: 'A plan' } }, ...(role === undefined ? {} : { role }) })
// a connect to a plan other than the one the stored view names (the kit's session is on PLAN-23), so the view differs from what the reply names until a refresh lands
const MOVE = { ...CONNECT, target: 'PLAN-24' } as any

for (const surface of SURFACES) {
  describe(`split delivery on ${surface}`, () => {
    // what the model's own connect answers: set by a test before its call
    let connectReply = envelope(undefined)
    async function started($: any, on: any) {
      connectReply = envelope(undefined)
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('classic.Stop', () => ({}) as any)
      on('tool.call', { tool: CONNECT.tool }, () => ({ result: {}, text: connectReply, isError: false }) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on)
      await startSession($, d, surface)
      return d
    }

    test('a role over the per-entry cap the bundle serves arrives as consecutive entries each within it, in order and whole: no file is written and no pointer is told', async ($, on) => {
      const d = await started($, on)
      BOUND(d)
      const role = lines('ROLE', 1_200)
      d.world.role = ROLE(role)
      const first = await firstPrompt($, 'startup')
      expect(first.context.every(c => [...c].length <= 10_000)).toBe(true)
      const told = first.context.filter(c => /^ROLE \d{6} /.test(c))
      expect(told.join('')).toBe(role)
      expect(told.length).toBeGreaterThan(1)
      expect(first.context.join('\n')).not.toMatch(/read \/home\/u\/\.config\/danxbot\/behavior-text/)
      expect(Object.keys(d.world.files).filter(f => f.includes('/behavior-text/'))).toEqual([])
    })

    test('a role the served cap lets through whole (99,000) is one entry', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      const role = lines('ROLE', 800)
      d.world.role = ROLE(role)
      const first = await firstPrompt($, 'startup')
      expect(first.context.filter(c => c.startsWith('ROLE'))).toEqual([role])
    })

    test('after a compaction, texts and a role that together pass 132,000 arrive as two deliveries, the role alone in its own', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      const role = lines('ROLE', 1_300)
      const compacted = lines('COMPACTED', 150)
      d.world.role = ROLE(role)
      d.world.bundle.events['session.after_compaction'] = bundleEvent('session.after_compaction', [compacted], { id: 330 })
      await firstPrompt($, 'startup')
      const first = await firstPrompt($, 'compact')
      const sum = (c: string[]) => c.reduce((n, x) => n + [...x].length, 0)
      expect(first.context.filter(c => c.startsWith('COMPACTED')).join('')).toBe(compacted)
      expect(first.context.some(c => c.startsWith('ROLE'))).toBe(false)
      expect(sum(first.context) + [...role].length).toBeGreaterThan(132_000)
      // the next hook tells the role, whole and in order; nothing it tells passes the bound
      const second = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      expect(second.filter(c => c.startsWith('ROLE')).join('')).toBe(role)
      expect(sum(second)).toBeLessThanOrEqual(132_000)
      // and it is told once
      const third = ((await $.prompt.submit({ text: 'again' })).context ?? []) as string[]
      expect(third.some(c => c.startsWith('ROLE'))).toBe(false)
      expect(d.world.roleReads).toHaveLength(2)
    })

    test('the same on a tool result: the overflow is told by the context\'s next tool call, in order and whole', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      const role = lines('ROLE', 1_300)
      const compacted = lines('COMPACTED', 150)
      d.world.role = ROLE(role)
      d.world.bundle.events['session.after_compaction'] = bundleEvent('session.after_compaction', [compacted], { id: 330 })
      await firstPrompt($, 'startup')
      await $.classic.SessionStart({ source: 'compact', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      const first = (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
      expect((first.context ?? []).filter((c: string) => c.startsWith('ROLE'))).toEqual([])
      const second = (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
      expect((second.context ?? []).filter((c: string) => c.startsWith('ROLE')).join('')).toBe(role)
    })

    test('a connect reply that carries the role whole counts as the role told: no role is told beside it or on the next hook, and none is fetched', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      d.world.role = ROLE('ROLE from the role route.')
      const role = lines('ROLE', 20)
      connectReply = envelope({ computed: ROLE(role) })
      const connected = (await $.tool.call(CONNECT)) as any
      expect(((connected.context ?? []) as string[]).some(c => c.startsWith('ROLE'))).toBe(false)
      await d.clock.settle()
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      expect(next.some(c => c.startsWith('ROLE'))).toBe(false)
      const later = (((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []) as string[]
      expect(later.some(c => c.startsWith('ROLE'))).toBe(false)
      expect(d.world.roleReads).toEqual([])
    })

    test('a connect that names another plan than the stored view: the next hooks run before the refresh lands (no settle) and tell no role, fetch none and leave the other texts for the next hook', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      d.world.role = ROLE('ROLE from the role route.')
      connectReply = envelope({ computed: ROLE(lines('ROLE', 20)) }, 24)
      const connected = (await $.tool.call(MOVE)) as any
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      const later = (((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []) as string[]
      expect([...(connected.context ?? []), ...next, ...later].some((c: string) => c.startsWith('ROLE'))).toBe(false)
      expect(d.world.roleReads).toEqual([])
    })

    test('a connect that names another plan than the stored view, whose refresh fails: no hook tells or fetches the role, now or later', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      d.world.role = ROLE('ROLE from the role route.')
      d.failList(true)
      connectReply = envelope({ computed: ROLE(lines('ROLE', 20)) }, 24)
      await $.tool.call(MOVE)
      await d.clock.settle()
      for (let n = 0; n < 3; n++) {
        const next = ((await $.prompt.submit({ text: `next ${n}` })).context ?? []) as string[]
        expect(next.some(c => c.startsWith('ROLE'))).toBe(false)
        expect((((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []).some((c: string) => c.startsWith('ROLE'))).toBe(false)
      }
      expect(d.world.roleReads).toEqual([])
    })

    test('a connect whose reply has no role, to another plan than the view names, tells the role once for the plan it named, not again when the view changes', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      d.world.role = ROLE('ROLE from the role route.')
      connectReply = envelope(undefined, 24)
      const connected = (await $.tool.call(MOVE)) as any
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      expect([...(connected.context ?? []), ...next].filter((c: string) => c.startsWith('ROLE'))).toEqual(['ROLE from the role route.'])
      d.world.planId = 24
      await d.clock.advance(120_000)
      const after = ((await $.prompt.submit({ text: 'after' })).context ?? []) as string[]
      expect(after.some(c => c.startsWith('ROLE'))).toBe(false)
      expect(d.world.roleReads).toHaveLength(1)
    })

    test('a compaction replaces the conversation: the texts the old one still waited to be told are not told into the new one, and its role is told once', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      const role = lines('ROLE', 1_300)
      d.world.role = ROLE(role)
      d.world.bundle.events['session.after_compaction'] = bundleEvent('session.after_compaction', [lines('COMPACTED', 150)], { id: 330 })
      await firstPrompt($, 'startup')
      const first = await firstPrompt($, 'compact')
      expect(first.context.some(c => c.startsWith('ROLE'))).toBe(false)
      // a second compaction before the role was told: the kept role belongs to the conversation that is gone
      await firstPrompt($, 'compact')
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      expect(next.filter(c => c.startsWith('ROLE')).join('')).toBe(role)
      const again = ((await $.prompt.submit({ text: 'again' })).context ?? []) as string[]
      expect(again.some(c => c.startsWith('ROLE'))).toBe(false)
    })

    test('a connect reply whose role is cut short is no role told: the next hook tells it as always', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      d.world.role = ROLE('ROLE from the role route.')
      connectReply = envelope({ computed: { ...ROLE('ROLE cut'), chars: 5_000 } })
      const connected = (await $.tool.call(CONNECT)) as any
      await d.clock.settle()
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      // told once, by the ordinary path (beside the connect result or on the next hook), and fetched from the role route
      expect([...(connected.context ?? []), ...next].filter((c: string) => c.startsWith('ROLE'))).toEqual(['ROLE from the role route.'])
      expect(d.world.roleReads).toHaveLength(1)
    })

    test('a role alone over 132,000 is told once as a line saying so and reported to the person: the session keeps working and nothing is held', async ($, on) => {
      const d = await started($, on)
      BOUND(d, 99_000)
      d.world.role = ROLE(lines('ROLE', 1_500))
      const first = await firstPrompt($, 'startup')
      const said = first.context.filter(c => c.includes('more than the 132000'))
      expect(said).toHaveLength(1)
      expect(said[0]).toContain('Tell the person')
      expect(first.context.some(c => c.startsWith('ROLE'))).toBe(false)
      expect(d.toasts.filter(t => t.includes('was not delivered'))).toHaveLength(1)
      expect(first.context.join('\n')).not.toMatch(/are loading/)
      expect(((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).deny).toBeUndefined()
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      expect(next.some(c => c.includes('more than the 132000'))).toBe(false)
      expect(d.world.roleReads).toHaveLength(1)
    })
  })
}
