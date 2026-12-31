import "./run-tests-with-npm-test.generated"
// DX-5694: the session tells the dashboard what it is doing (idle, in a turn, compacting) and since when
// (PUT /api/plan-sessions/me/turn-activity, the channel DX-5693 fixed), so a card's Comments drawer can say why a comment is waiting.
import { describe, expect } from 'claude-code/testing'

import { toolName } from '../hooks/plan/config'
import { HOME_DIR, SURFACES, answerPlanConnect, dashboard, forceRefresh, planNumberOf, sha256Hex, startSession, test } from './plan-kit'

const COMPACTED = { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }
const TRANSCRIPT = [{ role: 'user', text: 'go', toolUses: [], handle: 'm1' }]
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const START = { prompt: 'go', turnId: 't1' } as any
const PUT = 'PUT /api/plan-sessions/me/turn-activity'
const CARD_ID = 'DX-9'
const CARD_TITLE = 'A one-off card'
const CARD_CONNECT = { tool: toolName('session_connect'), target: CARD_ID } as any

// the real answer's envelope (the MCP's session_connect): the card the session holds now, as GET /api/plan-sessions/me then reads it
function answerCardConnect(on: any, d: any) {
  on('tool.call', { tool: toolName('session_connect') }, (_$: any, e: any, next: any) => {
    // a call naming a plan is the kit's answerer's
    if (planNumberOf(e.target) !== undefined) return next(e)
    if (d.world.cardRefused) return { result: {}, text: JSON.stringify({ ok: false, status: 409, error: 'card_on_plan' }), isError: true } as any
    if (e.disconnect === true) {
      d.world.card = null
      return { result: {}, text: JSON.stringify({ ok: true, status: 200, body: { session: { cardId: null } } }), isError: false } as any
    }
    d.world.card = { id: e.target, title: CARD_TITLE }
    const text = JSON.stringify({ ok: true, status: 200, body: { session: { cardId: e.target } } })
    return { result: {}, text, isError: false } as any
  })
}

// DX-6556: the dashboard's answer to a manual pickup, connecting when the world says this session holds nothing to keep it from connecting. `replyAsFile`: the MCP sends the answer as a
// reply file (DX-4400, over its size limit), the body written whole to that file
const REPLY_FILE = `${HOME_DIR}/tmp/api-reply.json`
function answerPickup(on: any, d: any) {
  const answered = (body: object) => {
    if (d.world.replyAsFile !== true) return { result: {}, text: JSON.stringify({ ok: true, status: 200, body }), isError: false } as any
    d.world.files[REPLY_FILE] = JSON.stringify(body)
    // the MCP names the sha256 of every reply file it writes (DX-8226)
    return { result: {}, text: JSON.stringify({ ok: true, status: 200, reply_file: { path: REPLY_FILE, bytes: 1, chars: 1, sha256: sha256Hex(JSON.stringify(body)), instruction: 'The reply is this file.' } }), isError: false } as any
  }
  on('tool.call', { tool: toolName('50arms_api') }, (_$: any, e: any) => {
    if (d.world.pickupRefused) return { result: {}, text: JSON.stringify({ ok: false, status: 409, error: 'card_held' }), isError: true } as any
    if (d.world.pickupConnects !== true) return answered({ issue: { id: CARD_ID } })
    d.world.card = { id: CARD_ID, title: CARD_TITLE }
    return answered({ issue: { id: CARD_ID }, connectedByPickup: true, session: { cardId: CARD_ID } })
  })
}

for (const surface of SURFACES) {
  describe(`the turn activity reports on ${surface}`, () => {
    async function started($: any, on: any, compact: () => unknown = () => COMPACTED, onPlan = true, onCard = false, options: object = {}, prepare: (d: any) => void = () => {}) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.PreCompact', () => ({}) as any)
      on('session.compact', async () => compact() as any)
      on('turn.complete', () => ({ text: 'done' }) as any)
      const d = dashboard(on, options)
      answerPlanConnect(on, d)
      answerCardConnect(on, d)
      answerPickup(on, d)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      if (!onPlan) d.world.planId = null
      if (onCard) d.world.card = { id: CARD_ID, title: CARD_TITLE }
      prepare(d)
      await startSession($, d, surface)
      return d
    }
    const sent = (d: any) => d.turnActivity.map((c: any) => c.activity)

    test('a turn start sends in_turn and its end sends idle, each with when it began', async ($, on) => {
      const d = await started($, on)
      await d.clock.advance(1_000)
      const startedAt = new Date(d.clock.now()).toISOString()
      await $.turn.start(START)
      await d.clock.settle()
      await d.clock.advance(5_000)
      const endedAt = new Date(d.clock.now()).toISOString()
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.turnActivity).toEqual([
        { activity: 'in_turn', since: startedAt },
        { activity: 'idle', since: endedAt },
      ])
    })

    test("a sub-agent's turn is not the session's", async ($, on) => {
      const d = await started($, on)
      await $.turn.start({ ...START, agentId: 'a1' })
      await $.turn.complete({ ...TURN, agentId: 'a1' })
      await d.clock.settle()
      expect(d.turnActivity).toEqual([])
    })

    test('a compaction with no turn running sends compacting, then idle', async ($, on) => {
      const d = await started($, on)
      await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
      await d.clock.settle()
      expect(sent(d)).toEqual(['compacting', 'idle'])
      const [from, to] = d.turnActivity.map((c: any) => Date.parse(c.since))
      expect(to).toBeGreaterThan(from)
    })

    test('an automatic compaction in the middle of a turn ends back in_turn', async ($, on) => {
      const d = await started($, on)
      await $.turn.start(START)
      await $.session.compact({ trigger: 'auto', messages: TRANSCRIPT })
      await d.clock.settle()
      expect(sent(d)).toEqual(['in_turn', 'compacting', 'in_turn'])
    })

    test('a compaction that throws still ends the compacting activity, and the error goes on', async ($, on) => {
      const d = await started($, on, () => {
        throw new Error('compact broke')
      })
      await expect($.session.compact({ trigger: 'manual', messages: TRANSCRIPT })).rejects.toThrow()
      await d.clock.settle()
      expect(sent(d)).toEqual(['compacting', 'idle'])
    })

    test("a sub-agent's compaction is not the session's", async ($, on) => {
      const d = await started($, on)
      await $.session.compact({ trigger: 'auto', messages: TRANSCRIPT, agentId: 'a1' })
      await d.clock.settle()
      expect(d.turnActivity).toEqual([])
    })

    test('changes in the same millisecond still start strictly later, in order', async ($, on) => {
      const d = await started($, on)
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      const [a, b] = d.turnActivity.map((c: any) => Date.parse(c.since))
      expect(b).toBeGreaterThan(a)
    })

    test('a send the dashboard refuses is one toast naming the refusal, not swallowed', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies[PUT] = { status: 409, body: { error: 'worker_session' } }
      await $.turn.start(START)
      await d.clock.settle()
      expect(d.toasts.filter((t: string) => t.startsWith('50 Arms turn activity report failed'))).toHaveLength(1)
      expect(d.toasts.join('\n')).toContain('worker_session')
    })

    test('a send that cannot reach the dashboard is one toast too', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies[PUT] = { deny: 'request timed out after 60000ms' }
      await $.turn.start(START)
      await d.clock.settle()
      expect(d.toasts.filter((t: string) => t.startsWith('50 Arms turn activity report failed'))).toHaveLength(1)
    })

    test('a session holding a stand-alone card sends in_turn and idle for its turn, as a plan session does', async ($, on) => {
      const d = await started($, on, () => COMPACTED, false, true)
      await $.turn.start(START)
      await d.clock.settle()
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(sent(d)).toEqual(['in_turn', 'idle'])
    })

    test('a session holding a stand-alone card sends compacting, then idle, for a compaction', async ($, on) => {
      const d = await started($, on, () => COMPACTED, false, true)
      await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
      await d.clock.settle()
      expect(sent(d)).toEqual(['compacting', 'idle'])
    })

    test('a signed-in session holding neither a plan nor a card (a queued job only) sends in_turn and idle for its turn (CP-149)', async ($, on) => {
      const d = await started($, on, () => COMPACTED, false)
      // a ready session on nothing: its first turn has no row to report on
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(sent(d)).toEqual([])
      // the job is taken after the session connected: its next turn is reported from the live read, not from anything seen at connect
      d.world.holdsQueuedJob = true
      await $.turn.start(START)
      await d.clock.settle()
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(sent(d)).toEqual(['in_turn', 'idle'])
    })

    test('a signed-in session with no plan_sessions row (404) shows no error and records nothing (CP-149)', async ($, on) => {
      const d = await started($, on, () => COMPACTED, false)
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(sent(d)).toEqual([])
      expect(d.toasts.filter((t: string) => t.startsWith('50 Arms turn activity report failed'))).toEqual([])
    })

    test('a session that is not signed in sends nothing (CP-149)', async ($, on) => {
      const d = await started($, on, () => COMPACTED, false, false, { signedOut: 'lapsed' })
      await $.turn.start(START)
      await $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.turnActivity).toEqual([])
    })

    describe('a word 50 Arms has not taken yet (CP-422)', () => {
      const failureToasts = (d: any) => d.toasts.filter((t: string) => t.startsWith('50 Arms turn activity report failed'))
      const nowOf = (d: any) => new Date(d.clock.now()).toISOString()
      const startedPrepared = ($: any, on: any, prepare: (d: any) => void, options: object = {}) => started($, on, () => COMPACTED, true, false, options, prepare)

      test('a turn start whose report is lost is sent again while the turn runs, with the time the turn began, and never again once taken', async ($, on) => {
        const d = await started($, on)
        await d.clock.advance(1_000)
        const word = { activity: 'in_turn', since: nowOf(d) }
        d.world.reportReplies[PUT] = { status: 502 }
        await $.turn.start(START)
        await d.clock.settle()
        delete d.world.reportReplies[PUT]
        await d.clock.advance(10_000)
        expect(d.turnActivity).toEqual([word, word])
        await d.clock.advance(300_000)
        expect(d.turnActivity).toEqual([word, word])
        expect(failureToasts(d)).toHaveLength(1)
      })

      test('a lost turn start is dropped once the turn has ended: only the end is sent again', async ($, on) => {
        const d = await started($, on)
        d.world.reportReplies[PUT] = { status: 502 }
        await $.turn.start(START)
        await d.clock.advance(500)
        const word = { activity: 'idle', since: nowOf(d) }
        await $.turn.complete(TURN)
        await d.clock.settle()
        delete d.world.reportReplies[PUT]
        const before = d.turnActivity.length
        await d.clock.advance(300_000)
        expect(d.turnActivity.slice(before)).toEqual([word])
      })

      test('an older word that 50 Arms takes late leaves the newer one to be sent again', async ($, on) => {
        const d = await started($, on)
        d.world.reportReplies[PUT] = { delayMs: 1_000 }
        await $.turn.start(START)
        await d.clock.settle()
        d.world.reportReplies[PUT] = { status: 502 }
        await $.turn.complete(TURN)
        await d.clock.settle()
        delete d.world.reportReplies[PUT]
        const before = d.turnActivity.length
        await d.clock.advance(60_000)
        expect(sent(d).slice(before)).toEqual(['idle'])
      })

      test('a turn that begins before the plan has loaded is reported once it has, with the time the turn began', async ($, on) => {
        const d = await startedPrepared($, on, prepared => void (prepared.world.contextDelayMs = 5_000))
        const word = { activity: 'in_turn', since: nowOf(d) }
        await $.turn.start(START)
        await d.clock.settle()
        expect(d.turnActivity).toEqual([])
        await d.clock.advance(30_000)
        expect(d.turnActivity).toEqual([word])
      })

      test('a turn that began and ended before the plan has loaded is reported by its end alone', async ($, on) => {
        const d = await startedPrepared($, on, prepared => void (prepared.world.contextDelayMs = 5_000))
        await $.turn.start(START)
        await $.turn.complete(TURN)
        await d.clock.settle()
        expect(d.turnActivity).toEqual([])
        await d.clock.advance(30_000)
        expect(sent(d)).toEqual(['idle'])
      })

      test('a turn that begins while the plan cannot be loaded is reported all the same', async ($, on) => {
        const d = await startedPrepared($, on, prepared => void (prepared.world.routeThrows['GET /api/plan-sessions/me'] = 'request timed out'))
        await $.turn.start(START)
        await d.clock.advance(5_000)
        expect(sent(d)).toEqual(['in_turn'])
      })

      test('a signed-out session waits quietly, and its sign-in sends the newest word alone', async ($, on) => {
        const d = await startedPrepared($, on, () => {}, { signedOut: 'lapsed' })
        await $.turn.start(START)
        await $.turn.complete(TURN)
        await d.clock.advance(120_000)
        expect(d.turnActivity).toEqual([])
        d.world.signedOut = null
        await forceRefresh($, d)
        expect(sent(d)).toEqual(['idle'])
        expect(failureToasts(d)).toEqual([])
      })

      test('a plan load that lands while a word is on its way sends no second copy', async ($, on) => {
        const d = await started($, on)
        d.world.reportReplies[PUT] = { delayMs: 2_000 }
        await $.turn.start(START)
        await d.clock.settle()
        await forceRefresh($, d)
        await d.clock.advance(60_000)
        expect(sent(d)).toEqual(['in_turn'])
      })

      test('a plan load that lands while a word is on its way sends it again when that try is then refused for want of a team agent', async ($, on) => {
        const d = await started($, on)
        d.world.reportReplies[PUT] = { delayMs: 2_000, status: 403, body: { error: 'agent_not_held', state: 'agent_not_held' } }
        await $.turn.start(START)
        await d.clock.settle()
        delete d.world.reportReplies[PUT]
        await forceRefresh($, d)
        expect(sent(d)).toEqual(['in_turn'])
        await d.clock.advance(2_000)
        expect(sent(d)).toEqual(['in_turn', 'in_turn'])
      })

      test('words 50 Arms took are not sent again by a later plan load', async ($, on) => {
        const d = await started($, on)
        await $.turn.start(START)
        await $.turn.complete(TURN)
        await d.clock.settle()
        await forceRefresh($, d)
        await d.clock.advance(300_000)
        expect(sent(d)).toEqual(['in_turn', 'idle'])
      })

      test('a platform server older than the plugin is asked once per word', async ($, on) => {
        const d = await started($, on)
        d.setMcp('strictKeys')
        await $.turn.start(START)
        await d.clock.advance(300_000)
        expect(d.backgroundRefusals.filter((c: string) => c === PUT)).toHaveLength(1)
      })

      test('a reload of the plugin carries on a word still owed, with the time it had', async ($, on) => {
        // the load fails, so it cannot be what sends the word
        const d = await startedPrepared($, on, prepared => {
          prepared.world.routeThrows['GET /api/plan-sessions/me'] = 'request timed out'
          prepared.seedState('turnReport', { owed: 'in_turn', since: 1_234, tries: 2, told: true })
        })
        await d.clock.advance(5_000)
        expect(d.turnActivity).toEqual([{ activity: 'in_turn', since: new Date(1_234).toISOString() }])
        expect(failureToasts(d)).toEqual([])
      })
    })

    describe('a plan connect reports the current activity', () => {
      const CONNECT = { tool: toolName('session_connect'), target: 'PLAN-23' } as any
      async function offPlan($: any, on: any, compact: () => unknown = () => COMPACTED) {
        return started($, on, compact, false)
      }

      test('connecting while idle sends idle', async ($, on) => {
        const d = await offPlan($, on)
        await $.tool.call(CONNECT)
        await d.clock.settle()
        expect(sent(d)).toEqual(['idle'])
      })

      test('connecting mid-turn sends in_turn, strictly later than the turn start that was not sent', async ($, on) => {
        const d = await offPlan($, on)
        await $.turn.start(START)
        await $.tool.call(CONNECT)
        await d.clock.settle()
        expect(sent(d)).toEqual(['in_turn'])
      })

      test('a reconnect mid-turn sends the activity again, each strictly later', async ($, on) => {
        const d = await started($, on)
        await $.turn.start(START)
        await $.tool.call(CONNECT)
        await d.clock.settle()
        expect(sent(d)).toEqual(['in_turn', 'in_turn'])
        const [a, b] = d.turnActivity.map((c: any) => Date.parse(c.since))
        expect(b).toBeGreaterThan(a)
      })

      test('connecting mid-compaction sends compacting', async ($, on) => {
        let d: any
        d = await offPlan($, on, async () => {
          await $.tool.call(CONNECT)
          await d.clock.settle()
          return COMPACTED
        })
        await $.session.compact({ trigger: 'manual', messages: TRANSCRIPT })
        await d.clock.settle()
        expect(sent(d)).toEqual(['compacting', 'idle'])
      })
    })

    // CP-370: a sign-in alone gives the session its row and its place on the ready list, so the queue must know that a turn runs
    describe('a sign-in on no plan and no card reports the current activity', () => {
      const SIGN_IN = { tool: toolName('session_connect') } as any

      test('signing in mid-turn sends in_turn, though the word of the turn start had no row to land on', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        await $.turn.start(START)
        await d.clock.settle()
        expect(sent(d)).toEqual([])
        d.world.holdsQueuedJob = true
        await $.tool.call(SIGN_IN)
        await d.clock.settle()
        expect(sent(d)).toEqual(['in_turn'])
      })

      test('a signed-out session that signs in mid-turn sends in_turn once', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false, false, { signedOut: 'lapsed' })
        await $.turn.start(START)
        await d.clock.settle()
        expect(sent(d)).toEqual([])
        d.world.signedOut = null
        d.world.holdsQueuedJob = true
        await $.tool.call(SIGN_IN)
        await d.clock.advance(60_000)
        expect(sent(d)).toEqual(['in_turn'])
      })
    })

    describe('a card connect reports the current activity', () => {
      test('holding a stand-alone card mid-turn sends in_turn at once', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        await $.turn.start(START)
        await $.tool.call(CARD_CONNECT)
        await d.clock.settle()
        expect(sent(d)).toEqual(['in_turn'])
      })

      test('a leave sends nothing, the session holding neither a plan nor a card', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false, true)
        await $.turn.start(START)
        await d.clock.settle()
        expect(sent(d)).toEqual(['in_turn'])
        await $.tool.call({ ...CARD_CONNECT, disconnect: true })
        await d.clock.settle()
        expect(sent(d)).toEqual(['in_turn'])
      })

      test('a refused connect sends nothing', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        d.world.cardRefused = true
        await $.turn.start(START)
        await $.tool.call(CARD_CONNECT)
        await d.clock.settle()
        expect(sent(d)).toEqual([])
      })
    })

    describe('a manual pickup reports the current activity only when it connected (DX-6556)', () => {
      const PICKUP = { tool: toolName('50arms_api'), method: 'POST', path: `/api/issues/${CARD_ID}/transition`, body: { action: 'pickup', manual: true } } as any

      test('a pickup that connected mid-turn sends in_turn at once', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        d.world.pickupConnects = true
        await $.turn.start(START)
        await $.tool.call(PICKUP)
        await d.clock.settle()
        expect(sent(d)).toEqual(['in_turn'])
      })

      test("a pickup that connected, whose answer the MCP sent as a file, is read from that file whole and sends in_turn at once", async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        d.world.pickupConnects = true
        d.world.replyAsFile = true
        await $.turn.start(START)
        await $.tool.call(PICKUP)
        await d.clock.settle()
        expect(d.world.fsReads).toContain(REPLY_FILE)
        expect(sent(d)).toEqual(['in_turn'])
      })

      test("any other call's answer sent as a file is never read: only a pickup's body is needed", async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        d.world.replyAsFile = true
        await $.turn.start(START)
        await $.tool.call({ tool: toolName('50arms_api'), method: 'GET', path: `/api/issues/${CARD_ID}` } as any)
        await $.tool.call({ ...PICKUP, body: { action: 'complete' } })
        await d.clock.settle()
        expect(d.world.fsReads).not.toContain(REPLY_FILE)
      })

      test('a pickup that only claimed sends nothing', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        await $.turn.start(START)
        await $.tool.call(PICKUP)
        await d.clock.settle()
        expect(sent(d)).toEqual([])
      })

      test('a refused pickup sends nothing', async ($, on) => {
        const d = await started($, on, () => COMPACTED, false)
        d.world.pickupRefused = true
        await $.turn.start(START)
        await $.tool.call(PICKUP)
        await d.clock.settle()
        expect(sent(d)).toEqual([])
      })
    })
  })
}
