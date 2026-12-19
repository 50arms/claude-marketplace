import "./run-tests-with-npm-test.generated"
// CP-401: one delivery tells a context one state of its instructions. A loading or hold line is about the moment it is delivered, never the hook that worded it: a line a connect's hook worded and kept for the next hook is not told once
// the texts it called late arrive in that next hook, and a delivery that carries a loading or hold line never also says the instructions have arrived.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { test, OWN_SESSION, SURFACES, bindRole, dashboard, firstPrompt, momentText, roleEntry, said, startSession } from './plan-kit'

const MIN = 60_000
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23', title: 'Tendai: PLAN-23 a plan' } as any
// the MCP's connect reply: the envelope with the role whole beside `body`
const envelope = (role: unknown) => JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'A plan' } }, ...(role === undefined ? {} : { role }) })
const tool = async ($: any) => (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
const ARRIVED = /have arrived/
const LATE = /are loading|CRITICAL/

for (const surface of SURFACES) {
  describe(`what one delivery says of a context's instructions on ${surface}`, () => {
    let connectReply = envelope(undefined)
    async function started($: any, on: any) {
      connectReply = envelope(undefined)
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('tool.call', { tool: CONNECT.tool }, () => ({ result: {}, text: connectReply, isError: false }) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on)
      bindRole(d, 99_000)
      d.world.role = roleEntry('ROLE from the role route.')
      for (const moment of ['start', 'resume', 'compaction']) d.world.momentTexts[moment] = [momentText(`${moment} moment text`)]
      await startSession($, d, surface)
      return d
    }

    test("a start read that outlasts the connect's hook is told with the next tool result, and that result says nothing of loading", async ($, on) => {
      const d = await started($, on)
      // a start waits while the model connects: the connect's reply carries the role whole, and the start's read outlasts the connect's hook
      await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      connectReply = envelope({ card_policies: [], computed: roleEntry('ROLE from the connect reply.') })
      d.world.momentDelayMs = CONTEXT_DEADLINE_MS + 2_000
      const connecting = $.tool.call(CONNECT)
      await d.clock.advance(CONTEXT_DEADLINE_MS + 2_000)
      await connecting
      d.world.momentDelayMs = 0
      // the next tool result reads the start again and tells its texts: the line the connect's hook worded while they were late is no longer true
      const next = said(await tool($))
      expect(next).toContain('start moment text')
      expect(next).not.toMatch(LATE)
      // nothing is owed, so nothing more is said of it later
      await d.clock.advance(RETRY_WINDOW_MS + MIN)
      const later = [said(await tool($)), said(await tool($))].join('\n')
      expect(later).not.toMatch(LATE)
      expect(later).not.toContain('start moment text')
    })

    test('a start whose reads keep outlasting the hook is told the loading line once and then the hold line, never left with neither', async ($, on) => {
      const d = await started($, on)
      await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      d.world.momentDelayMs = CONTEXT_DEADLINE_MS + 2_000
      const late = async (call: () => Promise<any>) => {
        const pending = call()
        await d.clock.advance(CONTEXT_DEADLINE_MS + 2_000)
        return await pending
      }
      expect(((await late(() => $.prompt.submit({ text: 'hello' }))).context ?? []).join('\n')).toMatch(/are loading/)
      // the start stays owed and the context held: the next call says nothing new
      expect(said(await late(() => tool($)))).not.toMatch(LATE)
      await d.clock.advance(RETRY_WINDOW_MS)
      expect(said(await late(() => tool($)))).toMatch(/CRITICAL/)
      d.world.momentDelayMs = 0
      await d.clock.advance(MIN)
      const told = said(await tool($))
      expect(told).toContain('start moment text')
      expect(told).not.toMatch(LATE)
    })

    test('a delivery whose later moment read fails carries the texts that arrived and the hold line, never the line that says they arrived', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      await d.clock.settle()
      // two moments owed, both read failing: the loading line is told once
      d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }
      await firstPrompt($, 'resume')
      await firstPrompt($, 'compact')
      expect(said(await tool($))).not.toMatch(ARRIVED)
      await d.clock.advance(RETRY_WINDOW_MS + 1_000)
      // the resume's read answers; the compaction's then outlasts the hook
      d.world.momentOverride = undefined
      const before = d.world.momentReads.length
      Object.defineProperty(d.world, 'momentDelayMs', { configurable: true, get: () => (d.world.momentReads.length > before + 1 ? CONTEXT_DEADLINE_MS + 2_000 : 0) })
      const calling = tool($)
      await d.clock.advance(CONTEXT_DEADLINE_MS + 2_000)
      const told = said(await calling)
      expect(told).toContain('resume moment text')
      expect(told).toMatch(/CRITICAL/)
      expect(told).not.toMatch(ARRIVED)
    })
  })
}
