import "./run-tests-with-npm-test.generated"
// While the session guides a person's screen, a finished sub-agent's result starts no turn: it is kept in $.store and handed over with the person's next message, or once the guide has ended (CP-428).
import { describe, expect } from 'claude-code/testing'

import { reportNotice, endedCallerNotice, waitingNotice } from '../hooks/builder/card-type'
import { GUIDE_PATH, HELD_DELIVERY_CHARS, deliveriesOf, recordsOf, type StoredFinish } from '../hooks/context/guided-finish'
import { INTERIM_NOTE } from '../hooks/context/interim-notice'
import { test, activityRows, bundleEvent, dashboard, finishes, momentText, startSession } from './plan-kit'

const ROUTE = `GET ${GUIDE_PATH}`
const FROM_ENGINE = { kind: 'task-notification' } as const
const FINAL = (id: string, status = 'completed') => `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>Agent "Build it" ended</summary>\n<result>result of ${id}</result>\n</task-notification>`
const INTERIM = (id: string) => `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n<note>This agent ${INTERIM_NOTE}.</note>\n<result>waiting</result>\n</task-notification>`
const HOST = 'local_guided'
// the engine's drop of a plugin's prompt while a person's Stop stands
const STOPPED = 'the session was stopped and nobody has sent input since'

async function started($: any, on: any, options: { guides?: boolean; answersNothing?: boolean; storeBroken?: boolean; env?: Record<string, string>; seed?: Record<string, unknown>; stateSteps?: boolean; agents?: any[]; state?: Record<string, unknown> } = {}) {
  on('classic.SessionStart', () => ({}) as any)
  on('classic.SubagentStart', () => ({}) as any)
  on('agent.report', (_$: any, e: any) => ({ text: e.text }) as any)
  let nextId = 'a1'
  on('agent.spawn', async () => ({ model: 'm', agentId: nextId }) as any)
  on('tool.call', () => ({ result: {}, text: 'done' }) as any)
  const d = dashboard(on, { ...(options.env === undefined ? {} : { env: options.env }), ...(options.stateSteps === true ? { stateSteps: true } : {}) })
  d.world.guides = options.guides ?? true
  if (options.answersNothing === true) d.world.routeAnswers[ROUTE] = { status: 500, body: { error: 'boom' } }
  for (const [key, value] of Object.entries(options.state ?? {})) d.seedState(key, value)
  for (const [key, value] of Object.entries(options.seed ?? {})) d.stored.set(key, value)
  if (options.agents !== undefined) d.world.agents = options.agents
  if (options.storeBroken === true) d.relay.breakStore('disk full')
  await startSession($, d, 'terminal')
  const spawn = (id: string, over: Record<string, unknown> = {}) => {
    nextId = id
    return $.agent.spawn({ prompt: 'Build it', description: 'Build it', subagentType: 'general-purpose', background: true, ...over } as any)
  }
  return { d, spawn }
}

// the prompts the tests raise themselves, which the kit records beside the plugin's own
const raisedHere = new Set<string>()
const prompted = ($: any, text: string, origin: Record<string, unknown>) => {
  raisedHere.add(text)
  return $.prompt.submit({ text, origin } as any)
}
const notice = ($: any, text: string) => prompted($, text, FROM_ENGINE)
const typed = ($: any, text = 'go on') => prompted($, text, { kind: 'composer' })
const contextOf = (r: any): string => ((r.context ?? []) as string[]).join('\n\n')
const tool = ($: any) => $.tool.call({ tool: 'Bash', command: 'ls' } as any)
const kept = (d: any): string[] => [...d.stored.keys()].filter((k: string) => k.startsWith('held-finish:'))
// what the plugin told the session: its own prompts and its notes, but for the event relay's lines about itself (it stalls on a long wait of the fake clock, and stops on a broken store)
const delivered = (d: any): string[] => [...d.relay.submitted.filter((text: string) => !raisedHere.has(text)), ...d.relay.told].filter(text => !text.startsWith('[50 Arms plan event]'))
const timesIn = (texts: string[], part: string): number => texts.join('\n\n').split(part).length - 1
const finishedLines = (r: any): string[] => (r.context ?? []).filter((t: string) => t.startsWith('Finished: '))
// enough of a long result to know it by: a message splits one into entries, so its whole text is in none
const PART = 1_000
const record = (at: number, text: string) => ({ text, finished: [], at })

describe('the final notice of a sub-agent while the session guides', () => {
  for (const status of ['completed', 'failed', 'killed']) {
    test(`a notice of status ${status} is dropped, told nowhere, and ends the run at once`, async ($, on) => {
      const { d, spawn } = await started($, on)
      await spawn('a1')
      await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'x' })
      await d.clock.settle()
      expect(activityRows(d).at(-1)).toMatchObject({ activityId: 'agent-a1', finishedAt: null })
      const r: any = await notice($, FINAL('a1', status))
      await d.clock.settle()
      expect(r.drop).toBeDefined()
      expect(delivered(d)).toEqual([])
      expect(kept(d)).toHaveLength(1)
      expect(finishes(d).map(row => row.activityId)).toEqual(['agent-a1'])
    })
  }

  test("a background command's notice, a nested sub-agent's and an interim one enter or are held as before, and none is stored", async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('n1', { parentAgentId: 'p1' })
    await spawn('a1')
    expect(((await notice($, FINAL('shell-1'))) as any).drop).toBeUndefined()
    expect(((await notice($, FINAL('n1'))) as any).drop).toBeUndefined()
    expect(((await notice($, INTERIM('a1'))) as any).drop).toBeDefined()
    expect(kept(d)).toEqual([])
  })

  test('50 Arms is asked once at a finish, then every 5 seconds while a result is kept, and not once it is handed over', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await d.clock.advance(60_000)
    expect(d.guideReads).toEqual([])
    await notice($, FINAL('a1'))
    expect(d.guideReads).toHaveLength(1)
    await d.clock.advance(5_000)
    await d.clock.advance(5_000)
    expect(d.guideReads).toHaveLength(3)
    await typed($)
    await d.clock.advance(60_000)
    expect(d.guideReads).toHaveLength(3)
  })

  test('when no guide runs the notice goes on with its Finished line and nothing is stored', async ($, on) => {
    const { d, spawn } = await started($, on, { guides: false })
    await spawn('a1')
    const r: any = await notice($, FINAL('a1'))
    expect(r.drop).toBeUndefined()
    expect(finishedLines(r)).toHaveLength(1)
    expect(kept(d)).toEqual([])
  })

  const faults: [string, (d: any) => void, number, string][] = [
    ['answers an error', d => (d.world.routeAnswers[ROUTE] = { status: 500, body: { error: 'boom' } }), 0, 'boom'],
    ['refuses the read', d => (d.world.routeAnswers[ROUTE] = { status: 403, body: { error: 'forbidden' } }), 0, 'forbidden'],
    ['answers with no word of a guide', d => (d.world.routeAnswers[ROUTE] = { status: 200, body: { events: [] } }), 0, 'its answer'],
    ['gives no answer in 3 seconds', d => (d.world.guides = 'hang'), 3_000, '3 s'],
  ]
  for (const [name, fail, waits, fault] of faults) {
    test(`when 50 Arms ${name}, the notice enters with its finish, nothing is stored and a toast shows the fault`, async ($, on) => {
      const { d, spawn } = await started($, on)
      await spawn('a1')
      const before = d.toasts.length
      fail(d)
      const running = notice($, FINAL('a1'))
      await d.clock.settle()
      if (waits > 0) await d.clock.advance(waits)
      const r: any = await running
      expect(r.drop).toBeUndefined()
      expect(finishedLines(r)).toHaveLength(1)
      expect(kept(d)).toEqual([])
      expect(d.toasts.slice(before).join('\n')).toContain(fault)
      d.release()
    })
  }

  test('when the result cannot be stored, the notice goes on with its finish once and a toast shows the fault', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    const before = d.toasts.length
    d.relay.breakStore('disk full')
    const r: any = await notice($, FINAL('a1'))
    expect(r.drop).toBeUndefined()
    expect(finishedLines(r)).toHaveLength(1)
    expect(d.toasts.slice(before).join('\n')).toContain('disk full')
  })

  test('a large result of which only a part can be stored enters whole, and no part of it is told again', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    d.relay.refuseNextStoreSet(key => key.endsWith('-001'), 'disk full')
    const whole = FINAL('a1').replace('result of a1', 'x'.repeat(HELD_DELIVERY_CHARS))
    const r: any = await notice($, whole)
    expect(r.drop).toBeUndefined()
    expect(kept(d)).toEqual([])
    d.world.guides = false
    await d.clock.advance(5_000)
    expect(delivered(d)).toEqual([])
  })
})

describe("the report of a start of the plugin's own while the session guides", () => {
  const owed = (over: Record<string, unknown> = {}) => ({ a1: { to: null, description: 'build', deliver: true, notice: null, ...over } })
  const spawned = (over: Record<string, unknown> = {}) => ({ a1: { description: 'build', background: true, direct: true, parent: null, messageWaiting: false, runEnded: false, isOwnStart: true, ownWorkLeft: false, ...over } })
  const report = ($: any) => $.agent.report({ agentId: 'a1', subagentType: '50arms:work-x-l-1', status: 'completed', text: 'All done.', provider: { plugin: '50arms', tier: 'user' } } as any)
  const REPORT = reportNotice('build', 'a1', 'completed', 'All done.')
  const state = (over: Record<string, unknown> = {}, agent: Record<string, unknown> = {}) => ({ ownStartReports: owed(over), spawnedAgents: spawned(agent) })

  for (const running of [false, true]) {
    test(`it is neither submitted nor appended while ${running ? 'a main turn runs' : 'the session is idle'}, and no tool result names its finish`, async ($, on) => {
      const { d } = await started($, on, { state: state() })
      if (running) await $.turn.start({ turnId: 't1' } as any)
      await report($)
      await d.clock.settle()
      expect(delivered(d)).toEqual([])
      expect(kept(d)).toHaveLength(1)
      expect(finishedLines(await tool($))).toEqual([])
    })
  }

  test('a report whose caller has ended is kept and later handed over as the ended-caller notice', async ($, on) => {
    const { d } = await started($, on, { state: state({ to: 'a77' }, { direct: false, parent: 'a77' }), agents: [{ id: 'a77', type: 'general-purpose', description: 'caller', status: 'completed' }] })
    await report($)
    await d.clock.settle()
    expect(delivered(d)).toEqual([])
    d.world.guides = false
    await d.clock.advance(5_000)
    expect(timesIn(delivered(d), endedCallerNotice('a77', REPORT))).toBe(1)
  })

  test('a report to a caller that still runs is sent to it at once', async ($, on) => {
    const { d } = await started($, on, { state: state({ to: 'a77' }, { direct: false, parent: 'a77' }), agents: [{ id: 'a77', type: 'general-purpose', description: 'caller', status: 'running' }] })
    await report($)
    await d.clock.settle()
    expect(d.sends).toContainEqual({ to: 'a77', text: REPORT })
    expect(kept(d)).toEqual([])
  })

  test('the word that a sub-agent waits for its own command is told as ever', async ($, on) => {
    const { d } = await started($, on, { state: state({}, { ownWorkLeft: true }) })
    await report($)
    await d.clock.settle()
    expect(delivered(d)).toEqual([waitingNotice('build', 'a1', 'All done.')])
    expect(kept(d)).toEqual([])
  })

  test('with no answer about a guide it is told as without one', async ($, on) => {
    const { d } = await started($, on, { state: state() })
    d.world.routeAnswers[ROUTE] = { status: 500, body: { error: 'boom' } }
    await report($)
    await d.clock.settle()
    expect(delivered(d)).toEqual([REPORT])
    expect(kept(d)).toEqual([])
  })

  test('when it cannot be stored it is told once, its finish is named once, and a toast shows the fault', async ($, on) => {
    const { d } = await started($, on, { state: state() })
    const before = d.toasts.length
    d.relay.breakStore('disk full')
    await report($)
    await d.clock.settle()
    expect(delivered(d)).toEqual([REPORT])
    await typed($)
    expect(finishedLines({ context: d.relay.promptContexts })).toHaveLength(1)
    expect(d.toasts.slice(before).join('\n')).toContain('disk full')
  })

  test('a report that arrives as the telling of another finds nothing more is told too', async ($, on) => {
    const other = { to: 'a77', description: 'check', deliver: true, notice: null }
    const { d } = await started($, on, {
      guides: false,
      stateSteps: true,
      agents: [{ id: 'a77', type: 'general-purpose', description: 'caller', status: 'running' }],
      state: { ownStartReports: { ...owed(), b1: other }, spawnedAgents: { ...spawned(), b1: { ...spawned().a1, description: 'check', direct: false, parent: 'a77' } } },
    })
    // b1's end waits at its own write until the telling of a1 has looked for more and found b1 not ready
    let endB!: () => void
    const ending = new Promise<void>(resolve => (endB = resolve))
    d.beforeWriteWhere('spawnedAgents', (v: any) => v.b1?.runEnded === true, () => ending)
    const reportB = $.agent.report({ agentId: 'b1', subagentType: '50arms:work-x-l-2', status: 'completed', text: 'Checked.', provider: { plugin: '50arms', tier: 'user' } } as any)
    await d.clock.settle()
    const isToldA = (v: any) => v.a1 === undefined
    d.beforeWriteWhere('ownStartReports', isToldA, async () => d.beforeWriteWhere('ownStartReports', isToldA, async () => {
      endB()
      await reportB
    }))
    await report($)
    await d.clock.settle()
    endB()
    await reportB
    await d.clock.settle()
    expect(delivered(d)).toEqual([REPORT])
    expect(d.sends).toEqual([{ to: 'a77', text: reportNotice('check', 'b1', 'completed', 'Checked.') }])
  })

  test('its finish is named with it when it is handed over with the next message', async ($, on) => {
    const { d } = await started($, on, { state: state() })
    await report($)
    await d.clock.settle()
    const r = await typed($)
    expect(contextOf(r)).toContain(REPORT)
    expect(finishedLines(r)).toHaveLength(1)
  })
})

describe('handing the kept results over', () => {
  test("the person's next message carries both in full, oldest first, with their finishes, once; a prompt of the plugin or the engine takes nothing", async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await spawn('a2')
    await Promise.all([notice($, FINAL('a1')), notice($, FINAL('a2'))])
    expect(kept(d)).toHaveLength(2)
    expect(contextOf(await notice($, FINAL('shell-1')))).not.toContain(FINAL('a1'))
    expect(contextOf(await prompted($, 'an event', { kind: 'plugin' }))).not.toContain(FINAL('a1'))
    const r = await typed($)
    const told = contextOf(r)
    expect(told.indexOf(FINAL('a1'))).toBeGreaterThanOrEqual(0)
    expect(told.indexOf(FINAL('a2'))).toBeGreaterThan(told.indexOf(FINAL('a1')))
    expect(finishedLines(r).join()).toContain('(a1)')
    expect(finishedLines(r).join()).toContain('(a2)')
    expect(kept(d)).toEqual([])
    expect(contextOf(await typed($))).not.toContain('result of a1')
    await d.clock.advance(60_000)
    expect(delivered(d)).toEqual([])
  })

  for (const running of [false, true]) {
    test(`once the guide ends every result is told once in one ${running ? 'note in the running turn' : 'prompt'}, and not by the next message`, async ($, on) => {
      const { d, spawn } = await started($, on)
      await spawn('a1')
      await spawn('a2')
      await notice($, FINAL('a1'))
      await notice($, FINAL('a2'))
      // the machine asleep for 40 days: however old, a kept result waits for the end of the guide
      d.suspend(40 * 24 * 3_600_000)
      await d.clock.advance(5_000)
      expect(delivered(d)).toEqual([])
      if (running) await $.turn.start({ turnId: 't1' } as any)
      d.world.guides = false
      await d.clock.advance(5_000)
      expect(running ? d.relay.told : d.relay.submitted).toHaveLength(1)
      expect(timesIn(delivered(d), 'result of a1')).toBe(1)
      expect(timesIn(delivered(d), 'result of a2')).toBe(1)
      expect(contextOf(await typed($))).not.toContain('result of a1')
    })
  }

  test('with no usable answer the results wait 2 minutes, an answer that a guide runs starting the wait again, and are then told once', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    const fail = () => (d.world.routeAnswers[ROUTE] = { status: 500, body: { error: 'boom' } })
    fail()
    await d.clock.advance(100_000)
    delete d.world.routeAnswers[ROUTE]
    await d.clock.advance(10_000)
    fail()
    await d.clock.advance(100_000)
    expect(delivered(d)).toEqual([])
    await d.clock.advance(60_000)
    expect(timesIn(delivered(d), 'result of a1')).toBe(1)
  })

  test('a hand-over the session refuses at the end of a guide is told later, once', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    d.relay.dropPrompts('busy')
    d.world.guides = false
    await d.clock.advance(5_000)
    expect(kept(d)).toHaveLength(1)
    d.relay.acceptPrompts()
    await d.clock.advance(5_000)
    expect(timesIn(delivered(d), 'result of a1')).toBe(1)
    expect(kept(d)).toEqual([])
  })

  test("a hand-over a person's Stop refuses is not tried or shown again before their next message, which carries the results", async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    const toasts = d.toasts.length
    d.relay.dropPrompts(STOPPED)
    d.world.guides = false
    await d.clock.advance(5_000)
    const reads = d.guideReads.length
    await d.clock.advance(60_000)
    expect(d.guideReads).toHaveLength(reads)
    expect(d.toasts).toHaveLength(toasts)
    expect(kept(d)).toHaveLength(1)
    d.relay.acceptPrompts()
    expect(contextOf(await typed($))).toContain(FINAL('a1'))
    expect(kept(d)).toEqual([])
  })

  test('results a Stop refused are handed over after a slash command, which carries none', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    d.relay.dropPrompts(STOPPED)
    d.world.guides = false
    await d.clock.advance(5_000)
    d.relay.acceptPrompts()
    await typed($, '/model')
    await d.clock.advance(5_000)
    expect(timesIn(delivered(d), 'result of a1')).toBe(1)
  })

  test('a refusal that repeats is shown to the person once', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    const toasts = d.toasts.length
    d.relay.dropPrompts('busy')
    d.world.guides = false
    for (let look = 0; look < 4; look++) await d.clock.advance(5_000)
    expect(d.toasts).toHaveLength(toasts + 1)
  })

  test('a result larger than one delivery that the session refuses is later told whole, each part once', async ($, on) => {
    const lines = Array.from({ length: 4_000 }, (_, i) => `line ${i} ${'.'.repeat(90)}`)
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1').replace('result of a1', `\n${lines.join('\n')}\n`))
    d.relay.dropPrompts('busy')
    d.world.guides = false
    await d.clock.advance(5_000)
    expect(delivered(d)).toEqual([])
    d.relay.acceptPrompts()
    await d.clock.advance(5_000)
    const told = delivered(d).join('\n').split('\n').filter(l => l.startsWith('line '))
    expect(told).toEqual(lines)
    expect(kept(d)).toEqual([])
  })

  const FINISHES = 'finishedAgentRecords'
  const namesOne = (v: any) => v.length > 0
  const messageFaults: [string, (d: any) => void][] = [
    ['while it takes the results', d => d.beforeWriteWhere(FINISHES, namesOne, async () => d.refuseNextWrite(FINISHES))],
    ['after it took them', d => d.beforeWriteWhere(FINISHES, namesOne, async () => d.beforeNextWrite(FINISHES, async () => d.refuseNextWrite(FINISHES)))],
  ]
  for (const [when, fail] of messageFaults) {
    test(`a fault of a person's message ${when} leaves them for the next one`, async ($, on) => {
      const { d, spawn } = await started($, on, { stateSteps: true })
      await spawn('a1')
      await notice($, FINAL('a1'))
      fail(d)
      await typed($).catch(() => undefined)
      expect(kept(d)).toHaveLength(1)
      expect(contextOf(await typed($))).toContain(FINAL('a1'))
      expect(kept(d)).toEqual([])
    })
  }

  test('a refused result that cannot be stored again is shown as lost by name, and the others of its delivery are still told', async ($, on) => {
    const { d, spawn } = await started($, on)
    for (const id of ['a1', 'a2']) {
      await spawn(id)
      await notice($, FINAL(id))
    }
    const before = d.toasts.length
    d.relay.dropPrompts('busy')
    d.relay.refuseNextStoreSet(key => key.includes('-a1-'), 'disk full')
    d.world.guides = false
    await d.clock.advance(5_000)
    const shown = d.toasts.slice(before).join('\n')
    expect(shown).toContain('(a1)')
    expect(shown).toContain('disk full')
    d.relay.acceptPrompts()
    await d.clock.advance(5_000)
    expect(timesIn(delivered(d), 'result of a2')).toBe(1)
  })

  test('a look at the end of the guide that cannot read the store is made again', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    d.world.guides = false
    d.relay.breakStore('disk full')
    await d.clock.advance(5_000)
    d.relay.breakStore(undefined as any)
    await d.clock.advance(5_000)
    expect(timesIn(delivered(d), 'result of a1')).toBe(1)
  })

  test("a person's message that does not enter keeps the results for the next one", async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    d.relay.dropPrompts('busy')
    expect(((await typed($)) as any).drop).toBeDefined()
    expect(kept(d)).toHaveLength(1)
    d.relay.acceptPrompts()
    expect(contextOf(await typed($))).toContain(FINAL('a1'))
    expect(kept(d)).toEqual([])
  })

  test('a slash command, which can start no turn, leaves the results for the next message', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    expect(contextOf(await typed($, '/model'))).not.toContain('result of a1')
    expect(contextOf(await typed($))).toContain(FINAL('a1'))
  })

  test('a message and the end of the guide landing together deliver each result by exactly one of them', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    d.world.guides = false
    const [r] = await Promise.all([typed($), d.clock.advance(5_000)])
    await d.clock.settle()
    expect(timesIn([contextOf(r), ...delivered(d)], FINAL('a1'))).toBe(1)
  })

  test('results too large for one delivery go over consecutive deliveries, each once and whole, with no further message or read', async ($, on) => {
    const first = 'a'.repeat(100_000)
    const second = 'b'.repeat(100_000)
    const { d } = await started($, on, { guides: false, env: { CLAUDE_CODE_HOST_SESSION_ID: HOST }, seed: { [`held-finish:${HOST}:1-x`]: record(1, first), [`held-finish:${HOST}:2-y`]: record(2, second) } })
    await d.clock.settle()
    expect(delivered(d)).toHaveLength(2)
    expect(delivered(d)[0]).toContain(first)
    expect(delivered(d)[1]).toContain(second)
    expect(kept(d)).toEqual([])
    expect(d.guideReads).toHaveLength(1)
  })

  describe('more than one message can carry', () => {
    // together under the limit of one delivery, but over what a message leaves them beside its other texts
    const first = 'a'.repeat(62_000)
    const second = 'b'.repeat(62_000)
    const seeded = { env: { CLAUDE_CODE_HOST_SESSION_ID: HOST }, seed: { [`held-finish:${HOST}:1-x`]: record(1, first), [`held-finish:${HOST}:2-y`]: record(2, second) } }

    test("the person's message carries the first whole and the second follows at once in its own delivery", async ($, on) => {
      const { d } = await started($, on, seeded)
      const told = contextOf(await typed($))
      await d.clock.settle()
      expect(told).toContain(first)
      expect(told).not.toContain(second.slice(0, PART))
      expect(timesIn(delivered(d), second)).toBe(1)
      expect(timesIn(delivered(d), first)).toBe(0)
      expect(kept(d)).toEqual([])
    })

    test("the message's other texts take room of their own: a result that fits only without them follows in its own delivery", async ($, on) => {
      const [one, two] = ['c'.repeat(55_000), 'd'.repeat(55_000)]
      const { d } = await started($, on, { env: seeded.env, seed: { [`held-finish:${HOST}:1-x`]: record(1, one), [`held-finish:${HOST}:2-y`]: record(2, two) } })
      d.world.bundle.events['prompt.submit'] = bundleEvent('prompt.submit', ['e'.repeat(20_000)])
      const told = contextOf(await typed($))
      await d.clock.settle()
      expect(told).toContain('e'.repeat(PART))
      expect(told).toContain(one)
      expect(told).not.toContain(two.slice(0, PART))
      expect(timesIn(delivered(d), two)).toBe(1)
    })

    test('a message that does not enter leaves both', async ($, on) => {
      const { d } = await started($, on, seeded)
      d.relay.dropPrompts('busy')
      await typed($)
      await d.clock.settle()
      expect(kept(d)).toHaveLength(2)
      expect(delivered(d)).toEqual([])
      d.relay.acceptPrompts()
      expect(contextOf(await typed($))).toContain(first)
      await d.clock.settle()
      expect(timesIn(delivered(d), second)).toBe(1)
    })
  })

  test('when the store cannot be read, a message of the person enters without the results, which wait for the next', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    d.relay.breakStore('disk full')
    const r: any = await typed($)
    expect(r.drop).toBeUndefined()
    expect(contextOf(r)).not.toContain('result of a1')
    d.relay.breakStore(undefined as any)
    expect(contextOf(await typed($))).toContain(FINAL('a1'))
  })

  test('a store that refuses the delete after a message carried a result does not tell it again', async ($, on) => {
    const { d, spawn } = await started($, on)
    await spawn('a1')
    await notice($, FINAL('a1'))
    d.relay.failStoreDeletes('the disk is read-only')
    expect(contextOf(await typed($))).toContain(FINAL('a1'))
    expect(contextOf(await typed($))).not.toContain('result of a1')
    d.world.guides = false
    await d.clock.advance(60_000)
    expect(timesIn(delivered(d), 'result of a1')).toBe(0)
  })

  test('a store that refuses the deletes loses none of the deliveries behind it, and none is told twice', async ($, on) => {
    const first = 'a'.repeat(100_000)
    const second = 'b'.repeat(100_000)
    const { d } = await started($, on, { env: { CLAUDE_CODE_HOST_SESSION_ID: HOST }, seed: { [`held-finish:${HOST}:1-x`]: record(1, first), [`held-finish:${HOST}:2-y`]: record(2, second) } })
    d.relay.failStoreDeletes('the disk is read-only')
    d.world.guides = false
    await d.clock.advance(60_000)
    expect(timesIn(delivered(d), first)).toBe(1)
    expect(timesIn(delivered(d), second)).toBe(1)
    const told = contextOf(await typed($))
    expect(told).not.toContain(first.slice(0, PART))
    expect(told).not.toContain(second.slice(0, PART))
  })
})

describe('what one delivery takes', () => {
  const stored = (at: number, text: string): StoredFinish => ({ key: `k${at}`, text, finished: [], at })

  test('whole records, oldest first, up to the limit, the rest following', () => {
    const half = 'x'.repeat(Math.floor(HELD_DELIVERY_CHARS * 0.6))
    const deliveries = deliveriesOf([stored(2, `second${half}`), stored(1, `first${half}`), stored(3, 'third')])
    expect(deliveries.map(parts => parts.map(p => p.key))).toEqual([['k1'], ['k2', 'k3']])
  })

  test('a record over the limit is split over consecutive deliveries whose parts join to the exact original', () => {
    const big = Array.from({ length: 4_000 }, (_, i) => `line ${i} ${'.'.repeat(90)}`).join('\n')
    const deliveries = deliveriesOf(recordsOf('s', 'a1', { text: big, finished: [], at: 1 }))
    expect(deliveries.length).toBeGreaterThan(1)
    for (const parts of deliveries) expect(parts.reduce((n, p) => n + [...p.text].length, 0)).toBeLessThanOrEqual(HELD_DELIVERY_CHARS)
    expect(deliveries.flat().map(p => p.text).join('')).toBe(big)
  })
})

describe('what was kept survives the plugin starting again and a /clear', () => {
  test('a start finds what an earlier load stored, asks 50 Arms, and hands each result over once: at the end of the guide or with a message', async ($, on) => {
    const seed = { [`held-finish:${HOST}:1-x`]: record(1, 'old result'), [`held-finish:${HOST}:2-y`]: record(2, 'new result') }
    const { d } = await started($, on, { env: { CLAUDE_CODE_HOST_SESSION_ID: HOST }, seed })
    expect(d.guideReads).toHaveLength(1)
    expect(delivered(d)).toEqual([])
    const r = await typed($)
    expect(contextOf(r)).toContain('old result')
    expect(contextOf(r)).toContain('new result')
    d.world.guides = false
    await d.clock.advance(60_000)
    expect(delivered(d)).toEqual([])
  })

  test('a start that gets no usable answer hands the results over once 2 minutes after its first question', async ($, on) => {
    const { d } = await started($, on, { answersNothing: true, env: { CLAUDE_CODE_HOST_SESSION_ID: HOST }, seed: { [`held-finish:${HOST}:1-x`]: record(1, 'old result') } })
    await d.clock.advance(110_000)
    expect(delivered(d)).toEqual([])
    await d.clock.advance(15_000)
    expect(timesIn(delivered(d), 'old result')).toBe(1)
  })

  test('a start that cannot read the store looks again, and hands over what was kept', async ($, on) => {
    const { d } = await started($, on, { guides: false, storeBroken: true, env: { CLAUDE_CODE_HOST_SESSION_ID: HOST }, seed: { [`held-finish:${HOST}:1-x`]: record(1, 'old result') } })
    expect(delivered(d)).toEqual([])
    d.relay.breakStore(undefined as any)
    await d.clock.advance(5_000)
    expect(timesIn(delivered(d), 'old result')).toBe(1)
  })

  test('a store fault while the results move to the new conversation is shown, and that conversation is still told its start', async ($, on) => {
    on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
    const { d, spawn } = await started($, on, { stateSteps: true })
    d.world.momentTexts.clear = [momentText('the clear moment text')]
    await spawn('a1')
    await notice($, FINAL('a1'))
    await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
    d.wipeState()
    d.world.sessionId = `${d.world.sessionId}-after`
    const before = d.toasts.length
    d.relay.refuseNextStoreSet(key => key.startsWith('held-finish:'), 'disk full')
    await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: d.world.sessionId, transcript_path: '/work/after.jsonl' })
    expect(contextOf(await typed($))).toContain('the clear moment text')
    expect(d.toasts.slice(before).join('\n')).toContain('disk full')
  })

  for (const host of [true, false]) {
    test(`a result kept before a /clear is delivered once after it, ${host ? 'under the host session id' : 'though the engine session id moves'}`, async ($, on) => {
      on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
      const { d, spawn } = await started($, on, { stateSteps: true, ...(host ? { env: { CLAUDE_CODE_HOST_SESSION_ID: HOST } } : {}) })
      await spawn('a1')
      await notice($, FINAL('a1'))
      await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
      d.wipeState()
      d.world.sessionId = `${d.world.sessionId}-after`
      await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: d.world.sessionId, transcript_path: '/work/after.jsonl' })
      d.world.guides = false
      await d.clock.advance(5_000)
      expect(timesIn(delivered(d), FINAL('a1'))).toBe(1)
      expect(kept(d)).toEqual([])
    })
  }
})
