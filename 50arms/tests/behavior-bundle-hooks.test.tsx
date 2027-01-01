import "./run-tests-with-npm-test.generated"
// CP-146: the plugin delivers every hook text from the policy bundle (`GET /api/behavior-events/bundle`), holds an agent context that has no current bundle, owes it the start texts it missed,
// and reports what it delivered and held. CP-236: a session's start, resume, compaction and clear texts come from the role read made at that moment (moment-read, moment-delivery and moment-retry tests), which records them. Written for the kit's stand-in dashboard (`plan-kit.tsx`: `world.bundle`, `world.deliveryReports`, `world.floorSends`); the pure parts are in `bundle-pure.test.tsx`.
import { describe, expect } from 'claude-code/testing'

import { floorLines } from '../hooks/bundle/floor'
import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { RETRY_DELAYS_MS } from '../hooks/bundle/reports'
import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { MIN, SUB, tool, reports, starterOn } from './behavior-bundle-kit'
import { test, EVENT_TEXT, PLUGIN_VERSION, SURFACES, bundleEvent, deliveredReports, firstPrompt, momentText, said } from './plan-kit'

for (const surface of SURFACES) {
  describe(`the policy bundle on ${surface}`, () => {
    const started = starterOn(surface)

    // CP-236: the start's texts come from the role read made at the start moment, which records them: the plugin reports none of them
    test('the session start is told from the role read made at the start, which names the plugin version, the moment and its occurrence; the bundle read names the plugin version', async ($, on) => {
      const d = await started($, on)
      expect((await firstPrompt($, 'startup')).startLines).toEqual([EVENT_TEXT('session_start')])
      await d.clock.settle()
      expect(d.world.bundleReads[0]).toEqual({ plugin_version: PLUGIN_VERSION, known_version: undefined })
      expect(d.world.momentReads).toEqual([{ moment: 'start', moment_id: expect.any(String), plugin_version: PLUGIN_VERSION, reply_to_file: true }])
      expect(d.world.repliedAsFile).toContain('/api/plan-sessions/me/role')
      expect(deliveredReports(d, 'session.start')).toEqual([])
    })

    test('the floor lines are sent once after the first bundle answer, while the team holds none, and not again once it holds this plugin version', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      await d.clock.settle()
      expect(d.world.floorSends).toHaveLength(1)
      expect(d.world.floorSends[0].body.plugin_version).toBe(PLUGIN_VERSION)
      expect(d.world.floorSends[0].body.lines.map((l: any) => l.reason)).toEqual(expect.arrayContaining(['signed_out', 'loading', 'dashboard_unreachable', 'key_revoked']))
      d.world.bundle.floorVersion = PLUGIN_VERSION
      await d.clock.advance(2 * MIN)
      await $.prompt.submit({ text: 'again' })
      await d.clock.settle()
      expect(d.world.floorSends).toHaveLength(1)
    })

    // CP-146 (DEC-1453): the sign-in and outage floor is more than the hold lines: what to do when the session is not connected to 50 Arms, and how to report an error to the person
    test('the floor send carries the relay failure lines, the revoke and sign-in notes, the expired permission, the failed report, the disk fault lines, the missing Node and the failed token leak check, each with its placeholders and no one session value', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      await d.clock.settle()
      const sent = d.world.floorSends[0].body.lines as { reason: string; event: string; text: string }[]
      const NOTICE_REASONS = ['relay_stopped', 'relay_refused', 'relay_delayed', 'relay_stalled', 'revoke_note', 'revoke_note_failed', 'sign_in_note_no_target', 'sign_in_note_refused', 'sign_in_note_connected', 'sign_in_approved', 'sign_in_approved_no_target', 'sign_in_denied', 'sign_in_expired', 'permission_expired', 'guarded_call_expired', 'report_failed', 'disk_check_failed', 'disk_floors_unavailable', 'node_missing', 'token_leak_check_failed', 'card_type_base']
      for (const reason of NOTICE_REASONS) {
        const line = sent.find(l => l.reason === reason)
        expect(line, `the floor send lacks ${reason}`).toBeDefined()
        expect(line!.text.length).toBeGreaterThan(0)
        expect([...line!.text].length).toBeLessThanOrEqual(10_000)
      }
      // a value of the session stands as a placeholder, never as a value
      expect(sent.find(l => l.reason === 'relay_stopped')!.text).toContain('{{slot:detail}}')
      expect(sent.find(l => l.reason === 'sign_in_denied')!.text).toContain('{{slot:code}}')
      expect(sent.find(l => l.reason === 'disk_check_failed')!.text).toContain('{{slot:detail}}')
      expect(sent.find(l => l.reason === 'node_missing')!.text).toContain('{{slot:node_path}}')
      expect(sent.find(l => l.reason === 'token_leak_check_failed')!.text).toContain('{{slot:reason}}')
      // the set sent is the set the plugin holds, one line per (reason, event)
      expect(sent).toEqual(floorLines())
      // CP-196: no line is reported under an event 50 Arms' catalog retires
      const RETIRED = ['tool.before', 'prompt.submit', 'signed_out', 'dashboard.unreachable', 'relay.broken', 'key.revoked']
      expect(sent.filter(l => RETIRED.includes(l.event))).toEqual([])
      expect(new Set(sent.map(l => `${l.reason}/${l.event}`)).size).toBe(sent.length)
    })

    test('a once-only text is told once per agent context: the main conversation and each sub-agent count apart', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['Mantra.'], { id: 300, frequency: 'once_per_session', mechanism: 'plugin.context' })
      await firstPrompt($, 'startup')
      const first = await $.classic.SubagentStart(SUB)
      const other = await $.classic.SubagentStart({ ...SUB, agent_id: 'a2' })
      const again = await $.classic.SubagentStart(SUB)
      expect(first.additionalContext).toEqual(['Mantra.'])
      expect(other.additionalContext).toEqual(['Mantra.'])
      expect(again.additionalContext).toBeUndefined()
    })

    // CP-335: a fork carries its parent's conversation, Mantra included, so the Mantra's start attachment leaves forks out by the sub-agent's type
    test("a sub-agent start attachment whose matcher names `profile` is tested against the sub-agent's type: `!fork` reaches every type but a fork", async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['Mantra.'], { id: 310, matcher: { profile: '!fork' } })
      await firstPrompt($, 'startup')
      expect((await $.classic.SubagentStart({ agent_id: 'f1', agent_type: 'fork' })).additionalContext).toBeUndefined()
      expect((await $.classic.SubagentStart(SUB)).additionalContext).toEqual(['Mantra.'])
    })

    describe('a bundle that cannot be had', () => {
      // CP-392: a deploy restart outlasts the hook deadline, and an agent that has its instructions was told they were still to come
      for (const agent of ['main conversation', 'sub-agent'] as const) {
        test(`a ${agent} that was told its start and is owed nothing is never told its instructions are missing or on their way when the bundle fetch passes the hook deadline`, async ($, on) => {
          const d = await started($, on)
          await firstPrompt($, 'startup')
          const agentId = agent === 'sub-agent' ? SUB.agent_id : undefined
          if (agentId !== undefined) expect((await $.classic.SubagentStart(SUB)).additionalContext).toEqual([EVENT_TEXT('sub_agent_start')])
          d.world.contextHangs = true
          await d.clock.advance(2 * MIN)
          const pending = tool($, agentId)
          await d.clock.settle()
          await d.clock.advance(CONTEXT_DEADLINE_MS)
          const ran = await pending
          expect(ran.deny).toBeUndefined()
          expect(said(ran)).toMatch(/had not answered within the hook deadline.*still apply/)
          expect(said(ran)).not.toMatch(/loading|could not be delivered|arrive/)
          const again = tool($, agentId)
          await d.clock.settle()
          await d.clock.advance(CONTEXT_DEADLINE_MS)
          expect(said(await again)).not.toContain('had not answered within the hook deadline')
        })
      }

      test('a session holding a bundle and owed nothing is held once the bundle is no longer current: told once that its instructions still apply, then, after 2 minutes, the hold line once, and every tool call runs', async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        expect((await tool($)).deny).toBeUndefined()
        d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable', unreachable_since: '2026-10-03T08:00:00.000Z' } }
        await d.clock.advance(2 * MIN)
        const first = await tool($)
        expect(first.deny).toBeUndefined()
        expect(said(first)).toMatch(/still apply/)
        expect(said(first)).not.toMatch(/critical/i)
        // told once, not on every call
        expect(said(await tool($))).not.toMatch(/still apply/)
        await d.clock.advance(RETRY_WINDOW_MS)
        const held = await tool($)
        expect(held.deny).toBeUndefined()
        expect(said(held)).toMatch(/CRITICAL/)
        expect(said(held)).toContain('GET /api/behavior-events/bundle')
        // the hold line is told once too, and every tool runs
        const again = await tool($)
        expect(again.deny).toBeUndefined()
        expect(said(again)).not.toMatch(/CRITICAL/)
        expect((await $.tool.call({ tool: 'mcp__plugin_50arms_platform__session_connect' } as any)).deny).toBeUndefined()
        d.world.bundle.override = undefined
        expect((await $.prompt.submit({ text: 'back' })).context).toBeDefined()
        expect((await tool($)).deny).toBeUndefined()
      })

      test('a session told that its instructions still apply, then compacted while the bundle is still out, reads once that its texts are loading, and then receives them', async ($, on) => {
        const d = await started($, on)
        await firstPrompt($, 'startup')
        d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
        await d.clock.advance(2 * MIN)
        expect(said(await tool($))).toMatch(/still apply/)
        d.world.momentTexts.compaction = [momentText('Compacted.')]
        const compacted = await firstPrompt($, 'compact')
        expect(compacted.context.filter((c: string) => /are loading/.test(c))).toHaveLength(1)
        expect(said(await tool($))).not.toMatch(/are loading|still apply/)
        d.world.bundle.override = undefined
        await d.clock.advance(MIN)
        const arrived = said(await tool($))
        expect(arrived).toMatch(/have arrived/)
        expect(arrived).toContain('Compacted.')
      })

      // CP-169: an MCP server older than the plugin refuses the bundle fetch's `reply_to_file`; the hold has its own reason and ends once the server is current. Every call runs (dan, 2026-11-28)
      test('a session whose running MCP is older than the plugin is held as stale_mcp: 50arms_api and session_connect run, and the hold ends once the server is current', async ($, on) => {
        const d = await started($, on, { mcp: 'beforeReplyToFile' })
        await $.prompt.submit({ text: 'hello' })
        await d.clock.advance(RETRY_WINDOW_MS + 1_000)
        expect(said(await tool($))).toMatch(/CRITICAL/)
        expect(((await $.tool.call({ tool: 'mcp__plugin_50arms_platform__50arms_api', method: 'GET', path: '/api/auth/me' } as any)) as any).deny).toBeUndefined()
        expect(((await $.tool.call({ tool: 'mcp__plugin_50arms_platform__session_connect' } as any)) as any).deny).toBeUndefined()
        await d.clock.settle()
        const open = reports(d).filter(r => r.kind === 'hold')
        expect(open).toHaveLength(1)
        expect(open[0]).toMatchObject({ reason: 'stale_mcp' })
        d.setMcp('up')
        await $.prompt.submit({ text: 'restarted' })
        await d.clock.settle()
        expect((await tool($)).deny).toBeUndefined()
        expect(reports(d).filter(r => r.kind === 'hold' && r.ended_at !== undefined)).toHaveLength(1)
      })

      test('a start with no bundle is owed: the start hook tells the loading line once, every tool call runs, and once a bundle arrives the owed texts are told beside the next result', async ($, on) => {
        const d = await started($, on)
        d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
        await firstPrompt($, 'startup')
        const sub = await $.classic.SubagentStart(SUB)
        expect((sub.additionalContext ?? []).join('\n')).toMatch(/loading/)
        const during = await tool($, 'a1')
        expect(during.deny).toBeUndefined()
        expect(said(during)).not.toMatch(/loading/)
        d.world.bundle.override = undefined
        await d.clock.advance(MIN)
        // the next call of the sub-agent runs and carries its owed start text
        const arrived = await tool($, 'a1')
        expect(arrived.deny).toBeUndefined()
        expect(said(arrived)).toContain(EVENT_TEXT('sub_agent_start'))
        expect((await tool($, 'a1')).deny).toBeUndefined()
      })

      // CP-335: an owed start is told as the sub-agent's start was seen: its type and its own slots, never a blank moment
      test("an owed sub-agent start is told with the sub-agent's type and slots: a `!fork` attachment reaches the sub-agent and never the fork", async ($, on) => {
        const d = await started($, on)
        d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['Mantra for {{slot:sub_agent_id}}.'], { id: 320, matcher: { profile: '!fork' }, slots: ['sub_agent_id'] })
        d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
        await firstPrompt($, 'startup')
        await $.classic.SubagentStart(SUB)
        await $.classic.SubagentStart({ agent_id: 'f1', agent_type: 'fork' })
        d.world.bundle.override = undefined
        await d.clock.advance(MIN)
        expect(said(await tool($, 'a1'))).toContain('Mantra for a1.')
        expect(said(await tool($, 'f1'))).not.toContain('Mantra')
      })

      test('a plugin below the floor is held with the version to update to, and the open hold is reported, then ended', async ($, on) => {
        const d = await started($, on)
        d.world.bundle.minPlugin = '9.0.0'
        await $.prompt.submit({ text: 'hello' })
        await d.clock.advance(RETRY_WINDOW_MS + 1_000)
        expect(said(await tool($))).toMatch(/9\.0\.0/)
        await d.clock.settle()
        const open = reports(d).filter(r => r.kind === 'hold')
        expect(open).toHaveLength(1)
        expect(open[0]).toMatchObject({ kind: 'hold', agent_id: null, plugin_version: PLUGIN_VERSION })
        expect(open[0].ended_at).toBeUndefined()
        d.world.bundle.minPlugin = '0.17.0'
        await $.prompt.submit({ text: 'fixed' })
        await d.clock.settle()
        const ended = reports(d).filter(r => r.kind === 'hold' && r.ended_at !== undefined)
        expect(ended).toHaveLength(1)
        expect(ended[0].started_at).toBe(open[0].started_at)
      })

      test('a bundle that cannot be read holds the context like a failed fetch', async ($, on) => {
        const d = await started($, on)
        d.world.bundle.override = { status: 200, body: { version: 'not a version' } }
        await $.prompt.submit({ text: 'hello' })
        await d.clock.advance(RETRY_WINDOW_MS + 1_000)
        expect(said(await tool($))).toMatch(/CRITICAL/)
      })
    })

    describe('the reports', () => {
      test('a delivery report that fails is retried at 1, 2 and 4 minutes, then fails loudly: the context is told once, the band shows it, and one report_failed item is sent in a request of its own', async ($, on) => {
        const d = await started($, on)
        d.world.reportReplies['POST /api/plan-sessions/me/behavior-events'] = { status: 500, body: { error: 'report boom' } }
        // one delivery, so one report fails
        await $.classic.SubagentStart(SUB)
        await d.clock.settle()
        const before = d.world.deliveryReports.length
        await d.clock.advance(MIN)
        await d.clock.advance(2 * MIN)
        await d.clock.advance(4 * MIN)
        // the report_failed item is sent by the flush the loud failure schedules, a second later
        await d.clock.advance(2_000)
        await d.clock.settle()
        expect(d.world.deliveryReports.length).toBeGreaterThan(before)
        const failed = reports(d).filter(r => r.kind === 'report_failed')
        expect(failed).toHaveLength(1)
        expect(failed[0]).toMatchObject({ kind: 'report_failed', plugin_version: PLUGIN_VERSION })
        // the report_failed item follows the same bound (the send and 3 retries) and, once they are spent, is dropped without a further report about it
        await d.clock.advance(10 * MIN)
        const attempts = reports(d).filter(r => r.kind === 'report_failed')
        expect(attempts).toHaveLength(1 + RETRY_DELAYS_MS.length)
        expect(new Set(attempts.map(r => r.at)).size).toBe(1)
      })

      test('a 400 is a contract mismatch: not retried, failed loudly at once', async ($, on) => {
        const d = await started($, on)
        d.world.reportReplies['POST /api/plan-sessions/me/behavior-events'] = { status: 400, body: { error: 'bad_report' } }
        // one delivery, so one report fails
        await $.classic.SubagentStart(SUB)
        await d.clock.settle()
        const sends = d.world.deliveryReports.length
        await d.clock.advance(10 * MIN)
        // only the report_failed item follows, once
        expect(d.world.deliveryReports.length).toBeLessThanOrEqual(sends + 1)
        expect(reports(d).filter(r => r.kind === 'report_failed')).toHaveLength(1)
      })
    })
  })
}
