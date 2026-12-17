import "./run-tests-with-npm-test.generated"
// CP-197 (RULE-11), written first: a text the plugin context mechanism carries over its per-entry cap is split into consecutive entries (no file, no pointer), the entries one hook returns stay within what one delivery carries
// (132,000, EV-455 round 2 on DX-8589) with the overflow told by the next hook, the role is never put in one delivery with other texts when together they would pass it, a connect reply that carries the role whole counts
// as the role told, and a text longer than one delivery carries is told over consecutive hooks. The kit's stand-in dashboard is `plan-kit.tsx`.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { NO_BEHAVIOR } from '../hooks/bundle/state'
import { test, OWN_SESSION, SURFACES, bundleEvent, dashboard, deliveredReports, firstPrompt, momentText, startSession, roleEntry, bindRole, textLines } from './plan-kit'

// a text of `lines` lines of 99 characters and a line break each, so a split has line breaks to cut at
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23', title: 'Tendai: PLAN-23 a plan' } as any
// the MCP's connect reply: the envelope with the role beside `body` (DX-8589 connectReplyWithRole)
const envelope = (role: unknown, planId = 23, naming?: { status: string; title: string }, cardPoliciesError?: string) => JSON.stringify({ ok: true, status: 200, body: { session: { planId, planName: 'A plan' }, ...(naming === undefined ? {} : { naming }) }, ...(role === undefined ? {} : { role }), ...(cardPoliciesError === undefined ? {} : { card_policies_error: cardPoliciesError }) })
// a policy part (DX-8624): a computed text in the role's shape
const PART = (text: string) => ({ ...roleEntry(text), key: 'card_policies' })
// the dashboard's naming block for a session whose stored title does not name the plan yet: every first connect or move of a desktop session (danxbot session-connect-texts.ts)
const NEEDED = { status: 'needed', title: 'Tendai: PLAN-24 another plan' }
const isRole = (c: string) => c.startsWith('ROLE')
// a connect to a plan other than the one the stored view names (the kit's session is on PLAN-23), so the view differs from what the reply names until a refresh lands
const MOVE = { ...CONNECT, target: 'PLAN-24' } as any

for (const surface of SURFACES) {
  describe(`split delivery on ${surface}`, () => {
    // what the model's own connect answers: set by a test before its call
    let connectReply = envelope(undefined)
    async function started($: any, on: any, heldBehavior?: unknown) {
      connectReply = envelope(undefined)
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('classic.Stop', () => ({}) as any)
      let d: any
      // the dashboard holds the plan the reply names from that moment on: a view loaded after the connect reads it
      on('tool.call', { tool: CONNECT.tool }, () => {
        d.world.planId = JSON.parse(connectReply).body.session.planId ?? null
        return { result: {}, text: connectReply, isError: false } as any
      })
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      d = dashboard(on)
      if (heldBehavior !== undefined) d.seedState('behavior', heldBehavior)
      await startSession($, d, surface)
      return d
    }
    const toolContext = async ($: any, call: any = { tool: 'Bash', command: 'ls' }): Promise<string[]> => (((await $.tool.call(call)) as any).context ?? []) as string[]

    test('a role over the per-entry cap the bundle serves arrives as consecutive entries each within it, in order and whole: no file is written and no pointer is told', async ($, on) => {
      const d = await started($, on)
      bindRole(d)
      const role = textLines('ROLE', 1_200)
      d.world.role = roleEntry(role)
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
      bindRole(d, 99_000)
      const role = textLines('ROLE', 800)
      d.world.role = roleEntry(role)
      const first = await firstPrompt($, 'startup')
      expect(first.context.filter(c => c.startsWith('ROLE'))).toEqual([role])
    })

    test('after a compaction, texts and a role that together pass 132,000 arrive as two deliveries, the role alone in its own', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      const role = textLines('ROLE', 1_300)
      const compacted = textLines('COMPACTED', 150)
      d.world.role = roleEntry(role)
      d.world.momentTexts.compaction = [momentText(compacted)]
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
      // CP-236: the role came with each moment's texts, from the read made at it
      expect(d.world.momentReads.map(m => m.moment)).toEqual(['start', 'compaction'])
      expect(d.world.roleReads).toEqual([])
    })

    test('the same on a tool result: the overflow is told by the context\'s next tool call, in order and whole', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      const role = textLines('ROLE', 1_300)
      const compacted = textLines('COMPACTED', 150)
      d.world.role = roleEntry(role)
      d.world.momentTexts.compaction = [momentText(compacted)]
      await firstPrompt($, 'startup')
      await $.classic.SessionStart({ source: 'compact', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      const first = (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
      expect((first.context ?? []).filter((c: string) => c.startsWith('ROLE'))).toEqual([])
      const second = (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
      expect((second.context ?? []).filter((c: string) => c.startsWith('ROLE')).join('')).toBe(role)
    })

    test('a connect reply that carries the role whole counts as the role told: no role is told beside it or on the next hook, and none is fetched', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      const role = textLines('ROLE', 20)
      connectReply = envelope({ card_policies: [], computed: roleEntry(role) })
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
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      connectReply = envelope({ card_policies: [], computed: roleEntry(textLines('ROLE', 20)) }, 24)
      const connected = (await $.tool.call(MOVE)) as any
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      const later = (((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []) as string[]
      expect([...(connected.context ?? []), ...next, ...later].some((c: string) => c.startsWith('ROLE'))).toBe(false)
      expect(d.world.roleReads).toEqual([])
    })

    test('a connect that names another plan than the stored view, whose refresh fails: no hook tells or fetches the role, now or later', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      d.failList(true)
      connectReply = envelope({ card_policies: [], computed: roleEntry(textLines('ROLE', 20)) }, 24)
      await $.tool.call(MOVE)
      await d.clock.settle()
      for (let n = 0; n < 3; n++) {
        const next = ((await $.prompt.submit({ text: `next ${n}` })).context ?? []) as string[]
        expect(next.some(c => c.startsWith('ROLE'))).toBe(false)
        expect((((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []).some((c: string) => c.startsWith('ROLE'))).toBe(false)
      }
      expect(d.world.roleReads).toEqual([])
    })

    test('a connect to a card typed in another case than the reply names it: the role is counted told under the card id the reply carries, so the view that names it never has it told again', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      d.world.card = { id: 'DX-77', title: 'One-off fix' }
      connectReply = JSON.stringify({ ok: true, status: 200, body: { session: { cardId: 'DX-77' } }, role: { computed: roleEntry(textLines('ROLE', 20)), card_policies: [] } })
      const connected = (await $.tool.call({ tool: CONNECT.tool, target: 'dx-77' } as any)) as any
      await d.clock.settle()
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      await d.clock.advance(120_000)
      const after = ((await $.prompt.submit({ text: 'after' })).context ?? []) as string[]
      expect([...(connected.context ?? []), ...next, ...after].some((c: string) => c.startsWith('ROLE'))).toBe(false)
      expect(d.world.roleReads).toEqual([])
    })

    // CP-386: a plan sign-off job is taken by its Job card's id, and the session then holds the plan: the reply's session and the session's own row both name the plan and no card
    describe('a connect to a plan sign-off Job card', () => {
      const SIGN_OFF = { tool: CONNECT.tool, target: 'JOB-DX-40' } as any
      const signOffReply = (role?: unknown) => JSON.stringify({ ok: true, status: 200, body: { card: { id: 'JOB-DX-40' }, session: { planId: 24, planName: 'A plan', cardId: null } }, ...(role === undefined ? {} : { role }) })
      // every role text the plugin adds from the connect on, the view refresh the connect starts landing only after its answer (the session's row is read slowly)
      const rolesTold = async ($: any, d: any): Promise<string[]> => {
        await firstPrompt($, 'startup')
        await d.clock.settle()
        let landed!: () => void
        d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: new Promise<void>(r => (landed = r)) })
        const connected = await toolContext($, SIGN_OFF)
        const beforeView = await toolContext($)
        landed()
        await d.clock.settle()
        return [...connected, ...beforeView, ...(await toolContext($)), ...(await toolContext($))].filter(isRole)
      }

      test('a reply that carries the role whole is the only telling: the view that names the plan has it told by no later hook', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        connectReply = signOffReply({ computed: roleEntry(textLines('ROLE', 20)), card_policies: [] })
        expect(await rolesTold($, d)).toEqual([])
      })

      test('a reply that carries no role has the plugin tell it once, for the plan the session then holds', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        connectReply = signOffReply()
        expect(await rolesTold($, d)).toEqual(['ROLE from the role route.'])
      })
    })

    test('a connect whose reply has no role, to another plan than the view names, tells the role once for the plan it named, not again when the view changes', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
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

    test('a compaction replaces the conversation: the role the old one still waited to be told is dropped, and the new one is told its role once, whole', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      const role = textLines('ROLE', 1_300)
      d.world.role = roleEntry(role)
      d.world.momentTexts.compaction = [momentText(textLines('COMPACTED', 150))]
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
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      connectReply = envelope({ card_policies: [], computed: { ...roleEntry('ROLE cut'), chars: 5_000 } })
      const connected = (await $.tool.call(CONNECT)) as any
      await d.clock.settle()
      const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
      // told once, by the ordinary path (beside the connect result or on the next hook), and fetched from the role route
      expect([...(connected.context ?? []), ...next].filter((c: string) => c.startsWith('ROLE'))).toEqual(['ROLE from the role route.'])
      expect(d.world.roleReads).toHaveLength(1)
    })

    test('a role alone over 132,000 is split and told over consecutive hooks, whole and in order: nothing is dropped and no "keep working" line is told (CP-230)', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      const role = textLines('ROLE', 1_500)
      d.world.role = roleEntry(role)
      const told: string[] = ((await firstPrompt($, 'startup')).context ?? []) as string[]
      for (let i = 0; i < 5 && told.join('').length < role.length; i++) told.push(...(((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]))
      expect(told.filter(c => c.length > 1000).join('')).toContain(role)
      expect(told.join(String.fromCharCode(10))).not.toMatch(/not delivered|keep working/)
      expect(d.toasts.filter(t => t.includes('was not delivered'))).toHaveLength(0)
    })


    // DX-8624 (CP-199): the card's Behavior Policies block reaches the session as texts of its own beside the role
    describe('the card policy parts', () => {
      const told = (c: string[], label: string) => c.filter(x => x.startsWith(label))
      const sum = (c: string[]) => c.reduce((n, x) => n + [...x].length, 0)
      const isTold = (c: string) => /^(ROLE|PART)/.test(c)
      // holds the next role read open: `reached` once the plugin made it, and its answer (made as the call arrived) comes back at `release`
      const holdRead = (d: any) => {
        let release!: () => void
        const reached = new Promise<void>(atRead => {
          d.world.roleHold = { reached: atRead, until: new Promise<void>(r => (release = r)) }
        })
        return { reached, release }
      }
      // a connect to PLAN-23 or PLAN-24 whose reply carries no role
      const connectTo = ($: any, planId: 23 | 24) => {
        connectReply = envelope(undefined, planId)
        return $.tool.call(planId === 24 ? MOVE : CONNECT)
      }
      // the same connect with its role read held open
      const openRead = async ($: any, d: any, planId: 23 | 24) => {
        const read = holdRead(d)
        const call = connectTo($, planId)
        await read.reached
        return async () => {
          read.release()
          await call
        }
      }
      // a session told the role and parts of PLAN-23, whose every later role read fails
      const toldThenFailing = async ($: any, on: any) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        expect(told((await firstPrompt($, 'startup')).context, 'ROLE')).toHaveLength(1)
        d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        return d
      }
      // the dashboard answers again: the plan the session is on has its role and parts told, once
      const expectToldOnce = async ($: any, d: any) => {
        await d.clock.settle()
        d.world.roleOverride = undefined
        const later = [...(await toolContext($)), ...(((await $.prompt.submit({ text: 'later' })).context ?? []) as string[]), ...(await toolContext($))]
        expect(told(later, 'ROLE')).toEqual(['ROLE from the role route.'])
        expect(told(later, 'PARTA')).toEqual(['PARTA from the role route.'])
      }

      test('a role body with parts tells the role and every part whole, each as its own text, once', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        const parts = [textLines('PARTA', 40), textLines('PARTB', 40)]
        d.world.role = roleEntry('ROLE alone.')
        d.world.cardPolicies = parts.map(PART)
        const first = await firstPrompt($, 'startup')
        expect(told(first.context, 'ROLE')).toEqual(['ROLE alone.'])
        expect(told(first.context, 'PARTA')).toEqual([parts[0]])
        expect(told(first.context, 'PARTB')).toEqual([parts[1]])
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(next.some(isTold)).toBe(false)
        // the start's moment read carried both: no plain role read beside it
        expect(d.world.momentReads).toHaveLength(1)
        expect(d.world.roleReads).toEqual([])
      })

      test('the role and the parts that together pass 132,000 are told over several hooks, in order and whole', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        const role = textLines('ROLE', 800)
        const parts = [textLines('PARTA', 700), textLines('PARTB', 700)]
        d.world.role = roleEntry(role)
        d.world.cardPolicies = parts.map(PART)
        const first = await firstPrompt($, 'startup')
        const hooks = [first.context, ((await $.prompt.submit({ text: 'one' })).context ?? []) as string[], ((await $.prompt.submit({ text: 'two' })).context ?? []) as string[]]
        expect(hooks.every(c => sum(c) <= 132_000)).toBe(true)
        const all = hooks.flat()
        const at = (label: string) => all.findIndex(c => c.startsWith(label))
        expect(at('ROLE')).toBeLessThan(at('PARTA'))
        expect(at('PARTA')).toBeLessThan(at('PARTB'))
        expect(told(all, 'ROLE').join('')).toBe(role)
        expect(told(all, 'PARTA').join('')).toBe(parts[0])
        expect(told(all, 'PARTB').join('')).toBe(parts[1])
        expect(d.world.momentReads).toHaveLength(1)
        expect(d.world.roleReads).toEqual([])
      })

      test('a connect reply that carried the role and the parts whole tells nothing again and fetches nothing', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        connectReply = envelope({ computed: roleEntry(textLines('ROLE', 20)), card_policies: [PART(textLines('PARTA', 20))] })
        const connected = (await $.tool.call(CONNECT)) as any
        expect(((connected.context ?? []) as string[]).some(isTold)).toBe(false)
        await d.clock.settle()
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(next.some(isTold)).toBe(false)
        expect(d.world.roleReads).toEqual([])
      })

      for (const carried of [true, false]) {
        test(`a connect to another plan while the bundle cannot be had, whose reply ${carried ? 'carried the role and the parts whole, is owed nothing: no loading line' : 'carried no role, is owed them: the loading line once'}`, async ($, on) => {
          const d = await started($, on)
          bindRole(d, 99_000)
          d.world.role = roleEntry('ROLE from the role route.')
          d.world.cardPolicies = [PART('PARTA from the role route.')]
          await firstPrompt($, 'startup')
          d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
          await d.clock.advance(120_000)
          connectReply = envelope(carried ? { computed: roleEntry(textLines('ROLE', 20)), card_policies: [PART(textLines('PARTA', 20))] } : undefined, 24)
          const lines = [...(await toolContext($, MOVE)), ...(((await $.prompt.submit({ text: 'next' })).context ?? []) as string[])]
          expect(lines.filter(c => /are loading/.test(c))).toHaveLength(carried ? 0 : 1)
        })
      }

      test('a reply that carried the role whole and `card_policies_error` has the next hook tell the parts alone, never the role again', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        connectReply = envelope({ computed: roleEntry(textLines('ROLE', 20)) }, 23, undefined, 'the reply would pass 199000 characters')
        const connected = (await $.tool.call(CONNECT)) as any
        await d.clock.settle()
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        const all = [...((connected.context ?? []) as string[]), ...next]
        expect(told(all, 'PARTA')).toEqual(['PARTA from the role route.'])
        expect(told(all, 'ROLE')).toEqual([])
        expect(d.world.roleReads).toHaveLength(1)
        const later = ((await $.prompt.submit({ text: 'later' })).context ?? []) as string[]
        expect(later.some(isTold)).toBe(false)
      })

      test('a reply with a part cut short counts the role told and has the next hook tell the parts', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        connectReply = envelope({ computed: roleEntry(textLines('ROLE', 20)), card_policies: [{ ...PART('PARTA cut'), chars: 5_000 }] })
        const connected = (await $.tool.call(CONNECT)) as any
        await d.clock.settle()
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        const all = [...((connected.context ?? []) as string[]), ...next]
        expect(told(all, 'PARTA')).toEqual(['PARTA from the role route.'])
        expect(told(all, 'ROLE')).toEqual([])
      })

      test('a reply that carried `role_error` has the next hook tell the role and the parts', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        connectReply = JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'A plan' } }, role_error: 'the role does not fit' })
        const connected = (await $.tool.call(CONNECT)) as any
        await d.clock.settle()
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        const all = [...((connected.context ?? []) as string[]), ...next]
        expect(told(all, 'ROLE')).toEqual(['ROLE from the role route.'])
        expect(told(all, 'PARTA')).toEqual(['PARTA from the role route.'])
      })

      // CP-201: every dashboard the plugin's floor admits answers `card_policies`, so an answer without it is malformed: held and told as a failure, never told as the role alone
      test('a role read with no `card_policies` holds the context and tells the failure, never the role alone', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = undefined
        const first = await firstPrompt($, 'startup')
        expect(first.context.join('\n')).toMatch(/are loading/)
        await d.clock.advance(RETRY_WINDOW_MS + 10_000)
        const held = await toolContext($)
        expect(held.join('\n')).toContain('could not deliver this agent its instructions')
        expect(told([...first.context, ...held], 'ROLE')).toEqual([])
      })

      test('a connect reply whose role has neither `card_policies` nor `card_policies_error` counts nothing told: the next hook reads the role again', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        connectReply = envelope({ computed: roleEntry(textLines('ROLE', 20)) })
        const connected = (await $.tool.call(CONNECT)) as any
        await d.clock.settle()
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        const all = [...((connected.context ?? []) as string[]), ...next]
        expect(told(all, 'ROLE')).toEqual(['ROLE from the role route.'])
        expect(told(all, 'PARTA')).toEqual(['PARTA from the role route.'])
        expect(d.world.roleReads).toHaveLength(1)
      })

      test('a compaction tells the role and every part again, once', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE alone.')
        d.world.cardPolicies = [PART('PARTA alone.')]
        await firstPrompt($, 'startup')
        const compacted = await firstPrompt($, 'compact')
        expect(told(compacted.context, 'ROLE')).toEqual(['ROLE alone.'])
        expect(told(compacted.context, 'PARTA')).toEqual(['PARTA alone.'])
        const next = ((await $.prompt.submit({ text: 'next' })).context ?? []) as string[]
        expect(next.some(isTold)).toBe(false)
        expect(d.world.momentReads.map((r: any) => r.moment)).toEqual(['start', 'compaction'])
        expect(d.world.roleReads).toEqual([])
      })

      // CP-199 / CP-236: the parts are claimed with the role before the moment read, and a read that fails gives both back
      test('a compaction whose moment read fails tells the role and every part once its retry answers, once', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE alone.')
        d.world.cardPolicies = [PART('PARTA alone.')]
        await firstPrompt($, 'startup')
        d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
        const failed = await firstPrompt($, 'compact')
        expect(failed.context.some(isTold)).toBe(false)
        d.world.momentOverride = undefined
        await d.clock.advance(60_000)
        const all = [...(await toolContext($)), ...(await toolContext($))]
        expect(told(all, 'ROLE')).toEqual(['ROLE alone.'])
        expect(told(all, 'PARTA')).toEqual(['PARTA alone.'])
        expect(d.world.roleReads).toEqual([])
      })

      // CP-236: the session moves to another plan while the compaction is being read. When that read fails its retry is the one role read; when it answers, the role it answered may be either plan's, so the one the session holds is read by itself. Either way
      // the session is told what the connect's reply did not carry of the plan moved to, and nothing the reply did
      for (const fails of [true, false])
      for (const carried of [false, true]) {
      test(`a compaction whose moment read ${fails ? 'fails' : 'answers'} after a connect to another plan whose reply ${carried ? 'told the role and left the parts out' : 'carried no role'}: the compaction text and the rest are told once, whole`, async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        const role = textLines('ROLE', 1_200)
        const part = textLines('PARTA', 300)
        d.world.role = roleEntry(role)
        d.world.cardPolicies = [PART(part)]
        d.world.momentTexts.compaction = [momentText('Compacted.')]
        await firstPrompt($, 'startup')
        await toolContext($)
        if (fails) d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        const read = holdRead(d)
        const compacted = firstPrompt($, 'compact')
        await read.reached
        d.world.roleOverride = undefined
        connectReply = carried ? envelope({ computed: roleEntry(role) }, 24, undefined, 'the reply would pass 199000 characters') : envelope(undefined, 24)
        const moved = await toolContext($, MOVE)
        read.release()
        const prompted = (await compacted).context
        await d.clock.settle()
        const all = [...moved, ...prompted, ...(await toolContext($)), ...(await toolContext($)), ...(await toolContext($)), ...(await toolContext($))]
        expect(told(all, 'Compacted.')).toHaveLength(1)
        expect(d.world.roleReads).toHaveLength(fails ? 0 : 1)
        expect(told(all, 'ROLE').join('') === (carried ? '' : role)).toBe(true)
        expect(told(all, 'PARTA').join('') === part).toBe(true)
      })
      }

      test('a start after a connect reply that told the role and left the parts out tells the parts alone, from its moment read', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        connectReply = envelope({ computed: roleEntry(textLines('ROLE', 20)) }, 23, undefined, 'the reply would pass 199000 characters')
        const connected = (await $.tool.call(CONNECT)) as any
        // a start that replaces no conversation (a resume does, and is told its role again)
        const first = await firstPrompt($, 'startup')
        const all = [...((connected.context ?? []) as string[]), ...first.context]
        expect(told(all, 'PARTA')).toEqual(['PARTA from the role route.'])
        expect(told(all, 'ROLE')).toEqual([])
      })

      // CP-199: a hot reload keeps $.state, so a running session's stored state was written by the release before this one and has no `partsTold`
      test('a session whose stored state predates the parts is not told its role again: one role read, and only the parts it answers', async ($, on) => {
        const { partsTold: _absent, ...older } = NO_BEHAVIOR
        const d = await started($, on, { ...older, roleTold: 'plan:23' })
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE alone.')
        const first = ((await $.prompt.submit({ text: 'one' })).context ?? []) as string[]
        const next = ((await $.prompt.submit({ text: 'two' })).context ?? []) as string[]
        expect([...first, ...next].some(isTold)).toBe(false)
        expect(d.world.roleReads).toHaveLength(1)
      })

      test('a role read that fails after a connect to another plan told its role and parts leaves them counted told: neither is told or fetched again, and the next tool call ends the hold', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        const held = holdRead(d)
        const failing = $.prompt.submit({ text: 'one' })
        await held.reached
        d.world.roleOverride = undefined
        connectReply = envelope({ computed: roleEntry(textLines('ROLE', 20)), card_policies: [PART(textLines('PARTA', 20))] }, 24)
        await $.tool.call(MOVE)
        held.release()
        await failing
        await d.clock.settle()
        const holds = () => Object.keys((d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any)?.holds ?? {})
        expect(holds()).toEqual(['main'])
        const next = await toolContext($)
        expect(holds()).toEqual([])
        const later = [...next, ...(((await $.prompt.submit({ text: 'two' })).context ?? []) as string[])]
        expect(later.some(isTold)).toBe(false)
        expect(d.world.roleReads).toHaveLength(1)
      })

      test('two role reads that both fail while the session moves to another plan and back leave the role and the parts owed: they are told once the dashboard answers', async ($, on) => {
        const d = await started($, on)
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE from the role route.')
        d.world.cardPolicies = [PART('PARTA from the role route.')]
        d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        const a = holdRead(d)
        const first = $.prompt.submit({ text: 'one' })
        await a.reached
        const b = holdRead(d)
        connectReply = envelope(undefined, 24)
        const move = $.tool.call(MOVE)
        await b.reached
        a.release()
        await first
        b.release()
        await move
        connectReply = envelope(undefined, 23)
        const back = (((await $.tool.call(CONNECT)) as any).context ?? []) as string[]
        await d.clock.settle()
        d.world.roleOverride = undefined
        const later = [...back, ...(await toolContext($)), ...(((await $.prompt.submit({ text: 'two' })).context ?? []) as string[]), ...(await toolContext($))]
        expect(told(later, 'ROLE')).toEqual(['ROLE from the role route.'])
        expect(told(later, 'PARTA')).toEqual(['PARTA from the role route.'])
      })

      test('two role reads that fail newest first, after a move to another plan and back, leave that plan untold: a connect to it tells its role and parts once the dashboard answers', async ($, on) => {
        const d = await toldThenFailing($, on)
        const failMove = await openRead($, d, 24)
        const failBack = await openRead($, d, 23)
        await failBack()
        await failMove()
        await connectTo($, 24)
        await expectToldOnce($, d)
      })

      test('three role reads that fail, the middle one first, while the session moves to another plan, back and there again leave the plan it ends on untold: its role and parts are told once the dashboard answers', async ($, on) => {
        const d = await toldThenFailing($, on)
        const failMove = await openRead($, d, 24)
        const failBack = await openRead($, d, 23)
        const failAgain = await openRead($, d, 24)
        await failBack()
        await failMove()
        await failAgain()
        await expectToldOnce($, d)
      })

      test('a role read that began before a compaction and fails after it puts back nothing the old conversation was told: a connect to that plan tells its role and parts again', async ($, on) => {
        const d = await toldThenFailing($, on)
        const failMove = await openRead($, d, 24)
        const after = holdRead(d)
        const compacted = firstPrompt($, 'compact')
        await after.reached
        await failMove()
        after.release()
        await compacted
        await connectTo($, 23)
        await expectToldOnce($, d)
      })

      test('a role read that fails while only the parts are owed: the next tool call reads again and tells the parts once, never the role again', async ($, on) => {
        const { partsTold: _absent, ...older } = NO_BEHAVIOR
        const d = await started($, on, { ...older, roleTold: 'plan:23' })
        bindRole(d, 99_000)
        d.world.role = roleEntry('ROLE alone.')
        d.world.cardPolicies = [PART('PARTA alone.')]
        d.world.roleOverride = { status: 503, body: { error: 'dashboard_unreachable' } }
        const failed = ((await $.prompt.submit({ text: 'one' })).context ?? []) as string[]
        expect(failed.join('\n')).toMatch(/are loading/)
        expect(failed.some(isTold)).toBe(false)
        d.world.roleOverride = undefined
        const arrived = await toolContext($)
        expect(told(arrived, 'PARTA')).toEqual(['PARTA alone.'])
        const later = [...(await toolContext($)), ...(((await $.prompt.submit({ text: 'two' })).context ?? []) as string[])]
        expect(later.some(isTold)).toBe(false)
        expect(told(arrived, 'ROLE')).toEqual([])
        expect(later.join('\n')).not.toMatch(/are loading|could not deliver/)
        expect(d.world.roleReads).toHaveLength(2)
      })
    })

    // CP-197 code-architecture round 2: the dashboard answers `naming: needed` on every first connect or move of a desktop session, and the plugin then makes its own `session_connect` to the same target with the title
    test('a connect whose answer asks for the thread title: the plugin\'s own title re-connect leaves the role key alone, so no hook before the refresh lands, nor after, tells or fetches the role', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      // the connect's view refresh is held before it stores the view, until the test lets it land
      let land!: () => void
      const landing = new Promise<void>(r => (land = r))
      d.beforeNextWrite('view', () => landing)
      connectReply = envelope({ card_policies: [], computed: roleEntry(textLines('ROLE', 20)) }, 24, NEEDED)
      const connected = (await $.tool.call(MOVE)) as any
      const before = [...(connected.context ?? []), ...(await toolContext($)), ...(await toolContext($))]
      if (surface === 'desktop') expect(d.calls.filter((c: any) => c.tool === 'session_connect' && c.args.title === NEEDED.title)).toHaveLength(1)
      land()
      await d.clock.settle()
      const after = [...(await toolContext($)), ...(((await $.prompt.submit({ text: 'after' })).context ?? []) as string[])]
      expect([...before, ...after].some(isRole)).toBe(false)
      expect(d.world.roleReads).toEqual([])
    })

    test('the same with a failed refresh: no hook tells or fetches the role while the view cannot load, nor once a later load lands', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      d.failList(true)
      connectReply = envelope({ card_policies: [], computed: roleEntry(textLines('ROLE', 20)) }, 24, NEEDED)
      const connected = (await $.tool.call(MOVE)) as any
      await d.clock.settle()
      if (surface === 'desktop') expect(d.calls.filter((c: any) => c.tool === 'session_connect' && c.args.title === NEEDED.title)).toHaveLength(1)
      const told: string[] = [...(connected.context ?? [])]
      for (let n = 0; n < 2; n++) {
        told.push(...(await toolContext($)))
        told.push(...(((await $.prompt.submit({ text: `next ${n}` })).context ?? []) as string[]))
      }
      // the dashboard answers again: the view loads the plan the connect named
      d.failList(false)
      await $.command.run({ command: '50arms-plan' })
      await d.clock.settle()
      told.push(...(await toolContext($)), ...(((await $.prompt.submit({ text: 'after' })).context ?? []) as string[]))
      expect(told.some(isRole)).toBe(false)
      expect(d.world.roleReads).toEqual([])
    })

    test('a connect reply that carries the role whole is reported as one session.bind delivery, so the delivery records keep the role', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      const role = textLines('ROLE', 20)
      const before = deliveredReports(d, 'session.bind').length
      connectReply = envelope({ card_policies: [], computed: roleEntry(role) }, 24)
      await $.tool.call(MOVE)
      await d.clock.settle()
      await toolContext($)
      await d.clock.settle()
      const reported = deliveredReports(d, 'session.bind').slice(before)
      expect(reported).toHaveLength(1)
      expect(reported[0]).toMatchObject({ mechanism: 'plugin.context', chars: [...role].length })
    })

    test('a connect reply that carries the role sends that hook\'s other entries with the next hook, whole and in order after that hook\'s own', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      d.world.bundle.events['tool.before'] = bundleEvent('tool.before', ['BEFORE text.'], { id: 340 })
      d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['AFTER text.'], { id: 341, matcher: { tool_name: CONNECT.tool } })
      connectReply = envelope({ card_policies: [], computed: roleEntry(textLines('ROLE', 20)) }, 24)
      const connected = (await $.tool.call(MOVE)) as any
      expect(((connected.context ?? []) as string[]).filter(c => c.endsWith(' text.'))).toEqual([])
      const next = await toolContext($)
      // the Bash call's own text first, then the connect's two in their order
      expect(next.filter(c => c.endsWith(' text.'))).toEqual(['BEFORE text.', 'BEFORE text.', 'AFTER text.'])
    })

    test('entries kept before a compaction were counted told and reported delivered: the new conversation is told them, its role afresh', async ($, on) => {
      const d = await started($, on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      const kept = 'A'.repeat(70_000)
      d.world.bundle.events['tool.before'] = bundleEvent('tool.before', ['B'.repeat(70_000)], { id: 342, matcher: { tool_command: 'big' } })
      d.world.bundle.events['tool.after'] = bundleEvent('tool.after', [kept], { id: 343, matcher: { tool_command: 'big' } })
      await firstPrompt($, 'startup')
      const big = await toolContext($, { tool: 'Bash', command: 'big' })
      expect(big.includes(kept)).toBe(false)
      const compacted = await firstPrompt($, 'compact')
      const after = [...compacted.context, ...(((await $.prompt.submit({ text: 'next' })).context ?? []) as string[])]
      expect(after.filter(c => c === kept)).toHaveLength(1)
      expect(after.filter(isRole)).toEqual(['ROLE from the role route.'])
    })
  })
}
