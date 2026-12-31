import "./run-tests-with-npm-test.generated"
// CP-236 (AC 100238): at a session's start, resume, compaction and clear the plugin makes ONE role read that names the moment (`moment`) and its occurrence (`moment_id`), also when a connect reply already carried the role, and the role that
// read answers is the role the moment tells, never a second one. The stand-in role route (`plan-kit.tsx`) answers `{computed, moment_texts}` made up per case.
import { describe, expect } from 'claude-code/testing'

import { test, OWN_SESSION, SURFACES, dashboard, firstPrompt, momentText, startSession, SESSION_MOMENTS, roleEntry, bindRole } from './plan-kit'

const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: 'PLAN-23', title: 'Tendai: PLAN-23 a plan' } as any
const envelope = (role: unknown) => JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'A plan' } }, ...(role === undefined ? {} : { role }) })
const ROLE_TEXT = 'Your role: work the plan.'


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
      bindRole(d)
      d.world.role = roleEntry(ROLE_TEXT)
      for (const [, moment] of SESSION_MOMENTS) d.world.momentTexts[moment] = [momentText(`The ${moment} moment text.`)]
      await startSession($, d, surface)
      return d
    }

    for (const [source, moment] of SESSION_MOMENTS) {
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

    test("a person's start (a startup the person opened) and the ready loop's fresh start both read as a start and tell the role: the loop's clear left a conversation that holds none", async ($, on) => {
      const d = await started($, on, { stateSteps: true })
      expect((await firstPrompt($, 'startup')).context).toContain(ROLE_TEXT)
      // the ready loop's own /clear: the loop is resetting when the cleared conversation starts
      d.seedState('readyLoop', { phase: 'resetting', rejoining: false, told: null, agentName: null, agentBlockTold: null, tasksHoldTold: null })
      await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: `${OWN_SESSION.session_id}-loop`, transcript_path: '/work/loop.jsonl' })
      const again = ((await $.prompt.submit({ text: 'again' })).context ?? []) as string[]
      await d.clock.settle()
      expect(again.filter(l => l === ROLE_TEXT)).toHaveLength(1)
      expect(d.world.momentReads.map(m => m.moment)).toEqual(['start', 'start'])
      expect(new Set(d.world.momentReads.map(m => m.moment_id)).size).toBe(2)
    })

    for (const [source, moment] of SESSION_MOMENTS) {
      test(`a ${source} after a connect reply that carried the role still makes the moment read, exactly one, and no plain role read follows`, async ($, on) => {
        const d = await started($, on)
        connectReply = envelope({ card_policies: [], computed: roleEntry('Your role: from the connect reply.') })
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
        // the connect reply told the role: a start keeps that conversation; a resume, a compaction and a clear replace it, and the new one is told the role once
        const all = [...(first.context ?? []), ...next, ...result]
        expect(all.filter(l => l.startsWith('Your role'))).toEqual(source === 'startup' ? [] : [ROLE_TEXT])
      })
    }

  })
}
