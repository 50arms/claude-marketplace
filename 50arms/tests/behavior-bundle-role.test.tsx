import "./run-tests-with-npm-test.generated"
// The role told from session.bind, over the policy bundle: read, split over entries, held, retold.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { tool, holdsNow, reports, starterOn } from './behavior-bundle-kit'
import { test, EVENT_TEXT, PLUGIN_VERSION, SURFACES, bundleEvent, deliveredReports, firstPrompt, momentText, startSession, said } from './plan-kit'

for (const surface of SURFACES) {
  describe(`the role over the policy bundle on ${surface}`, () => {
    const started = starterOn(surface)

    describe('the role from session.bind', () => {
      const ROLE = (text = 'Your role: work the card.') => ({ key: 'role', mechanism: 'plugin.context', frequency: 'every', text, chars: text.length, rules: [{ ref: 'BPR-9', content_hash: 'e'.repeat(64) }] })
      const BOUND = (d: any) => (d.world.bundle.events['session.bind'] = bundleEvent('session.bind', []))
      const roleTold = (c: string[]) => c.filter(x => x.includes('Your role'))

      test('the role is fetched as a file when session.bind is told and delivered as an entry of its own, once per role, never joined with an event text', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        const first = await firstPrompt($, 'startup')
        expect(roleTold(first.context)).toEqual(['Your role: work the card.'])
        expect(first.context.some(c => c.includes('Your role') && c.includes(EVENT_TEXT('session_start')))).toBe(false)
        // CP-236: the start's one role read is the one made at the start moment
        expect(d.world.momentReads.map(m => m.moment)).toEqual(['start'])
        expect(d.world.roleReads).toEqual([])
        expect(d.world.repliedAsFile).toContain('/api/plan-sessions/me/role')
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(roleTold(next)).toEqual([])
        expect(d.world.momentReads).toHaveLength(1)
        expect(d.world.roleReads).toEqual([])
        await d.clock.settle()
        expect(deliveredReports(d, 'session.bind').map(r => r.attachment_ids)).toEqual([[]])
      })

      test('a null answer (a session on neither a plan nor a card) delivers nothing and holds nothing', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = null
        const first = await firstPrompt($, 'startup')
        expect(roleTold(first.context)).toEqual([])
        expect((await tool($)).deny).toBeUndefined()
      })

      test('a role over the entry cap is delivered as consecutive entries within it, never as a pointer to a file (CP-197)', async ($, on) => {
        const d = await started($, on)
        d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [], { cap: 10_000 })
        const big = `Your role: ${'work. '.repeat(3_000)}`
        d.world.role = ROLE(big)
        const first = await firstPrompt($, 'startup')
        const at = first.context.findIndex(c => c.startsWith('Your role'))
        const pieces = first.context.slice(at, at + 2)
        expect(pieces.every(c => [...c].length <= 10_000)).toBe(true)
        expect(pieces.join('')).toBe(big)
        expect(first.context.join(' ')).not.toMatch(/behavior-text/)
      })

      test('a body whose sha256 differs from the one the answer names is a failed fetch: the context is held and the role is told once it can be fetched', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        await firstPrompt($, 'startup')
        d.world.replySha256 = 'f'.repeat(64)
        const compacted = await firstPrompt($, 'compact')
        expect(roleTold(compacted.context)).toEqual([])
        expect(compacted.context.join('\n')).toMatch(/loading/)
        d.world.replySha256 = undefined
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        const refused = said(await tool($))
        expect(refused).toContain('\n\nYour role: work the card.')
      })

      test('a failed fetch holds the main conversation: the next tool call runs, is told the hold line and fetches again, a prompt text told meanwhile leaves the hold, and the retold role ends it and is not told again', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        const first = await firstPrompt($, 'startup')
        expect(first.context.join('\n')).toMatch(/are loading/)
        expect(roleTold(first.context)).toEqual([])
        // a prompt text delivered meanwhile does not end the hold, and no plain role read starts from the prompt: the owed start moment's read tells the role
        const between = (await $.prompt.submit({ text: 'again' })).context as string[] | undefined
        expect(roleTold(between ?? [])).toEqual([])
        expect(d.world.roleReads).toEqual([])
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        const refused = said(await tool($))
        expect(refused).toContain('could not deliver this agent its instructions')
        d.world.roleOverride = undefined
        const arrived = said(await tool($))
        expect(arrived).toMatch(/have arrived/)
        expect(arrived).toContain('\n\nYour role: work the card.')
        expect((await tool($)).deny).toBeUndefined()
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(roleTold(next)).toEqual([])
        await d.clock.settle()
        expect(reports(d).filter(r => r.kind === 'hold').map(r => r.event)).toEqual(['session.bind'])
      })

      test('a role route that answers 426 holds the context with the plugin version to update to', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        d.world.roleOverride = { status: 426, body: { plugin: { need: '9.9.9' } } }
        await firstPrompt($, 'startup')
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        expect(said(await tool($))).toContain('9.9.9')
      })

      test('the role is told again after a compaction, and not on the next prompt for the same key', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        d.world.momentTexts.compaction = [momentText('Compacted.')]
        await firstPrompt($, 'startup')
        expect(d.world.momentReads).toHaveLength(1)
        const compacted = await firstPrompt($, 'compact')
        expect(roleTold(compacted.context)).toEqual(['Your role: work the card.'])
        // CP-236: the compaction's role read is the one made at the compaction moment
        expect(d.world.momentReads.map(m => m.moment)).toEqual(['start', 'compaction'])
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(roleTold(next)).toEqual([])
        expect(d.world.momentReads).toHaveLength(2)
        expect(d.world.roleReads).toEqual([])
      })

      test('a change of plan fetches the role again and tells it once', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        await firstPrompt($, 'startup')
        expect(d.world.momentReads).toHaveLength(1)
        expect(d.world.roleReads).toEqual([])
        d.world.planId = 24
        d.world.role = ROLE('Your role: plan 24.')
        await startSession($, d, surface)
        await d.clock.settle()
        const changed = (((await $.prompt.submit({ text: 'changed' })).context ?? []) as string[])
        expect(roleTold(changed)).toEqual(['Your role: plan 24.'])
        // CP-236: a change of what the session holds reads the role with no moment (the kit lists such reads apart from the moment reads)
        expect(d.world.roleReads).toEqual([{ plugin_version: PLUGIN_VERSION, reply_to_file: true }])
        expect(d.world.momentReads).toHaveLength(1)
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(roleTold(next)).toEqual([])
        expect(d.world.roleReads).toHaveLength(1)
      })

      test('a clear tells the role again, and the next prompt for the same key does not', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        d.world.momentTexts.clear = [momentText('Cleared.')]
        await firstPrompt($, 'startup')
        const cleared = await firstPrompt($, 'clear')
        expect(roleTold(cleared.context)).toEqual(['Your role: work the card.'])
        expect(d.world.momentReads.map(m => m.moment)).toEqual(['start', 'clear'])
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(roleTold(next)).toEqual([])
        expect(d.world.momentReads).toHaveLength(2)
        expect(d.world.roleReads).toEqual([])
      })

      test('a key that changed, failed and came back before the next tool call: the role counts as not told, so the retell reads and tells it once and ends the hold', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        await firstPrompt($, 'startup')
        d.world.planId = 24
        d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        await startSession($, d, surface)
        await d.clock.settle()
        await $.prompt.submit({ text: 'changed' })
        expect(holdsNow(d)).toEqual(['main'])
        d.world.planId = 23
        d.world.roleOverride = undefined
        await startSession($, d, surface)
        await d.clock.settle()
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        const reads = d.world.roleReads.length
        expect(said(await tool($))).toContain('Your role: work the card.')
        expect(holdsNow(d)).toEqual([])
        expect(said(await tool($))).not.toContain('Your role')
        expect(d.world.roleReads).toHaveLength(reads + 1)
      })

      test('a retell racing a prompt fetches and tells the role once', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        await firstPrompt($, 'startup')
        d.world.roleOverride = undefined
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        const reads = d.world.momentReads.length
        const [refused, prompted] = await Promise.all([tool($), $.prompt.submit({ text: 'together' })])
        const told = [said(refused), ...((prompted.context ?? []) as string[])]
        expect(told.filter(c => c.includes('Your role: work the card.'))).toHaveLength(1)
        // CP-236: the owed start moment is read once more, by whichever hook took it, and no plain role read is made beside it
        expect(d.world.momentReads).toHaveLength(reads + 1)
        expect(d.world.roleReads).toEqual([])
      })

      test('a role read that fails names that read in the hold line, never the bundle fetch: the read of a moment, and the role fetch at a change of what the session holds', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        d.world.roleOverride = { status: 500, body: { error: 'role boom' } }
        await firstPrompt($, 'startup')
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        const refused = said(await tool($))
        expect(refused).toContain('the read of the start texts (GET /api/plan-sessions/me/role) answered 500')
        expect(refused).not.toContain('bundle fetch')
        d.world.roleOverride = undefined
        await tool($)
        d.world.roleOverride = { status: 500, body: { error: 'role boom' } }
        d.world.planId = 24
        await startSession($, d, surface)
        await d.clock.settle()
        await $.prompt.submit({ text: 'changed' })
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        expect(said(await tool($))).toContain('the role fetch (GET /api/plan-sessions/me/role) answered 500')
      })

      test('two hooks landing together fetch and tell the role once', async ($, on) => {
        const d = await started($, on)
        BOUND(d)
        d.world.role = ROLE()
        const [a, b] = await Promise.all([$.prompt.submit({ text: 'one' }), $.prompt.submit({ text: 'two' })])
        const told = [...((a.context ?? []) as string[]), ...((b.context ?? []) as string[])]
        expect(roleTold(told)).toEqual(['Your role: work the card.'])
        expect(d.world.roleReads).toHaveLength(1)
      })
    })
  })
}
