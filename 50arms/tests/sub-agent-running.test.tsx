import "./run-tests-with-npm-test.generated"
// CP-138 (EV-464): which sub-agents count as running. A background sub-agent the main loop spawned stays running (the plugin's running set and its dashboard activity row)
// from its start until its final task notice, across the turn ends where it waits on its own background work (a long test run, a Monitor); a sub-agent resumed with
// SendMessage runs again, on the cards its original brief named, until its next final notice; and each brief is kept under the agent id its spawn answered with, so no start or
// resume can take another agent's brief.
import { describe, expect } from 'claude-code/testing'

import { NO_BRIEFS, briefEnded, briefResumed, briefSpawned, briefsDropped, cardIdsIn, cardsOf } from '../hooks/reports/briefs'
import { test, SURFACES, activityRows, answerReportEvents, dashboard, finishedAgentsText, finishes, EVENT_TEXT, startSession } from './plan-kit'

describe('the sub-agent briefs (pure)', () => {
  test('a brief names each card once, and a text with none names none', () => {
    expect(cardIdsIn('Build DX-1 and CP-49, then DX-1 again; not xDX-2y or 12')).toEqual(['DX-1', 'CP-49'])
    expect(cardIdsIn(undefined)).toEqual([])
  })

  test('each brief is kept under its own agent id, whatever order the agents start in', () => {
    const b = briefSpawned(briefSpawned(NO_BRIEFS, 'a1', 'work DX-1'), 'a2', 'work DX-2')
    expect(cardsOf(b, 'a2')).toEqual(['DX-2'])
    expect(cardsOf(b, 'a1')).toEqual(['DX-1'])
    expect(cardsOf(b, 'a3')).toEqual([])
  })

  test("a resume adds the cards its message names to the agent's own, replaced by its next resume; a message naming none changes nothing; the end clears the resume and keeps the brief", () => {
    let b = briefSpawned(NO_BRIEFS, 'a1', 'work DX-1')
    b = briefResumed(b, 'a1', 'land DX-2 now')
    expect(cardsOf(b, 'a1').sort()).toEqual(['DX-1', 'DX-2'])
    b = briefResumed(b, 'a1', 'fix DX-3')
    expect(cardsOf(b, 'a1').sort()).toEqual(['DX-1', 'DX-3'])
    expect(briefResumed(b, 'a1', 'no card here')).toBe(b)
    b = briefEnded(b, 'a1')
    expect(cardsOf(b, 'a1')).toEqual(['DX-1'])
  })

  test('the briefs of agents the plugin no longer keeps are dropped', () => {
    const b = briefResumed(briefSpawned(briefSpawned(NO_BRIEFS, 'a1', 'DX-1'), 'a2', 'DX-2'), 'a1', 'DX-3')
    expect(briefsDropped(b, ['a1'])).toEqual({ byAgent: { a2: ['DX-2'] }, resumed: {} })
  })
})

for (const surface of SURFACES) {
  describe(`the running sub-agents on ${surface}`, () => {
    let nextId = 'a1'
    async function started($: any, on: any) {
      answerReportEvents(on)
      on('agent.spawn', () => ({ model: 'm', agentId: nextId }) as any)
      const d = dashboard(on)
      await startSession($, d, surface)
      return d
    }
    const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
    const spawn = ($: any, id: string, prompt: string, over: Record<string, unknown> = {}) => {
      nextId = id
      return $.agent.spawn({ prompt, description: `Work ${id}`, subagentType: 'general-purpose', background: true, ...over } as any)
    }
    const startAgent = ($: any, id: string) => $.classic.SubagentStart({ agent_id: id, agent_type: 'x' })
    const stopAgent = ($: any, id: string) => $.classic.SubagentStop({ agent_id: id, agent_type: 'x', background_tasks: [] } as any)
    const FINAL = (id: string) => `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n<summary>Agent "Work" finished</summary>\n<result>done</result>\n</task-notification>`
    const notice = ($: any, id: string) => $.prompt.submit({ text: FINAL(id), origin: { kind: 'task-notification' } } as any)
    const finishesIn = (r: any): string[] => (r.context ?? []).filter((t: string) => t.startsWith('Finished: '))
    const running = (d: any): string[] => (d.stateWrites.filter((w: any) => w.key === 'runningAgents').at(-1)?.value as string[] | undefined) ?? []
    const toldFor = (label: string) => finishedAgentsText([label], EVENT_TEXT('sub_agent_stop'))

    test("a background sub-agent waiting on its own background work between turns stays running, in the plugin and on the dashboard, until its final notice", async ($, on) => {
      const d = await started($, on)
      await spawn($, 'bg1', 'Run the tests for DX-1')
      await startAgent($, 'bg1')
      expect(running(d)).toEqual(['bg1'])
      // its turn ends while it waits on its test run: the stop and the turn's end fire, and the agent is still running
      await stopAgent($, 'bg1')
      await $.turn.complete({ ...TURN, agentId: 'bg1' })
      await d.clock.settle()
      expect(running(d)).toEqual(['bg1'])
      expect(finishes(d)).toEqual([])
      // it wakes, works and waits again
      await startAgent($, 'bg1')
      await stopAgent($, 'bg1')
      await $.turn.complete({ ...TURN, agentId: 'bg1' })
      await d.clock.settle()
      expect(running(d)).toEqual(['bg1'])
      expect(finishes(d)).toEqual([])
      // its final notice is its end
      await notice($, 'bg1')
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
      expect(finishes(d)[0]).toMatchObject({ kind: 'agent', activityId: 'agent-bg1' })
    })

    test('a foreground sub-agent still ends with its turn', async ($, on) => {
      const d = await started($, on)
      await spawn($, 'fg1', 'Review DX-1', { background: false })
      await startAgent($, 'fg1')
      expect(running(d)).toEqual(['fg1'])
      await $.turn.complete({ ...TURN, agentId: 'fg1' })
      await stopAgent($, 'fg1')
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
    })

    test('an agent the plugin never saw spawn ends with its turn, as before', async ($, on) => {
      const d = await started($, on)
      await startAgent($, 'unknown')
      await $.turn.complete({ ...TURN, agentId: 'unknown' })
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(finishes(d)).toHaveLength(1)
    })

    test('a sub-agent resumed with SendMessage runs again, on the cards its original brief named, until its next final notice', async ($, on) => {
      const d = await started($, on)
      await spawn($, 'bg1', 'Build DX-1 on its branch')
      await startAgent($, 'bg1')
      await stopAgent($, 'bg1')
      expect(finishesIn(await notice($, 'bg1'))).toEqual([toldFor('"Work bg1" (bg1) (its brief named DX-1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
      // the resume raises no SubagentStart: the SendMessage itself brings the agent back
      await $.session.send({ to: 'bg1', text: 'land it now' })
      await d.clock.settle()
      expect(running(d)).toEqual(['bg1'])
      expect(activityRows(d).at(-1)).toMatchObject({ activityId: 'agent-bg1', finishedAt: null })
      // it waits on its own work between turns, and is still running
      await stopAgent($, 'bg1')
      await $.turn.complete({ ...TURN, agentId: 'bg1' })
      await d.clock.settle()
      expect(running(d)).toEqual(['bg1'])
      expect(activityRows(d).at(-1)).toMatchObject({ activityId: 'agent-bg1', finishedAt: null })
      // its next final notice names the cards of its original brief again, and ends it
      expect(finishesIn(await notice($, 'bg1'))).toEqual([toldFor('"Work bg1" (bg1) (its brief named DX-1)')])
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(activityRows(d).at(-1)).toMatchObject({ activityId: 'agent-bg1' })
      expect(activityRows(d).at(-1).finishedAt).not.toBeNull()
    })

    test('a SendMessage to a name or an agent the session never spawned opens nothing', async ($, on) => {
      const d = await started($, on)
      const rows = activityRows(d).length
      await $.session.send({ to: 'researcher', text: 'look at DX-1' })
      await d.clock.settle()
      expect(running(d)).toEqual([])
      expect(activityRows(d)).toHaveLength(rows)
    })

    test("each start is linked to its own spawn's brief: starts in the other order than their spawns, and a resume naming no card, never shift another agent's brief", async ($, on) => {
      const d = await started($, on)
      await spawn($, 'a1', 'Build DX-1')
      await spawn($, 'a2', 'Build DX-2')
      // the starts arrive in the other order
      await startAgent($, 'a2')
      await startAgent($, 'a1')
      expect(finishesIn(await notice($, 'a2'))).toEqual([toldFor('"Work a2" (a2) (its brief named DX-2)')])
      expect(finishesIn(await notice($, 'a1'))).toEqual([toldFor('"Work a1" (a1) (its brief named DX-1)')])
      // a2 is resumed by a message naming no card while a third agent's brief waits: a2 keeps its own card
      await spawn($, 'a3', 'Build DX-3')
      await $.session.send({ to: 'a2', text: 'carry on' })
      await startAgent($, 'a2')
      await startAgent($, 'a3')
      expect(finishesIn(await notice($, 'a2'))).toEqual([toldFor('"Work a2" (a2) (its brief named DX-2)')])
      expect(finishesIn(await notice($, 'a3'))).toEqual([toldFor('"Work a3" (a3) (its brief named DX-3)')])
      await d.clock.settle()
    })
  })
}
