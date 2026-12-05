import "./run-tests-with-npm-test.generated"
// CP-104 (PLAN-134): a session that has nothing running and just left its plan or card is at a natural break: the plugin clears it when the turn ends
// instead of letting its context grow. The model's own `session_connect` with `disconnect: true` is the call. A pause never clears: the dashboard always gives it an expiry, so the session
// is still waiting on its plan. Anything still running (a sub-agent, a background command) means nothing new happens.
import { describe, expect } from 'claude-code/testing'

import { isModelLeave } from '../hooks/relay/refusal'
import { DISCONNECT_GLYPH } from '../hooks/plan/config'
import { CLEARED_MARK, CLEARED_SESSION_ID, SURFACES, clearedEvent, dashboard, startSession, test } from './plan-kit'

const API = 'mcp__plugin_50arms_platform__50arms_api'
const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
const PAUSE = '/api/plan-sessions/me/pause'
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const OK = JSON.stringify({ ok: true, status: 200, body: {} })
const TRANSCRIPT = [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }]
const REPO = 'acme-app'
const COMPACTED = { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }

for (const surface of SURFACES) {
  describe(`a natural-break clear on ${surface}`, () => {
    async function started($: any, on: any, connectText = OK, connectFails = false, options: Record<string, unknown> = {}, readyMark: string | null = null) {
      on('classic.PreCompact', () => ({}) as any)
      on('session.compact', async () => COMPACTED as any)
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('classic.SessionStart', () => ({}) as any)
      on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('tool.call', { tool: CONNECT }, () => ({ result: {}, text: connectText, isError: connectFails }) as any)
      on('tool.call', { tool: API }, () => ({ result: {}, text: OK, isError: false }) as any)
      on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' }, text: 'running' }) as any)
      const d = dashboard(on, options as any)
      // a session the dashboard marked ready at its sign-in is in the ready loop from the start (DX-9227)
      if (readyMark !== null) {
        d.world.agent = { id: 6, name: 'Tendai', avatar_url: null }
        d.world.readyMark = readyMark
      }
      // the cleared briefing is the bundle's text for the clear the plugin opens (CP-146); the kit's default bundle tells a plain clear nothing
      d.world.bundle.events['session.after_clear'] = clearedEvent()
      await startSession($, d, surface)
      return d
    }
    const leave = ($: any) => $.tool.call({ tool: CONNECT, target: 'PLAN-23', disconnect: true } as any)
    const pause = ($: any) => $.tool.call({ tool: API, method: 'PUT', path: PAUSE, body: { reason: 'waiting for a build' } } as any)
    const endTurn = async ($: any, d: any) => {
      await $.turn.complete(TURN)
      await d.clock.settle()
    }

    test('a plan leave with nothing running clears when the turn ends, once', async ($, on) => {
      const d = await started($, on)
      await leave($)
      await d.clock.settle()
      expect(d.clearRuns).toHaveLength(0)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(1)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(1)
    })

    test('a card leave clears the same way', async ($, on) => {
      const d = await started($, on)
      await $.tool.call({ tool: CONNECT, target: 'DX-9', disconnect: true } as any)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(1)
    })

    test('a pause, timed or not, never clears: the dashboard always gives it an expiry', async ($, on) => {
      const d = await started($, on)
      await pause($)
      await endTurn($, d)
      await $.tool.call({ tool: API, method: 'PUT', path: PAUSE, body: { reason: 'a build', waits_on: 'dependency', expires_in_minutes: 55 } } as any)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
      expect(record(d)).toEqual([])
    })

    test('a refused leave clears nothing', async ($, on) => {
      const d = await started($, on, JSON.stringify({ ok: false, status: 409, body: { error: 'card_mismatch' } }), true)
      await leave($)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
    })

    test("the band's Disconnect is a person's press and clears nothing", async ($, on) => {
      const d = await started($, on)
      const band = await $.ui.mount({ plugin: '50arms', surface, component: 'AbovePrompt', props: { hasSurvey: false } } as any)
      expect((await band.find({ key: 'disconnect' }))?.text).toBe(DISCONNECT_GLYPH)
      await band.press({ key: 'disconnect' })
      await d.clock.settle()
      expect(d.calls.filter((c: any) => c.tool === 'session_connect' && c.args.disconnect)).toHaveLength(1)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
    })

    test('a session on the ready list is left to its own loop', async ($, on) => {
      const d = await started($, on, OK, false, { connected: false }, REPO)
      expect(d.toasts).toContain(`Waiting on the ready list for ${REPO}.`)
      await leave($)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
    })

    test('a compaction already running is skipped, and the break is spent', async ($, on) => {
      const d = await started($, on)
      await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
      await d.clock.settle()
      await leave($)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
    })

    test('a sub-agent still running means nothing new happens, and the break is spent', async ($, on) => {
      const d = await started($, on)
      await $.classic.SubagentStart({ agent_id: 'a1b2c3', agent_type: '50arms:worker-sonnet-high' } as any)
      await leave($)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
      await $.classic.SubagentStop({ agent_id: 'a1b2c3', agent_type: '50arms:worker-sonnet-high', stop_hook_active: false, agent_transcript_path: '/x/agent-a1b2c3.jsonl', background_tasks: [] } as any)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
    })

    test('a background command still running means nothing new happens', async ($, on) => {
      const d = await started($, on)
      await $.tool.call({ tool: 'Bash', command: 'sleep 99 &' } as any)
      await leave($)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
    })

    // The plugin has no log, so every decision is kept in `$.store` (key naturalBreakLog) for an agent to read afterwards
    const record = (d: any) => (d.stored.get('naturalBreakLog') ?? []) as any[]
    const stages = (d: any) => record(d).map(r => r.stage)

    test('a leave with nothing running records the flag, the turn end with every gate, and the clear', async ($, on) => {
      const d = await started($, on)
      await leave($)
      expect(stages(d)).toEqual(['flag-set'])
      expect(record(d)[0]).toMatchObject({ call: 'session_connect', target: 'PLAN-23', ok: true, status: 200, isError: false, hasText: true })
      await endTurn($, d)
      expect(stages(d)).toEqual(['flag-set', 'turn-complete', 'clear-attempted', 'clear-done'])
      expect(record(d)[2]).toMatchObject({ inProgress: false, readyLoop: false, compacting: false, turnRunning: false, agents: 0, shells: 0 })
    })

    test('a skipped break records the gate that held it', async ($, on) => {
      const d = await started($, on)
      await $.tool.call({ tool: 'Bash', command: 'sleep 99 &' } as any)
      await leave($)
      await endTurn($, d)
      expect(stages(d)).toEqual(['flag-set', 'turn-complete', 'skipped'])
      expect(record(d)[2]).toMatchObject({ shells: 1, agents: 0, turnRunning: false })
    })

    test('a refused leave records why it set no flag', async ($, on) => {
      const d = await started($, on, JSON.stringify({ ok: false, status: 409, body: { error: 'card_mismatch' } }), true)
      await leave($)
      expect(record(d).at(-1)).toMatchObject({ stage: 'leave-not-accepted', ok: false, isError: true })
    })

    test('a clear that changes nothing is recorded with its error', async ($, on) => {
      const d = await started($, on)
      d.world.clearDoesNothing = true
      await leave($)
      await endTurn($, d)
      expect(stages(d)).toEqual(['flag-set', 'turn-complete', 'clear-attempted', 'clear-failed'])
      expect(record(d).at(-1).error).toBe('the session id did not change')
    })

    // A clear of a session that still holds a plan or card opens a conversation that holds nothing: it is briefed (the cleared resume prompt) and, when the clear left it unconnected, reconnected to what it held.
    const STEPS = { stateSteps: true }
    const resumes = (d: any) => d.relay.submitted.filter((t: string) => t.includes(CLEARED_MARK))
    const connects = (d: any) => d.calls.filter((c: any) => c.tool === 'session_connect' && !c.args.disconnect)
    async function clearedAfterLeave($: any, d: any, leftWorld: () => void) {
      let release = () => {}
      d.world.clearHold = new Promise<void>(resolve => (release = resolve))
      leftWorld()
      await $.tool.call({ tool: CONNECT, target: 'DX-5', disconnect: true } as any)
      await d.clock.settle()
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.world.clearsStarted).toBe(1)
      await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
      d.wipeState()
      d.world.sessionId = CLEARED_SESSION_ID
      await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: CLEARED_SESSION_ID, transcript_path: '/work/cleared.jsonl' })
      release()
      await d.clock.settle()
    }

    test('a card leave that leaves the plan held: the cleared conversation gets ONE cleared resume prompt naming the plan, and no reconnect while it is still connected', async ($, on) => {
      const d = await started($, on, OK, false, STEPS)
      d.world.card = { id: 'DX-5', title: 'the card' }
      await clearedAfterLeave($, d, () => void (d.world.card = null))
      expect(d.clearRuns).toHaveLength(1)
      expect(record(d).find(r => r.stage === 'clear-attempted').holds).toEqual(['PLAN-23'])
      expect(resumes(d)).toHaveLength(1)
      expect(resumes(d)[0]).toContain(CLEARED_MARK)
      expect(resumes(d)[0]).toContain('Your plan is PLAN-23')
      expect(connects(d)).toHaveLength(0)
    })

    test('a clear that left the new conversation unconnected reconnects it to the plan it held, then briefs it', async ($, on) => {
      const d = await started($, on, OK, false, STEPS)
      d.world.localRecord = false
      await clearedAfterLeave($, d, () => void 0)
      expect(connects(d).map((c: any) => c.args.target)).toEqual(['PLAN-23'])
      expect(resumes(d)).toHaveLength(1)
    })

    test('a leave of the only thing held clears with no briefing and no reconnect: nothing is held afterwards', async ($, on) => {
      const d = await started($, on, OK, false, STEPS)
      await clearedAfterLeave($, d, () => void (d.world.planId = null))
      expect(d.clearRuns).toHaveLength(1)
      expect(resumes(d)).toHaveLength(0)
      expect(connects(d)).toHaveLength(0)
    })

    test('a turn end with no break waiting records nothing', async ($, on) => {
      const d = await started($, on)
      await endTurn($, d)
      expect(record(d)).toEqual([])
    })

    test('a plain turn end with no leave clears nothing', async ($, on) => {
      const d = await started($, on)
      await endTurn($, d)
      expect(d.clearRuns).toHaveLength(0)
    })
  })
}

describe('which leave is a natural break', () => {
  const originOf = (plugin: string) => ({ plugin })
  test("the model's leave is one; the band's Disconnect (the plugin's own call) is not", () => {
    expect(isModelLeave({ disconnect: true }, 'PLAN-23', originOf('engine'))).toBe(true)
    expect(isModelLeave({ disconnect: true }, 'PLAN-23', originOf('50arms'))).toBe(false)
  })
  test('a connect, or a leave naming no plan or card, is not one', () => {
    expect(isModelLeave({}, 'PLAN-23', originOf('engine'))).toBe(false)
    expect(isModelLeave({ disconnect: true }, null, originOf('engine'))).toBe(false)
  })
})
