import "./run-tests-with-npm-test.generated"
// CP-236 (AC 100238, 100916, 100918; code-architecture round 4): one occurrence of a moment is in one place at a time (waiting to be told, being told by one hook, owed, or told), and from the moment it happens until it is told no other
// hook reads the role by itself. The role and the policy parts are counted told under what the dashboard's session row says the session holds. Every case runs with no `prompt.submit` text, as production has none: such a text gives a
// prompt reads of its own, which hid the gap between taking a start and claiming its role.
import { describe, expect } from 'claude-code/testing'

import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, firstPrompt, forceRefresh, momentText, startSession, SESSION_MOMENTS, roleEntry } from './plan-kit'

const MIN = 60_000
const ROLE_TEXT = 'Your role: work the plan.'
const PART_TEXT = 'The policies of the card.'
const contextOf = (r: any): string[] => (r?.context ?? []) as string[]
const tool = ($: any) => $.tool.call({ tool: 'Bash', command: 'ls' } as any)
const prompt = ($: any) => $.prompt.submit({ text: 'go' })
const start = ($: any, source: string) => $.classic.SessionStart({ source, cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
const gate = () => {
  let release!: () => void
  const until = new Promise<void>(r => (release = r))
  return { until, release }
}

for (const surface of SURFACES) {
  describe(`one owner of a moment and its role on ${surface}`, () => {
    const answersRole = (d: any, holds: boolean) => {
      d.world.role = holds ? roleEntry(ROLE_TEXT) : null
      d.world.cardPolicies = holds ? [{ ...roleEntry(PART_TEXT), key: 'card_policies' }] : []
    }
    // `prepare` sets the stand-in dashboard before the session starts
    async function started($: any, on: any, prepare: (d: any) => void = () => {}) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.PreCompact', () => ({}) as any)
      on('session.compact', async () => ({ messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d: any = dashboard(on, { stateSteps: true })
      d.world.bundle.events['prompt.submit'] = bundleEvent('prompt.submit', [])
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [])
      answersRole(d, true)
      for (const [, moment] of SESSION_MOMENTS) d.world.momentTexts[moment] = [momentText(`${moment} moment text`)]
      prepare(d)
      await startSession($, d, surface)
      return d
    }
    // how often the moment's text, the role and the policy part were told, and the role reads made: those naming the moment and those naming none
    const seen = (d: any, lines: string[], moment: string) => {
      const count = (text: string) => lines.join('\n').split(text).length - 1
      return { text: count(`${moment} moment text`), role: count(ROLE_TEXT), part: count(PART_TEXT), momentReads: d.world.momentReads.filter((m: any) => m.moment === moment).length, plainReads: d.world.roleReads.length }
    }
    const ONCE = { text: 1, role: 1, part: 1, momentReads: 1, plainReads: 0 }

    for (const [source, moment] of [['startup', 'start'], ['compact', 'compaction']] as const) {
      test(`prompts and tool results landing together at a ${moment} make the one role read of the moment, and the role is told once`, async ($, on) => {
        const d = await started($, on)
        if (source !== 'startup') await firstPrompt($, 'startup')
        // the hook that takes the start reads the session first, and only then claims the role: the others run meanwhile
        d.world.contextDelayMs = 500
        await start($, source)
        const landing = Promise.all([prompt($), tool($), tool($), prompt($)])
        await d.clock.advance(2_000)
        expect(seen(d, (await landing).flatMap(contextOf), moment)).toEqual(ONCE)
      })
    }

    test('tool results landing together on an owed compaction make the one role read of its retry: the hook that took it owns the role before it claims it', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      await firstPrompt($, 'compact')
      d.world.momentOverride = undefined
      await d.clock.advance(MIN)
      // the owed moment is taken, and the write of its role claim is on its way while the other hooks run
      d.beforeWriteWhere('behavior', (v: any) => typeof v?.roleTold === 'string', () => d.clock.sleep(500))
      const landing = Promise.all([tool($), tool($), tool($)])
      await d.clock.advance(2_000)
      expect(seen(d, (await landing).flatMap(contextOf), 'compaction')).toEqual({ ...ONCE, momentReads: 2 })
    })

    // the order that lost the role: the session holds nothing until the plugin has reconnected it, so a role read made meanwhile answers none
    test('a prompt landing while the plugin reconnects a cleared session reads no role: the moment read after the reconnect tells it once', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.relay.promptContexts.length = 0
      d.world.localRecord = false
      d.world.planId = null
      answersRole(d, false)
      d.seedState('compactionClear', ['PLAN-23'])
      const connect = gate()
      const reached = new Promise<void>(atConnect => (d.world.connectHold = { reached: atConnect, until: connect.until }))
      await start($, 'clear')
      await reached
      await prompt($)
      answersRole(d, true)
      connect.release()
      await d.clock.settle()
      const later = [...contextOf(await tool($)), ...contextOf(await tool($))]
      await prompt($)
      expect(seen(d, [...d.relay.submitted, ...d.relay.promptContexts, ...later], 'clear')).toEqual(ONCE)
    })

    for (const [held, holds] of [
      ['a plan', (until: Promise<void>) => ({ planReadHold: until })],
      ['a card', (until: Promise<void>) => ({ planId: null, card: { id: 'DX-5', title: 'the card' }, cardReadHold: until })],
    ] as const) {
      test(`a resumed session on ${held} whose first prompt arrives before the first load landed is told its role and its policies once`, async ($, on) => {
        const load = gate()
        const d = await started($, on, d => void Object.assign(d.world, holds(load.until)))
        const first = (await firstPrompt($, 'resume')).context
        load.release()
        await d.clock.settle()
        expect(seen(d, [...first, ...contextOf(await tool($)), ...contextOf(await tool($)), ...contextOf(await prompt($))], 'resume')).toEqual(ONCE)
      })
    }

    test("a hook landing while the load of a sign-in lands reads no role by itself: the start the conversation was owed waits before the session shows signed in", async ($, on) => {
      const d = await started($, on, d => void Object.assign(d.world, { signedOut: 'signed-out', localRecord: false }))
      const told = (await firstPrompt($, 'startup')).context
      d.world.signedOut = null
      d.beforeNextWrite('mantraOwed', async () => void told.push(...contextOf(await tool($))))
      await forceRefresh($, d)
      expect(seen(d, [...told, ...contextOf(await tool($)), ...contextOf(await prompt($))], 'start')).toEqual(ONCE)
    })

    test('a start given up at the deadline before the session read answered is owed at once: the next hook reads its moment, never the role alone, and the late answer changes nothing', async ($, on) => {
      const load = gate()
      const session = gate()
      const d = await started($, on, d => void Object.assign(d.world, { localRecord: false, planReadHold: load.until }))
      d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: session.until })
      const pending = firstPrompt($, 'resume')
      await d.clock.advance(CONTEXT_DEADLINE_MS)
      const first = (await pending).context
      load.release()
      await d.clock.settle()
      const next = contextOf(await tool($))
      session.release()
      await d.clock.settle()
      expect(seen(d, [...first, ...next, ...contextOf(await tool($)), ...contextOf(await prompt($))], 'resume')).toEqual(ONCE)
    })

    test('a compaction whose read failed and whose resume prompt the session refused is told once: an occurrence already owed is not put back to wait as well', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      d.relay.rejectPrompts('closed')
      await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }] } as any)
      await start($, 'compact')
      await d.clock.settle()
      expect(d.toasts.join('\n')).toContain('was not taken by the session')
      d.world.momentOverride = undefined
      await d.clock.advance(MIN)
      expect(seen(d, [...contextOf(await tool($)), ...contextOf(await tool($)), ...contextOf(await tool($))], 'compaction')).toEqual({ ...ONCE, momentReads: 2 })
    })

    test('a retry whose state write throws drops neither the owed moment nor the start the same prompt took: both are told by the next hooks, once', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      await firstPrompt($, 'resume')
      d.world.momentOverride = undefined
      await d.clock.advance(MIN)
      await start($, 'compact')
      // the write after the role claim is the retry's own: the role it read, counted told
      d.beforeWriteWhere('behavior', (v: any) => typeof v?.roleTold === 'string', async () => d.beforeWriteWhere('behavior', () => true, async () => d.refuseNextWrite('behavior')))
      const failed = contextOf(await prompt($))
      await d.clock.advance(MIN)
      const told = [...failed, ...contextOf(await tool($)),...contextOf(await tool($)), ...contextOf(await tool($))]
      expect(seen(d, told, 'compaction')).toEqual(ONCE)
      expect(seen(d, told, 'resume').text).toBe(1)
    })
  })
}
