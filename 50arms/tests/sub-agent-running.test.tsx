import "./run-tests-with-npm-test.generated"
// CP-138 / CP-210: which sub-agents count as running, in the plugin (`runningAgents`) and on the dashboard (an open activity row). A background sub-agent runs until the end the plugin is told of: its final task
// notice, or the first report of a start of the plugin's own, which has no task. A report that comes while a command of its own still runs is no end, of the row or for the session (EV-2645, EV-2649). And the briefs whose cards its finish names.
import { describe, expect } from 'claude-code/testing'

import { SPAWNED_KEPT, outlivesTurn, reportWaits, runStarted } from '../hooks/context/record'
import { reportNotice, waitingNotice } from '../hooks/builder/card-type'
import { NO_BRIEFS, briefEnded, briefRefsOf, briefResumed, briefSpawned, briefsDropped, cardShapedRefsIn, cardsAmong } from '../hooks/reports/briefs'
import { test, SURFACES, activityRows, answerReportEvents, dashboard, finishes, startSession } from './plan-kit'

describe('the sub-agent briefs (pure)', () => {
  test('a text names each card-shaped ref once, and a text with none names none', () => {
    expect(cardShapedRefsIn('Build DX-1 and CP-49, then DX-1 again; not xDX-2y or 12')).toEqual(['DX-1', 'CP-49'])
    expect(cardShapedRefsIn(undefined)).toEqual([])
  })

  test("a Job card's JOB-<prefix>-<n> ref in a brief is one card, never the <prefix>-<n> inside it", () => {
    expect(cardShapedRefsIn('Fix JOB-DX-5, then DX-6 and JOB-DX-5 again')).toEqual(['JOB-DX-5', 'DX-6'])
    expect(cardShapedRefsIn('work DX-5')).toEqual(['DX-5'])
  })

  test("CP-360: a brief's refs to 50 Arms' other records (behavior policies and rules, checklist items, comments, designs and the rest) are no cards", () => {
    expect(cardShapedRefsIn('Sign BP-17 rules BPR-439 and BPRC-2 of BPC-3 and BPG-4 / BPGC-5; see CHK-99682, CMNT-32485, PBLM-2757, SLN-2210, DSGN-575, DEC-9, EV-455, FB-30, BRD-10, PLAN-151 GOAL-2 RULE-1 CAV-3 and DLVR-BTCH-233 for CP-15 and JOB-DX-5')).toEqual(['CP-15', 'JOB-DX-5'])
  })

  test("CP-365: the cards among a brief's refs are those 50 Arms answers a row for, in the brief's order", () => {
    const refs = ['UTF-8', 'CP-15', 'JOB-DX-5']
    expect(cardsAmong(refs, { issues: [{ id: 'JOB-DX-5' }, { id: 'CP-15' }], not_found: ['UTF-8'] })).toEqual({ ok: true, value: ['CP-15', 'JOB-DX-5'] })
    expect(cardsAmong(refs, { issues: [], not_found: refs })).toEqual({ ok: true, value: [] })
  })

  test('CP-365: an answer with no list of cards is a bad_response, never an empty list', () => {
    for (const body of [null, {}, { issues: [{ title: 'no id' }] }, { issues: [null] }]) expect(cardsAmong(['CP-15'], body)).toMatchObject({ ok: false, reason: expect.stringMatching(/^bad_response/) })
  })

  test("each brief is kept under its own agent's id, and a resume's spawn adds its cards", () => {
    const b = briefSpawned(briefSpawned(NO_BRIEFS, 'a1', 'work DX-1'), 'a2', 'work DX-5')
    expect(briefRefsOf(b, 'a1')).toEqual(['DX-1'])
    expect(briefRefsOf(b, 'a2')).toEqual(['DX-5'])
    expect(briefRefsOf(b, 'a3')).toEqual([])
    expect(briefRefsOf(briefSpawned(b, 'a1', 'carry on with DX-1 and DX-7'), 'a1')).toEqual(['DX-1', 'DX-7'])
  })

  test("a message's cards join the agent's own until the next message or the run's end; the brief itself stays", () => {
    let b = briefResumed(briefSpawned(NO_BRIEFS, 'a1', 'work DX-1'), 'a1', ['DX-2'])
    expect(briefRefsOf(b, 'a1')).toEqual(['DX-1', 'DX-2'])
    b = briefResumed(b, 'a1', ['DX-3'])
    expect(briefRefsOf(b, 'a1')).toEqual(['DX-1', 'DX-3'])
    expect(briefResumed(b, 'a1', [])).toBe(b)
    expect(briefRefsOf(briefEnded(b, 'a1'), 'a1')).toEqual(['DX-1'])
  })

  test('the briefs of agents the plugin keeps no record of are dropped', () => {
    const b = briefResumed(briefSpawned(briefSpawned(NO_BRIEFS, 'a1', 'DX-1'), 'a2', 'DX-2'), 'a1', ['DX-3'])
    expect(briefsDropped(b, ['a1'])).toEqual({ byAgent: { a2: ['DX-2'] }, resumed: {} })
  })
})

describe('whether a sub-agent outlives its turn (pure)', () => {
  const agent = { description: 'Build', background: true, direct: true, parent: null, messageWaiting: false, runEnded: false, isOwnStart: false, ownWorkLeft: false }
  test('a background one the plugin is told the end of does, until that end; every other one ends with its turn', () => {
    expect(outlivesTurn(agent)).toBe(true)
    expect(outlivesTurn({ ...agent, runEnded: true })).toBe(false)
    expect(outlivesTurn({ ...agent, direct: false, isOwnStart: true })).toBe(true)
    expect(outlivesTurn({ ...agent, direct: false })).toBe(false)
    expect(outlivesTurn({ ...agent, background: false })).toBe(false)
    expect(outlivesTurn(undefined)).toBe(false)
  })
  test("a background agent's report is no end while its own command runs, unless its run failed or was stopped; the run that command wakes it for starts with nothing left running", () => {
    const left = { ...agent, isOwnStart: true, ownWorkLeft: true }
    expect(reportWaits(left, 'completed')).toBe(true)
    expect(reportWaits(left, 'failed')).toBe(false)
    expect(reportWaits(left, 'stopped')).toBe(false)
    expect(reportWaits({ ...left, background: false }, 'completed')).toBe(false)
    expect(reportWaits(runStarted(left), 'completed')).toBe(false)
    expect(reportWaits(undefined, 'completed')).toBe(false)
  })
})

for (const surface of SURFACES) {
  describe(`the running sub-agents on ${surface}`, () => {
    const TYPE_OF_START = '50arms:work-dx-1-l-1'
    const TRANSCRIPT = '/x/agent-a1.jsonl'
    const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
    const RECORD = { description: 'Work', background: true, direct: true, parent: null, messageWaiting: false, runEnded: false, isOwnStart: true, ownWorkLeft: false }

    async function started($: any, on: any) {
      answerReportEvents(on)
      on('agent.spawn', (_$: any, e: any) => ({ model: 'm', agentId: e.resume?.agentId ?? e.name }) as any)
      on('agent.report', (_$: any, e: any) => ({ text: e.text }) as any)
      // a model request of a1 the test holds open, or none
      const request = { held: null as { began: () => void; ends: Promise<void> } | null }
      on('turn.step', async function* (_$: any, e: any) {
        if (e.agentId === 'a1' && request.held !== null) {
          request.held.began()
          await request.held.ends
        }
        return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
      } as any)
      const d = dashboard(on)
      return { d, request, start: () => startSession($, d, surface) }
    }
    // a sub-agent the engine started; its `name` is the id the stand-in engine answers
    const spawn = ($: any, id: string, over: Record<string, unknown> = {}) => $.agent.spawn({ name: id, prompt: 'Build DX-1', description: 'Work', subagentType: 'general-purpose', background: true, ...over } as any)
    const startAgent = ($: any, id = 'a1') => $.classic.SubagentStart({ agent_id: id, agent_type: 'x' })
    const stopAgent = ($: any, id = 'a1') => $.classic.SubagentStop({ agent_id: id, agent_type: 'x', agent_transcript_path: TRANSCRIPT, background_tasks: [] } as any)
    const endTurn = ($: any, id = 'a1', over: Record<string, unknown> = {}) => $.turn.complete({ ...TURN, ...over, agentId: id })
    const notice = ($: any, id = 'a1') =>
      $.prompt.submit({ text: `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n<summary>Agent "Work" finished</summary>\n<result>done</result>\n</task-notification>`, origin: { kind: 'task-notification' } } as any)
    const reportOf = ($: any, text = 'All done.') => $.agent.report({ agentId: 'a1', subagentType: TYPE_OF_START, status: 'completed', text, provider: { plugin: '50arms', tier: 'user' } } as any)
    // one model request of the sub-agent, run to its end
    async function modelRequest($: any, id = 'a1') {
      const stream = $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 4, agentId: id })
      for (;;) {
        const step = await stream.next()
        if (step.done) return step.value
      }
    }
    const running = (d: any) => (d.stateWrites.filter((w: any) => w.key === 'runningAgents').at(-1)?.value as string[] | undefined) ?? []
    const finishedLines = (r: any) => (r.context ?? []).filter((t: string) => t.startsWith('Finished: '))
    // the sub-agent's own transcript: a background command with no completion notice, then (`closed`) its notice read by a later message
    const line = (o: object) => JSON.stringify(o)
    const COMMAND = [
      line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'make test', run_in_background: true } }] } }),
      line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Command running in background with ID: b1. Output is being written to: /tmp/b1.output' }] } }),
    ]
    const CLOSED = [...COMMAND, line({ type: 'user', message: { content: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>' } }), line({ type: 'assistant', message: { content: [{ type: 'text', text: 'Passed.' }] } })]
    // the same for a background sub-agent of its own: it looked at the child, which names its id, and has no notice of the child's end
    const CHILD = [
      line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 's1', name: 'Agent', input: { prompt: 'x' } }] } }),
      line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 's1', content: 'Async agent launched successfully.\nagentId: ag9 (internal ID)' }] } }),
      line({ type: 'assistant', message: { content: [{ type: 'text', text: 'ag9 still works.' }] } }),
    ]
    const CHILD_CLOSED = [...CHILD, line({ type: 'user', message: { content: '<task-notification>\n<task-id>ag9</task-id>\n<status>completed</status>\n</task-notification>' } }), line({ type: 'assistant', message: { content: [{ type: 'text', text: 'It passed.' }] } })]
    async function stopWith($: any, d: any, transcript: string[]) {
      d.world.files[TRANSCRIPT] = transcript.join('\n')
      expect((await stopAgent($)).block).toBeUndefined()
    }
    const stopLeavingCommand = ($: any, d: any) => stopWith($, d, COMMAND)
    async function ownStart($: any, on: any, over: Record<string, unknown> = {}) {
      const { d, start } = await started($, on)
      d.seedState('spawnedAgents', { a1: { ...RECORD, ...over } })
      d.seedState('ownStartReports', { a1: { to: null, description: 'Work', deliver: true, notice: null } })
      d.world.files[TRANSCRIPT] = ''
      await start()
      await startAgent($)
      await d.clock.settle()
      expect(running(d)).toEqual(['a1'])
      return d
    }

    test('a background sub-agent that waits on its own command between turns stays running until its final notice, which closes its row once', async ($, on) => {
      const { d, start } = await started($, on)
      await start()
      await spawn($, 'a1')
      await startAgent($)
      for (let turn = 0; turn < 2; turn++) {
        await stopAgent($)
        await endTurn($)
        await d.clock.settle()
        expect(running(d)).toEqual(['a1'])
        expect(finishes(d)).toEqual([])
      }
      await notice($)
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toEqual([expect.objectContaining({ kind: 'agent', activityId: 'agent-a1' })])
    })

    for (const [what, over] of [['a foreground sub-agent', { background: false }], ["another agent's background sub-agent", { parentAgentId: 'p1' }]] as const) {
      test(`${what} ends with its turn`, async ($, on) => {
        const { d, start } = await started($, on)
        await start()
        await spawn($, 'a1', over)
        await startAgent($)
        await stopAgent($)
        await endTurn($)
        await d.clock.settle()
        expect(running(d)).toEqual([])
        expect(finishes(d)).toHaveLength(1)
      })
    }

    test('a background sub-agent whose turn failed ends with it: no stop and maybe no notice follows', async ($, on) => {
      const { d, start } = await started($, on)
      await start()
      await spawn($, 'a1')
      await startAgent($)
      await endTurn($, 'a1', { reason: 'error' })
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
    })

    test("a resumed sub-agent runs again, its row open, until its next final notice, which names its first brief's card again", async ($, on) => {
      const { d, start } = await started($, on)
      await start()
      await spawn($, 'a1')
      await startAgent($)
      await stopAgent($)
      await endTurn($)
      await notice($)
      await d.clock.settle()
      expect(running(d)).toEqual([])
      // the engine raises a resume as a spawn that names the agent, and no SubagentStart
      await $.session.send({ to: 'a1', text: 'land it now' })
      await spawn($, 'a1', { prompt: 'land it now', resume: { agentId: 'a1' } })
      await d.clock.settle()
      expect(running(d)).toEqual(['a1'])
      expect(activityRows(d).at(-1)).toMatchObject({ activityId: 'agent-a1', finishedAt: null })
      await stopAgent($)
      await endTurn($)
      await d.clock.settle()
      expect(running(d)).toEqual(['a1'])
      expect(finishes(d)).toHaveLength(1)
      expect(finishedLines(await notice($))).toEqual([expect.stringContaining('"Work" (a1) (its brief named DX-1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(2)
    })

    test('CP-426: a sub-agent that gets a message while its tool call runs takes it with its next model request, so its end is its end: it stops counting as running, its row closes and its finish is named, once', async ($, on) => {
      const began = Promise.withResolvers<void>()
      const ends = Promise.withResolvers<void>()
      on('tool.call', { tool: 'Bash' }, async () => {
        began.resolve()
        await ends.promise
        return { result: { stdout: '', stderr: '', interrupted: false }, text: 'ok' } as any
      })
      const { d, start } = await started($, on)
      await start()
      await spawn($, 'a1')
      await startAgent($)
      await modelRequest($)
      const call = $.tool.call({ tool: 'Bash', command: 'rg x', agentId: 'a1' } as any)
      await began.promise
      await $.session.send({ to: 'a1', text: 'Where do you stand?' })
      ends.resolve()
      await call
      await modelRequest($)
      await stopAgent($)
      await endTurn($)
      expect(finishedLines(await notice($))).toEqual([expect.stringContaining('"Work" (a1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
      expect(finishedLines(await $.prompt.submit({ text: 'next' }))).toEqual([])
    })

    test('CP-426: only a model request of its own that starts after the message takes it: not the one under way, a tool call that ends or another sub-agent, so the run goes on until the resumed one ends', async ($, on) => {
      on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false }, text: 'ok' }) as any)
      const { d, request, start } = await started($, on)
      await start()
      await spawn($, 'a1')
      await spawn($, 'a2')
      await startAgent($)
      const began = Promise.withResolvers<void>()
      const ends = Promise.withResolvers<void>()
      request.held = { began: () => began.resolve(), ends: ends.promise }
      const underWay = modelRequest($)
      await began.promise
      await $.session.send({ to: 'a1', text: 'One more thing' })
      ends.resolve()
      await underWay
      request.held = null
      await $.tool.call({ tool: 'Bash', command: 'rg x', agentId: 'a1' } as any)
      await modelRequest($, 'a2')
      await stopAgent($)
      await endTurn($)
      expect(finishedLines(await notice($))).toEqual([])
      await d.clock.settle()
      expect(running(d)).toEqual(['a1'])
      expect(finishes(d)).toEqual([])
      await spawn($, 'a1', { prompt: 'One more thing', resume: { agentId: 'a1' } })
      await modelRequest($)
      await stopAgent($)
      await endTurn($)
      expect(finishedLines(await notice($))).toEqual([expect.stringContaining('"Work" (a1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
    })

    test('CP-426: a message whose taking cannot be noted fails no model request: the request is answered, the person is told, and the next request takes it', async ($, on) => {
      const { d, start } = await started($, on)
      await start()
      await spawn($, 'a1')
      await startAgent($)
      await $.session.send({ to: 'a1', text: 'One more thing' })
      d.refuseNextWrite('spawnedAgents')
      expect(await modelRequest($)).toMatchObject({ stopReason: 'end_turn' })
      expect(d.toasts.filter((t: string) => t.includes('a1') && t.includes('could not be noted'))).toHaveLength(1)
      await modelRequest($)
      await stopAgent($)
      await endTurn($)
      expect(finishedLines(await notice($))).toHaveLength(1)
      await d.clock.settle()
      expect(running(d)).toEqual([])
    })

    test("a start of the plugin's own, which gets no task notice, closes its row once, at its first report", async ($, on) => {
      const d = await ownStart($, on)
      await stopAgent($)
      await endTurn($)
      await d.clock.settle()
      expect(running(d)).toEqual(['a1'])
      expect(finishes(d)).toEqual([])
      await reportOf($)
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
    })

    // what 50 Arms reads as a sub-agent's end in the texts the plugin sends
    const endsTold = (d: any) => d.relay.submitted.filter((t: string) => /\(agent a1\) (finished|was stopped|failed)\./.test(t))
    // the command ends and wakes it: it reads the result and ends its turn with nothing left
    async function wokenToTheEnd($: any, d: any, text: string) {
      await startAgent($)
      d.world.files[TRANSCRIPT] = CLOSED.join('\n')
      expect((await stopAgent($)).block).toBeUndefined()
      await reportOf($, text)
      await endTurn($)
      await d.clock.settle()
    }

    for (const [what, over] of [['the main session', {}], ['another sub-agent', { direct: false, parent: 'p1' }]] as const) {
      test(`CP-415: a start of the plugin's own for ${what} that ends a turn while its own command runs is not told as finished and keeps its row open; both come once, at the end of the turn that command wakes it for`, async ($, on) => {
        const d = await ownStart($, on, over)
        await stopLeavingCommand($, d)
        await reportOf($, 'The tests still run.')
        await endTurn($)
        await d.clock.settle()
        expect(running(d)).toEqual(['a1'])
        expect(finishes(d)).toEqual([])
        expect(endsTold(d)).toEqual([])
        expect(finishedLines(await $.prompt.submit({ text: 'next' }))).toEqual([])
        await wokenToTheEnd($, d, 'They passed.')
        if (what === 'the main session') await notice($)
        await d.clock.settle()
        expect(running(d)).toEqual([])
        expect(finishes(d)).toHaveLength(1)
      })
    }

    test('CP-415: what a sub-agent wrote before it waits for its own command is told at once, as waiting; the engine tells the end of the turn that command wakes it for, so the plugin tells no second report and names the finish once', async ($, on) => {
      const d = await ownStart($, on)
      await stopLeavingCommand($, d)
      await reportOf($, 'Built: commit abc123.')
      await endTurn($)
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([waitingNotice('Work', 'a1', 'Built: commit abc123.')])
      await wokenToTheEnd($, d, 'That was only an old search.')
      expect(d.relay.submitted).toHaveLength(1)
      expect(finishedLines(await notice($))).toHaveLength(1)
      expect(finishedLines(await $.prompt.submit({ text: 'next' }))).toEqual([])
    })

    test("CP-444: a start of the plugin's own that ends a turn while its own background sub-agent runs is told as waiting and keeps its row open", async ($, on) => {
      const d = await ownStart($, on)
      await stopWith($, d, CHILD)
      await reportOf($, 'The child still works.')
      await endTurn($)
      await d.clock.settle()
      expect(d.relay.submitted).toEqual([waitingNotice('Work', 'a1', 'The child still works.')])
      expect(running(d)).toEqual(['a1'])
      expect(finishes(d)).toEqual([])
    })

    test("CP-444: a start of the plugin's own that read the end of its own background sub-agent is told as finished and its row closes", async ($, on) => {
      const d = await ownStart($, on)
      await stopWith($, d, CHILD_CLOSED)
      await reportOf($)
      await endTurn($)
      await d.clock.settle()
      expect(endsTold(d)).toHaveLength(1)
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
    })

    // Claude Code keeps no task for a start of the plugin's own, so its notice for the sub-agent that waits for one reads as final. `isOwnStart` false: one Claude Code started itself, or one a first child's report already resumed.
    test("CP-444: a final notice of a sub-agent that waits for a start of the plugin's own ends nothing and is told as a wait; that start's report goes to the sub-agent, and its next final notice is its finish", async ($, on) => {
      const { d, start } = await started($, on)
      const child = { ...RECORD, description: 'Child', direct: false, parent: 'a1' }
      d.seedState('spawnedAgents', { a1: { ...RECORD, isOwnStart: false }, ag9: child })
      d.seedState('ownStartReports', { ag9: { to: 'a1', description: 'Child', deliver: true, notice: null } })
      await start()
      await startAgent($)
      await stopWith($, d, CHILD)
      await endTurn($)
      d.world.agents = [{ id: 'a1', type: 'x', description: 'Work', status: 'completed' }]
      const waiting = await notice($)
      expect(finishedLines(waiting)).toEqual([])
      expect(waiting.context).toContain(waitingNotice('Work', 'a1', ''))
      await d.clock.settle()
      expect(running(d)).toContain('a1')
      await $.agent.report({ agentId: 'ag9', subagentType: TYPE_OF_START, status: 'completed', text: 'Child done.', provider: { plugin: '50arms', tier: 'user' } } as any)
      await d.clock.settle()
      expect(d.sends).toContainEqual({ to: 'a1', text: reportNotice('Child', 'ag9', 'completed', 'Child done.') })
      expect(d.relay.submitted.filter((t: string) => t.includes('Child done.'))).toEqual([])
      await spawn($, 'a1', { resume: { agentId: 'a1' } })
      await stopAgent($)
      await endTurn($)
      expect(finishedLines(await notice($))).toEqual([expect.stringContaining('"Work" (a1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
    })

    test("CP-444: a final notice of a sub-agent whose command still reads as open, while the plugin owes only another caller a report, is its finish: Claude Code knows of the command", async ($, on) => {
      const { d, start } = await started($, on)
      d.seedState('spawnedAgents', { a1: { ...RECORD, isOwnStart: false } })
      d.seedState('ownStartReports', { ag9: { to: 'a2', description: 'Child', deliver: true, notice: null } })
      await start()
      await startAgent($)
      await stopLeavingCommand($, d)
      await endTurn($)
      const told = await notice($)
      expect(finishedLines(told)).toEqual([expect.stringContaining('"Work" (a1)')])
      expect(told.context).not.toContain(waitingNotice('Work', 'a1', ''))
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
    })

    test('an agent pushed out of the spawn record stops counting as running: nothing could end it later', async ($, on) => {
      const { d, start } = await started($, on)
      await start()
      await spawn($, 'a1')
      await startAgent($)
      for (let i = 0; i < SPAWNED_KEPT; i++) await spawn($, `n${i}`)
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toEqual([expect.objectContaining({ activityId: 'agent-a1' })])
    })
  })
}
