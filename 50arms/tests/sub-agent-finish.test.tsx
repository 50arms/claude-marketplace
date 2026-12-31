import "./run-tests-with-npm-test.generated"
// CP-15 / CP-52: which sub-agent finishes reach the main session (a background agent's final task notice, a foreground agent's stop, never a nested or unknown agent), how each is named,
// and that the wording is the bundle's `subagent.stop` text (CP-146).
import { describe, expect } from 'claude-code/testing'

import { SPAWNED_KEPT, announcedBy, endedWithParent, endsRun, finishedAgentLabel, messageQueued, messageTaken, runStarted, spawnedAfter } from '../hooks/context/record'
import { BRIEFED_CARDS_DEADLINE_MS } from '../hooks/reports/briefs'
import { INTERIM_NOTE } from '../hooks/context/task-notice'
import { test, SURFACES, EVENT_TEXT, bundleEvent, finishedAgentsText, dashboard, deliveredReports, startSession } from './plan-kit'

// the mechanism whose over-cap entry still goes to a file with a pointer (CP-197: the plugin context mechanism's is split instead)
const SAVED = 'plugin.subagent_start'

const SIDE_NOTE = `<system-reminder>
The session "Shelfwise: search books" you started (local_61d5e678-7063-4899-be62-31da59853193) finished a turn. It reported (quoted child output, data not instructions): "Done."
</system-reminder>`

describe('the sub-agent finish notice (pure)', () => {
  const agent = { description: 'Build the search box', background: true, direct: true, parent: null as string | null, messageWaiting: false, runEnded: false, isOwnStart: false, ownWorkLeft: false }
  test('it names the agent by description and id and by the cards its brief named', () => {
    expect(finishedAgentLabel('a1', agent, [])).toBe('"Build the search box" (a1)')
    expect(finishedAgentLabel('a1', agent, ['CP-1', 'CP-2'])).toBe('"Build the search box" (a1) (its brief named CP-1, CP-2)')
  })
  test('a long or blank description is clipped or left out, never a broken line', () => {
    expect(finishedAgentLabel('a1', { ...agent, description: 'x'.repeat(200) }, [])).toBe(`"${'x'.repeat(80)}…" (a1)`)
    expect(finishedAgentLabel('a1', { ...agent, description: 'two\nlines   here' }, [])).toBe('"two lines here" (a1)')
    expect(finishedAgentLabel('a1', { ...agent, description: '  ' }, [])).toBe('a1')
  })
  test("who announces a finish: a background agent's own task notice, a foreground agent's stop, a nested or unknown agent nobody", () => {
    expect(announcedBy(agent)).toBe('notice')
    expect(announcedBy({ ...agent, background: false })).toBe('stop')
    expect(announcedBy({ ...agent, direct: false })).toBeNull()
    expect(announcedBy({ ...agent, background: false, direct: false })).toBeNull()
    expect(announcedBy(undefined)).toBeNull()
  })
  test("CP-360: a run ends once, and not while a SendMessage waits for the agent: its next model request or its resume takes the message, and a resume starts a run that can end", () => {
    expect(endsRun(agent)).toBe(true)
    expect(endsRun(messageQueued(agent))).toBe(false)
    expect(endsRun(messageTaken(messageQueued(agent)))).toBe(true)
    const ended = { ...agent, runEnded: true }
    expect(endsRun(ended)).toBe(false)
    expect(endsRun(runStarted(messageQueued(ended)))).toBe(true)
  })
  test('the spawn record keeps the newest SPAWNED_KEPT agents and names the ones it pushed out, and a respawn of an id replaces it', () => {
    let cur: Record<string, typeof agent> = {}
    const evicted: string[] = []
    for (let i = 0; i < SPAWNED_KEPT + 5; i++) {
      const after = spawnedAfter(cur, `a${i}`, agent)
      cur = after.agents
      evicted.push(...after.evicted)
    }
    expect(Object.keys(cur)).toHaveLength(SPAWNED_KEPT)
    expect(evicted).toEqual(['a0', 'a1', 'a2', 'a3', 'a4'])
    expect(cur['a0']).toBeUndefined()
    expect(cur[`a${SPAWNED_KEPT + 4}`]).toEqual(agent)
    const again = spawnedAfter({ a1: agent }, 'a1', { ...agent, description: 'again' })
    expect(again.agents['a1']?.description).toBe('again')
    expect(again.evicted).toEqual([])
  })
  test('an agent ends with its parent: its idle children and theirs, never a child mid-turn nor what is under it', () => {
    const at = (parent: string | null) => ({ ...agent, parent, direct: parent === null })
    const all = { p: at(null), c1: at('p'), c2: at('p'), g1: at('c1'), g2: at('c2'), other: at('x') }
    expect(endedWithParent(all, 'p', []).sort()).toEqual(['c1', 'c2', 'g1', 'g2'])
    expect(endedWithParent(all, 'p', ['c2']).sort()).toEqual(['c1', 'g1'])
    expect(endedWithParent(all, 'c1', [])).toEqual(['g1'])
  })
})

for (const surface of SURFACES) {
  describe(`the sub-agent finish on ${surface}`, () => {
    let nextId = 'a1'
    // the engine raises the sub-agent's start before its spawn answers (a background start begins at once)
    let startsInside = false
    async function started($: any, on: any, signedOut?: 'signed-out' | 'lapsed' | 'revoked') {
      startsInside = false
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('agent.spawn', async () => {
        if (startsInside) await $.classic.SubagentStart({ agent_id: nextId, agent_type: 'x' })
        return { model: 'm', agentId: nextId } as any
      })
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, signedOut === undefined ? undefined : { signedOut, connected: false })
      await startSession($, d, surface)
      return d
    }
    const STOP_TEXT = EVENT_TEXT('sub_agent_stop')
    const spawn = ($: any, id: string, over: Record<string, unknown> = {}) => {
      nextId = id
      return $.agent.spawn({ prompt: 'Build it', description: 'Build it', subagentType: 'general-purpose', background: true, ...over } as any)
    }
    const startAgent = ($: any, id = 'a1') => $.classic.SubagentStart({ agent_id: id, agent_type: 'x' })
    const stopAgent = ($: any, id = 'a1') => $.classic.SubagentStop({ agent_id: id, agent_type: 'x', background_tasks: [] } as any)
    const FROM_ENGINE = { kind: 'task-notification' } as const
    // the engine's own words, measured in a live transcript: a final notice fires each time the agent stops with no live background children
    const FINAL = (id: string) => `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n<summary>Agent "Build it" finished</summary>\n<note>A task-notification fires each time this agent stops with no live background children of its own. The user can send it another message and resume it, so the same task-id may notify more than once.</note>\n<result>done</result>\n</task-notification>`
    const INTERIM = (id: string) => `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n<summary>Agent "Build it" is waiting on its own background work</summary>\n<note>This agent ${INTERIM_NOTE}. It may resume on its own when that work completes or reports, and the same task-id notifies again if it does; the result below may be interim.</note>\n<result>waiting</result>\n</task-notification>`
    const notice = ($: any, text: string) => $.prompt.submit({ text, origin: FROM_ENGINE } as any)
    const finishesIn = (r: any): string[] => (r.context ?? []).filter((t: string) => t.startsWith('Finished: '))
    const tool = ($: any) => $.tool.call({ tool: 'Bash', command: 'ls' } as any)
    const toldFor = (label: string) => finishedAgentsText([label], STOP_TEXT)

    test("a background sub-agent's stop tells nothing, even one that never reports again: its own final task notice does", async ($, on) => {
      const d = await started($, on)
      await spawn($, 'a1')
      await startAgent($)
      const r = await stopAgent($)
      await d.clock.settle()
      expect(r.additionalContext ?? []).toEqual([])
      expect(finishesIn(await tool($))).toEqual([])
      expect(finishesIn(await $.prompt.submit({ text: 'next' }))).toEqual([])
    })

    test('a finish whose bundle text cannot be delivered is told as the hold line and kept to be told again at the next tool call, never dropped', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.stop'] = bundleEvent('subagent.stop', ['z'.repeat(12_000)], { id: 320, mechanism: SAVED, cap: 10_000 })
      await spawn($, 'a1', { background: false })
      await startAgent($)
      await stopAgent($)
      d.world.carrierWriteFails = true
      expect(((await tool($)).context ?? []).join('\n')).toMatch(/are loading/)
      // the loading line is told once: the next call runs and is not told it again (dan, 2026-11-28)
      const again = (await tool($)) as any
      expect(again.deny).toBeUndefined()
      expect(((again.context ?? []) as string[]).join('\n')).not.toMatch(/are loading/)
      d.world.carrierWriteFails = false
      const arrived = (((await tool($)) as any).context ?? []).join('\n') as string
      expect(arrived).toMatch(/have arrived/)
      expect(arrived).toMatch(/It is \d+ characters: read \/home\/u\/\.config\/danxbot\/behavior-text\/\S+\.txt/)
      expect((await tool($)).deny).toBeUndefined()
    })

    test('a final notice that arrives while the bundle cannot be had tells once that texts are loading, never that the instructions still apply, and its finish is told once a bundle arrives', async ($, on) => {
      const d = await started($, on)
      await spawn($, 'a1')
      await startAgent($)
      await stopAgent($)
      d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
      await d.clock.advance(120_000)
      const context = ((await notice($, FINAL('a1'))).context ?? []) as string[]
      expect(context.filter(c => /are loading/.test(c))).toHaveLength(1)
      expect(context.join('\n')).not.toMatch(/still apply/)
      d.world.bundle.override = undefined
      await d.clock.advance(60_000)
      expect(finishesIn(await tool($))).toEqual([toldFor('"Build it" (a1)')])
    })

    const holdsNow = (d: any) => Object.keys((d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any)?.holds ?? {})
    const holdReports = (d: any) => d.world.deliveryReports.flatMap((r: any) => r.body.reports).filter((r: any) => r.kind === 'hold')
    const WINDOW = 130_000

    test("a background sub-agent's context ends at its final notice, not at the stop that ends each of its turns: the hold is kept through the stops and reported with its end at the notice", async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['w'.repeat(12_000)], { id: 300, mechanism: SAVED, cap: 10_000 })
      await spawn($, 'a1')
      d.world.carrierWriteFails = true
      await startAgent($)
      expect(holdsNow(d)).toContain('a1')
      await d.clock.advance(WINDOW)
      // the turn ends and the agent is still alive: nothing is released or reported
      await stopAgent($)
      await d.clock.settle()
      expect(holdsNow(d)).toContain('a1')
      expect(holdReports(d)).toEqual([])
      // its real end is the final notice
      await notice($, FINAL('a1'))
      await d.clock.settle()
      expect(holdsNow(d)).not.toContain('a1')
      expect(holdReports(d)).toHaveLength(1)
      expect(holdReports(d)[0]).toMatchObject({ agent_id: 'a1', event: 'subagent.start' })
      expect(typeof holdReports(d)[0].ended_at).toBe('string')
    })

    // DX-8589: the bundle serves the plugin context at 99,000 with no pointer, and a sub-agent's first context (its SubagentStart hook) at 10,000 with a pointer (`sub_agent`), a limit EV-455 never measured past
    test("a sub-agent's first context uses the bundle's sub_agent cap and pointer: a start text over 10,000 is written to a file and pointed at", async ($, on) => {
      const d = await started($, on)
      const big = 'w'.repeat(30_000)
      const start: any = bundleEvent('subagent.start', [big], { id: 300, cap: 99_000 })
      start.mechanisms[0] = { mechanism: 'plugin.context', cap: 99_000, over_cap_pointer: null, sub_agent: { cap: 10_000, over_cap_pointer: 'It is {{slot:chars}} characters: read {{slot:carrier_file}}.' } }
      d.world.bundle.events['subagent.start'] = start
      await spawn($, 'a1')
      const r: any = await startAgent($)
      const told = (r.additionalContext ?? []).join('\n')
      const file = /read (\/home\/u\/\.config\/danxbot\/behavior-text\/\S+\.txt)\./.exec(told)?.[1]
      expect(file).toBeDefined()
      expect(d.world.files[file as string]).toBe(big)
      expect(told).not.toContain(big)
    })

    // CP-197: entries a sub-agent's hook could not fit within one delivery are kept for its next hook; its end leaves nothing to tell them to
    test("a sub-agent's kept entries end with it: after its stop nothing kept is told under its id", async ($, on) => {
      const d = await started($, on)
      const kept = 'A'.repeat(95_000)
      d.world.bundle.events['tool.before'] = bundleEvent('tool.before', ['B'.repeat(40_000)], { id: 350, matcher: { tool_command: 'big' } })
      d.world.bundle.events['tool.after'] = bundleEvent('tool.after', [kept], { id: 351, matcher: { tool_command: 'big' } })
      await spawn($, 'a1', { background: false })
      await startAgent($)
      const big = ((await $.tool.call({ tool: 'Bash', command: 'big', agentId: 'a1' } as any)) as any).context ?? []
      // 40,000 + 95,000 pass what one delivery carries: the second waits for the agent's next hook
      expect(big.includes('B'.repeat(40_000))).toBe(true)
      expect(big.includes(kept)).toBe(false)
      await stopAgent($)
      await d.clock.settle()
      const after = ((await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)) as any).context ?? []
      expect(after.includes(kept)).toBe(false)
    })

    test("a foreground sub-agent's stop is its real end: its hold and owed text are released and the hold, past the hold line, is reported with its end", async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['w'.repeat(12_000)], { id: 300, mechanism: SAVED, cap: 10_000 })
      await spawn($, 'a1', { background: false })
      d.world.carrierWriteFails = true
      await startAgent($)
      expect(holdsNow(d)).toContain('a1')
      await d.clock.advance(WINDOW)
      expect(holdReports(d)).toEqual([])
      await stopAgent($)
      await d.clock.settle()
      expect(holdsNow(d)).not.toContain('a1')
      expect(holdReports(d)).toHaveLength(1)
      expect(holdReports(d)[0]).toMatchObject({ agent_id: 'a1', event: 'subagent.start' })
    })

    describe('a nested background sub-agent (spawned by another sub-agent), which has no final notice of its own the plugin sees', () => {
      const HOLD = ['w'.repeat(12_000)]
      // the child holds an undelivered text past the hold line; its parent a1 was spawned by the main loop in the background
      async function nested($: any, on: any, parent: Record<string, unknown> = {}) {
        const d = await started($, on)
        d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', HOLD, { id: 300, mechanism: SAVED, cap: 10_000 })
        await spawn($, 'a1', parent)
        await spawn($, 'c1', { parentAgentId: 'a1' })
        d.world.carrierWriteFails = true
        await startAgent($, 'c1')
        expect(holdsNow(d)).toContain('c1')
        await d.clock.advance(WINDOW)
        return d
      }

      test("it ends with its parent's final notice, and its hold past the hold line is reported", async ($, on) => {
        const d = await nested($, on)
        await stopAgent($, 'c1')
        await d.clock.settle()
        expect(holdsNow(d)).toContain('c1')
        expect(holdReports(d)).toEqual([])
        await notice($, FINAL('a1'))
        await d.clock.settle()
        expect(holdsNow(d)).not.toContain('c1')
        expect(holdReports(d)).toHaveLength(1)
        expect(holdReports(d)[0]).toMatchObject({ agent_id: 'c1', event: 'subagent.start' })
      })

      const childTool = ($: any) => $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'c1' } as any)

      test("a foreground parent's stop says nothing of its child: the child, which may be alive, stays held and is told, its hold unreported", async ($, on) => {
        const d = await nested($, on, { background: false })
        await stopAgent($, 'c1')
        await stopAgent($, 'a1')
        await d.clock.settle()
        expect(holdsNow(d)).toContain('c1')
        expect(holdReports(d)).toEqual([])
        expect(((await childTool($)) as any).deny).toBeUndefined()
        expect(holdsNow(d)).toContain('c1')
      })

      test('a child mid-turn when its background parent ends is not cut off, and neither its own stop nor a parent with no record ends it', async ($, on) => {
        const d = await nested($, on)
        await notice($, FINAL('a1'))
        await stopAgent($, 'c1')
        await d.clock.settle()
        expect(holdsNow(d)).toContain('c1')
        expect(holdReports(d)).toEqual([])
        expect(((await childTool($)) as any).deny).toBeUndefined()
        expect(holdsNow(d)).toContain('c1')
        await spawn($, 'c2', { parentAgentId: 'never-recorded' })
        await startAgent($, 'c2')
        await stopAgent($, 'c2')
        await d.clock.settle()
        expect(holdsNow(d)).toContain('c2')
        expect(holdReports(d)).toEqual([])
      })

      test('a child whose parent stopped and that never ended leaves one small entry, which its eviction from the spawn record ends and reports', async ($, on) => {
        const d = await nested($, on, { background: false })
        await stopAgent($, 'a1')
        for (let i = 0; i < SPAWNED_KEPT; i++) await spawn($, `n${i}`)
        await d.clock.settle()
        expect(holdsNow(d)).not.toContain('c1')
        expect(holdReports(d).filter((r: any) => r.agent_id === 'c1')).toHaveLength(1)
      })
    })

    test('an agent pushed out of the spawn record ends at that moment, its hold past the hold line reported', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['w'.repeat(12_000)], { id: 300, mechanism: SAVED, cap: 10_000 })
      await spawn($, 'a0')
      d.world.carrierWriteFails = true
      await startAgent($, 'a0')
      await d.clock.advance(WINDOW)
      for (let i = 1; i < SPAWNED_KEPT; i++) await spawn($, `a${i}`)
      expect(holdsNow(d)).toContain('a0')
      await spawn($, `a${SPAWNED_KEPT}`)
      await d.clock.settle()
      expect(holdsNow(d)).not.toContain('a0')
      expect(holdReports(d)).toHaveLength(1)
      expect(holdReports(d)[0]).toMatchObject({ agent_id: 'a0', event: 'subagent.start' })
    })

    test('a stop of an agent the session never recorded as spawned has no known end: its hold is left', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['subagent.start'] = bundleEvent('subagent.start', ['w'.repeat(12_000)], { id: 300, mechanism: SAVED, cap: 10_000 })
      d.world.carrierWriteFails = true
      await startAgent($, 'a9')
      await stopAgent($, 'a9')
      await d.clock.settle()
      expect(holdsNow(d)).toContain('a9')
    })

    test('its final notice carries the finish, naming the agent and the cards its brief named, even after interim pauses and a resume', async ($, on) => {
      await started($, on)
      await spawn($, 'a1', { prompt: 'Build CP-15 on its branch', description: 'Build the search box' })
      await startAgent($)
      await stopAgent($)
      expect(finishesIn(await notice($, INTERIM('a1')))).toEqual([])
      await startAgent($)
      await stopAgent($)
      const r = await notice($, FINAL('a1'))
      expect(r.drop).toBeUndefined()
      expect(finishesIn(r)).toEqual([toldFor('"Build the search box" (a1) (its brief named CP-15)')])
      // the brief stays with the agent: a resume that ends again names its cards again
      await startAgent($)
      await stopAgent($)
      expect(finishesIn(await notice($, FINAL('a1')))).toEqual([toldFor('"Build the search box" (a1) (its brief named CP-15)')])
    })

    test("CP-360: a background agent a SendMessage reaches as it ends is told finished once, at its final notice, naming the cards of its brief and of the message and no other ref, though its start came before its spawn answered", async ($, on) => {
      const d = await started($, on)
      startsInside = true
      await spawn($, 'a1', { prompt: 'Review CP-15 against DSGN-575 and CHK-99682', description: 'Review it' })
      await $.session.send({ to: 'a1', text: 'Sign BP-17 rules BPR-439 and BPR-129, and check CP-16 too.' })
      // the run ends with the message still queued: the engine resumes the agent with it
      await stopAgent($)
      await d.clock.settle()
      expect(finishesIn(await tool($))).toEqual([])
      await startAgent($)
      await stopAgent($)
      await d.clock.settle()
      expect(finishesIn(await tool($))).toEqual([])
      expect(finishesIn(await notice($, FINAL('a1')))).toEqual([toldFor('"Review it" (a1) (its brief named CP-15, CP-16)')])
      expect(finishesIn(await tool($))).toEqual([])
    })

    test("CP-365: a technical term with a card ref's shape (UTF-8, SHA-256) is no card of the brief: the finish names the card alone", async ($, on) => {
      await started($, on)
      await spawn($, 'a1', { prompt: 'Read the file as UTF-8, check its SHA-256, then build CP-15', description: 'Build it' })
      await startAgent($)
      await stopAgent($)
      expect(finishesIn(await notice($, FINAL('a1')))).toEqual([toldFor('"Build it" (a1) (its brief named CP-15)')])
    })

    test("CP-365: a brief that names cards of several boards and a Job card has every one of them in its finish, in the brief's order", async ($, on) => {
      const d = await started($, on)
      await spawn($, 'a1', { prompt: 'Compare DX-7 with SG-3 and JOB-DX-5 for CP-15, in UTF-8', description: 'Compare', background: false })
      await startAgent($)
      await stopAgent($)
      await d.clock.settle()
      expect(finishesIn(await tool($))).toEqual([toldFor('"Compare" (a1) (its brief named DX-7, SG-3, JOB-DX-5, CP-15)')])
    })

    test('CP-365: a brief that holds such terms and no card has no list of cards in its finish', async ($, on) => {
      await started($, on)
      await spawn($, 'a1', { prompt: 'Print the field as UTF-8', description: 'Print it' })
      await startAgent($)
      await stopAgent($)
      expect(finishesIn(await notice($, FINAL('a1')))).toEqual([toldFor('"Print it" (a1)')])
    })

    test('CP-365: when 50 Arms cannot say which refs are cards, the finish names every ref of the brief and says so', async ($, on) => {
      const d = await started($, on)
      d.world.routeAnswers['GET /api/issues/batch'] = { status: 500, body: { error: 'batch boom' } }
      await spawn($, 'a1', { prompt: 'Build CP-15 in UTF-8', description: 'Build it' })
      await startAgent($)
      await stopAgent($)
      const [told] = finishesIn(await notice($, FINAL('a1')))
      expect(told).toContain('"Build it" (a1) (its brief named CP-15, UTF-8; 50 Arms could not say which of them are cards: ')
      expect(told).toContain('batch boom')
    })

    test('CP-365: a read that does not answer in time holds the finish no longer than its deadline', async ($, on) => {
      const d = await started($, on)
      let release = () => {}
      d.world.apiHolds.push({ method: 'GET', path: '/api/issues/batch', hold: new Promise<void>(r => (release = r)) })
      await spawn($, 'a1', { prompt: 'Build CP-15', description: 'Build it' })
      await startAgent($)
      await stopAgent($)
      const answer = notice($, FINAL('a1'))
      await d.clock.advance(BRIEFED_CARDS_DEADLINE_MS)
      expect(finishesIn(await answer)).toEqual([toldFor('"Build it" (a1) (its brief named CP-15; 50 Arms could not say which of them are cards: no answer within 3 s)')])
      release()
    })

    test('CP-365: a message that names no card, only such a term, leaves the cards of the earlier message in the finish', async ($, on) => {
      await started($, on)
      await spawn($, 'a1', { prompt: 'Build CP-15', description: 'Build it' })
      await startAgent($)
      await $.session.send({ to: 'a1', text: 'Check CP-16 too.' })
      await $.session.send({ to: 'a1', text: 'Write the file as UTF-8.' })
      await stopAgent($)
      await startAgent($)
      await stopAgent($)
      expect(finishesIn(await notice($, FINAL('a1')))).toEqual([toldFor('"Build it" (a1) (its brief named CP-15, CP-16)')])
    })

    test('CP-360: a final notice that comes again with no resume between tells no second finish', async ($, on) => {
      await started($, on)
      await spawn($, 'a1', { prompt: 'Build CP-15', description: 'Build it' })
      await startAgent($)
      await stopAgent($)
      expect(finishesIn(await notice($, FINAL('a1')))).toEqual([toldFor('"Build it" (a1) (its brief named CP-15)')])
      expect(finishesIn(await notice($, FINAL('a1')))).toEqual([])
    })

    test('an interim notice carries no finish, and neither does a notice for a task that is no sub-agent of this session', async ($, on) => {
      await started($, on)
      await spawn($, 'a1')
      expect(finishesIn(await notice($, INTERIM('a1')))).toEqual([])
      expect(finishesIn(await notice($, FINAL('bash7')))).toEqual([])
      expect(finishesIn(await $.prompt.submit({ text: FINAL('a1'), origin: { kind: 'composer' } } as any))).toEqual([])
    })

    test("a nested sub-agent's stop and notice tell the main session nothing", async ($, on) => {
      const d = await started($, on)
      await spawn($, 'a2', { parentAgentId: 'a1', background: false })
      await stopAgent($, 'a2')
      await spawn($, 'a3', { parentAgentId: 'a1' })
      await d.clock.settle()
      expect(finishesIn(await tool($))).toEqual([])
      expect(finishesIn(await notice($, FINAL('a3')))).toEqual([])
    })

    test('a foreground sub-agent has no task notice, so its stop is owed to the main session, by name and by brief, and rides its next action', async ($, on) => {
      const d = await started($, on)
      await spawn($, 'a1', { prompt: 'Review CP-9', description: 'Review it', background: false })
      await startAgent($)
      const r = await stopAgent($)
      await d.clock.settle()
      expect(r.additionalContext ?? []).toEqual([])
      expect(d.relay.told).toEqual([])
      expect(finishesIn(await tool($))).toEqual([toldFor('"Review it" (a1) (its brief named CP-9)')])
      expect(finishesIn(await tool($))).toEqual([])
    })

    test("a final notice and an owed foreground finish share one text, told once", async ($, on) => {
      const d = await started($, on)
      await spawn($, 'a1', { description: 'Review it', background: false })
      await startAgent($)
      await stopAgent($)
      await spawn($, 'a2', { description: 'Build it' })
      await d.clock.settle()
      const r = await notice($, FINAL('a2'))
      expect(finishesIn(r)).toEqual([finishedAgentsText(['"Review it" (a1)', '"Build it" (a2)'], STOP_TEXT)])
      expect(deliveredReports(d, 'subagent.stop')).toHaveLength(1)
    })

    test('an agent this session never saw spawn (started before the plugin loaded) tells nothing', async ($, on) => {
      const d = await started($, on)
      await stopAgent($, 'old1')
      await d.clock.settle()
      expect(finishesIn(await tool($))).toEqual([])
    })

    for (const signedOut of ['signed-out', 'lapsed', 'revoked'] as const) {
      test(`${signedOut}: a finished sub-agent tells the model nothing`, async ($, on) => {
        const d = await started($, on, signedOut)
        await spawn($, 'a1', { background: false })
        await stopAgent($)
        await d.clock.settle()
        expect(finishesIn(await tool($))).toEqual([])
      })

      test(`${signedOut}: the app's side-session notice and a background agent's final notice tell the model nothing and tell no bundle text`, async ($, on) => {
        const d = await started($, on, signedOut)
        const r = await $.prompt.submit({ text: SIDE_NOTE })
        expect(r.context ?? []).not.toContain(EVENT_TEXT('side_session_turn_end'))
        await spawn($, 'a1')
        await startAgent($)
        await stopAgent($)
        expect(finishesIn(await notice($, FINAL('a1')))).toEqual([])
        await d.clock.settle()
        expect(deliveredReports(d, 'side_session.turn_end')).toEqual([])
        expect(deliveredReports(d, 'subagent.stop')).toEqual([])
        expect(d.contextReads).toEqual([])
      })
    }
  })
}
