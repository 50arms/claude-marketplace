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
      // what happens in the engine before a start is answered, or a refusal of it
      const engine = { starting: null as (() => Promise<unknown>) | null, deny: null as string | null }
      on('agent.spawn', async (_$: any, e: any) => {
        await engine.starting?.()
        return (engine.deny === null ? { model: 'm', agentId: e.resume?.agentId ?? e.name } : { deny: engine.deny }) as any
      })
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
      return { d, request, engine, start: () => startSession($, d, surface) }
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

    // CP-448: a sub-agent resumed with a message. ag9 is a child of a1, resumed by it or by another; Claude Code tells the end of a resumed run to the resumer only while its turn runs.
    const CHILD_RECORD = { ...RECORD, description: 'Child', direct: false, parent: 'a1', callId: 'toolu_child' }
    const childEnded = { ...CHILD_RECORD, runEnded: true }
    let calls = 0
    const resume = ($: any, id: string, parentAgentId?: string) => spawn($, id, { tool_use_id: `toolu_resume_${++calls}`, prompt: 'go', description: id === 'ag9' ? 'Child' : 'Work', resume: { agentId: id }, ...(parentAgentId === undefined ? {} : { parentAgentId }) })
    const childReport = ($: any, id = 'ag9') => $.agent.report({ agentId: id, parentAgentId: 'a1', subagentType: 'general-purpose', status: 'completed', text: 'TWO', provider: { plugin: 'engine', tier: 'core' } } as any)
    const listed = (d: any, status: string) => (d.world.agents = [{ id: 'a1', type: 'x', description: 'Work', status }])
    const sentTo = (d: any, id: string) => d.sends.filter((s: any) => s.to === id && s.text.startsWith('[50 Arms sub-agent'))
    const leftWork = (d: any, id = 'a1') => d.stateWrites.filter((w: any) => w.key === 'spawnedAgents').at(-1)?.value[id].ownWorkLeft
    // a1, a background sub-agent of the main session, runs; its children ag9 and ag8 have ended and a1 has read that; a2 is another one of the main session's
    async function withEndedChild($: any, on: any) {
      const { d, engine, start } = await started($, on)
      d.seedState('spawnedAgents', { a1: { ...RECORD, isOwnStart: false, callId: 'toolu_a1' }, a2: { ...RECORD, isOwnStart: false, callId: 'toolu_a2' }, ag9: childEnded, ag8: childEnded })
      await start()
      await startAgent($)
      return Object.assign(d, { engine })
    }

    test('CP-448: a sub-agent that resumed its ended child and stopped to wait for it is told as waiting, is sent the child\'s report, and is finished at its next final notice', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      await stopWith($, d, CHILD_CLOSED)
      await endTurn($)
      listed(d, 'completed')
      const told = await notice($)
      expect(finishedLines(told)).toEqual([])
      expect(told.context).toContain(waitingNotice('Work', 'a1', ''))
      await d.clock.settle()
      expect(running(d)).toContain('a1')
      await childReport($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([{ to: 'a1', text: reportNotice('Child', 'ag9', 'completed', 'TWO') }])
      await resume($, 'a1')
      await stopWith($, d, CHILD_CLOSED)
      await endTurn($)
      expect(finishedLines(await notice($))).toEqual([expect.stringContaining('"Work" (a1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
    })

    test('CP-448: a resumed child that ends while its caller\'s turn still runs is not told a second time by the plugin, and the caller does not count as waiting', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      listed(d, 'running')
      await childReport($)
      await modelRequest($)
      await stopWith($, d, CHILD_CLOSED)
      expect(leftWork(d)).toBe(false)
      await endTurn($)
      expect(finishedLines(await notice($))).toHaveLength(1)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([])
    })

    test('CP-448: a resumed child that ends while its caller writes its last message is sent to the caller, which counts as waiting until then', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      listed(d, 'running')
      await childReport($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([])
      await stopWith($, d, CHILD_CLOSED)
      expect(leftWork(d)).toBe(true)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([{ to: 'a1', text: reportNotice('Child', 'ag9', 'completed', 'TWO') }])
    })

    test('CP-448: a resumed child that stops only to wait for its own command keeps its caller waiting, and the caller is told its end alone', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      await stopWith($, d, CHILD_CLOSED)
      listed(d, 'completed')
      d.world.files['/x/agent-ag9.jsonl'] = COMMAND.join('\n')
      const stopChild = () => $.classic.SubagentStop({ agent_id: 'ag9', agent_type: 'x', agent_transcript_path: '/x/agent-ag9.jsonl', background_tasks: [] } as any)
      await stopChild()
      await childReport($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([])
      await startAgent($, 'ag9')
      d.world.files['/x/agent-ag9.jsonl'] = CLOSED.join('\n')
      await stopChild()
      await childReport($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([{ to: 'a1', text: reportNotice('Child', 'ag9', 'completed', 'TWO') }])
    })

    // CP-452: ag9 is a start of the plugin's own that a1 made; it ends its first turn while a command of its own still runs, and that command wakes it for its last
    async function withWaitingChild($: any, on: any) {
      const { d, start } = await started($, on)
      d.seedState('spawnedAgents', { a1: { ...RECORD, isOwnStart: false }, ag9: CHILD_RECORD })
      d.seedState('ownStartReports', { ag9: { to: 'a1', description: 'Child', deliver: true, notice: null } })
      await start()
      await startAgent($)
      const childStops = async (transcript: string[], text: string) => {
        d.world.files['/x/agent-ag9.jsonl'] = transcript.join('\n')
        await $.classic.SubagentStop({ agent_id: 'ag9', agent_type: 'x', agent_transcript_path: '/x/agent-ag9.jsonl', background_tasks: [] } as any)
        await $.agent.report({ agentId: 'ag9', parentAgentId: 'a1', subagentType: TYPE_OF_START, status: 'completed', text, provider: { plugin: '50arms', tier: 'user' } } as any)
        await d.clock.settle()
      }
      return {
        d,
        childWaits: () => childStops(COMMAND, 'The tests run.'),
        childEnds: async () => {
          await startAgent($, 'ag9')
          await childStops(CLOSED, 'They passed.')
        },
      }
    }
    const CHILD_WAITS = { to: 'a1', text: waitingNotice('Child', 'ag9', 'The tests run.') }
    const CHILD_ENDED = { to: 'a1', text: reportNotice('Child', 'ag9', 'completed', 'They passed.') }

    test("CP-452: a sub-agent that stopped to wait for a start of the plugin's own is told that the child waits and, though that woke it, keeps waiting until it is told the child's end; then it finishes", async ($, on) => {
      const { d, childWaits, childEnds } = await withWaitingChild($, on)
      await stopWith($, d, CHILD)
      await endTurn($)
      listed(d, 'completed')
      await childWaits()
      expect(sentTo(d, 'a1')).toEqual([CHILD_WAITS])
      await resume($, 'a1')
      await stopWith($, d, CHILD)
      await endTurn($)
      expect(finishedLines(await notice($))).toEqual([])
      await childEnds()
      expect(sentTo(d, 'a1')).toEqual([CHILD_WAITS, CHILD_ENDED])
      await resume($, 'a1')
      await stopWith($, d, CHILD)
      await endTurn($)
      expect(finishedLines(await notice($))).toEqual([expect.stringContaining('"Work" (a1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
    })

    test("CP-452: the end of a start of the plugin's own that waited for its own command is not told by the plugin to a caller whose turn goes on to another model request", async ($, on) => {
      const { d, childWaits, childEnds } = await withWaitingChild($, on)
      listed(d, 'running')
      await childWaits()
      await childEnds()
      await modelRequest($)
      await stopWith($, d, CHILD)
      await endTurn($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([CHILD_WAITS])
      expect(leftWork(d)).toBe(false)
    })

    test('CP-448: a child that another agent resumed does not keep its first caller waiting, while it runs or after it ended', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a2')
      await stopWith($, d, CHILD)
      expect(leftWork(d)).toBe(false)
      await childReport($)
      await d.clock.settle()
      await stopWith($, d, CHILD)
      expect(leftWork(d)).toBe(false)
    })

    test('CP-448: a caller that waits for two children it resumed is sent both reports, though the first one wakes it before the second is sent', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      await resume($, 'ag8', 'a1')
      await stopWith($, d, CHILD_CLOSED)
      listed(d, 'completed')
      const sending = d.holdSends()
      await childReport($, 'ag9')
      await sending.reached
      await childReport($, 'ag8')
      await resume($, 'a1')
      listed(d, 'running')
      sending.release()
      await d.clock.settle()
      expect(sentTo(d, 'a1').map((s: any) => s.text)).toEqual([reportNotice('Child', 'ag9', 'completed', 'TWO'), reportNotice('Work', 'ag8', 'completed', 'TWO')])
    })

    test('CP-448: a child that a second agent resumes while it only waits for its own command is owed to both callers, and its end is sent to both', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      await stopWith($, d, CHILD_CLOSED)
      await resume($, 'ag9', 'a2')
      await stopAgent($, 'a2')
      expect(leftWork(d, 'a2')).toBe(true)
      d.world.agents = []
      await childReport($)
      await d.clock.settle()
      for (const caller of ['a1', 'a2']) expect(sentTo(d, caller)).toEqual([{ to: caller, text: reportNotice('Child', 'ag9', 'completed', 'TWO') }])
    })

    test("CP-448: a child resumed again while its earlier run's report is being sent still owes its caller the new run's report", async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      await stopWith($, d, CHILD_CLOSED)
      listed(d, 'completed')
      const sending = d.holdSends()
      await childReport($)
      await sending.reached
      await resume($, 'ag9', 'a1')
      sending.release()
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toHaveLength(1)
      await stopWith($, d, CHILD_CLOSED)
      expect(leftWork(d)).toBe(true)
      await childReport($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toHaveLength(2)
    })

    test('CP-448: a resumed child that reports before its resume is answered leaves nobody waiting and does not count as running', async ($, on) => {
      const d = await withEndedChild($, on)
      listed(d, 'running')
      d.engine.starting = () => childReport($)
      await resume($, 'ag9', 'a1')
      await modelRequest($)
      await stopWith($, d, CHILD_CLOSED)
      expect(leftWork(d)).toBe(false)
      await d.clock.settle()
      expect(running(d)).not.toContain('ag9')
    })

    test('CP-448: a caller in its turn is sent the end of its child when the main session resumed that child last', async ($, on) => {
      const d = await withEndedChild($, on)
      await resume($, 'ag9', 'a1')
      await resume($, 'ag9')
      listed(d, 'running')
      await childReport($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([{ to: 'a1', text: reportNotice('Child', 'ag9', 'completed', 'TWO') }])
    })

    test('CP-448: a resume that Claude Code refused does not make its caller wait', async ($, on) => {
      const d = await withEndedChild($, on)
      d.engine.deny = 'no'
      await resume($, 'ag9', 'a1')
      await stopWith($, d, CHILD_CLOSED)
      expect(leftWork(d)).toBe(false)
    })

    test('CP-448: a message to an ended child that was never delivered does not make its caller wait', async ($, on) => {
      const d = await withEndedChild($, on)
      d.setSendMode('refused')
      expect((await $.session.send({ to: 'ag9', text: 'go' })).isDelivered).toBe(false)
      await stopWith($, d, CHILD_CLOSED)
      await endTurn($)
      expect(finishedLines(await notice($))).toHaveLength(1)
      await d.clock.settle()
      expect(running(d)).toEqual([])
    })

    test('CP-448: a sub-agent the plugin wakes with a report still owes its end to the sub-agent that started it', async ($, on) => {
      const { d, start } = await started($, on)
      // a1 waits for ag9, which waits for a start of its own, g1, whose report wakes it
      d.seedState('spawnedAgents', { a1: { ...RECORD, isOwnStart: false, ownWorkLeft: true, callId: 'toolu_a1' }, ag9: { ...CHILD_RECORD, ownWorkLeft: true }, g1: { ...CHILD_RECORD, parent: 'ag9' } })
      d.seedState('ownStartReports', { g1: { to: 'ag9', description: 'Grandchild', deliver: true, notice: null } })
      await start()
      listed(d, 'completed')
      // the engine resumes ag9 while the plugin's message to it is being sent
      const sending = d.holdSends()
      await $.agent.report({ agentId: 'g1', parentAgentId: 'ag9', subagentType: TYPE_OF_START, status: 'completed', text: 'ok', provider: { plugin: '50arms', tier: 'user' } } as any)
      await sending.reached
      await resume($, 'ag9')
      sending.release()
      await d.clock.settle()
      expect(sentTo(d, 'ag9')).toHaveLength(1)
      await childReport($)
      await d.clock.settle()
      expect(sentTo(d, 'a1')).toEqual([{ to: 'a1', text: reportNotice('Child', 'ag9', 'completed', 'TWO') }])
    })

    // a busy session takes a notice late: the sub-agent may have been resumed since the stop it tells
    for (const [what, callOf] of [['naming the call that began the earlier run', '<tool-use-id>toolu_a1</tool-use-id>\n'], ['naming no call, before the resumed run stopped', '']] as const) {
      test(`CP-448: a late notice of an earlier stop, ${what}, does not end the resumed run; that run's own notice does`, async ($, on) => {
        const d = await withEndedChild($, on)
        await stopWith($, d, CHILD_CLOSED)
        await endTurn($)
        await resume($, 'a1')
        const late = await $.prompt.submit({ text: `<task-notification>\n<task-id>a1</task-id>\n${callOf}<status>completed</status>\n<summary>Agent "Work" finished</summary>\n</task-notification>`, origin: { kind: 'task-notification' } } as any)
        expect(finishedLines(late)).toEqual([])
        await d.clock.settle()
        expect(running(d)).toContain('a1')
        await stopWith($, d, CHILD_CLOSED)
        await endTurn($)
        expect(finishedLines(await notice($))).toHaveLength(1)
        await d.clock.settle()
        expect(running(d)).toEqual([])
      })
    }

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
