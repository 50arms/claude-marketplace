import "./run-tests-with-npm-test.generated"
// DX-4340 (PLAN-29 section 3): a new sub-agent is handed 50 Arms' pacing line (GET /api/pacing/line) as SubagentStart additionalContext,
// from the one pacing cache (which the spawn guard's claim also writes). Unknown is explicit on the wire (reason set, line null): then it is told nothing. A failed
// read starts the sub-agent without a line and toasts once.
import { describe, expect } from 'claude-code/testing'

import { claimSlot, parseClaim, parsePacing, pacingLine, refreshPacing, resetPacing, slotWaiting } from '../hooks/plan/pacing-line'
import type { PacingEnv } from '../hooks/plan/pacing-line'
import { test, EVENT_TEXT, dashboard, startSession } from './plan-kit'

const LINE = 'Pacing: this account is over pace; 0 agents may run on the account until 2026-10-08 12:00 UTC. Do the work yourself, cheaply.'
const known = { account: 'uuid:u1', level: 'over_pace', budget: 0, resets_at: '2026-10-08T12:00:00.000Z', main_agents: 4, sub_agents: 2, reserved_agents: 0, line: LINE, spend: null, limits: [{ limit: 'five_hour', level: 'over_pace', state: 'hold', headroom_minutes: -30, resets_in_minutes: 100, used_percent: 96, target_percent: 95, critical_percent: 99, resets_at: '2026-10-08T12:00:00.000Z' }], worst_limit: 'five_hour', reason: null }
const unknown = { account: null, level: null, budget: null, resets_at: null, main_agents: null, sub_agents: null, reserved_agents: null, line: null, reason: 'no_usage_account' }
const START = { agent_id: 'a1', agent_type: '50arms:worker-sonnet-high' } as any

describe('parsePacing', () => {
  test('the verdict and line, null for an explicit unknown, an error for anything else', () => {
    expect(parsePacing(known)).toEqual({ verdict: { level: 'over_pace', budget: 0, resetsAt: '2026-10-08T12:00:00.000Z', mainAgents: 4, subAgents: 2, reservedAgents: 0 }, line: LINE })
    expect(parsePacing(unknown)).toBeNull()
    expect(parsePacing({ ...unknown, reason: null })).toEqual({ error: expect.any(String) })
    expect(parsePacing({ ...known, level: 'fine' })).toEqual({ error: expect.any(String) })
    expect(parsePacing({ ...known, budget: -1 })).toEqual({ error: expect.any(String) })
    expect(parsePacing({ ...known, sub_agents: null })).toEqual({ error: expect.any(String) })
    expect(parsePacing({ ...known, reserved_agents: 3 })).toMatchObject({ verdict: { reservedAgents: 3 } })
    // DX-5595: reserved_agents is part of the one canonical shape of a known answer
    expect(parsePacing({ ...known, reserved_agents: null })).toEqual({ error: expect.any(String) })
    expect(parsePacing({ ...known, reserved_agents: -1 })).toEqual({ error: expect.any(String) })
    const { reserved_agents: _r, ...noReserved } = known
    expect(parsePacing(noReserved)).toEqual({ error: expect.any(String) })
    expect(parsePacing({ ...known, line: '  ' })).toEqual({ error: expect.any(String) })
    expect(parsePacing(null)).toEqual({ error: expect.any(String) })
  })
})

describe('the SubagentStart pacing line', () => {
  async function started($: any, on: any, options: Parameters<typeof dashboard>[1]) {
    resetPacing()
    on('classic.SubagentStart', () => ({}) as any)
    // DX-5554: a signed-in session on no plan: the sub-agent gets the registry's event text first (context-event.test.tsx has that one), then the line
    const d = dashboard(on, { connected: false, ...options })
    await startSession($, d, 'desktop')
    const r = await $.classic.SubagentStart(START)
    // DX-4686: the start's live check is detached from the hook; let it end before the test does
    await d.clock.settle()
    return { d, r }
  }

  test('hands the line to the new sub-agent as additionalContext', async ($, on) => {
    const { d, r } = await started($, on, { pacingLine: { body: known } })
    expect(r.additionalContext).toEqual([EVENT_TEXT('sub_agent_start'), LINE])
    // one read at session start serves the sub-agent start too
    expect(d.pacingReads).toHaveLength(1)
  })

  test('says nothing when 50 Arms has no line for this session', async ($, on) => {
    const { d, r } = await started($, on, { pacingLine: { body: unknown } })
    expect(r.additionalContext).toEqual([EVENT_TEXT('sub_agent_start')])
    expect(d.toasts.filter(t => t.startsWith('Usage pacing'))).toEqual([])
  })

  test('a failed read starts the sub-agent without a line', async ($, on) => {
    const { r } = await started($, on, { pacingLine: { status: 500 } })
    expect(r.additionalContext).toEqual([EVENT_TEXT('sub_agent_start')])
  })
})

describe('a clock that rejects', () => {
  const env = (toasts: string[]): PacingEnv => ({ now: () => Promise.reject(new Error('clock down')), within: (_ms, work) => work, call: () => Promise.reject(new Error('never reached')), reading: () => Promise.resolve(null), signedIn: () => Promise.resolve(false), sleep: () => Promise.resolve(), toast: t => void toasts.push(t) })

  test('is a failed read, told once: neither the line nor a forced session-start read rejects', async () => {
    resetPacing()
    const toasts: string[] = []
    expect(await pacingLine(env(toasts))).toBeNull()
    await expect(refreshPacing(env(toasts), true)).resolves.toBeUndefined()
    expect(await pacingLine(env(toasts))).toBeNull()
    expect(toasts).toHaveLength(1)
    expect(toasts[0]).toContain('clock down')
  })
})

describe('a session whose MCP server becomes unreachable', () => {
  test('toasts that the pacing read failed, once for a repeat of the same failure, and never says spawns are not paced', async () => {
    resetPacing()
    const toasts: string[] = []
    // DX-5593: the first read succeeds (an unreachable server is silent until one has), every later one finds the server gone
    const answers = [{ ok: true, status: 200, body: known }, { ok: false, status: 0, body: null, unreachable: true }]
    const env: PacingEnv = {
      agentGrade: () => Promise.resolve(undefined),
      now: () => Promise.resolve(0),
      within: (_ms, work) => work,
      call: () => Promise.resolve(answers.length > 1 ? answers.shift()! : answers[0]),
      reading: () => Promise.resolve(null),
      signedIn: () => Promise.resolve(true),
      sleep: () => Promise.resolve(),
      toast: t => void toasts.push(t),
    }
    await refreshPacing(env, true)
    expect(toasts).toEqual([])
    await refreshPacing(env, true)
    await refreshPacing(env, true)
    expect(toasts).toEqual(['Usage pacing could not be read (sub-agents get no pacing line until it can): the dashboard MCP server is not reachable from this session'])
    expect(toasts[0]).not.toMatch(/not paced/i)
  })
})

describe('the slot-refused state (the title hourglass)', () => {
  // a verdict body with the claim's outcome on it: refused by `budget` (the cap is full) or claimed
  const verdict = (over: Record<string, unknown>) => ({ level: 'on_pace', budget: 1, resets_at: null, main_agents: 1, sub_agents: 1, reserved_agents: 0, line: LINE, ...over })
  const REFUSED = verdict({ claimed: false, claim_id: null, refusal: 'budget', ticket: null })
  const CLAIMED = verdict({ sub_agents: 0, claimed: true, claim_id: 'claim-1', ticket: null })
  // a env answering every call with `answer`; each change of the state is recorded with the state it changed to
  const envFor = (answer: unknown, flips: boolean[]): PacingEnv => ({
    now: () => Promise.resolve(0),
    within: (_ms, work) => work,
    call: () => Promise.resolve({ ok: true, status: 200, body: answer } as any),
    reading: () => Promise.resolve(null),
    signedIn: () => Promise.resolve(true),
    sleep: () => Promise.resolve(),
    toast: () => {},
    onSlotChange: () => flips.push(slotWaiting()),
  })

  test('a refused claim sets the state and the change redraws once; an admitted claim clears it', async () => {
    resetPacing()
    const flips: boolean[] = []
    expect((await claimSlot(envFor(REFUSED, flips))).kind).toBe('refused')
    expect(slotWaiting()).toBe(true)
    expect(flips).toEqual([true])
    // a second refusal changes nothing, so it redraws nothing
    await claimSlot(envFor(REFUSED, flips))
    expect(flips).toEqual([true])
    expect((await claimSlot(envFor(CLAIMED, flips))).kind).toBe('claimed')
    expect(slotWaiting()).toBe(false)
    expect(flips).toEqual([true, false])
  })

  test('a failed claim is not a refusal by pacing: the state is left as it was', async () => {
    resetPacing()
    const flips: boolean[] = []
    await claimSlot(envFor(REFUSED, flips))
    await claimSlot(envFor({ error: 'boom' }, flips))
    expect(slotWaiting()).toBe(true)
    expect(flips).toEqual([true])
  })

  test('a read showing a free slot (on pace, budget above running plus reserved) clears the state', async () => {
    resetPacing()
    const flips: boolean[] = []
    await claimSlot(envFor(REFUSED, flips))
    // 2 running-or-held against a budget of 2: no slot free
    await refreshPacing(envFor(verdict({ budget: 2, sub_agents: 1, reserved_agents: 1 }), flips), true)
    expect(slotWaiting()).toBe(true)
    await refreshPacing(envFor(verdict({ budget: 3, sub_agents: 1, reserved_agents: 0 }), flips), true)
    expect(slotWaiting()).toBe(false)
    expect(flips).toEqual([true, false])
  })

  test('a read with no free slot, or not on pace, keeps the state; a budget null is a free slot', async () => {
    resetPacing()
    const flips: boolean[] = []
    await claimSlot(envFor(REFUSED, flips))
    await refreshPacing(envFor(verdict({ budget: 2, sub_agents: 1, reserved_agents: 1 }), flips), true)
    expect(slotWaiting()).toBe(true)
    await refreshPacing(envFor(verdict({ level: 'over_pace', budget: 5, sub_agents: 0 }), flips), true)
    expect(slotWaiting()).toBe(true)
    await refreshPacing(envFor(verdict({ budget: null, sub_agents: 9 }), flips), true)
    expect(slotWaiting()).toBe(false)
  })

  test('a session start forgets the state', async () => {
    resetPacing()
    await claimSlot(envFor(REFUSED, []))
    expect(slotWaiting()).toBe(true)
    resetPacing()
    expect(slotWaiting()).toBe(false)
  })
})

// DX-8451 (DEC-3531, DEC-3533 v4, DEC-3538 v2): the claim answer. An answer that queued nothing carries `ticket: null`, and a missing key fails the claim (the route always answers it, CP-182); a queued refusal names its ticket; a
// granted ready ticket carries no figures and is granted all the same.
describe('the claim answer', () => {
  const figures = { account: 'uuid:u1', level: 'on_pace', budget: 3, resets_at: null, main_agents: 1, sub_agents: 3, reserved_agents: 0, line: LINE, spend: null, limits: [], worst_limit: null, reason: null }
  const TOKEN = 'token-1'

  test('a refusal that queued nothing (ticket null) parses with no ticket', () => {
    expect(parseClaim({ ...figures, claimed: false, claim_id: null, refusal: 'budget', ticket: null }, TOKEN)).toMatchObject({ kind: 'refused', why: 'budget', ticket: null })
  })

  test('an answer with no ticket key fails the claim: the route always answers it', () => {
    expect(parseClaim({ ...figures, claimed: false, claim_id: null, refusal: 'budget' }, TOKEN)).toEqual({ kind: 'failed', failure: 'the claim answer has a malformed ticket' })
    expect(parseClaim({ ...figures, claimed: true, claim_id: 'claim-1', refusal: null }, TOKEN).kind).toBe('failed')
  })

  test('a queued refusal names its ticket', () => {
    const claim = parseClaim({ ...figures, claimed: false, claim_id: null, refusal: 'budget', ticket: { id: 'tkt-1', place: 2, state: 'waiting', hold_minutes: 10 } }, TOKEN)
    expect(claim).toMatchObject({ kind: 'refused', why: 'budget', ticket: { id: 'tkt-1', place: 2, state: 'waiting', holdMinutes: 10 } })
  })

  test('a ticket with no hold fails the claim: the plugin keeps no figure of its own', () => {
    for (const hold_minutes of [undefined, null, 0, 1.5, '10']) {
      expect(parseClaim({ ...QUEUED_ANSWER, ticket: { ...QUEUED_ANSWER.ticket, hold_minutes } }, TOKEN).kind).toBe('failed')
    }
  })

  // The answer 50 Arms really sends for a claim it queued, whole: the keys and types of its `AgentClaimResult` (`claimInQueue`, `answerOf`), shaped like the one a
  // capped account refused a spawn (the values here are invented). The ticket id is the database's BIGINT read back as a JSON NUMBER (150), though 50 Arms types it as text: this answer was refused as malformed.
  const QUEUED_ANSWER = {
    account: 'uuid:u1',
    label: null,
    level: 'on_pace',
    budget: 10,
    resets_at: '2026-10-08T12:00:00.000Z',
    main_agents: 4,
    sub_agents: 2,
    reserved_agents: 0,
    line: LINE,
    spend: null,
    limits: [],
    worst_limit: null,
    reason: null,
    claimed: false,
    claim_id: null,
    refusal: 'budget',
    ticket: { id: 150, place: 1, state: 'waiting', hold_minutes: 10 },
    usage_applied: false,
  }

  test("the answer for a queued claim, with its numeric ticket id, parses to a refusal naming the ticket as text", () => {
    expect(parseClaim(QUEUED_ANSWER, TOKEN)).toMatchObject({ kind: 'refused', why: 'budget', ticket: { id: '150', place: 1, state: 'waiting' } })
  })

  test('the answer for a ready ticket whose hold cannot be used (place 0, every figure null) names its numeric id too', () => {
    const noLine = { account: null, label: null, level: null, budget: null, resets_at: null, main_agents: null, sub_agents: null, reserved_agents: null, line: null, spend: null, limits: null, worst_limit: null, reason: null }
    const answer = { ...noLine, claimed: false, claim_id: null, refusal: 'level', ticket: { id: 150, place: 0, state: 'ready', hold_minutes: 10 }, usage_applied: false }
    expect(parseClaim(answer, TOKEN)).toEqual({ kind: 'refused', pacing: null, why: 'level', ticket: { id: '150', place: 0, state: 'ready', holdMinutes: 10 } })
  })

  test('a ticket id that is no positive whole number or non-empty text fails the claim', () => {
    for (const id of [0, -3, 1.5, 2 ** 53, Number.NaN, null, undefined, true, {}, '']) {
      expect(parseClaim({ ...QUEUED_ANSWER, ticket: { ...QUEUED_ANSWER.ticket, id } }, TOKEN).kind).toBe('failed')
    }
  })

  test('a granted ready ticket with no figures is granted with no pacing, and carries the token it was claimed with', () => {
    const granted = { account: null, level: null, budget: null, resets_at: null, main_agents: null, sub_agents: null, reserved_agents: null, line: null, spend: null, limits: null, worst_limit: null, reason: null, claimed: true, claim_id: 'claim-4', refusal: null, ticket: null }
    expect(parseClaim(granted, TOKEN)).toEqual({ kind: 'claimed', pacing: null, clientToken: TOKEN })
  })

  test('a granted claim with figures keeps them', () => {
    const claim = parseClaim({ ...figures, claimed: true, claim_id: 'claim-5', refusal: null, ticket: null }, TOKEN)
    expect(claim).toMatchObject({ kind: 'claimed', clientToken: TOKEN })
    expect(claim.kind === 'claimed' && claim.pacing?.verdict.budget).toBe(3)
  })
})
