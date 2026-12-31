import "./run-tests-with-npm-test.generated"
// CP-292: the plugin tells 50 Arms when a permission prompt has stayed open and when it is answered, and refuses a prompt at once while the bundle gives the refusal a text. The pure parts first
// (hooks/permission/prompts.ts), then the hooks through the kit's stand-in dashboard (`world.permissionPrompts`, `world.bundle.events`).
import { describe, expect } from 'claude-code/testing'

import { NO_PROMPTS, PROMPT_REPORT_AFTER_MS, PROMPT_RETRY_MAX_MS, PROMPT_RETRY_MS, agentEnded, allEnded, bodyOf, decided, delivered, dueIn, opened, retryDelay, settled, sinceOf } from '../hooks/permission/prompts'
import { test, SURFACES, bundleEvent, dashboard, startSession } from './plan-kit'

const S = 1000
const REFUSED = 'permission_prompt.refused'
const REFUSAL_TEXT = 'Open a problem on the card instead and carry on.'
const ISO = (ms: number) => new Date(ms).toISOString()

describe('open permission prompts (pure)', () => {
  test('a prompt is reported only once it has stayed open 10 seconds', () => {
    const s = opened(NO_PROMPTS, 'main', 'Bash', 1000)
    expect(sinceOf(s, 1000 + PROMPT_REPORT_AFTER_MS - 1)).toBeNull()
    expect(sinceOf(s, 1000 + PROMPT_REPORT_AFTER_MS)).toBe(1000)
    expect(dueIn(s, 1000 + 4 * S)).toBe(PROMPT_REPORT_AFTER_MS - 4 * S)
    expect(dueIn(s, 1000 + PROMPT_REPORT_AFTER_MS)).toBeNull()
  })

  test('with two prompts the report names the older, moves to the newer when the older is answered and clears when none is left', () => {
    let s = opened(opened(NO_PROMPTS, 'main', 'Bash', 1000), 'a1', 'Write', 5000)
    expect(sinceOf(s, 20_000)).toBe(1000)
    s = settled(s, 'main', 'Bash')
    expect(sinceOf(s, 20_000)).toBe(5000)
    s = settled(s, 'a1', 'Write')
    expect(sinceOf(s, 20_000)).toBeNull()
  })

  test('an answer settles the oldest prompt of the same agent and tool only', () => {
    const s = opened(opened(NO_PROMPTS, 'main', 'Bash', 1000), 'main', 'Bash', 2000)
    expect(settled(s, 'main', 'Bash').open).toEqual([{ key: 'main', tool: 'Bash', at: 2000 }])
    expect(settled(s, 'a1', 'Bash')).toBe(s)
    expect(settled(s, 'main', 'Write')).toBe(s)
    expect(agentEnded(s, 'main').open).toEqual([])
    expect(allEnded(s).open).toEqual([])
  })

  test('a decision repeats the same open_since for the same prompt, sends nothing while it is unchanged, and its reported_at only rises', () => {
    const s = opened(NO_PROMPTS, 'main', 'Bash', 1000)
    const first = decided(s, 12_000, false)
    expect(first.pending).toEqual({ openSince: 1000, reportedAt: 12_000 })
    expect(decided(first, 13_000, false)).toBe(first)
    const forced = decided(first, 12_000, true)
    expect(forced.pending).toEqual({ openSince: 1000, reportedAt: 12_001 })
    expect(decided(NO_PROMPTS, 1000, false).pending).toBeNull()
    expect(decided(NO_PROMPTS, 1000, true).pending).toEqual({ openSince: null, reportedAt: 1000 })
    expect(bodyOf({ openSince: 1000, reportedAt: 12_001 })).toEqual({ open_since: ISO(1000), reported_at: ISO(12_001) })
    expect(bodyOf({ openSince: null, reportedAt: 5 }).open_since).toBeNull()
  })

  test('a report stays owed until it is delivered, and a delivery of an older report leaves a newer one owed', () => {
    const a = decided(opened(NO_PROMPTS, 'main', 'Bash', 0), 11 * S, false)
    const b = decided(settled(a, 'main', 'Bash'), 12 * S, false)
    expect(b.pending).toEqual({ openSince: null, reportedAt: 12 * S })
    expect(delivered(b, a.pending!)).toBe(b)
    expect(delivered(b, b.pending!).pending).toBeNull()
  })

  test('the retry delay doubles and is capped', () => {
    expect(retryDelay(1)).toBe(PROMPT_RETRY_MS)
    expect(retryDelay(2)).toBe(2 * PROMPT_RETRY_MS)
    expect(retryDelay(20)).toBe(PROMPT_RETRY_MAX_MS)
  })
})

const INPUT = { session_id: 's1', transcript_path: '/t', cwd: '/work', tool_input: { command: 'rm x' } }
const ask = ($: any, agent?: string, tool = 'Bash') => $.classic.PermissionRequest({ ...INPUT, hook_event_name: 'PermissionRequest', tool_name: tool, ...(agent === undefined ? {} : { agent_id: agent }) })

for (const surface of SURFACES) {
  describe(`permission prompts reported on ${surface}`, () => {
    async function started($: any, on: any) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.PermissionRequest', () => ({}) as any)
      on('classic.PostToolUse', () => ({}) as any)
      on('classic.PostToolUseFailure', () => ({}) as any)
      on('classic.PermissionDenied', () => ({}) as any)
      on('classic.Interrupt', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('tool.run', () => ({ result: 'ok' }) as any)
      const d = dashboard(on, {})
      await startSession($, d, surface)
      d.world.permissionPrompts.length = 0
      return d
    }
    const reported = (d: any) => d.world.permissionPrompts as { open_since: string | null; reported_at: string }[]
    const reportToasts = (d: any) => d.toasts.filter((t: string) => t.startsWith('50 Arms did not take the report of an open permission prompt'))

    test('a prompt still open after 10 seconds is reported with the time it opened; one answered sooner is never reported', async ($, on) => {
      const d = await started($, on)
      const t0 = d.clock.now()
      await ask($)
      await d.clock.advance(9 * S)
      expect(reported(d)).toEqual([])
      await d.clock.advance(1 * S + 1)
      expect(reported(d)).toHaveLength(1)
      expect(reported(d)[0].open_since).toBe(ISO(t0))
      await $.tool.run({ tool: 'Bash', command: 'ls' } as any)
      await d.clock.settle()
      await ask($, undefined, 'Write')
      await $.classic.PostToolUse({ ...INPUT, hook_event_name: 'PostToolUse', tool_name: 'Write', tool_response: {}, tool_use_id: 'x' })
      await d.clock.advance(30 * S)
      expect(reported(d).filter(r => r.open_since !== null)).toHaveLength(1)
    })

    test('an approved prompt clears the report at the run event, before the command finishes', async ($, on) => {
      const d = await started($, on)
      await ask($)
      await d.clock.advance(11 * S)
      await $.tool.run({ tool: 'Bash', command: 'rm x' } as any)
      await d.clock.settle()
      expect(reported(d).at(-1)?.open_since).toBeNull()
    })

    test('a refused, failed or interrupted prompt clears the report', async ($, on) => {
      const d = await started($, on)
      for (const end of [
        () => $.classic.PermissionDenied({ ...INPUT, hook_event_name: 'PermissionDenied', tool_name: 'Bash', tool_use_id: 'x', reason: 'no' }),
        () => $.classic.PostToolUseFailure({ ...INPUT, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_use_id: 'x', error: 'no' }),
        () => $.classic.Interrupt({ ...INPUT, hook_event_name: 'Interrupt', source: 'user', reason: 'stop' }),
      ]) {
        await ask($)
        await d.clock.advance(11 * S)
        expect(reported(d).at(-1)?.open_since).not.toBeNull()
        await end()
        await d.clock.settle()
        expect(reported(d).at(-1)?.open_since).toBeNull()
      }
    })

    test("a sub-agent's prompt is reported and cleared the same way, and its stop ends it", async ($, on) => {
      const d = await started($, on)
      await ask($, 'a1')
      await d.clock.advance(11 * S)
      expect(reported(d).at(-1)?.open_since).not.toBeNull()
      await $.tool.run({ tool: 'Bash', command: 'x', agentId: 'a1' } as any)
      await d.clock.settle()
      expect(reported(d).at(-1)?.open_since).toBeNull()
      await ask($, 'a1')
      await d.clock.advance(11 * S)
      await $.classic.SubagentStop({ session_id: 's1', agent_id: 'a1', agent_type: 'x', stop_hook_active: false })
      await d.clock.settle()
      expect(reported(d).at(-1)?.open_since).toBeNull()
    })

    test('with two prompts open the report names the older, then the newer, then none', async ($, on) => {
      const d = await started($, on)
      const t0 = d.clock.now()
      await ask($)
      await d.clock.advance(2 * S)
      const t1 = d.clock.now()
      await ask($, 'a1')
      await d.clock.advance(11 * S)
      expect(reported(d).at(-1)?.open_since).toBe(ISO(t0))
      await $.tool.run({ tool: 'Bash', command: 'x' } as any)
      await d.clock.settle()
      expect(reported(d).at(-1)?.open_since).toBe(ISO(t1))
      await $.tool.run({ tool: 'Bash', command: 'x', agentId: 'a1' } as any)
      await d.clock.settle()
      expect(reported(d).at(-1)?.open_since).toBeNull()
    })

    test('a session start, restart or clear reports that no prompt is open', async ($, on) => {
      const d = await started($, on)
      for (const source of ['startup', 'resume', 'clear']) {
        const before = reported(d).length
        await $.classic.SessionStart({ session_id: 's1', transcript_path: '/t', cwd: '/work', hook_event_name: 'SessionStart', source })
        await d.clock.settle()
        expect(reported(d).length).toBe(before + 1)
        expect(reported(d).at(-1)?.open_since).toBeNull()
      }
    })

    test('a prompt open at a session start is ended by it', async ($, on) => {
      const d = await started($, on)
      await ask($)
      await d.clock.advance(11 * S)
      await $.classic.SessionStart({ session_id: 's1', transcript_path: '/t', cwd: '/work', hook_event_name: 'SessionStart', source: 'clear' })
      await d.clock.settle()
      expect(reported(d).at(-1)?.open_since).toBeNull()
      await d.clock.advance(60 * S)
      expect(reported(d).at(-1)?.open_since).toBeNull()
    })

    test('a command that needs no permission raises no prompt and is never reported', async ($, on) => {
      const d = await started($, on)
      await $.tool.run({ tool: 'Bash', command: 'sleep 60' } as any)
      await d.clock.advance(60 * S)
      expect(reported(d)).toEqual([])
    })

    test('a report that fails is sent again until 50 Arms takes it, the answered one included', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt'] = { status: 503, body: { error: 'down' } }
      await ask($)
      await d.clock.advance(11 * S)
      const failedSends = reported(d).length
      await d.clock.advance(40 * S)
      expect(reported(d).length).toBeGreaterThan(failedSends)
      delete d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt']
      await d.clock.advance(70 * S)
      expect(d.world.permissionPromptStored?.open_since).not.toBeNull()
      d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt'] = { status: 503, body: { error: 'down' } }
      await $.tool.run({ tool: 'Bash', command: 'x' } as any)
      await d.clock.advance(20 * S)
      expect(d.world.permissionPromptStored?.open_since).not.toBeNull()
      delete d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt']
      await d.clock.advance(70 * S)
      expect(d.world.permissionPromptStored?.open_since).toBeNull()
      const sent = reported(d).length
      await d.clock.advance(120 * S)
      expect(reported(d).length).toBe(sent)
    })

    test('a report answered 409 write_busy is kept and sent again until 50 Arms takes it', async ($, on) => {
      const d = await started($, on)
      const t0 = d.clock.now()
      d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt'] = { status: 409, body: { error: 'write_busy' } }
      await ask($)
      await d.clock.advance(11 * S)
      expect(reported(d)).toHaveLength(1)
      expect(reportToasts(d)).toEqual([])
      delete d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt']
      await d.clock.advance(70 * S)
      expect(d.world.permissionPromptStored?.open_since).toBe(ISO(t0))
    })

    test('a report refused with any other 409 is dropped with one toast', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt'] = { status: 409, body: { error: 'some_other_conflict' } }
      await ask($)
      await d.clock.advance(11 * S)
      await d.clock.advance(120 * S)
      expect(reported(d)).toHaveLength(1)
      expect(reportToasts(d)).toHaveLength(1)
      expect(reportToasts(d)[0]).toContain('some_other_conflict')
    })

    test('a newer report replaces one 50 Arms has not taken', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt'] = { status: 503, body: { error: 'down' } }
      await ask($)
      await d.clock.advance(11 * S)
      await $.tool.run({ tool: 'Bash', command: 'x' } as any)
      await d.clock.settle()
      delete d.world.reportReplies['PUT /api/plan-sessions/me/permission-prompt']
      await d.clock.advance(70 * S)
      expect(d.world.permissionPromptStored?.open_since).toBeNull()
    })

    test('while the bundle gives the refusal a text, a prompt is refused at once with it and no waiting report is sent', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events[REFUSED] = bundleEvent(REFUSED, [REFUSAL_TEXT], { reads: [] })
      const answer = await ask($)
      expect(answer?.decision).toEqual({ behavior: 'deny', message: REFUSAL_TEXT })
      const sub = await ask($, 'a1')
      expect(sub?.decision).toEqual({ behavior: 'deny', message: REFUSAL_TEXT })
      await d.clock.advance(60 * S)
      expect(reported(d)).toEqual([])
    })

    test('with the setting off the bundle lists the event with no text: the prompt is left to its person and reported', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events[REFUSED] = bundleEvent(REFUSED, [], { reads: [] })
      expect((await ask($))?.decision).toBeUndefined()
      await d.clock.advance(11 * S)
      expect(reported(d).at(-1)?.open_since).not.toBeNull()
    })

    test('with no readable bundle the prompt is left to its person and reported', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.override = { status: 500, body: { error: 'boom' } }
      expect((await ask($))?.decision).toBeUndefined()
      await d.clock.advance(11 * S)
      expect(reported(d).at(-1)?.open_since).not.toBeNull()
    })
  })
}
