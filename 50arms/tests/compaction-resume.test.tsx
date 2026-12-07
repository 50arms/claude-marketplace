import "./run-tests-with-npm-test.generated"
// DX-5385: a compaction that ends while no turn runs (the plugin's own after the agent's ready, or a typed /compact) leaves the agent idle: nothing is coming to carry
// the briefing. The plugin starts the turn itself with ONE resume prompt (the relay's prompt path), only for the main agent of a plan-connected session. The prompt's words are the bundle's
// `session.after_compaction` texts (CP-146); the plugin fills the slots (plan, cards, sub-agents, owed comments, git), and the kit's stand-in text names them.
import { describe, expect } from 'claude-code/testing'

import { relayLine, repeatLine } from '../hooks/relay/delivery'
import { CLEARED_SESSION_ID, COMPACTED_MARK, EVENT_TEXT, SESSION_ID, SURFACES, bundleEvent, dashboard, startSession, test } from './plan-kit'

const COMPACTED = { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }
const TRANSCRIPT = [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }]
const AGENT = { id: 'a1', type: '50arms:worker-sonnet-high', description: 'build the thing', status: 'running' }
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const START = { prompt: 'go', turnId: 't1' } as any
const COMPACT = { source: 'compact', cwd: '/work', session_id: 'sess-own', transcript_path: '/work/main.jsonl' }
// the main agent's own compaction: its manual session.compact enters it, and the restart consumes the entry
const restartMain = async ($: any) => {
  await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
  await $.classic.SessionStart(COMPACT)
}
const resumes = (d: any) => d.relay.submitted.filter((t: string) => t.includes(COMPACTED_MARK))

for (const surface of SURFACES) {
  describe(`the resume prompt on ${surface}`, () => {
    async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.PreCompact', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      on('session.compact', async () => COMPACTED as any)
      on('turn.complete', () => ({ text: 'done' }) as any)
      const d = dashboard(on, options)
      d.world.agents = [AGENT]
      await startSession($, d, surface)
      return d
    }

    test('a compaction with no turn running starts exactly one turn with the briefing, and the next prompt and result carry no second briefing', async ($, on) => {
      const d = await started($, on)
      await restartMain($)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(1)
      const [prompt] = resumes(d)
      expect(prompt.startsWith(relayLine(''))).toBe(true)
      expect(prompt).toContain(EVENT_TEXT('after_compaction'))
      // the values the plugin filled into the bundle's slots
      expect(prompt).toContain('Your plan is PLAN-23 50 Arms plugin.')
      expect(prompt).toContain('Open cards on your plan: 1 open: DX-9')
      expect(prompt).toContain('a1 (50arms:worker-sonnet-high) build the thing')
      expect(prompt).toContain('(branch main)')
      expect((await $.prompt.submit({ text: 'next' })).context).toHaveLength(1)
      expect((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)).context).toHaveLength(0)
      expect(resumes(d)).toHaveLength(1)
    })

    // CP-209: a plan with open cards and none In Progress once read as "none on your plan" (the briefing listed only the In Progress bucket), and the orchestrator paused believing it had no work
    test('the briefing lists the whole work list of the plan with what holds each card, though none is In Progress', async ($, on) => {
      const d = await started($, on)
      d.world.inProgress = []
      d.world.otherOpen = [
        { id: 'DX-11', title: 'Ready card' },
        { id: 'DX-12', title: 'Waits on a card', waitingOn: ['DX-11'] },
        { id: 'DX-13', title: 'Needs an answer', openProblems: 1 },
        { id: 'DX-14', title: 'Someone is on it', agent: 'Rudo' },
      ]
      await restartMain($)
      await d.clock.settle()
      const [prompt] = resumes(d)
      expect(prompt).toContain('Open cards on your plan: 4 open: DX-11 Ready card; DX-12 Waits on a card [waiting on DX-11]; DX-13 Needs an answer [open problem]; DX-14 Someone is on it [assigned to Rudo].')
      expect(prompt).not.toContain('none open')
      const read = d.api.find((a: any) => a.method === 'GET' && a.path === '/api/issues' && a.query?.filter?.status_derived === undefined)
      expect(read.query.filter).toEqual({ plan_id: 23 })
      expect(read.query.limit).toBe(25)
    })

    test('a plan with more open cards than the list shows names the true total, and a failed work-list read is said as unknown', async ($, on) => {
      const d = await started($, on)
      d.world.inProgress = []
      d.world.otherOpen = Array.from({ length: 28 }, (_, i) => ({ id: `DX-${i + 1}`, title: `Card ${i + 1}` }))
      await restartMain($)
      await d.clock.settle()
      const [prompt] = resumes(d)
      expect(prompt).toContain('28 open: DX-1 Card 1;')
      expect(prompt).toContain('DX-25 Card 25')
      expect(prompt).not.toContain('DX-26 ')
      expect(prompt).toContain('and 3 more')
    })

    test('a work-list read that fails is not known, never none', async ($, on) => {
      const d = await started($, on, { workListFails: true })
      await restartMain($)
      await d.clock.settle()
      const [prompt] = resumes(d)
      expect(prompt).toContain('Open cards on your plan: not known (')
      expect(prompt).toContain('work-list boom')
    })

    // CP-48: a /clear in the engine's order (session.end, session.start with the new id, the classic SessionStart(clear)) leaves the connection record under the MCP server's boot id; a later /compact keeps that id, so the prompt still fires
    test("a compaction after a /clear still starts the resume prompt (the record is under the server's boot id)", async ($, on) => {
      on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
      const d = await started($, on)
      await $.session.end({ reason: 'clear', sessionId: SESSION_ID } as any)
      d.world.sessionId = CLEARED_SESSION_ID
      d.world.localRecord = false
      d.world.records.push(SESSION_ID)
      await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
      await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: CLEARED_SESSION_ID })
      await d.clock.settle()
      await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
      await $.classic.SessionStart({ ...COMPACT, session_id: CLEARED_SESSION_ID })
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(1)
    })

    // CP-197: the briefing is split into entries within the plugin context mechanism's cap; the resume prompt is one text, so the pieces of one text are joined with nothing (a cut at the limit gets no line break)
    test('a briefing split at the cap with no line break in reach comes back whole in the resume prompt', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [], { cap: 10_000 })
      const unbroken = 'X'.repeat(25_000)
      d.world.eventText.after_compaction = unbroken
      await restartMain($)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(1)
      expect(resumes(d)[0]).toContain(unbroken)
    })

    test('each compaction gets its own single prompt', async ($, on) => {
      const d = await started($, on)
      await restartMain($)
      await d.clock.settle()
      await restartMain($)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(2)
    })

    test('a compaction in the middle of a turn starts no prompt: the briefing waits for the next tool result, once', async ($, on) => {
      const d = await started($, on)
      await $.turn.start(START)
      await restartMain($)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(0)
      const told = (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)).context!
      expect(told).toHaveLength(1)
      expect(told[0]).toContain(EVENT_TEXT('after_compaction'))
      expect(told[0]).toContain(COMPACTED_MARK)
      expect((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)).context).toHaveLength(0)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(0)
    })

    test("a sub-agent's turns are no part of the main loop's: before an idle main compaction, with or without their end, the resume prompt still goes out", async ($, on) => {
      const d = await started($, on)
      await $.turn.start({ ...START, agentId: 'a1', turnId: 'sub-1' })
      await $.turn.complete({ ...TURN, agentId: 'a1', turnId: 'sub-1' })
      await $.turn.start({ ...START, agentId: 'a2', turnId: 'sub-2' })
      await $.turn.start({ ...START, agentId: 'a1', turnId: 'sub-3' })
      await restartMain($)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(1)
    })

    test('a session with no connection record on disk gets no prompt and its start is not taken, even when the dashboard says it is on a plan', async ($, on) => {
      const d = await started($, on)
      d.world.localRecord = false
      await restartMain($)
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([])
      // not taken: the next prompt still carries the start
      expect(((await $.prompt.submit({ text: 'next' })).context ?? []).join(' ')).toContain('Your conversation was just compacted')
    })

    // CP-146: a start the plugin cannot read for is no briefing and no failure line of its own: the context is held, the resume prompt is the loading line, and the briefing is owed until a bundle answers
    test('when the dashboard reads fail the prompt is the loading line, and the briefing is owed', async ($, on) => {
      const d = await started($, on)
      d.world.sessionReadStatus = 500
      await restartMain($)
      await d.clock.settle()
      expect(d.relay.submitted).toHaveLength(1)
      expect(d.relay.submitted[0]).toMatch(/loading/)
      expect(resumes(d)).toHaveLength(0)
    })

    test('a session that is not on a plan gets no resume prompt', async ($, on) => {
      const d = await started($, on, { connected: false })
      await restartMain($)
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([])
    })

    test("a sub-agent's compaction gets no resume prompt: its briefing stays in its own next tool result", async ($, on) => {
      const d = await started($, on)
      await $.session.compact({ trigger: 'auto', messages: TRANSCRIPT, agentId: 'a1' })
      await $.classic.SessionStart(COMPACT)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(0)
      expect(((await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)).context ?? []).some((l: string) => l.includes('You are sub-agent a1'))).toBe(true)
    })

    test('a prompt the session does not take is a toast, and the briefing is still told once, on the next prompt', async ($, on) => {
      const d = await started($, on)
      d.relay.dropPrompts('busy')
      await restartMain($)
      await d.clock.settle()
      expect(d.toasts.some((t: string) => t.startsWith('The resume prompt was not taken by the session:'))).toBe(true)
      d.relay.acceptPrompts()
      const next = await $.prompt.submit({ text: 'next' })
      expect(next.context!.slice(1)[0]).toContain(COMPACTED_MARK)
      expect((await $.prompt.submit({ text: 'again' })).context).toHaveLength(1)
    })

    test('a compact restart nobody noted (an unattributed sub-agent compaction, a host without session.compact) while idle starts no turn, and the briefing is still told once, passively', async ($, on) => {
      const d = await started($, on)
      await $.classic.SessionStart(COMPACT)
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([])
      const next = await $.prompt.submit({ text: 'next' })
      expect(next.context!.slice(1)[0]).toContain(COMPACTED_MARK)
      expect((await $.prompt.submit({ text: 'again' })).context).toHaveLength(1)
    })

    test('a turn that begins while the reads run gets the built briefing as a note in that turn, with no prompt and no second briefing', async ($, on) => {
      const d = await started($, on)
      d.world.contextDelayMs = 1_000
      await restartMain($)
      await $.turn.start(START)
      await d.clock.advance(5_000)
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([])
      expect(d.relay.told.filter((t: string) => t.includes(COMPACTED_MARK))).toHaveLength(1)
      d.world.contextDelayMs = 0
      expect((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)).context).toHaveLength(0)
    })

    test('a turn that began during the reads and ends with no further tool result tells the briefing once as a prompt, not stranded', async ($, on) => {
      const d = await started($, on)
      d.world.contextDelayMs = 1_000
      await restartMain($)
      await $.turn.start(START)
      await d.clock.advance(5_000)
      await d.clock.settle()
      expect(d.relay.told.filter((t: string) => t.includes(COMPACTED_MARK))).toHaveLength(1)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(resumes(d)).toHaveLength(1)
      expect(resumes(d)[0]).toContain(repeatLine('').trim())
      expect(resumes(d)[0]).toContain(COMPACTED_MARK)
    })

    test('a refused note puts the start back, but never over a newer start that arrived meanwhile', async ($, on) => {
      const d = await started($, on)
      d.world.contextDelayMs = 1_000
      d.relay.rejectAppends('closed')
      await restartMain($)
      // the first write after the start is the take; the one after it is the put-back, which a newer start lands just before
      d.beforeNextWrite('pendingStart', async () => {
        d.beforeNextWrite('pendingStart', async () => {
          await $.classic.SessionStart({ ...COMPACT, session_id: 'sess-newer' })
        })
      })
      await $.turn.start(START)
      await d.clock.advance(5_000)
      await d.clock.settle()
      const writes = d.stateWrites.filter((w: any) => w.key === 'pendingStart')
      expect((writes[writes.length - 1].value as any).sessionId).toBe('sess-newer')
      // CP-236: the newer start keeps its own moment id, never the refused attempt's
      const ids = writes.map((w: any) => (w.value as any)?.momentId).filter((id: unknown) => id !== undefined)
      expect(new Set(ids).size).toBe(2)
      expect((writes[writes.length - 1].value as any).momentId).not.toBe(d.world.momentReads[0].moment_id)
    })

    test('a note the running turn refuses puts the start back for its next tool result', async ($, on) => {
      const d = await started($, on)
      d.world.contextDelayMs = 1_000
      d.relay.rejectAppends('closed')
      await restartMain($)
      await $.turn.start(START)
      await d.clock.advance(5_000)
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([])
      d.world.contextDelayMs = 0
      expect((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)).context![0]).toContain(COMPACTED_MARK)
      // CP-236: the put-back start is read again with the SAME moment id as the refused attempt, so the dashboard records the compaction once
      const reads = d.world.momentReads.filter((m: any) => m.moment === 'compaction')
      expect(reads.length).toBeGreaterThanOrEqual(2)
      expect(new Set(reads.map((m: any) => m.moment_id)).size).toBe(1)
      expect(d.world.momentsRecorded.filter((m: any) => m.moment === 'compaction')).toHaveLength(1)
    })

    test('a startup, resume or clear starts no prompt', async ($, on) => {
      const d = await started($, on)
      for (const source of ['startup', 'resume', 'clear'] as const) await $.classic.SessionStart({ ...COMPACT, source })
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([])
    })
  })
}
