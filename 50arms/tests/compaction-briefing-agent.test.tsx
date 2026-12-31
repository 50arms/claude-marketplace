import "./run-tests-with-npm-test.generated"
// DX-5344: whose compaction a resume briefing follows. Claude Code's classic SessionStart input never names the agent that compacted (2.1.299: its `agent_id` is always absent),
// so the plugin notes WHO compacts at the `session.compact` proposal that passed and reads that note when the `compact` start arrives. A sub-agent's compaction briefs THAT sub-agent
// (once, in its next tool result, never the main agent's prompt); the main agent's own compaction briefing is unchanged. CP-146: the words are the bundle's (`subagent.compacted` and `session.after_compaction`); the plugin
// fills the slots (the sub-agent's id and name, the plan, the cards) and decides who is told and when. The kit's stand-in texts carry a mark each.
import { describe, expect } from 'claude-code/testing'

import { COMPACTED_MARK, SUB_BRIEFING, SURFACES, dashboard, startSession, test } from './plan-kit'

const COMPACTED = { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }
const TRANSCRIPT = [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }]
const AGENT = { id: 'a1', type: 'general-purpose', description: 'build the thing', status: 'running' }
// the line only the main agent's briefing carries (a sub-agent's opens with the same words but names no plan; the running AGENT is listed in the main one, so the whole text is not pinned)
const MAIN = 'Your plan is PLAN-23 50 Arms plugin.'
const NAME = `${AGENT.type} ${AGENT.description}`

for (const surface of SURFACES) {
  describe(`whose compaction the briefing follows on ${surface}`, () => {
    async function started($: any, on: any) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.PreCompact', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      // what core does with a proposal that passed: by agent ('main' for the main agent), compact, answer a skip, or throw
      const core = new Map<string, 'skip' | 'throw'>()
      const hold = new Map<string, Promise<void>>()
      on('session.compact', async (_$: any, e: any) => {
        await hold.get(e.agentId ?? 'main')
        const mode = core.get(e.agentId ?? 'main')
        if (mode === 'throw') throw new Error('compaction failed')
        return (mode === 'skip' ? { skip: 'no' } : COMPACTED) as any
      })
      on('classic.SubagentStop', () => ({}) as any)
      const d = dashboard(on, {})
      d.world.agents = [AGENT, { ...AGENT, id: 'a2', description: 'the other task' }]
      await startSession($, d, surface)
      const propose = (agentId?: string, trigger = 'auto') => $.session.compact({ trigger, messages: TRANSCRIPT, ...(agentId === undefined ? {} : { agentId }) })
      const compactStart = () => $.classic.SessionStart({ source: 'compact', cwd: '/work', session_id: 'own', transcript_path: '/work/main.jsonl' })
      const prompt = async () => ((await $.prompt.submit({ text: 'hello' })).context ?? []) as string[]
      const toolResult = async (agentId?: string) => (((await $.tool.call({ tool: 'Bash', command: 'ls', ...(agentId === undefined ? {} : { agentId }) } as any)).context ?? []) as string[])
      return { d, core, hold, propose, compactStart, prompt, toolResult, stop: (id: string) => $.classic.SubagentStop({ agent_id: id, agent_type: AGENT.type }) }
    }
    const briefings = (lines: string[]) => lines.filter(l => l.includes(COMPACTED_MARK))

    test("a sub-agent's compaction adds no briefing to the main agent's next prompt", async ($, on) => {
      const k = await started($, on)
      await k.propose('a1')
      await k.compactStart()
      expect(briefings(await k.prompt())).toEqual([])
    })

    test("the sub-agent that compacted gets its own briefing in its next tool result, once, and no other agent or the main loop gets it", async ($, on) => {
      const k = await started($, on)
      await k.propose('a1')
      await k.compactStart()
      expect(briefings(await k.toolResult('a2'))).toEqual([])
      expect(briefings(await k.toolResult())).toEqual([])
      const own = briefings(await k.toolResult('a1'))
      expect(own).toEqual([SUB_BRIEFING('a1', NAME)])
      expect(briefings(await k.toolResult('a1'))).toEqual([])
    })

    test('a sub-agent whose compaction finished while the bundle cannot be had reads once that its texts are loading, never that its instructions still apply, and then gets its briefing', async ($, on) => {
      const k = await started($, on)
      k.d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
      await k.d.clock.advance(120_000)
      await k.propose('a1')
      await k.compactStart()
      const held = [...(await k.toolResult('a1')), ...(await k.toolResult('a1'))]
      expect(held.filter(l => /are loading/.test(l))).toHaveLength(1)
      expect(held.join('\n')).not.toMatch(/still apply/)
      k.d.world.bundle.override = undefined
      await k.d.clock.advance(60_000)
      expect(briefings(await k.toolResult('a1'))).toHaveLength(1)
    })

    // CP-171: the sub-agent's open refs are a read the bundle names for its compaction, made for that sub-agent's id
    test("the sub-agent's compaction reads its open refs by its agent id and tells them after its briefing; the main agent's compaction reads none for a sub-agent", async ($, on) => {
      const k = await started($, on)
      const text = 'Open refs you listed:\nDX-9 In flight card (In Progress)'
      k.d.world.openRefs = { key: 'open_refs', mechanism: 'plugin.context', frequency: 'every', text, chars: text.length, rules: [] }
      await k.propose('a1')
      await k.compactStart()
      await k.prompt()
      expect(k.d.world.openRefReads.every((r: any) => r.agent_id === undefined)).toBe(true)
      const before = k.d.world.openRefReads.length
      const own = (await k.toolResult('a1')).join('\n')
      expect(own).toContain(SUB_BRIEFING('a1', NAME))
      expect(own).toContain('DX-9 In flight card (In Progress)')
      expect(k.d.world.openRefReads.slice(before)).toEqual([{ plugin_version: expect.any(String), agent_id: 'a1', reply_to_file: true, conversation: 'a1' }])
    })

    test("the main agent's own automatic compaction still briefs the main agent once, and no sub-agent", async ($, on) => {
      const k = await started($, on)
      await k.propose()
      await k.compactStart()
      expect(briefings(await k.toolResult('a1'))).toEqual([])
      const first = await k.prompt()
      expect(first.join('\n')).toContain(MAIN)
    })

    test("a person's /compact (manual) beside a sub-agent's compaction: the main agent is briefed for it, the sub-agent for its own", async ($, on) => {
      const k = await started($, on)
      await k.propose('a1')
      await k.propose(undefined, 'manual')
      await k.compactStart()
      expect(briefings(await k.toolResult('a1'))).toHaveLength(1)
      expect((await k.prompt()).join('\n')).toContain(MAIN)
    })

    test('a proposal that was only computed ahead (precompute) names nobody: a start after it is the main agent\'s', async ($, on) => {
      const k = await started($, on)
      await k.propose('a1', 'precompute')
      await k.compactStart()
      expect(briefings(await k.toolResult('a1'))).toEqual([])
      expect((await k.prompt()).join('\n')).toContain(MAIN)
    })

    test("a sub-agent's note that is not followed by a start within the window is dropped: a later start is the main agent's", async ($, on) => {
      const k = await started($, on)
      await k.propose('a1')
      await k.d.clock.advance(11 * 60_000)
      await k.compactStart()
      expect(briefings(await k.toolResult('a1'))).toEqual([])
      expect((await k.prompt()).join('\n')).toContain(MAIN)
    })

    test("two sub-agents compacting together each get their own briefing and the main agent gets none (both restarts first, then each tool call, in the opposite order of the proposals)", async ($, on) => {
      const k = await started($, on)
      await Promise.all([k.propose('a1'), k.propose('a2')])
      await k.compactStart()
      await k.compactStart()
      expect(briefings(await k.prompt())).toEqual([])
      expect(briefings(await k.toolResult('a2'))).toEqual([SUB_BRIEFING('a2', `${AGENT.type} the other task`)])
      expect(briefings(await k.toolResult('a1'))).toEqual([SUB_BRIEFING('a1', NAME)])
      expect(briefings(await k.toolResult('a1'))).toEqual([])
      expect(briefings(await k.toolResult('a2'))).toEqual([])
    })

    test("a sub-agent compacting while the main agent does: the main agent is briefed once, the sub-agent once", async ($, on) => {
      const k = await started($, on)
      await Promise.all([k.propose('a1'), k.propose()])
      await k.compactStart()
      await k.compactStart()
      expect((await k.prompt()).filter(l => l.includes(MAIN))).toHaveLength(1)
      expect(briefings(await k.prompt())).toEqual([])
      expect(briefings(await k.toolResult('a1'))).toHaveLength(1)
      expect(briefings(await k.toolResult('a1'))).toEqual([])
    })

    test("a sub-agent is not briefed before its own compaction finished", async ($, on) => {
      const k = await started($, on)
      let release: () => void = () => {}
      const held = new Promise<void>(r => void (release = r))
      k.hold.set('a1', held)
      const proposal = k.propose('a1')
      await k.d.clock.settle()
      expect(briefings(await k.toolResult('a1'))).toEqual([])
      release()
      await proposal
      await k.compactStart()
      expect(briefings(await k.toolResult('a1'))).toHaveLength(1)
    })

    test("a compaction that was skipped or failed leaves no note: a later unattributable start is the main agent's", async ($, on) => {
      const k = await started($, on)
      k.core.set('a1', 'skip')
      await k.propose('a1')
      k.core.set('a1', 'throw')
      await k.propose('a1').catch(() => undefined)
      await k.compactStart()
      expect(briefings(await k.toolResult('a1'))).toEqual([])
      expect((await k.prompt()).join('\n')).toContain(MAIN)
    })

    test('a sub-agent that stopped before its start came leaves no note either', async ($, on) => {
      const k = await started($, on)
      await k.propose('a1')
      await k.stop('a1')
      await k.compactStart()
      expect((await k.prompt()).join('\n')).toContain(MAIN)
    })

    test('an agent the engine does not list is briefed by its id alone', async ($, on) => {
      const k = await started($, on)
      await k.propose('a9')
      await k.compactStart()
      expect(briefings(await k.toolResult('a9'))).toEqual([SUB_BRIEFING('a9', 'a9')])
    })
  })
}
