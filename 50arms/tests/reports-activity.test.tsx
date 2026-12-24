import "./run-tests-with-npm-test.generated"
// DX-4235: the activity report, as function hooks. A plan-connected session tells the dashboard (POST /api/plan-sessions/me/activity)
// when a sub-agent starts and ends and when a background shell starts and ends, so its running count opens and closes with them; a
// working sub-agent re-posts its row so it never reads as silent (comment 10017). Checked as the engine runs the hooks, on both surfaces.
import { describe, expect } from 'claude-code/testing'

import { STARTUP_DEADLINE_MS } from '../hooks/plan/startup'
import { staleMcpLine } from '../hooks/relay/refusal'
import { LIVENESS_MS, agentRow, endedShells, liveAgentsWaitMs, shellRow } from '../hooks/reports/activity'
import { test, SURFACES, activityRows, answerEngineClear, answerReportEvents, dashboard, engineClears, finishes, forceRefresh, liveAgentLists, liveAgentReports, startSession } from './plan-kit'

const START = { agent_id: 'a1b2c3', agent_type: 'general-purpose' }
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
// the engine's result of a Bash call it moved to the background: the id it lists the shell under in `background_tasks`
const BACKGROUNDED = { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bjlibh54w' }, text: 'Command running in background with ID: bjlibh54w' }
const shell = (id: string, status = 'running') => ({ id, type: 'shell', status, description: 'sleep' })

describe('the activity rows (pure)', () => {
  test('a row carries every field the stats wire requires, the transcript-only facts unknown', () => {
    expect(agentRow('agent-abc', 'Explore', 5, null)).toEqual({
      kind: 'agent',
      activityId: 'agent-abc',
      agentType: 'Explore',
      description: null,
      startedAt: 5,
      lastActivityAt: 5,
      finishedAt: null,
      parentActivityId: null,
      effort: null,
      currentActivity: null,
      endStatus: null,
      briefIssueId: null,
    })
    expect(shellRow('b1', 'Run the tests', 7, null)).toMatchObject({ kind: 'bash', activityId: 'b1', agentType: null, description: 'Run the tests', startedAt: 7, lastActivityAt: 7, finishedAt: null })
    expect(shellRow('b1', null, 7, 7)).toMatchObject({ description: null, finishedAt: 7 })
  })

  test('a shell has ended when the snapshot no longer lists it running', () => {
    expect(endedShells(['b1', 'b2', 'b3'], [shell('b1'), shell('b2', 'completed')])).toEqual(['b2', 'b3'])
  })
})

test('the waits between the tries of the live sub-agent list double from 2 s and are never longer than a minute', () => {
  expect([1, 2, 3, 4, 5, 6, 50].map(liveAgentsWaitMs)).toEqual([2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000])
})

for (const surface of SURFACES) {
  describe(`the sub-agent rows on ${surface}`, () => {
    test('a sub-agent start posts one running agent-<id> row, timed by the hook', async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await d.clock.advance(3_000)
      const now = d.clock.now()
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      expect(activityRows(d)).toEqual([agentRow('agent-a1b2c3', 'general-purpose', now, null)])
    })

    test("its turn's end posts its finish, for a clean stop and for a failed sub-agent (no SubagentStop, no clear)", async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await $.classic.SubagentStart({ ...START, agent_id: 'f00' })
      await d.clock.advance(5_000)
      const now = d.clock.now()
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      // the failed one: its turn ends on an error
      await $.turn.complete({ ...TURN, reason: 'error', agentId: 'f00' })
      await d.clock.settle()
      expect(finishes(d)).toEqual([agentRow('agent-a1b2c3', null, now, now), agentRow('agent-f00', null, now, now)])
    })

    test("a resumed sub-agent opens again and its next turn finishes it again; a turn with no start since its finish owes nothing", async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await $.classic.SubagentStart(START)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await d.clock.settle()
      expect(activityRows(d).map(r => r.finishedAt === null)).toEqual([true, false, true, false])
    })

    test("the main loop's turn and a turn of an agent this session never started (an engine fork) post nothing", async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.turn.complete(TURN)
      await $.turn.complete({ ...TURN, agentId: 'fork-1' })
      await d.clock.settle()
      expect(d.reports).toEqual([])
    })
  })

  describe(`the background shell rows on ${surface}`, () => {
    test('a call whose result names a background task posts one running bash row keyed by it; a foreground call posts nothing', async ($, on) => {
      let answer: any = BACKGROUNDED
      on('tool.call', () => answer)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      const now = d.clock.now()
      const r = await $.tool.call({ tool: 'Bash', command: 'sleep 99 --token sk-ant-api03-AbCdEf1234567890XyZ', description: 'Wait in C:\\work for the build', run_in_background: true } as any)
      expect(r.text).toBe(BACKGROUNDED.text)
      answer = { result: { stdout: 'hi', stderr: '', interrupted: false }, text: 'hi' }
      await $.tool.call({ tool: 'Bash', command: 'echo hi' } as any)
      await d.clock.settle()
      // labelled by its description, redacted (PBLM-2121); its command never travels
      expect(activityRows(d)).toEqual([shellRow('bjlibh54w', 'Wait in [path] for the build', now, null)])
      expect(JSON.stringify(d.reports)).not.toContain('sk-ant')
    })

    test('a long description leaves the machine as a label of 120 characters', async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.tool.call({ tool: 'Bash', command: 'sleep 99', description: 'wait '.repeat(60), run_in_background: true } as any)
      await d.clock.settle()
      expect(activityRows(d).map(r => r.description)).toEqual([`${'wait '.repeat(24).slice(0, 117)}...`])
    })

    test('a signed-in session on no plan (a card or neither) opens a shell row for a backgrounded command and its end closes it (CP-85)', async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      await d.clock.advance(3_000)
      const start = d.clock.now()
      await $.tool.call({ tool: 'Bash', command: 'sleep 99', run_in_background: true } as any)
      await d.clock.settle()
      expect(activityRows(d)).toEqual([shellRow('bjlibh54w', null, start, null)])
      await d.clock.advance(10_000)
      const end = d.clock.now()
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      await d.clock.settle()
      expect(activityRows(d).filter(r => r.finishedAt !== null)).toEqual([shellRow('bjlibh54w', null, end, end)])
    })

    test('a Stop or SubagentStop whose snapshot no longer lists a shell running finishes it; one still running stays open until a later Stop', async ($, on) => {
      let answer: any = BACKGROUNDED
      on('tool.call', () => answer)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.tool.call({ tool: 'Bash', command: 'sleep 99', run_in_background: true } as any)
      answer = { ...BACKGROUNDED, result: { ...BACKGROUNDED.result, backgroundTaskId: 'b2' } }
      await $.tool.call({ tool: 'Bash', command: 'sleep 5', run_in_background: true } as any)
      await d.clock.settle()
      await d.clock.advance(10_000)
      const first = d.clock.now()
      // b2 is gone, bjlibh54w still runs
      await $.classic.SubagentStop({ agent_id: 'a9', stop_hook_active: false, agent_transcript_path: '/x/agent-a9.jsonl', agent_type: 'Explore', background_tasks: [shell('bjlibh54w'), { id: 'a9', type: 'subagent', status: 'running', description: 'x' }] } as any)
      await d.clock.settle()
      expect(activityRows(d).filter(r => r.finishedAt !== null)).toEqual([shellRow('b2', null, first, first)])
      await d.clock.advance(10_000)
      const second = d.clock.now()
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      await d.clock.settle()
      expect(activityRows(d).filter(r => r.finishedAt !== null)).toEqual([shellRow('b2', null, first, first), shellRow('bjlibh54w', null, second, second)])
      // closed once: a further Stop has nothing left to finish
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      await d.clock.settle()
      expect(activityRows(d).filter(r => r.finishedAt !== null)).toHaveLength(2)
    })

    // DX-5060: the dashboard decides a session is busy from its own running set; the PUT /api/plan-sessions/me/background-work route is
    // gone from the server, so no hook may call it (a call would be a 404 toasted at every Stop).
    test('no hook calls PUT /api/plan-sessions/me/background-work, through a whole session of starts, stops, heartbeats and a failure', async ($, on) => {
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      answerReportEvents(on)
      on('classic.StopFailure', () => ({}) as any)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.advance(LIVENESS_MS + 1_000)
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1b2c3' } as any)
      await $.classic.SubagentStop({ agent_id: 'a1b2c3', stop_hook_active: false, agent_transcript_path: '/x/agent-a1b2c3.jsonl', agent_type: 'Explore', background_tasks: [shell('b1')] } as any)
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [shell('b1')] } as any)
      await $.classic.StopFailure({ error: 'server_error' } as any)
      await d.clock.settle()
      expect(d.api.filter(a => a.path.includes('background-work'))).toEqual([])
      expect(d.calls.filter(c => JSON.stringify(c.args).includes('background-work'))).toEqual([])
      // the session did report (so the checks above ran against a live report path, not a silent one)
      expect(activityRows(d).length).toBeGreaterThan(0)
    })
  })

  describe(`a working sub-agent's liveness on ${surface} (comment 10017)`, () => {
    test('its own tool calls re-post its row at most once a minute, each with a fresh lastActivityAt and the count (at least 1)', async ($, on) => {
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      const posts = () => activityRows(d).filter(r => r.finishedAt === null && r.kind === 'agent')
      // 10 s after the start: not yet due
      await d.clock.advance(10_000)
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1b2c3' } as any)
      await d.clock.settle()
      expect(posts()).toHaveLength(1)
      // a minute and a second after the start: due
      await d.clock.advance(51_000)
      const beat = d.clock.now()
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1b2c3' } as any)
      await d.clock.settle()
      expect(posts()).toEqual([expect.anything(), agentRow('agent-a1b2c3', null, beat, null)])
      // two calls 10 s apart after that: one post; 61 s apart: two
      await d.clock.advance(10_000)
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1b2c3' } as any)
      await d.clock.advance(LIVENESS_MS - 10_000 + 1_000)
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1b2c3' } as any)
      await d.clock.settle()
      expect(posts()).toHaveLength(3)
    })

    test('a sub-agent whose turn ended, or one this session never started, makes no liveness post', async ($, on) => {
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await d.clock.advance(2 * LIVENESS_MS)
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1b2c3' } as any)
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'stranger' } as any)
      await d.clock.settle()
      expect(activityRows(d).filter(r => r.finishedAt === null)).toHaveLength(1)
    })
  })

  describe(`silence and failures on ${surface}`, () => {
    test('a session that is not signed in makes no report call on any activity event, and its tool results carry no time stamp', async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on, { signedOut: 'signed-out' })
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      const r = await $.tool.call({ tool: 'Bash', command: 'sleep 9', run_in_background: true, agentId: 'a1b2c3' } as any)
      await d.clock.advance(2 * LIVENESS_MS)
      await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1b2c3' } as any)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await $.classic.SubagentStop({ agent_id: 'a1b2c3', stop_hook_active: false, agent_transcript_path: '/x/agent-a1b2c3.jsonl', agent_type: 'Explore', background_tasks: [] } as any)
      await d.clock.settle()
      expect(d.reports).toEqual([])
      expect(r.context).toHaveLength(0)
    })

    test("a signed-in session on no plan reports its sub-agents too: they are rows of the account's running-agent count (DX-5593)", async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      await d.clock.advance(3_000)
      const now = d.clock.now()
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      expect(activityRows(d)).toEqual([agentRow('agent-a1b2c3', 'general-purpose', now, null)])
    })

    test('a report the dashboard refuses, or one the engine cannot send, is one toast each, never swallowed', async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      d.world.reportReplies['POST /api/plan-sessions/me/activity'] = { status: 500, body: { error: 'activity boom' } }
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      d.world.reportReplies['POST /api/plan-sessions/me/activity'] = { deny: 'request timed out after 60000ms' }
      await $.classic.SubagentStart({ ...START, agent_id: 'second' })
      await d.clock.settle()
      expect(d.toasts.filter(t => t.startsWith('50 Arms activity report failed'))).toEqual([
        '50 Arms activity report failed: 500: activity boom',
        '50 Arms activity report failed: mcp: 50arms: $.mcp.call: request timed out after 60000ms',
      ])
    })

    test('a refusal toasts too: the dashboard has the session on no plan, any other 409, a lapsed key', async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      d.world.reportReplies['POST /api/plan-sessions/me/activity'] = { status: 409, body: { error: 'session_not_connected' } }
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      d.world.reportReplies['POST /api/plan-sessions/me/activity'] = { status: 409, body: { error: 'something_else' } }
      await $.classic.SubagentStart({ ...START, agent_id: 'second' })
      await d.clock.settle()
      d.world.reportReplies['POST /api/plan-sessions/me/activity'] = {}
      d.world.signedOut = 'lapsed'
      await $.classic.SubagentStart({ ...START, agent_id: 'third' })
      await d.clock.settle()
      const failed = d.toasts.filter(t => t.startsWith('50 Arms activity report failed'))
      expect(failed).toHaveLength(3)
      expect(failed[0]).toContain('409: session_not_connected')
      expect(failed[1]).toContain('409: something_else')
      expect(failed[2]).toContain('no longer accepts this session')
    })
  })

  describe(`what the reports need of the plan state on ${surface}`, () => {
    test("a close owed while a plan refresh has failed (the view holds no plan for a moment) still goes out: a sub-agent's finish and a shell's end", async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await $.tool.call({ tool: 'Bash', command: 'sleep 9', run_in_background: true } as any)
      await d.clock.settle()
      d.failList()
      await forceRefresh($, d)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      await d.clock.settle()
      expect(activityRows(d).filter(r => r.finishedAt !== null).map(r => r.activityId)).toEqual(['agent-a1b2c3', 'bjlibh54w'])
    })

    test('a revoked key is a session known to be off: what it owed is dropped, nothing is posted, nothing toasts', async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      d.world.signedOut = 'revoked'
      await forceRefresh($, d)
      const before = d.reports.length
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await d.clock.settle()
      expect(d.reports.slice(before)).toEqual([])
      expect(d.toasts.filter(t => t.includes('report failed'))).toEqual([])
    })

    test("a sub-agent's end seen while its key is revoked forgets everything owed: back with a key, the shell it had opened is never closed from here", async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await $.tool.call({ tool: 'Bash', command: 'sleep 9', run_in_background: true } as any)
      await d.clock.settle()
      d.world.signedOut = 'revoked'
      await forceRefresh($, d)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      d.world.signedOut = null
      await forceRefresh($, d)
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      await d.clock.settle()
      expect(finishes(d)).toEqual([])
    })

    test("a stop seen while its key is revoked forgets everything owed: back with a key, the sub-agent's end posts nothing", async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      d.world.signedOut = 'revoked'
      await forceRefresh($, d)
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      d.world.signedOut = null
      await forceRefresh($, d)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await d.clock.settle()
      expect(finishes(d)).toEqual([])
    })

    test("a main-session Stop seen while its key is revoked forgets everything owed: back with a key, the sub-agent's end posts nothing", async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      d.world.signedOut = 'revoked'
      await forceRefresh($, d)
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      d.world.signedOut = null
      await forceRefresh($, d)
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await d.clock.settle()
      expect(finishes(d)).toEqual([])
    })

    test('nothing new opens while the plan state is unknown: no start row, no shell row, no liveness post', async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      d.failList()
      await forceRefresh($, d)
      await $.classic.SubagentStart({ ...START, agent_id: 'later' })
      await d.clock.advance(2 * LIVENESS_MS)
      await $.tool.call({ tool: 'Bash', command: 'sleep 9', run_in_background: true, agentId: 'a1b2c3' } as any)
      await d.clock.settle()
      expect(activityRows(d).map(r => r.activityId)).toEqual(['agent-a1b2c3'])
    })

    test('a session whose key is revoked while a sub-agent runs drops what it owed: the dashboard takes no report from it, so nothing is posted and nothing toasts', async ($, on) => {
      on('tool.call', () => BACKGROUNDED as any)
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await $.tool.call({ tool: 'Bash', command: 'sleep 9', run_in_background: true } as any)
      await d.clock.settle()
      d.world.signedOut = 'revoked'
      await forceRefresh($, d)
      const before = d.reports.length
      await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
      await $.classic.Stop({ stop_hook_active: true, background_tasks: [] } as any)
      await d.clock.settle()
      expect(d.reports.slice(before)).toEqual([])
      expect(d.toasts.filter(t => t.includes('report failed'))).toEqual([])
    })
  })

  // CP-258: a new Claude Code process tells the dashboard which sub-agents it has alive, so the rows of the sub-agents the process before it lost end as orphaned.
  describe(`the live sub-agent list of a new process on ${surface}`, () => {
    const start = (d: any, source: string) => ({ source, cwd: '/work', session_id: d.world.sessionId, transcript_path: '/work/main.jsonl' }) as any
    const ACTIVITY = 'POST /api/plan-sessions/me/activity'
    const failureToasts = (d: any) => d.toasts.filter((t: string) => t.startsWith('50 Arms live sub-agents report failed'))
    const build = (on: any, options: object = {}) => {
      answerReportEvents(on)
      answerEngineClear(on)
      return dashboard(on, { stateSteps: true, ...options })
    }

    for (const source of ['startup', 'resume']) {
      test(`a new process's ${source} start sends one empty list; its later clear and compaction and its routine reports send none`, async ($, on) => {
        const d = build(on)
        await startSession($, d, surface)
        await $.classic.SessionStart(start(d, source))
        await d.clock.settle()
        expect(liveAgentLists(d)).toEqual([[]])
        await engineClears($, d)
        await $.classic.SessionStart(start(d, 'compact'))
        await forceRefresh($, d)
        await $.classic.SubagentStart(START)
        await $.turn.complete({ ...TURN, agentId: 'a1b2c3' })
        await d.clock.settle()
        expect(liveAgentLists(d)).toEqual([[]])
        expect(activityRows(d).map(r => r.activityId)).toEqual(['agent-a1b2c3', 'agent-a1b2c3'])
      })
    }

    // CP-412: a session resumed late has lost its team agent for a moment, so its first read is refused
    test('a resumed session whose reads are refused for want of a team agent sends its list within 5 s, with no turn or prompt', async ($, on) => {
      const d = build(on)
      d.world.agentGate = 'agent_not_held'
      await startSession($, d, surface)
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.advance(5_000)
      expect(liveAgentLists(d)).toEqual([[]])
    })

    test('a /resume typed inside the process sends no list: its background sub-agents still run', async ($, on) => {
      const d = build(on)
      await startSession($, d, surface)
      await $.classic.SessionStart(start(d, 'startup'))
      await d.clock.settle()
      await $.session.end({ reason: 'resume', sessionId: d.world.sessionId } as any)
      d.wipeState()
      await $.classic.SessionStart(start(d, 'resume'))
      await forceRefresh($, d)
      expect(liveAgentLists(d)).toEqual([[]])
    })

    // CP-412: Claude Code's own order: the start hook runs before the process is tied to its session, then session.start follows with the first load, here refused for want of a team agent
    test('a resume in the order Claude Code starts a session sends exactly one list within 5 s', async ($, on) => {
      const d = build(on)
      d.world.agentGate = 'agent_not_held'
      d.unbind()
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.settle()
      expect(liveAgentLists(d)).toEqual([])
      d.bind()
      await startSession($, d, surface)
      await d.clock.advance(5_000)
      expect(liveAgentLists(d)).toEqual([[]])
      await d.clock.advance(120_000)
      expect(liveAgentLists(d)).toEqual([[]])
    })

    test('a plan load that lands while a try is still out sends no second list', async ($, on) => {
      const d = build(on)
      await startSession($, d, surface)
      d.world.reportReplies[ACTIVITY] = { delayMs: 2_000 }
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.settle()
      expect(liveAgentLists(d)).toHaveLength(1)
      await forceRefresh($, d)
      expect(liveAgentLists(d)).toHaveLength(1)
      await d.clock.advance(60_000)
      expect(liveAgentLists(d)).toHaveLength(1)
    })

    test('a plan load that lands while a try is still out sends the list again when that try is then refused for want of a team agent', async ($, on) => {
      const d = build(on)
      await startSession($, d, surface)
      d.world.reportReplies[ACTIVITY] = { delayMs: 2_000, status: 403, body: { error: 'agent_not_held', state: 'agent_not_held' } }
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.settle()
      delete d.world.reportReplies[ACTIVITY]
      await forceRefresh($, d)
      expect(liveAgentLists(d)).toHaveLength(1)
      await d.clock.advance(2_000)
      expect(liveAgentLists(d)).toHaveLength(2)
    })

    test('a platform server older than the plugin is asked once, and the person is told its update step once', async ($, on) => {
      const d = build(on)
      await startSession($, d, surface)
      d.setMcp('strictKeys')
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.advance(300_000)
      expect(d.backgroundRefusals.filter((c: string) => c === ACTIVITY)).toHaveLength(1)
      expect(failureToasts(d)).toHaveLength(1)
      expect(failureToasts(d)[0]).toContain(staleMcpLine(false))
    })

    test('a session that must claim a team agent first waits quietly and sends its list with the load that follows the claim', async ($, on) => {
      const d = build(on)
      d.world.agentGate = 'agent_needed'
      await startSession($, d, surface)
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.advance(120_000)
      expect(liveAgentLists(d)).toEqual([])
      expect(failureToasts(d)).toEqual([])
      d.world.agentGate = null
      await forceRefresh($, d)
      expect(liveAgentLists(d)).toEqual([[]])
    })

    test('a list the dashboard refuses is sent again by itself, naming the sub-agents alive by then and the same process start, with one toast in all', async ($, on) => {
      const d = build(on)
      d.world.agentGate = 'agent_not_held'
      await startSession($, d, surface)
      d.world.reportReplies[ACTIVITY] = { status: 500 }
      const startedAt = d.clock.now()
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.settle()
      expect(liveAgentReports(d)).toEqual([{ liveAgents: [], processStartedAt: startedAt }])
      await $.classic.SubagentStart(START)
      await d.clock.advance(2_000)
      expect(liveAgentReports(d).slice(1)).toEqual([{ liveAgents: ['agent-a1b2c3'], processStartedAt: startedAt }])
      delete d.world.reportReplies[ACTIVITY]
      await d.clock.advance(4_000)
      expect(liveAgentLists(d)).toHaveLength(3)
      await d.clock.advance(300_000)
      expect(liveAgentLists(d)).toHaveLength(3)
      expect(failureToasts(d)).toHaveLength(1)
    })

    test('a list that gets no answer within 3 s is sent again', async ($, on) => {
      const d = build(on)
      d.world.agentGate = 'agent_not_held'
      await startSession($, d, surface)
      d.world.reportReplies[ACTIVITY] = { delayMs: 3_600_000 }
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.advance(3_000)
      expect(failureToasts(d)).toHaveLength(1)
      delete d.world.reportReplies[ACTIVITY]
      await d.clock.advance(2_000)
      expect(liveAgentLists(d)).toEqual([[], []])
    })

    test('a process Claude Code has not tied to its session yet sends its list within a second of being tied, with no toast', async ($, on) => {
      const d = build(on)
      d.unbind()
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.advance(10_000)
      expect(liveAgentLists(d)).toEqual([])
      d.bind()
      await d.clock.advance(1_000)
      expect(liveAgentLists(d)).toEqual([[]])
      expect(failureToasts(d)).toEqual([])
    })

    test('a process still not tied to its session when the start-up time is over tells the person once and goes on trying', async ($, on) => {
      const d = build(on)
      d.unbind()
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.advance(STARTUP_DEADLINE_MS - 1_000)
      expect(failureToasts(d)).toEqual([])
      await d.clock.advance(120_000)
      expect(failureToasts(d)).toHaveLength(1)
      d.bind()
      await d.clock.advance(60_000)
      expect(liveAgentLists(d)).toEqual([[]])
      expect(failureToasts(d)).toHaveLength(1)
    })

    test('a list held back by a server that is not connected goes out once it is, with no toast of its own', async ($, on) => {
      const d = build(on)
      d.world.agentGate = 'agent_not_held'
      await startSession($, d, surface)
      d.setMcp('down')
      await $.classic.SessionStart(start(d, 'resume'))
      await d.clock.advance(120_000)
      d.setMcp('up')
      const before = liveAgentLists(d).length
      await d.clock.advance(60_000)
      expect(liveAgentLists(d).slice(before)).toEqual([[]])
      expect(failureToasts(d)).toEqual([])
    })

    for (const signedOut of ['signed-out', 'revoked'] as const) {
      test(`a session whose sign-in is ${signedOut} waits quietly, and after the sign-in names the sub-agents it has alive by their activity ids, though it holds no team agent yet`, async ($, on) => {
        const d = build(on, { signedOut })
        await startSession($, d, surface)
        await $.classic.SessionStart(start(d, 'resume'))
        await $.classic.SubagentStart(START)
        await d.clock.settle()
        const before = liveAgentLists(d).length
        await d.clock.advance(120_000)
        expect(liveAgentLists(d)).toHaveLength(before)
        expect(failureToasts(d)).toEqual([])
        d.world.signedOut = null
        d.world.agentGate = 'agent_not_held'
        await forceRefresh($, d)
        expect(liveAgentLists(d).slice(before)).toEqual([['agent-a1b2c3']])
      })
    }

    test('a reload of the plugin carries on a list still owed, with the process start it had', async ($, on) => {
      const d = build(on)
      // the load fails, so it cannot be what sends the list
      d.world.routeThrows['GET /api/plan-sessions/me'] = 'request timed out'
      d.seedState('liveAgentsReport', { processStartedAt: 1_234, tries: 3, told: true })
      await startSession($, d, surface)
      await d.clock.settle()
      expect(liveAgentReports(d)).toEqual([{ liveAgents: [], processStartedAt: 1_234 }])
    })

    test('a reload onto this version sends no list for the mark an older version left behind', async ($, on) => {
      const d = build(on)
      d.seedState('liveAgentsOwed', true)
      await startSession($, d, surface)
      await forceRefresh($, d)
      expect(liveAgentLists(d)).toEqual([])
    })
  })
}
