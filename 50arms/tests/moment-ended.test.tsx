import "./run-tests-with-npm-test.generated"
// CP-236 (AC 101053, 100916; code-architecture rounds 5 and 6): a hook's try at a moment can end before the hook does (the conversation was replaced, the module reloaded, a later step of the hook threw, the person stopped it), a prompt may not enter, and a session read can fail. In each
// case nothing counts as told that did not arrive in the conversation the session has now, and the moment, the role and the card's policies are told there once.
import { describe, expect } from 'claude-code/testing'

import { DELIVERY_MAX_CHARS } from '../hooks/bundle/bundle'
import { NO_BEHAVIOR } from '../hooks/bundle/state'
import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { test, testWithStop, OWN_SESSION, STOPPED, STOPPED_AFTER_MS, SURFACES, answerEngineClear, bundleEvent, dashboard, engineClears, firstPrompt, momentText, startSession, SESSION_MOMENTS, roleEntry } from './plan-kit'

const MIN = 60_000
const ROLE_TEXT = 'Your role: work the plan.'
const PART_TEXT = 'The policies of the card.'
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23', title: 'Tendai: PLAN-23 a plan' } as any
const contextOf = (r: any): string[] => (r?.context ?? []) as string[]
const tool = ($: any) => $.tool.call({ tool: 'Bash', command: 'ls' } as any)
const prompt = ($: any) => $.prompt.submit({ text: 'go' })
const start = ($: any, source: string, session_id = OWN_SESSION.session_id) => $.classic.SessionStart({ source, cwd: '/work', session_id, transcript_path: '/work/main.jsonl' })
const gate = () => {
  let release!: () => void
  const until = new Promise<void>(r => (release = r))
  return { until, release }
}

// a /resume typed in the running process, as the engine runs it: like a /clear, with the resumed conversation's id
const engineResumes = async ($: any, d: any) => {
  await $.session.end({ reason: 'resume', sessionId: d.world.sessionId } as any)
  d.wipeState()
  d.world.sessionId = 'sess-resumed'
  await start($, 'resume', 'sess-resumed')
  await d.clock.settle()
}

// everything that replaces the main conversation while the process lives, with the moment the new one is told
const REPLACED = [
  ['a /clear', engineClears, 'clear'],
  ['a typed /resume', engineResumes, 'resume'],
  ['a compaction', ($: any) => start($, 'compact'), 'compaction'],
] as const

for (const surface of SURFACES) {
  describe(`a try at a moment that ends before its hook on ${surface}`, () => {
    // what the model's next connect, and its next Bash call, runs until
    let connectHeld: Promise<void> = Promise.resolve()
    let callHeld: Promise<void> = Promise.resolve()
    // `prepare` sets the stand-in dashboard, and the state a reload of the module finds, before the session starts
    async function started($: any, on: any, prepare: (d: any) => void = () => {}) {
      connectHeld = Promise.resolve()
      callHeld = Promise.resolve()
      answerEngineClear(on)
      // the model's connect, whose reply carries the role and the policy part whole
      on('tool.call', { tool: CONNECT.tool }, async () => {
        await connectHeld
        const role = { computed: roleEntry(ROLE_TEXT), card_policies: [{ ...roleEntry(PART_TEXT), key: 'card_policies' }] }
        return { result: {}, text: JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'A plan' } }, role }), isError: false } as any
      })
      on('tool.call', async () => {
        const held = callHeld
        callHeld = Promise.resolve()
        await held
        return { result: {}, text: 'done' } as any
      })
      const d: any = dashboard(on, { stateSteps: true })
      d.world.bundle.events['prompt.submit'] = bundleEvent('prompt.submit', [])
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [])
      d.world.role = roleEntry(ROLE_TEXT)
      d.world.cardPolicies = [{ ...roleEntry(PART_TEXT), key: 'card_policies' }]
      for (const [, moment] of SESSION_MOMENTS) d.world.momentTexts[moment] = [momentText(`${moment} moment text`)]
      prepare(d)
      await startSession($, d, surface)
      return d
    }
    const seen = (lines: string[], moment: string) => {
      const count = (text: string) => lines.join('\n').split(text).length - 1
      return { text: count(`${moment} moment text`), role: count(ROLE_TEXT), part: count(PART_TEXT) }
    }
    const ONCE = { text: 1, role: 1, part: 1 }
    // what the next hooks of the conversation are told
    const next = async ($: any) => [...contextOf(await prompt($)), ...contextOf(await tool($)), ...contextOf(await tool($))]

    for (const [replaced, replace, moment] of REPLACED) {
      test(`a prompt still reading the start when ${replaced} replaces the conversation marks nothing afterwards: the new conversation is told its role and policies once`, async ($, on) => {
        const d = await started($, on)
        const session = gate()
        await start($, 'startup')
        d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: session.until })
        const old = prompt($)
        await d.clock.settle()
        expect(d.world.apiHolds).toEqual([])
        await replace($, d)
        session.release()
        await old
        expect(seen(await next($), moment)).toEqual(ONCE)
      })

      test(`the role a connect's reply carried to the conversation ${replaced} replaced meanwhile does not count as told in the new one`, async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        const connect = gate()
        connectHeld = connect.until
        const old = $.tool.call(CONNECT)
        await d.clock.settle()
        await replace($, d)
        connect.release()
        await old
        expect(seen(await next($), moment)).toEqual(ONCE)
      })

      test(`a tool call that outlasts ${replaced} takes nothing of the new conversation: it is told its moment, its role and its policies once`, async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        const call = gate()
        callHeld = call.until
        const old = tool($)
        await d.clock.settle()
        await replace($, d)
        call.release()
        await old
        expect(seen(await next($), moment)).toEqual(ONCE)
      })

      test(`a prompt that began before ${replaced} and only then reaches the start it owed takes it no more: the new conversation is told its role and its policies once`, async ($, on) => {
        const d = await started($, on)
        d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
        await firstPrompt($, 'startup')
        d.world.momentOverride = undefined
        await d.clock.advance(MIN)
        // the prompt's first write finds no start waiting; the owed one is taken by a later one
        d.beforeNextWrite('behavior', async () => d.beforeNextWrite('behavior', () => replace($, d)))
        await prompt($)
        expect(seen(await next($), moment)).toEqual(ONCE)
      })
    }

    for (const [hook, stopped] of [
      ['prompt', ($: any) => $.prompt.submit({ text: STOPPED })],
      ['tool call', ($: any) => $.tool.call({ tool: 'Bash', command: STOPPED } as any)],
    ] as const) {
      testWithStop(`a ${hook} the person stopped while it read the compaction counts none of it as told: the next hooks tell the texts, the role and the policies once, whether its read still answers or not`, async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        await start($, 'compact')
        const session = gate()
        d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: session.until })
        const given = stopped($)
        await d.clock.advance(STOPPED_AFTER_MS)
        await given
        const told = await next($)
        session.release()
        await d.clock.settle()
        expect(seen([...told, ...(await next($))], 'compaction')).toEqual(ONCE)
      })

      testWithStop(`a ${hook} the person stopped while it read the role alone does not count it as told: the next hooks tell the role and the policies once`, async ($, on) => {
        const d = await started($, on)
        const role = gate()
        const reached = new Promise<void>(atRead => (d.world.roleHold = { reached: atRead, until: role.until }))
        const given = stopped($)
        await reached
        await d.clock.advance(STOPPED_AFTER_MS)
        await given
        role.release()
        await d.clock.settle()
        expect(seen(await next($), 'start')).toEqual({ ...ONCE, text: 0 })
      })
    }

    testWithStop('a tool call the person stopped while it ran gives back the owed compaction it was told before it ran: the next hooks tell the texts, the role and the policies once', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      await firstPrompt($, 'compact')
      d.world.momentOverride = undefined
      await d.clock.advance(MIN)
      const call = gate()
      callHeld = call.until
      const given = $.tool.call({ tool: 'Bash', command: STOPPED } as any)
      await d.clock.advance(STOPPED_AFTER_MS)
      await given
      call.release()
      await d.clock.settle()
      expect(seen(await next($), 'compaction')).toEqual(ONCE)
    })

    test('a fork, which is told nothing, that starts while a prompt reads the start ends nothing: that prompt tells the start, the role and the policies once', async ($, on) => {
      const d = await started($, on)
      const session = gate()
      await start($, 'startup')
      d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: session.until })
      const reading = prompt($)
      await d.clock.settle()
      await start($, 'fork')
      session.release()
      expect(seen([...contextOf(await reading), ...(await next($))], 'start')).toEqual(ONCE)
    })

    test('a prompt the engine did not let enter told nothing: the next one is told the start, the role and the policies once', async ($, on) => {
      const d = await started($, on)
      await start($, 'startup')
      d.relay.dropPrompts('a Stop stands')
      await prompt($)
      d.relay.acceptPrompts()
      expect(seen(await next($), 'start')).toEqual(ONCE)
    })

    test('a prompt that did not enter and had left a long role for the next hook leaves it no more: the role is read again with the start, and told once', async ($, on) => {
      const d = await started($, on, d => (d.world.role = roleEntry(ROLE_TEXT + 'x'.repeat(DELIVERY_MAX_CHARS - ROLE_TEXT.length))))
      await start($, 'startup')
      d.relay.dropPrompts('a Stop stands')
      await prompt($)
      d.relay.acceptPrompts()
      expect(seen([...(await next($)), ...(await next($))], 'start')).toEqual(ONCE)
    })

    test('a prompt whose conversation is replaced after it counted the start told, and before it delivers, tells none of it: the new conversation is told its role once', async ($, on) => {
      const d = await started($, on)
      await start($, 'startup')
      // a step of the prompt's own, after its start
      d.beforeNextWrite('finishedAgentRecords', () => start($, 'compact'))
      expect(seen(contextOf(await prompt($)), 'start')).toEqual({ text: 0, role: 0, part: 0 })
      expect(seen(await next($), 'compaction')).toEqual(ONCE)
    })

    for (const [fails, when] of [
      ['answers an error', 'at once'],
      ['answers an error', 'after the deadline'],
      ['finds no plugin server', 'by the deadline'],
    ] as const) {
      test(`a start whose session read ${fails} ${when}, before anyone knows whether the session is signed in, is kept: it is told once the session shows signed in`, async ($, on) => {
        const load = gate()
        const session = gate()
        const d = await started($, on, d => void Object.assign(d.world, { localRecord: false, planReadHold: load.until }))
        if (fails === 'finds no plugin server') d.setMcp('down')
        else d.world.sessionReadStatus = 500
        if (when === 'after the deadline') d.world.apiHolds.push({ method: 'GET', path: '/api/plan-sessions/me', hold: session.until })
        const first = firstPrompt($, 'resume')
        await d.clock.advance(CONTEXT_DEADLINE_MS)
        expect(seen((await first).context, 'resume')).toEqual({ text: 0, role: 0, part: 0 })
        session.release()
        await d.clock.settle()
        d.setMcp('up')
        d.world.sessionReadStatus = undefined
        load.release()
        await d.clock.settle()
        expect(seen(await next($), 'resume')).toEqual(ONCE)
      })
    }

    describe('a reload of the module', () => {
      const AT = { moment: 'compaction', momentId: 'occurrence-1' }
      const COMPACTED = { sessionId: OWN_SESSION.session_id, source: 'compact', transcriptPath: '/work/main.jsonl', predecessorId: null, momentId: AT.momentId, startsTurn: true }
      const holds = (telling: unknown, marks: object = {}) => (d: any) => d.seedState('behavior', { ...NO_BEHAVIOR, ...marks, telling: [telling] })

      test('during a moment loses neither its texts nor the role it had counted told: the next hook tells them, under the same occurrence', async ($, on) => {
        const marked = { claim: { key: 'plan:23', role: true, parts: true }, emptied: false, before: {}, after: {}, reports: [] }
        const d = await started($, on, holds({ id: 'dead', at: AT, start: null, holds: null, marked },{ roleTold: 'plan:23', partsTold: 'plan:23' }))
        expect(seen(await next($), 'compaction')).toEqual(ONCE)
        expect(d.world.momentReads.map((m: any) => m.moment_id)).toEqual([AT.momentId])
      })

      test('during the resume prompt of an idle compaction sends that prompt after all', async ($, on) => {
        const d = await started($, on, holds({ id: 'dead', at: AT, start: COMPACTED, holds: null, marked: null }))
        expect(seen(d.relay.submitted, 'compaction').text).toBe(1)
        expect(seen([...d.relay.promptContexts, ...(await next($))], 'compaction')).toEqual({ ...ONCE, text: 0 })
      })
    })

    for (const [step, refuse] of [
      ["the role's own report", (d: any) => d.beforeWriteWhere('behavior', (v: any) => v?.queue?.entries?.some((e: any) => e.item?.event === 'session.bind') === true, async () => d.refuseNextWrite('behavior'))],
      ['a later step of the hook', (d: any) => d.refuseNextWrite('finishedAgentRecords')],
    ] as const) {
      test(`a write the host refuses once the moment was read (${step}) loses neither the moment nor the role: the next hooks tell both, once`, async ($, on) => {
        const d = await started($, on)
        await start($, 'startup')
        refuse(d)
        const failed = contextOf(await prompt($).catch(() => null))
        await d.clock.advance(60_000)
        expect(seen([...failed, ...(await next($))], 'start')).toEqual(ONCE)
      })
    }
  })
}
