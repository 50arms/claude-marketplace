import "./run-tests-with-npm-test.generated"
// CP-43 / CP-220 (PLAN-116 "The agent queue", DX-9227 DEC-4888): a session connected to 50 Arms waits on its team's list of ready agents for its folder's repo unless it holds a card or a plan: the dashboard puts it there at its sign-in,
// with no word and no call of the plugin's. After its plan or card work the session clears by handshake (DEC-359: 50 Arms asks, the session wraps up and agrees, 50 Arms releases the clear) and reports that its clear ran
// (`POST /api/plan-sessions/me/cleared`, DEC-4961), which puts it back on the list. A person's Stop takes it off the list and says so, and its next message starts the loop again.
import { describe, expect, test as baseTest } from 'claude-code/testing'

import { CLEARED_PATH, CLEAR_SPENT_PREFIX, READY_STOPPED, READY_TICK_MS, clearSpentKey, clearedAnswerOf, holdsWork, parseGithubOrigin, readyJoined, readyRejoined, readyRevoked, readyTitle, serverLoopOf, sessionIdOf, stoppedByPerson } from '../hooks/ready/loop'
import { USED_RELEASE_KEEP } from '../hooks/compaction/control'
import { sessionFilePath } from '../hooks/relay/session-file'
import { AGENT_LIMIT_TOAST, noAgentInstruction, signInStep } from '../hooks/plan/sign-in'
import { connectToolOutcome, isSignedOut, textOutcome, toolOutcome } from '../hooks/plan/mcp'
import { answerEngineClear, engineClears, makeTest, test, SESSION_ID, HOME_DIR, OWN_SESSION, APPROVAL_PENDING, APPROVAL_REQUIRED, DASHBOARD_URL, REVOKER, dashboard, forceRefresh, leaveSession, startSession } from './plan-kit'

const AGENT = { id: 6, name: 'Tendai', avatar_url: null }
const REPO = 'acme-app'
const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'completed' }
const CARD = { id: 'DX-77', title: 'A held card' }
// the route whose answer carries the server's ready loop on every look
const ME = 'GET /api/plan-sessions/me'
// the engine's answer to a start the plugin makes itself, held a minute of the harness clock (the test engine answers it with no agent id, so the start never completes)
const heldEngine = {
  name: 'held-engine',
  tier: 'append',
  register(on: any) {
    on('agent.spawn', async ($: any) => {
      await $.clock.sleep(60_000)
      return { model: 'm' }
    })
  },
}
const testWithHeldEngine = makeTest((name, options, body) => (baseTest as any)(name, { ...options, plugins: [heldEngine] }, body))

describe('reading a session row, the ready loop and a clear file', () => {
  test('every GitHub origin form gives the owner and repo; any other host gives none', () => {
    const want = { owner: 'acme', repo: 'app' }
    for (const url of ['https://github.com/acme/app.git', 'https://github.com/acme/app', 'git@github.com:acme/app.git', 'git@github.com-work:acme/app.git', 'ssh://git@github.com/acme/app.git']) {
      expect(parseGithubOrigin(url)).toEqual(want)
    }
    for (const url of ['https://gitlab.com/acme/app.git', 'git@gitlab.com:acme/app.git', 'not a url', '']) expect(parseGithubOrigin(url)).toBe(null)
  })

  test('a row holds work when it names a plan or a card; anything unreadable is a failure, never no work', () => {
    expect(holdsWork({ plan_id: null, card_id: null })).toBe(false)
    expect(holdsWork({ plan_id: 23, card_id: null })).toBe(true)
    expect(holdsWork({ plan_id: null, card_id: 'DX-1' })).toBe(true)
    expect(holdsWork({ plan_id: null, card_id: null, queue_item_id: 70 })).toBe(true)
    expect(holdsWork({ plan_id: null, card_id: null, queue_item_id: null })).toBe(false)
    for (const row of [{ plan_id: null, card_id: null, queue_item_id: '70' }, null, undefined, {}, { plan_id: null }, { plan_id: '23', card_id: null }, { plan_id: null, card_id: 7 }]) expect(() => holdsWork(row)).toThrow('bad_response')
  })

  test('a row with no plan, card or queue job holds a behavior policy or group job while the loop says it has not ended (DX-7658)', () => {
    const row = { plan_id: null, card_id: null, queue_item_id: null }
    for (const [kind, id] of [['behavior_policy', 'BP-3'], ['behavior_policy_group', 'BPG-2']] as const) {
      const body = (ended: boolean) => ({ session: row, ready_loop: { repo: 'a/b', job: { kind, id }, ended, release_id: null } })
      expect(holdsWork(row, serverLoopOf(body(false), 'GET /api/plan-sessions/me'))).toBe(true)
      expect(holdsWork(row, serverLoopOf(body(true), 'GET /api/plan-sessions/me'))).toBe(false)
    }
    expect(holdsWork(row, serverLoopOf({ ready_loop: { repo: 'a/b', job: null, ended: false, release_id: null } }, 'GET /api/plan-sessions/me'))).toBe(false)
    expect(holdsWork(row, null)).toBe(false)
  })

  test("the server's ready loop reads as it answers it: no loop, a loop between jobs, or a job with the server's verdict; anything else is a failure, never no loop", () => {
    expect(serverLoopOf({ ready_loop: null }, ME)).toBe(null)
    expect(serverLoopOf({ ready_loop: { repo: REPO, job: null, ended: false, release_id: null } }, ME)).toEqual({ repo: REPO, job: null, ended: false, releaseId: null })
    expect(serverLoopOf({ ready_loop: { repo: REPO, job: { kind: 'card', id: 'DX-1' }, ended: true, release_id: 'r1' } }, ME)).toEqual({ repo: REPO, job: { kind: 'card', id: 'DX-1' }, ended: true, releaseId: 'r1' })
    expect(serverLoopOf({ ready_loop: { repo: REPO, job: { kind: 'job', queue_item_id: 70 }, ended: false, release_id: null } }, ME)).toEqual({ repo: REPO, job: { kind: 'job', queue_item_id: 70 }, ended: false, releaseId: null })
    for (const [kind, id] of [['behavior_policy', 'BP-3'], ['behavior_policy_group', 'BPG-2']] as const) {
      expect(serverLoopOf({ ready_loop: { repo: REPO, job: { kind, id }, ended: true, release_id: 'r2' } }, ME)).toEqual({ repo: REPO, job: { kind, id }, ended: true, releaseId: 'r2' })
      expect(() => serverLoopOf({ ready_loop: { repo: REPO, job: { kind, id: 7 }, ended: false, release_id: null } }, ME)).toThrow('bad_response')
    }
    const docsJob = { kind: 'docs_merge', accept_id: 41 }
    expect(serverLoopOf({ ready_loop: { repo: REPO, job: docsJob, ended: false, release_id: null } }, ME)).toEqual({ repo: REPO, job: docsJob, ended: false, releaseId: null })
    expect(() => serverLoopOf({ ready_loop: { repo: REPO, job: { kind: 'docs_merge', accept_id: '41' }, ended: false, release_id: null } }, ME)).toThrow('bad_response')
    expect(() => serverLoopOf({ ready_loop: { repo: REPO, job: { kind: 'lock', id: 9 }, ended: false, release_id: null } }, ME)).toThrow('bad_response')
    expect(serverLoopOf({ ready_loop: { repo: REPO, job: { kind: 'plan', id: 23 }, ended: false, release_id: null } }, ME)).toEqual({ repo: REPO, job: { kind: 'plan', id: 23 }, ended: false, releaseId: null })
    for (const body of [
      {},
      undefined,
      { ready_loop: 'x' },
      { ready_loop: { job: null, ended: false } },
      { ready_loop: { repo: REPO, job: null } },
      { ready_loop: { repo: REPO, job: null, ended: false } },
      { ready_loop: { repo: REPO, job: null, ended: false, release_id: 7 } },
      { ready_loop: { repo: REPO, job: null, ended: 'no' } },
      { ready_loop: { repo: REPO, job: { kind: 'card', id: 7 }, ended: true, release_id: null } },
      { ready_loop: { repo: REPO, job: { kind: 'plan', id: '23' }, ended: true, release_id: null } },
      { ready_loop: { repo: REPO, job: { kind: 'epic', id: 'DX-1' }, ended: true, release_id: null } },
    ]) expect(() => serverLoopOf(body, ME)).toThrow(`bad_response: ${ME} answered`)
  })

  test('the report that a clear ran is answered with the mark the session holds: rejoined with its repo, or not rejoined; anything else is a failure, never a mark', () => {
    const route = `POST ${CLEARED_PATH}`
    expect(clearedAnswerOf({ rejoined: true, repo: REPO, since: 'x', ready_loop: null })).toEqual({ rejoined: true, repo: REPO })
    expect(clearedAnswerOf({ rejoined: false, repo: null, since: null, ready_loop: null })).toEqual({ rejoined: false })
    for (const body of [{}, undefined, { rejoined: 'yes' }, { rejoined: true }, { rejoined: true, repo: '' }]) {
      expect(() => clearedAnswerOf(body)).toThrow(`bad_response: ${route} answered`)
    }
  })

  test("the clear file is the one of the session's dashboard id, and an id that is not plain names none", () => {
    expect(sessionFilePath(HOME_DIR, 'clear', SESSION_ID)).toBe(`${HOME_DIR}/.config/danxbot/clear/${SESSION_ID}.json`)
    // the MCP keeps no file for an id that is not plain, so no such id reaches a path
    for (const id of ['../other', 'a/b', 'a.b', '']) expect(sessionFilePath(HOME_DIR, 'clear', id)).toBe(null)
  })

  test("a 50arms_api answer the MCP sent as a file names that file and carries no body, so its reader reads the file; an inline answer names none", () => {
    expect(textOutcome(JSON.stringify({ ok: true, status: 200, reply_file: { path: '/tmp/danx-api/a.json', bytes: 1, chars: 1, instruction: 'x' } }), false)).toEqual({ ok: true, status: 200, body: undefined, replyFile: '/tmp/danx-api/a.json' })
    const inline = textOutcome(JSON.stringify({ ok: true, status: 200, body: { a: 1 } }), false)
    expect(inline).toEqual({ ok: true, status: 200, body: { a: 1 } })
    expect('replyFile' in inline).toBe(false)
  })

  test("a Stop's words are the interrupt of a running command and Claude Code's hold, and no other failure", () => {
    expect(stoppedByPerson('HooksError: remote-cancel')).toBe(true)
    expect(stoppedByPerson('50 Arms: $.command.run: the session was stopped and nobody has sent input since')).toBe(true)
    expect(stoppedByPerson('no implementation for command.run')).toBe(false)
  })

  test("a session row names the session's own dashboard id; a row without one is a failure, never an id", () => {
    expect(sessionIdOf({ session_id: SESSION_ID, plan_id: null, card_id: null })).toBe(SESSION_ID)
    for (const row of [{ plan_id: null, card_id: null }, { session_id: 7 }, { session_id: '' }]) expect(() => sessionIdOf(row)).toThrow('bad_response')
  })
})

describe('a plan-less session_connect that holds a key', () => {
  const answer = (body: object) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] })

  test('holding its team agent is signed in, never a stopped sign-in', () => {
    expect(signInStep(answer({ state: 'agent_held', agent: AGENT, instruction: 'Use this name.' }))).toEqual({ kind: 'done' })
  })

  test('with no agent free it is signed in and the session proposes one itself, so there are no words for the person', () => {
    const refusal = { state: 'agent_needed', instruction: 'Tell the person.' }
    expect(signInStep(answer(refusal))).toEqual({ kind: 'agent_needed', refusal })
  })

  test('at the agent session limit it stops, signed in, with the words of the person, since only a person ends another session or raises the limit', () => {
    const refusal = { state: 'agent_limit_reached', instruction: 'Tell the person.' }
    expect(signInStep(answer(refusal))).toEqual({ kind: 'stop', message: AGENT_LIMIT_TOAST, signedIn: true, refusal })
  })

  test("a no-agent answer's policy texts are what the model is told, never its instruction", () => {
    expect(noAgentInstruction({ state: 'agent_needed', instruction: 'OLD', policies: [{ text: 'A.' }, { text: ' B. ' }] })).toBe('A.\n\nB.')
    expect(noAgentInstruction({ state: 'agent_needed', instruction: 'OLD' })).not.toContain('OLD')
  })
})

describe('a connect tool answer and a request_permission answer', () => {
  const result = (body: object) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] })

  test("a connect tool's access request reads as signed out, a new one and a waiting one alike", () => {
    for (const answer of [APPROVAL_REQUIRED, APPROVAL_PENDING]) expect(isSignedOut(connectToolOutcome(result(answer)))).toBe(true)
  })

  test("request_permission's answer of the same shape on a key that works is no sign-out: only a connect tool's is read as access", () => {
    for (const answer of [APPROVAL_REQUIRED, APPROVAL_PENDING]) expect(isSignedOut(toolOutcome(result(answer)))).toBe(false)
  })
})
describe('the ready-agent loop', () => {
  // a signed-in session on no plan, whose sign-in the dashboard marked ready for its folder's repo; `on('turn.*')` lets the suite end turns
  async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}, marked = true) {
    on('turn.complete', () => ({ text: 'done' }) as any)
    const d = dashboard(on, { connected: false, ...options })
    d.world.agent = AGENT
    d.world.readyMark = marked ? REPO : null
    await startSession($, d, 'desktop')
    return d
  }
  const turnEnds = async ($: any, d: any, extra: object = {}) => {
    await $.turn.complete({ ...TURN, ...extra })
    await d.clock.settle()
  }
  const tick = async (d: any) => {
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
  }
  // the clear file the MCP keeps for the session under its dashboard id (`~/.config/danxbot/clear/<sessionId>.json`), with the release 50 Arms agreed to, or none
  const clearFileAt = (sessionId: string) => `${HOME_DIR}/.config/danxbot/clear/${sessionId}.json`
  const clearFile = (d: any, releaseId: string | null, sessionId = SESSION_ID) => {
    d.world.files[clearFileAt(sessionId)] = JSON.stringify({ v: 1, sessionId, control: releaseId === null ? null : { releaseId }, askedAt: '2026-10-03T08:00:00.000Z' })
  }
  // the server hands the session a card: the session holds it, the mark goes with the connect, and the server's loop takes the card as its job, ended once it is Done or Cancelled
  const handCard = (d: any, status: string, card = CARD) => {
    d.world.readyMark = null
    d.world.card = card
    d.world.cards.push({ id: card.id, title: card.title, problems: [] } as any)
    d.world.cardStatus[card.id] = status
    d.world.readyLoop = { repo: REPO, job: { kind: 'card', id: card.id }, ended: status === 'Done' || status === 'Cancelled' }
  }
  // the same for a plan: ended as the server judges it
  const handPlan = (d: any, ended: boolean, planId = 23) => {
    d.world.readyMark = null
    d.world.planId = planId
    d.world.readyLoop = { repo: REPO, job: { kind: 'plan', id: planId }, ended }
  }
  // the job has ended as the server judges it, 50 Arms asked, the model agreed, and the MCP wrote the release into the clear file
  const released = (d: any, releaseId = 'r1') => {
    d.world.readyLoop = { ...d.world.readyLoop, ended: true }
    d.world.clearAgreed = true
    d.world.releaseId = releaseId
    clearFile(d, releaseId)
  }
  // the plugin never writes the dashboard's list itself: neither a join nor a leave of the removed route
  const readyWrites = (d: any) => d.calls.filter((c: any) => c.tool === '50arms_api' && /^\/api\/plan-sessions\/me\/ready/.test(String(c.args.path)))
  const clearedCalls = (d: any) => d.calls.filter((c: any) => c.tool === '50arms_api' && c.args.method === 'POST' && c.args.path === CLEARED_PATH)

  test("a session that signs in is on the list with no word: the loop starts at the sign-in, says so, titles the session as waiting, and calls no ready route", async ($, on) => {
    const d = await started($, on)
    expect(d.toasts).toContain(readyJoined(REPO))
    expect(d.world.appSession.set).toContain(readyTitle(AGENT.name))
    expect(readyWrites(d)).toEqual([])
    expect(clearedCalls(d)).toEqual([])
  })

  test("`ready` and `ready off` are ordinary prompts: nothing joins, nothing leaves, and the model is told nothing of a list", async ($, on) => {
    const d = await started($, on)
    for (const text of ['ready', 'ready off', ' Ready. ']) {
      const answer: any = await $.prompt.submit({ text })
      await d.clock.settle()
      expect((answer.context ?? []).join('\n')).not.toMatch(/ready list/i)
    }
    expect(d.world.readyMark).toBe(REPO)
    expect(readyWrites(d)).toEqual([])
    expect(d.toasts.filter((t: string) => t === readyJoined(REPO))).toHaveLength(1)
  })

  test('a session that holds work at its sign-in is not titled as waiting and is told nothing: the dashboard holds it in the loop on its work', async ($, on) => {
    const d = dashboard(on, { connected: false })
    on('turn.complete', () => ({ text: 'done' }) as any)
    d.world.agent = AGENT
    handCard(d, 'In Progress')
    await startSession($, d, 'desktop')
    await tick(d)
    expect(d.toasts).not.toContain(readyJoined(REPO))
    expect(d.world.appSession.set.filter((t: string) => t.includes('Waiting for job'))).toEqual([])
    expect(readyWrites(d)).toEqual([])
    expect(d.clearRuns).toEqual([])
  })

  test('a session with no ready mark (its sign-in could not mark it) is not told it waits and makes no mark of its own', async ($, on) => {
    const d = await started($, on, {}, false)
    await tick(d)
    expect(d.toasts).not.toContain(readyJoined(REPO))
    expect(d.world.appSession.set.filter((t: string) => t.includes('Waiting for job'))).toEqual([])
    expect(readyWrites(d)).toEqual([])
  })

  test('a session that lost its agent while waiting claims one by the background claim, and the dashboard marks it again: no clear, no ready route', async ($, on) => {
    const d = await started($, on)
    // the server's own answer: the hold gate refuses every gated route, this read included, and the mark went with the agent
    d.world.agent = null
    d.world.readyMark = null
    d.world.agentGate = 'agent_not_held'
    await tick(d)
    expect(d.world.agentGate).toBe(null)
    expect(d.world.agent).not.toBe(null)
    expect(d.clearRuns).toEqual([])
    expect(readyWrites(d)).toEqual([])
  })

  test('with no agent free it says so once and goes on trying in the background, never through session_connect, and is marked when one frees', async ($, on) => {
    const d = await started($, on)
    d.world.agent = null
    d.world.readyMark = null
    d.world.agentGate = 'agent_not_held'
    d.world.agentClaim = { state: 'agent_needed' }
    await tick(d)
    await tick(d)
    // CP-314: proposing an agent is the session's own job, so the model is told and the person is shown no toast
    expect(d.toasts.filter((t: string) => t.includes(noAgentInstruction({ state: 'agent_needed' })))).toEqual([])
    // CP-255: an answer with no policies is told in the plugin's own words for its state, once
    expect(d.relay.submitted.filter((t: string) => t.includes(noAgentInstruction({ state: 'agent_needed' })))).toHaveLength(1)
    expect(d.calls.filter((c: any) => c.tool === 'session_connect')).toEqual([])
    d.world.agentClaim = null
    await tick(d)
    expect(d.world.agent).not.toBe(null)
  })

  test('CP-255: an agent_limit_reached answer with policies[] and no instruction is recognised and its policy texts reach the model, never an instruction', async ($, on) => {
    const d = await started($, on)
    d.world.agent = null
    d.world.readyMark = null
    d.world.agentGate = 'agent_not_held'
    d.world.agentClaim = { state: 'agent_limit_reached', cap: 'member', limit: 1, held: 1, raised_by: 'a team owner', policies: [{ key: 'a', text: 'Wait for the limit.' }, { key: 'b', text: 'Tell the person.' }], instruction: 'OLD WORDS' }
    await tick(d)
    const told = d.relay.submitted.filter((t: string) => t.includes('Wait for the limit.'))
    expect(told).toHaveLength(1)
    // the policy texts are separated by a blank line, never run together on one line
    expect(told[0]).toContain('Wait for the limit.\n\nTell the person.')
    expect(told[0]).not.toContain('OLD WORDS')
  })

  describe('the clear handshake at the end of a job (DEC-359, DEC-4961)', () => {
    test('a job on a card: nothing clears while it is open, nor once it has ended until 50 Arms releases the clear; then it clears once and reports it once, and the report leaves the card and marks the session, with no /compact', async ($, on) => {
      const d = await started($, on)
      handCard(d, 'In Progress')
      d.world.readySteps.length = 0
      await tick(d)
      await turnEnds($, d)
      expect(d.world.readySteps).toEqual([])
      // ended and asked: the session wraps up and agrees in turns of its own, so nothing clears on the plugin's own say
      d.world.cardStatus[CARD.id] = 'Done'
      d.world.readyLoop = { ...d.world.readyLoop, ended: true }
      await turnEnds($, d)
      await tick(d)
      expect(d.world.readySteps).toEqual([])
      expect(d.world.card).toEqual(CARD)
      released(d)
      await tick(d)
      expect(d.world.readySteps).toEqual(['clear', `leave ${CARD.id}`, `mark ${REPO}`])
      expect(d.world.clearedReports).toEqual(['r1'])
      expect(d.world.card).toBe(null)
      expect(d.world.readyMark).toBe(REPO)
      expect(d.toasts).toContain(readyRejoined(REPO))
      expect(d.world.appSession.set).toContain(readyTitle(AGENT.name))
      // the report left the card: the plugin made no leave of its own, and no ready route
      expect(d.calls.filter((c: any) => c.tool === 'session_connect')).toEqual([])
      expect(readyWrites(d)).toEqual([])
      // the MCP has not caught up yet, so the file still names the same release: it is run once
      await tick(d)
      await turnEnds($, d)
      expect(d.world.readySteps).toEqual(['clear', `leave ${CARD.id}`, `mark ${REPO}`])
      expect(clearedCalls(d)).toHaveLength(1)
    })

    test("a session that stands in its card's worktree is taken out of it before the clear, so the folder can be removed", async ($, on) => {
      let d: any
      on('tool.call', { tool: 'ExitWorktree' }, () => (d.world.readySteps.push('exit'), { result: {}, text: 'Exited worktree' }) as any)
      d = await started($, on)
      handCard(d, 'In Progress')
      await forceRefresh($, d)
      d.world.cardStatus[CARD.id] = 'Done'
      d.world.readySteps.length = 0
      released(d)
      await tick(d)
      expect(d.world.readySteps.slice(0, 2)).toEqual(['exit', 'clear'])
      expect(d.world.readySteps.filter((s: string) => s === 'exit')).toHaveLength(1)
    })

    test('a job on a plan goes the same way: kept while the server says it goes on, cleared and reported once 50 Arms releases the clear', async ($, on) => {
      const d = await started($, on, { connected: true })
      handPlan(d, false)
      await tick(d)
      await turnEnds($, d)
      expect(d.clearRuns).toEqual([])
      released(d)
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.world.planId).toBe(null)
      expect(d.world.readyMark).toBe(REPO)
      expect(d.world.clearedReports).toEqual(['r1'])
    })

    test('the release is run once: a report that failed after the /clear is made again on the next look, with no second /clear', async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      released(d)
      d.world.readySteps.length = 0
      d.world.clearedRefusal = { status: 502, body: { error: 'bad gateway' } }
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.toasts.filter((t: string) => t.includes('reporting that the clear ran failed'))).toHaveLength(1)
      d.world.clearedRefusal = null
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.world.clearedReports).toEqual(['r1', 'r1'])
      expect(d.world.readySteps).toEqual(['clear', `leave ${CARD.id}`, `mark ${REPO}`])
      expect(d.toasts).toContain(readyRejoined(REPO))
    })

    describe('a session another session started moves itself to the top level when its job is over (CP-331)', () => {
      const STARTER = 'local_starter'
      const startedByAnother = async ($: any, on: any) => {
        const d = await started($, on)
        d.world.appRecord.parentSessionId = STARTER
        return d
      }
      const finishJob = async (d: any, releaseId = 'r1') => {
        handCard(d, 'Done')
        released(d, releaseId)
        await tick(d)
      }

      test('it moves itself at the rejoin after the clear, and not before', async ($, on) => {
        const d = await startedByAnother($, on)
        handCard(d, 'In Progress')
        await tick(d)
        await turnEnds($, d)
        expect(d.world.appRecord.moves).toEqual([])
        await finishJob(d)
        expect(d.toasts).toContain(readyRejoined(REPO))
        expect(d.world.appRecord.moves).toEqual(['detach_session self'])
      })

      test('its first join of the list, at the sign-in, moves nothing: its starter still waits for the job', async ($, on) => {
        on('turn.complete', () => ({ text: 'done' }) as any)
        const d = dashboard(on, { connected: false })
        d.world.agent = AGENT
        d.world.readyMark = REPO
        d.world.appRecord.parentSessionId = STARTER
        await startSession($, d, 'desktop')
        expect(d.toasts).toContain(readyJoined(REPO))
        expect(d.world.appRecord.moves).toEqual([])
      })

      test('it moves itself too when the report of the clear answered no mark and a later look finds it on the list', async ($, on) => {
        const d = await startedByAnother($, on)
        handCard(d, 'Done')
        released(d)
        d.world.clearedRefusal = { status: 409, body: { error: 'clear_not_asked' } }
        await tick(d)
        expect(d.world.appRecord.moves).toEqual([])
        d.world.card = null
        d.world.readyLoop = { repo: REPO, job: null, ended: false }
        d.world.releaseId = null
        d.world.readyMark = REPO
        await tick(d)
        expect(d.world.appRecord.moves).toEqual(['detach_session self'])
      })

      test('a session no other started, or one already at the top level, is not moved', async ($, on) => {
        const d = await started($, on)
        await finishJob(d)
        d.world.appRecord.parentSessionId = STARTER
        d.world.appRecord.detached = true
        await finishJob(d, 'r2')
        expect(d.clearRuns).toHaveLength(2)
        expect(d.world.appRecord.moves).toEqual([])
      })

      test("the app's refusal is told once and never asked again, and the session is back on the list each time", async ($, on) => {
        const d = await startedByAnother($, on)
        d.world.appRecord.refuse.detach_session = 'the user placed it'
        await finishJob(d)
        const told = () => d.toasts.filter((t: string) => t.includes('the user placed it'))
        expect(told()).toHaveLength(1)
        expect(d.world.readyMark).toBe(REPO)
        delete d.world.appRecord.refuse.detach_session
        await finishJob(d, 'r2')
        expect(d.clearRuns).toHaveLength(2)
        expect(told()).toHaveLength(1)
        expect(d.world.appRecord.moves).toEqual([])
        expect(d.world.readyMark).toBe(REPO)
      })
    })

    test("a report that meets a release that no longer stands (the job reopened) is no failure: nothing is told, and the session's loop is read by the next look", async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      released(d)
      d.world.clearedRefusal = { status: 409, body: { error: 'clear_not_asked' } }
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.toasts.filter((t: string) => t.includes('failed'))).toEqual([])
    })

    test("a repeated report after a lost reply is answered with the mark the session holds: it is read as the mark, not as a failed rejoin", async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      released(d)
      await tick(d)
      expect(d.world.readyMark).toBe(REPO)
      // the reply was lost, so the loop never saw it: the dashboard has marked the session already and answers its mark for the same release
      d.world.clearAgreed = true
      d.world.releaseId = 'r1'
      d.world.readyLoop = { repo: REPO, job: null, ended: true }
      await tick(d)
      expect(d.world.readyMark).toBe(REPO)
      expect(d.toasts.filter((t: string) => t.includes('failed'))).toEqual([])
      expect(d.world.appSession.set.filter((t: string) => t === readyTitle(AGENT.name)).length).toBeGreaterThan(0)
    })

    test('a release the view no longer stands behind clears nothing and reports nothing; a newer release the view names clears once and reports', async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      // the file still names a release the server has withdrawn (the job reopened and ended again while the stream was down)
      d.world.readyLoop = { ...d.world.readyLoop, ended: true }
      d.world.releaseId = null
      clearFile(d, 'r1')
      await tick(d)
      await turnEnds($, d)
      expect(d.clearRuns).toEqual([])
      expect(d.world.clearedReports).toEqual([])
      released(d, 'r2')
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.world.clearedReports).toEqual(['r2'])
    })

    test("a person's own /clear, which empties the plugin's $.state too, keeps the session in the loop: its next job still clears and reports", async ($, on) => {
      answerEngineClear(on)
      const d = await started($, on, { stateSteps: true })
      await engineClears($, d)
      // the engine's id a person's /clear gives the session (the plugin's own /clears later count theirs from the kit's own)
      d.world.sessionId = `${OWN_SESSION.session_id}-cleared-by-person`
      await d.clock.settle()
      handCard(d, 'Done')
      released(d)
      d.world.readySteps.length = 0
      await tick(d)
      expect(d.world.readySteps).toEqual(['clear', `leave ${CARD.id}`, `mark ${REPO}`])
      expect(d.world.readyMark).toBe(REPO)
    })

    // CP-315 (EV-1340): a conversation that ends holding a registered sub-agent type must still carry the plugin's state across a /clear. The test engine's handle is plain data with no drop, so dropping the type fails here,
    // as it did in the real engine when the plugin kept a copy of the handle without its drop: the failed drop threw out of the session end before the carry ran, and the released /clear's report was never sent
    testWithHeldEngine("a released /clear that ends a conversation holding a registered sub-agent type whose drop is missing or throws still carries the ready loop and sends the clear report", async ($, on) => {
      answerEngineClear(on)
      on('agent.limits', () => ({ value: { concurrent: 20, depth: 3, isBackgroundEnabled: true } }) as any)
      on('agent.register', (_$: any, e: any) => ({ value: { agent: `50arms:${e.name}` } }) as any)
      const d = await started($, on, { stateSteps: true })
      d.world.routeAnswers['GET /api/agent-profiles/work/instruction'] = { status: 200, body: { instruction: '# The mantra', tools: { builtin: ['Bash'], platform: ['50arms_api'] } } }
      const running = $.tool.call({ tool: 'Agent', tool_use_id: 'toolu_1', subagent_type: 'general-purpose', prompt: JSON.stringify({ profile: 'work', card: 'CP-200', message: 'Build.' }), description: 'build', model: 'sonnet', effort: 'medium' } as any)
      await d.clock.settle()
      // the start answers and its call returns: the type it registered stays until the session ends
      await d.clock.advance(60_000)
      await running
      handCard(d, 'Done')
      released(d)
      let release = () => {}
      d.world.clearHold = new Promise<void>(resolve => (release = resolve))
      void $.turn.complete(TURN)
      await d.clock.settle()
      expect(d.world.clearsStarted).toBe(1)
      // the engine's /clear around the held command: the conversation ends $.state is emptied, the next conversation starts
      void $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
      await d.clock.settle()
      d.wipeState()
      d.world.sessionId = `${OWN_SESSION.session_id}-cleared-1`
      await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: d.world.sessionId, transcript_path: '/work/cleared.jsonl' })
      release()
      await d.clock.settle()
      expect(d.world.clearedReports).toEqual(['r1'])
    })

    test("the store keeps the newest sessions' spent clears only, this session's among them", async ($, on) => {
      const d = await started($, on)
      for (let i = 0; i < USED_RELEASE_KEEP + 5; i++) d.stored.set(`${CLEAR_SPENT_PREFIX}old-${i}`, { releaseId: 'r', at: 100 + i })
      d.stored.set('relayCursor:not-ours', { planId: 1, cursor: 'c', at: 1 })
      handCard(d, 'Done')
      released(d)
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      const kept = [...d.stored.keys()].filter((k: string) => k.startsWith(CLEAR_SPENT_PREFIX))
      expect(kept).toHaveLength(USED_RELEASE_KEEP)
      expect(kept).toContain(clearSpentKey(SESSION_ID))
      expect(kept).not.toContain(`${CLEAR_SPENT_PREFIX}old-0`)
      expect(d.stored.has('relayCursor:not-ours')).toBe(true)
    })

    test('nothing clears while a turn runs: a release waits for the turn to end', async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      released(d)
      await $.turn.start({ turnId: 't1', prompt: 'x' } as any)
      await tick(d)
      expect(d.clearRuns).toEqual([])
      await turnEnds($, d)
      expect(d.clearRuns).toHaveLength(1)
    })

    test('background tasks hold an agreed clear: the agent is told once which and since when, and the clear and the rejoin follow by themselves once a Stop lists none of them', async ($, on) => {
      const running = (id: string) => ({ id, status: 'running', type: 'shell' })
      on('tool.call', { tool: 'Bash' }, (_$: any, e: any) => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: e.command }, text: 'running' }) as any)
      on('classic.Stop', () => ({}) as any)
      const d = await started($, on)
      const told = () => d.relay.submitted.filter((t: string) => t.includes('bg1') || t.includes('bg2'))
      const firstStart = new Date(d.clock.now()).toISOString()
      await $.tool.call({ tool: 'Bash', command: 'bg1', run_in_background: true, description: 'Wait for the server' } as any)
      await d.clock.advance(5_000)
      const secondStart = new Date(d.clock.now()).toISOString()
      await $.tool.call({ tool: 'Bash', command: 'bg2', run_in_background: true } as any)
      handCard(d, 'Done')
      released(d)
      await turnEnds($, d)
      await tick(d)
      expect(d.clearRuns).toEqual([])
      expect(d.world.card).toEqual(CARD)
      expect(told()).toHaveLength(1)
      for (const part of ['bg1', 'Wait for the server', firstStart, 'bg2', secondStart, 'TaskStop']) expect(told()[0]).toContain(part)
      // one of the two ended: the other still holds the clear, and nothing is told again
      await $.classic.Stop({ stop_hook_active: false, background_tasks: [running('bg2')] } as any)
      await turnEnds($, d)
      await tick(d)
      expect(d.clearRuns).toEqual([])
      expect(told()).toHaveLength(1)
      await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
      await turnEnds($, d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.world.clearedReports).toEqual(['r1'])
      expect(d.world.readyMark).toBe(REPO)
    })

    describe('CP-426: sub-agents that hold an agreed clear', () => {
      const RECORD = { description: 'Review the search box', background: true, direct: true, parent: null, messageWaiting: false, runEnded: false, isOwnStart: false, ownWorkLeft: false }
      const WAITING = { ...RECORD, messageWaiting: true }
      const listed = (status: string, ids = ['a1']) => ids.map(id => ({ id, type: 'general-purpose', description: RECORD.description, status }))
      const running = (d: any): string[] => d.stateWrites.filter((w: any) => w.key === 'runningAgents').at(-1)?.value ?? ['a1']
      // what the plugin told the model of the sub-agent or the command, in any words (the engine's own task notice is no telling)
      const told = (d: any): string[] => d.relay.submitted.filter((t: string) => /\b(a1|bg1)\b/.test(t) && !t.startsWith('<task-notification>'))
      const finishedLines = async ($: any): Promise<string[]> => ((await $.prompt.submit({ text: 'next' })).context ?? []).filter((t: string) => t.startsWith('Finished: '))
      // a session whose job ended and whose model agreed to the clear, with a1 (and `others`) counted as running
      async function held($: any, on: any, record: object, options: { agreed?: boolean; others?: Record<string, object> } = {}) {
        on('turn.complete', () => ({ text: 'done' }) as any)
        const d = dashboard(on, { connected: false })
        d.world.agent = AGENT
        const agents = { a1: record, ...options.others }
        d.seedState('spawnedAgents', agents)
        d.seedState('runningAgents', Object.keys(agents))
        handCard(d, 'Done')
        if (options.agreed !== false) released(d)
        d.world.agents = listed('running', Object.keys(agents))
        await startSession($, d, 'desktop')
        return d
      }
      // the final task notice of the sub-agent, which begins and ends a turn of the main loop
      async function finalNotice($: any, d: any) {
        await $.prompt.submit({ text: `<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent finished</summary>\n<result>done</result>\n</task-notification>`, origin: { kind: 'task-notification' } } as any)
        await turnEnds($, d)
      }

      for (const [what, agents] of [['calls finished', listed('completed')], ['does not list', []]] as const) {
        test(`a session already stuck on a sub-agent Claude Code ${what} clears and rejoins by itself at the second look`, async ($, on) => {
          const d = await held($, on, WAITING)
          d.world.agents = [...agents]
          await tick(d)
          expect(running(d)).toEqual(['a1'])
          expect(d.clearRuns).toEqual([])
          await tick(d)
          expect(running(d)).toEqual([])
          expect(d.clearRuns).toHaveLength(1)
          expect(d.world.clearedReports).toEqual(['r1'])
          expect(d.world.readyMark).toBe(REPO)
          // the finish belongs to the conversation the clear ended: the next one is not told it
          expect(await finishedLines($)).toEqual([])
        })
      }

      test('the finish of a sub-agent the looks end is named to the main agent, once, like any other', async ($, on) => {
        const d = await held($, on, WAITING, { agreed: false })
        d.world.agents = listed('completed')
        await tick(d)
        await tick(d)
        expect(await finishedLines($)).toEqual([expect.stringContaining('"Review the search box" (a1)')])
        expect(await finishedLines($)).toEqual([])
      })

      for (const [what, record, status] of [
        ['a waiting message that Claude Code lists as running', WAITING, 'running'],
        ['a waiting message and a background command of its own', { ...WAITING, ownWorkLeft: true }, 'completed'],
        ['no waiting message, whose end is still to be told', RECORD, 'completed'],
      ] as const) {
        test(`a sub-agent with ${what} is not ended by the looks`, async ($, on) => {
          const d = await held($, on, record)
          d.world.agents = listed(status)
          for (let look = 0; look < 4; look++) await tick(d)
          expect(running(d)).toEqual(['a1'])
          expect(d.clearRuns).toEqual([])
        })
      }

      test('a list of sub-agents that cannot be read ends none and is said once', async ($, on) => {
        const d = await held($, on, WAITING)
        d.world.agentsUnreadable = true
        for (let look = 0; look < 4; look++) await tick(d)
        expect(running(d)).toEqual(['a1'])
        expect(d.clearRuns).toEqual([])
        expect(d.toasts.filter((t: string) => t.includes('reading which sub-agents run'))).toHaveLength(1)
      })

      test('a sub-agent found alive between two looks that found it ended starts over', async ($, on) => {
        const d = await held($, on, WAITING)
        for (const status of ['completed', 'running', 'completed']) {
          d.world.agents = listed(status)
          await tick(d)
        }
        expect(running(d)).toEqual(['a1'])
        await tick(d)
        expect(running(d)).toEqual([])
      })

      test('a sub-agent Claude Code resumes while the look ends another one goes on: it stays running, is named as finished nowhere and holds the clear', async ($, on) => {
        on('agent.spawn', (_$: any, e: any) => ({ model: 'm', agentId: e.resume.agentId }) as any)
        const d = await held($, on, WAITING, { others: { a2: { ...WAITING, description: 'Build the search box' } } })
        d.world.agents = listed('completed', ['a1', 'a2'])
        await tick(d)
        let runningAtResume: string[] = []
        // the finish of a1 is written after a1 was ended and before a2 is looked at
        d.beforeNextWrite('finishedAgentRecords', async () => {
          runningAtResume = running(d)
          await $.agent.spawn({ name: 'a2', prompt: 'One more thing', description: 'Build the search box', subagentType: 'general-purpose', background: true, resume: { agentId: 'a2' } } as any)
        })
        await tick(d)
        expect(runningAtResume).toEqual(['a2'])
        expect(running(d)).toEqual(['a2'])
        expect(d.clearRuns).toEqual([])
        const lines = await finishedLines($)
        expect(lines).toHaveLength(1)
        expect(lines[0]).not.toContain('(a2)')
      })

      test('two looks that turn ends make seconds apart do not end it', async ($, on) => {
        const d = await held($, on, WAITING)
        d.world.agents = listed('completed')
        await turnEnds($, d)
        await turnEnds($, d)
        expect(running(d)).toEqual(['a1'])
      })

      test('a working sub-agent holds the clear until its end, and the clear and the rejoin follow within two minutes', async ($, on) => {
        const d = await held($, on, RECORD)
        await tick(d)
        expect(d.clearRuns).toEqual([])
        await finalNotice($, d)
        await tick(d)
        await tick(d)
        expect(d.clearRuns).toHaveLength(1)
        expect(d.world.clearedReports).toEqual(['r1'])
        expect(d.world.readyMark).toBe(REPO)
      })

      test('the agent is told once, by name, of a sub-agent that has held the clear for two minutes, and not before', async ($, on) => {
        const d = await held($, on, RECORD)
        await turnEnds($, d)
        for (const ms of [60_000, 59_000]) {
          await d.clock.advance(ms)
          // a turn's end looks at once, between two ticks
          await turnEnds($, d)
          expect(told(d)).toEqual([])
        }
        await tick(d)
        expect(told(d)).toHaveLength(1)
        for (let look = 0; look < 3; look++) await tick(d)
        expect(told(d)).toEqual([expect.stringContaining('"Review the search box" (a1)')])
      })

      test('a sub-agent that ends within two minutes is never told of', async ($, on) => {
        const d = await held($, on, RECORD)
        await turnEnds($, d)
        await finalNotice($, d)
        for (let look = 0; look < 4; look++) await tick(d)
        expect(told(d)).toEqual([])
      })

      test('a sub-agent that runs while no clear was agreed to is never told of', async ($, on) => {
        const d = await held($, on, RECORD, { agreed: false })
        for (let look = 0; look < 5; look++) await tick(d)
        expect(told(d)).toEqual([])
      })

      test('a background command beside a sub-agent is told at once, the sub-agent after two minutes, each once', async ($, on) => {
        on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' }, text: 'running' }) as any)
        const d = await held($, on, RECORD, { agreed: false })
        await $.tool.call({ tool: 'Bash', command: 'x', run_in_background: true, description: 'Wait for the server' } as any)
        released(d)
        await turnEnds($, d)
        expect(told(d)).toEqual([expect.stringContaining('bg1')])
        for (let look = 0; look < 5; look++) await tick(d)
        expect(told(d)).toEqual([expect.stringContaining('bg1'), expect.stringContaining('"Review the search box" (a1)')])
      })
    })

    // CP-241: a session with an update waiting replaces its server before the ready list's own clear, and the clear then reports the update's last steps
    test("the ready list's clear with an update waiting replaces the server first, then clears, and the update is reported done", async ($, on) => {
      const d = await started($, on, { env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' } } as any)
      const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
      Object.defineProperty(d.world, 'clientVersions', { get: () => (d.runCalls.some((argv: string[]) => String(argv[1]).endsWith('end-own-server.mjs')) ? { ...BEHIND, outdated: false, mcp: { version: '0.1.648', required: '0.1.648' } } : BEHIND), configurable: true })
      d.world.noticeDescription = '@50arms/platform-mcp 0.1.648. Tells the agent about an update.'
      const out = (o: object) => ({ exitCode: 0, stdout: `${JSON.stringify(o)}
` })
      d.world.processes['node update-for-restart.mjs'] = out({ step: 'update', ok: true, detail: 'x', installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })
      d.world.processes['node check-reload.mjs'] = out({ ok: true, version: '0.18.0' })
      d.world.processes['node check-server-start.mjs'] = out({ ok: true, version: '0.1.648', folder: '/plugin' })
      d.world.processes['node end-own-server.mjs'] = out({ ok: true, pid: 321 })
      handCard(d, 'Done')
      // the update is installed and loaded, so it waits, before 50 Arms releases the clear
      await turnEnds($, d)
      released(d)
      await turnEnds($, d)
      await tick(d)
      await tick(d)
      const steps = d.api.filter((a: any) => a.method === 'POST' && a.path === '/api/session-restart-progress').map((a: any) => a.body.step)
      expect(steps).toEqual(['update', 'waiting', 'server', 'compact', 'done'])
      expect(d.clearRuns).toHaveLength(1)
      expect(d.world.clearedReports).toEqual(['r1'])
    })

    test('a /clear that fails keeps the session off the list, since it would report itself back holding its last job, and it tries again', async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      released(d)
      d.world.clearFails = 'engine said no'
      await tick(d)
      expect(d.world.card).toEqual(CARD)
      expect(d.world.clearedReports).toEqual([])
      expect(d.toasts.some((t: string) => t.includes('resetting this session failed'))).toBe(true)
      d.world.clearFails = undefined
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.world.clearedReports).toEqual(['r1'])
    })

    test("a person's Stop while the /clear is held: the /clear runs, and no report follows it", async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      released(d)
      let release!: () => void
      d.world.clearHold = new Promise<void>(r => (release = r))
      await turnEnds($, d)
      d.world.clearHold = null
      expect(d.world.clearsStarted).toBe(1)
      await turnEnds($, d, { isAborted: true, reason: 'aborted' })
      release()
      await d.clock.settle()
      await tick(d)
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.toasts).toContain(READY_STOPPED)
      expect(d.world.clearedReports).toEqual([])
      expect(d.toasts).not.toContain(readyRejoined(REPO))
      expect(readyWrites(d)).toEqual([])
    })
  })

  describe("what the session's row says that it cannot read", () => {
    test('a row with no session_id is told once and clears nothing, since the clear file is named by that id', async ($, on) => {
      const d = await started($, on)
      handCard(d, 'Done')
      released(d)
      d.world.plansBody = { dashboard_url: DASHBOARD_URL, session: { plan_id: null, card_id: CARD.id, card_title: CARD.title, agent: AGENT, ready: null }, ready_loop: { repo: REPO, job: { kind: 'card', id: CARD.id }, ended: true, release_id: 'r1' } }
      await tick(d)
      await tick(d)
      expect(d.toasts.filter((t: string) => t.includes('a session with no session_id'))).toHaveLength(1)
      expect(d.clearRuns).toEqual([])
    })
  })

  describe("a person's Stop, a sign-out and the other ends of the loop: none calls the dashboard, and only a Stop waits for the person's next message", () => {
    test("a person's Stop takes the session off the list locally, says so, and nothing looks again until they send a message", async ($, on) => {
      const d = await started($, on)
      await turnEnds($, d, { isAborted: true, reason: 'aborted' })
      expect(d.toasts).toContain(READY_STOPPED)
      expect(readyWrites(d)).toEqual([])
      // the loop is out: a release it would have run waits
      handCard(d, 'Done')
      released(d)
      await tick(d)
      await turnEnds($, d)
      expect(d.clearRuns).toEqual([])
      // the person's next message starts the loop again, which runs the release at once
      await $.prompt.submit({ text: 'carry on' })
      await d.clock.settle()
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
      expect(d.world.clearedReports).toEqual(['r1'])
    })

    test('a session Claude Code holds after a Stop leaves the list and says so, the first time an event cannot reach it', async ($, on) => {
      const d = await started($, on)
      d.relay.dropPrompts('the session was stopped and nobody has sent input since')
      d.relay.push({ cursor: 'c1', text: 'digest' })
      await d.clock.settle()
      await d.clock.advance(1_000)
      await d.clock.settle()
      expect(d.toasts.filter((t: string) => t === READY_STOPPED)).toHaveLength(1)
      expect(readyWrites(d)).toEqual([])
    })

    test("a person's Disconnect is a leave of the session's hold like the model's: the loop goes on and clears the ended job as any end of a hold does", async ($, on) => {
      const d = await started($, on, { connected: true })
      handPlan(d, false)
      const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: {} } as any)
      await band.press({ key: 'disconnect' })
      await d.clock.settle()
      expect(d.world.planId).toBe(null)
      expect(d.toasts).not.toContain(READY_STOPPED)
      expect(readyWrites(d)).toEqual([])
      // the dashboard judges the plan left as ended, asks, and releases the clear: the loop is still there to run it
      d.world.planId = 23
      released(d)
      await tick(d)
      expect(d.clearRuns).toHaveLength(1)
    })

    test("a person's Revoke ends the sign-in and the loop with it (the band says so, no toast does), and calls no ready route", async ($, on) => {
      const d = await started($, on, { connected: true })
      handPlan(d, false)
      const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: {} } as any)
      await band.press({ key: 'revoke' })
      await d.clock.settle()
      expect(d.toasts.filter((t: string) => /revoked/i.test(t))).toEqual([])
      expect(readyWrites(d)).toEqual([])
      d.world.planId = 23
      released(d)
      await tick(d)
      expect(d.clearRuns).toEqual([])
    })

    test("a key a person revoked, met by the loop's own look, ends the loop and says who, once", async ($, on) => {
      const d = await started($, on)
      handCard(d, 'In Progress')
      await tick(d)
      d.world.signedOut = 'revoked'
      await tick(d)
      expect(d.toasts).toContain(readyRevoked(REVOKER))
      await tick(d)
      await turnEnds($, d)
      await tick(d)
      expect(d.toasts.filter((t: string) => t === readyRevoked(REVOKER))).toHaveLength(1)
      expect(readyWrites(d)).toEqual([])
    })

    test('a key that lapses while waiting ends the loop and starts no sign-in of its own: the band draws the approval link, and the sign-in that follows starts the loop again', async ($, on) => {
      const d = await started($, on)
      d.world.signedOut = 'required'
      await tick(d)
      expect(d.calls.filter((c: any) => c.tool === 'session_connect' && c.args.target === undefined && c.args.person_sign_in !== true)).toEqual([])
      handCard(d, 'Done')
      released(d)
      await tick(d)
      expect(d.clearRuns).toEqual([])
    })
  })

  describe('a process that starts again, and a child started by a launch grant', () => {
    test('a resumed session that is still signed in is in the loop by the dashboards state alone: no judge prompt reaches the model, and no word is asked for', async ($, on) => {
      const d = dashboard(on, { connected: false })
      on('turn.complete', () => ({ text: 'done' }) as any)
      on('classic.SessionStart', () => ({}) as any)
      d.world.agent = AGENT
      d.world.readyMark = REPO
      d.roster.push('desktop')
      await $.classic.SessionStart({ source: 'resume', cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl' })
      await $.session.start({ cwd: '/work', surface: null, isInteractive: false })
      await leaveSession($, d, 'desktop')
      await d.clock.settle()
      expect(d.toasts).toContain(readyJoined(REPO))
      expect(d.relay.submitted.filter((t: string) => /ready list|DELETE/i.test(t))).toEqual([])
      expect(readyWrites(d)).toEqual([])
    })

    test("a child's first session_connect by its launch grant adds nothing to the model's context: its sign-in is what puts it on the list", async ($, on) => {
      const tool = 'mcp__plugin_50arms_platform__session_connect'
      on('tool.call', { tool }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { state: 'agent_held', agent: AGENT, instruction: 'Use this name.' } }), isError: false }) as any)
      const d = await started($, on, {}, false)
      const ran: any = await $.tool.call({ tool, launch_grant: 'g1' } as any)
      await d.clock.settle()
      expect((ran?.context ?? []).join('\n')).not.toMatch(/ready list/i)
      expect(readyWrites(d)).toEqual([])
    })
  })

  test('the band gains no line for the loop: what it has to say goes out as toasts', async ($, on) => {
    const d = await started($, on)
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: {} } as any)
    const texts = (await band.findAll({ type: 'Text' })).map((t: any) => t.text)
    expect(texts.filter((t: string) => /ready list/i.test(t))).toEqual([])
    expect(d.toasts).toContain(readyJoined(REPO))
  })
})
