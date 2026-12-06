import "./run-tests-with-npm-test.generated"
// a sub-agent whose brief is a JSON object naming an agent profile and a card (and a gate reviewer's gate) starts as its start's own
// agent type, registered in the engine's memory, whose system prompt is the plugin's base text, the profile's instruction for the card and the brief's system message. The type is offered only
// from that start's own Agent call until its spawn has started (EV-624: a type never offered cannot be a rewrite's target, one always offered joins the orchestrator's list), and to a resume of
// its sub-agent; the start is rewritten to it with the brief's message as its first message, and the call's model and effort stand. A later start never changes an earlier start's type. Each
// registration removes the types of Done or Cancelled cards; every type ends with the session.
import { describe, expect } from 'claude-code/testing'

import { CARD_TYPE_BASE } from '../hooks/bundle/floor'
import { CardTypes, START_MESSAGE, briefOf, briefRefusedReason, cardTypeName, cardTypeSpec, instructionFailedReason, modelAndEffortReason, notPreparedReason, registerFailedReason, typeCallFailedReason, typeFailedReason, type Brief, type CardTypeEnv, type CardTypeSpec } from '../hooks/builder/card-type'
import { test } from './plan-kit'

// the type of a fresh session's first start (the load tag is `l`), and its n-th
const TYPE = '50arms:work-cp-200-l-1'
const nth = (n: number, name = 'work-cp-200') => `50arms:${name}-l-${n}`
const INSTRUCTION = '# The mantra\n\nThe role and the card behavior policies at pin number 1.'
const BRIEF: Brief = { profile: 'work', card: 'CP-200' }
const fresh = () => new CardTypes('l')
const brief = (over: Record<string, unknown> = {}) => JSON.stringify({ profile: 'work', card: 'CP-200', message: 'Build acceptance item 95937.', ...over })
const call = (over: Record<string, unknown> = {}) => ({ tool_use_id: 'toolu_1', subagent_type: '50arms:worker-sonnet-medium', prompt: brief(), description: 'build', model: 'sonnet', effort: 'medium', ...over })

type World = { registered: CardTypeSpec[]; disposed: string[]; reads: string[]; statusReads: string[]; warned: string[] }

function envOf(over: Partial<CardTypeEnv> = {}, status: Record<string, string> = {}) {
  const world: World = { registered: [], disposed: [], reads: [], statusReads: [], warned: [] }
  const env: CardTypeEnv = {
    instruction: async (profile, card, gate) => (world.reads.push([profile, card, ...(gate === undefined ? [] : [gate])].join(' ')), INSTRUCTION),
    baseText: () => CARD_TYPE_BASE,
    register: async spec => {
      world.registered.push(spec)
      const agent = `50arms:${spec.name}`
      return { agent, dispose: async () => void world.disposed.push(agent) }
    },
    statusOf: async card => {
      world.statusReads.push(card)
      if (status[card] === undefined) throw new Error('boom 500')
      return status[card]
    },
    warn: text => void world.warned.push(text),
    ...over,
  }
  return { env, world }
}

// the engine beneath the Agent call: it raises the spawn the call becomes, and asks the offer of the type the start is rewritten to
function engine(types: CardTypes, seen: { offered: (boolean | null)[]; spawned: any[] }) {
  return async (e: any) => {
    const spawn = { tool_use_id: e.tool_use_id, prompt: e.prompt, description: e.description, subagentType: e.subagent_type, model: e.model, background: false, fork: false } as any
    return types.onSpawn(spawn, async x => {
      seen.offered.push(types.offered(x.subagentType, false))
      seen.spawned.push(x)
      return { model: String(x.model), agentId: 'a1' }
    })
  }
}
const seenOf = () => ({ offered: [] as (boolean | null)[], spawned: [] as any[] })

describe("a sub-agent's type", () => {
  test('is named for its profile, card, gate and start and holds the base text, the instruction, then the brief system message, as its whole system prompt', () => {
    expect(cardTypeName(BRIEF, 'l-1')).toBe('work-cp-200-l-1')
    expect(cardTypeName({ profile: 'gate-reviewer', card: 'CP-200', gate: 'code-architecture' }, 'l-7')).toBe('gate-reviewer-cp-200-code-architecture-l-7')
    const spec = cardTypeSpec({ ...BRIEF, systemMessage: 'Keep to the card.' }, 'l-1', CARD_TYPE_BASE, INSTRUCTION)
    expect(spec.name).toBe('work-cp-200-l-1')
    expect(spec.prompt).toBe(`${CARD_TYPE_BASE}\n\n${INSTRUCTION}\n\nKeep to the card.`)
    expect(cardTypeSpec({ ...BRIEF, systemMessage: '  ' }, 'l-1', CARD_TYPE_BASE, INSTRUCTION).prompt).toBe(`${CARD_TYPE_BASE}\n\n${INSTRUCTION}`)
    expect(spec).not.toHaveProperty('model')
    expect(spec).not.toHaveProperty('effort')
  })

  test('the base text tells the sub-agent its role and policies are already in hand: it fetches nothing and never holds the card', () => {
    expect(CARD_TYPE_BASE).toContain('never fetch that instruction')
    expect(CARD_TYPE_BASE).toContain('never connect to, pick up or hold the card')
  })
})

describe('a brief', () => {
  test('is a JSON object holding a profile and a card, with a gate, a system message and a message that may be left out', () => {
    expect(briefOf(brief())).toEqual({ brief: { profile: 'work', card: 'CP-200', gate: undefined, systemMessage: undefined, message: 'Build acceptance item 95937.' } })
    expect(briefOf(`  ${brief({ profile: 'gate-reviewer', card: 'DX-8888', gate: 'code-quality', system_message: 'Kept.', message: undefined })}\n`)).toEqual({ brief: { profile: 'gate-reviewer', card: 'DX-8888', gate: 'code-quality', systemMessage: 'Kept.', message: undefined } })
  })

  test('that is plain text, or JSON naming no profile, is an ordinary brief', () => {
    for (const prompt of ['Build acceptance item 95937.', 'work CP-200', 'gate-designer CP-200\nDraw it.', '', '{not json at all', '{"a": 1}', '[1, 2]', '{"card": "CP-1"}', 7, undefined]) expect(briefOf(prompt)).toBeNull()
  })

  test('that names a profile but cannot be read is refused with its reason', () => {
    const why = (prompt: string) => (briefOf(prompt) as { refuse: string }).refuse
    expect(why('profile: work\ncard: CP-200')).toContain('YAML')
    expect(why('{"profile": "work", "card": ')).toContain('not valid JSON')
    expect(why(brief({ card: undefined }))).toContain('"card" is not a card id')
    expect(why(brief({ card: 'cp-200' }))).toContain('"card" is not a card id')
    expect(why(brief({ profile: 'Work' }))).toContain('"profile" is not the name')
    expect(why(brief({ profile: 7 }))).toContain('"profile" is not the name')
    expect(why(brief({ gate: 'Code Quality' }))).toContain('"gate" is not the name of a quality gate')
    expect(why(brief({ gate: 7 }))).toContain('"gate" is not the name of a quality gate')
    expect(why(brief({ message: 7 }))).toContain('"message" is not text')
    expect(why(brief({ system_message: ['x'] }))).toContain('"system_message" is not text')
    expect(why(brief({ model: 'opus' }))).toContain('has no field "model"')
  })
})

describe('a start with a structured brief', () => {
  test('registers its type from the instruction, offers it only while its own call runs, and starts as it with the brief message and the call model', async () => {
    const types = fresh()
    const { env, world } = envOf()
    const seen = seenOf()
    const out = await types.onAgentCall(env, call({ prompt: brief({ system_message: 'Keep to the card.' }) }), engine(types, seen))
    expect(out.deny).toBeUndefined()
    expect(world.reads).toEqual(['work CP-200'])
    expect(world.registered).toEqual([cardTypeSpec({ ...BRIEF, systemMessage: 'Keep to the card.' }, 'l-1', CARD_TYPE_BASE, INSTRUCTION)])
    expect(seen.offered).toEqual([true])
    expect(seen.spawned[0].subagentType).toBe(TYPE)
    expect(seen.spawned[0].prompt).toBe('Build acceptance item 95937.')
    expect(seen.spawned[0].model).toBe('sonnet')
    // hidden from every offer outside its call: the orchestrator's list never holds it
    expect(types.offered(TYPE, false)).toBe(false)
    // a resume of an agent of it is offered, so the agent can be messaged again
    expect(types.offered(TYPE, true)).toBe(true)
    // a type that is no one's is left to the other offers
    expect(types.offered('50arms:worker-sonnet-medium', false)).toBeNull()
  })

  test('with no message starts on the fixed first message, any profile is read for its card, and a gate is read with it', async () => {
    const types = fresh()
    const { env, world } = envOf()
    const seen = seenOf()
    await types.onAgentCall(env, call({ prompt: JSON.stringify({ profile: 'gate-designer', card: 'DX-8888' }) }), engine(types, seen))
    await types.onAgentCall(env, call({ tool_use_id: 'toolu_2', prompt: JSON.stringify({ profile: 'gate-reviewer', card: 'DX-8888', gate: 'code-architecture' }) }), engine(types, seen))
    expect(world.reads).toEqual(['gate-designer DX-8888', 'gate-reviewer DX-8888 code-architecture'])
    expect(seen.spawned.map(x => x.subagentType)).toEqual([nth(1, 'gate-designer-dx-8888'), nth(2, 'gate-reviewer-dx-8888-code-architecture')])
    expect(seen.spawned[0].prompt).toBe(START_MESSAGE)
  })

  test('is its own at each start: a second start of the same profile and card registers a type of its own and leaves the first start\'s type, and its resume, unchanged', async () => {
    const types = fresh()
    const { env, world } = envOf()
    const seenA = seenOf()
    const seenB = seenOf()
    await types.onAgentCall(env, call({ tool_use_id: 'toolu_a', prompt: brief({ system_message: 'A' }) }), engine(types, seenA))
    await types.onAgentCall(env, call({ tool_use_id: 'toolu_b', prompt: brief({ system_message: 'B' }) }), engine(types, seenB))
    expect(world.reads).toEqual(['work CP-200', 'work CP-200'])
    expect(world.registered.map(s => [s.name, s.prompt.slice(-1)])).toEqual([['work-cp-200-l-1', 'A'], ['work-cp-200-l-2', 'B']])
    expect(seenA.spawned[0].subagentType).toBe(nth(1))
    expect(seenB.spawned[0].subagentType).toBe(nth(2))
    // nothing is replaced or dropped: the first sub-agent is resumed under its own type, whose prompt still ends with A
    expect(world.disposed).toEqual([])
    expect(types.offered(nth(1), true)).toBe(true)
    expect(types.offered(nth(1), false)).toBe(false)
  })

  test('two starts of the same profile and card run side by side, neither waiting on the other, each spawn on its own type', async () => {
    const types = fresh()
    const { env, world } = envOf()
    let go!: () => void
    const gate = new Promise<void>(r => (go = r))
    const seenA = seenOf()
    const seenB = seenOf()
    const a = types.onAgentCall(env, call({ tool_use_id: 'toolu_a', prompt: brief({ system_message: 'A' }) }), async e => (await gate, engine(types, seenA)(e)))
    await new Promise(r => setTimeout(r, 0))
    const b = types.onAgentCall(env, call({ tool_use_id: 'toolu_b', prompt: brief({ system_message: 'B' }) }), engine(types, seenB))
    expect((await b).deny).toBeUndefined()
    // B registered and spawned while A still holds its offer
    expect(world.registered.map(s => s.prompt.slice(-1))).toEqual(['A', 'B'])
    expect(seenB.spawned[0].subagentType).toBe(nth(2))
    expect(types.offered(nth(1), false)).toBe(true)
    go()
    expect((await a).deny).toBeUndefined()
    expect(seenA.spawned[0].subagentType).toBe(nth(1))
    expect(types.offered(nth(1), false)).toBe(false)
  })

  test('a start after a reload of the plugin never takes the name of a type started before it', async () => {
    const { env, world } = envOf()
    await new CardTypes('l').onAgentCall(env, call(), async () => ({ ok: 1 }))
    await new CardTypes('m').onAgentCall(env, call(), async () => ({ ok: 1 }))
    expect(world.registered.map(s => s.name)).toEqual(['work-cp-200-l-1', 'work-cp-200-m-1'])
  })

  test('two starts of different profiles never wait on one another, and the offer stays open until the last spawn has started', async () => {
    const types = fresh()
    const { env } = envOf()
    let release!: () => void
    const held = new Promise<void>(r => (release = r))
    const first = types.onAgentCall(env, call({ tool_use_id: 'toolu_a', prompt: brief({ profile: 'gate-reviewer' }) }), async () => (await held, { ok: 1 }))
    await new Promise(r => setTimeout(r, 0))
    const seen = seenOf()
    await types.onAgentCall(env, call({ tool_use_id: 'toolu_b' }), engine(types, seen))
    expect(seen.spawned[0].subagentType).toBe(nth(2))
    // B's own spawn closed B's hold; A has not spawned, so its type is still offered to it
    expect(types.offered(nth(1, 'gate-reviewer-cp-200'), false)).toBe(true)
    expect(types.offered(nth(2), false)).toBe(false)
    release()
    await first
    expect(types.offered(nth(1, 'gate-reviewer-cp-200'), false)).toBe(false)
  })

  test('holds the call\'s effort for its spawn while its offer is open, and no other call\'s', async () => {
    const types = fresh()
    const { env } = envOf()
    const efforts: (string | null)[] = []
    await types.onAgentCall(env, call({ effort: 'xhigh' }), async e => (efforts.push(types.callEffortOf(e.tool_use_id), types.callEffortOf('toolu_other')), { ok: 1 }))
    expect(efforts).toEqual(['xhigh', null])
    expect(types.callEffortOf('toolu_1')).toBeNull()
  })

  test('a spawn another plugin rewrote the prompt of is still admitted: it is tied to its call by the call id, never by its words', async () => {
    const types = fresh()
    const { env } = envOf()
    const seen = seenOf()
    const rewriting = async (e: any) => engine(types, seen)({ ...e, prompt: `${e.prompt}\n(rewritten above)`, description: 'rewritten' })
    const out = await types.onAgentCall(env, call(), rewriting)
    expect(out.deny).toBeUndefined()
    expect(seen.spawned[0].subagentType).toBe(TYPE)
  })

  test('a spawn that names a call which holds no offer is refused, though another call holds one', async () => {
    const types = fresh()
    const { env } = envOf()
    const other = async (e: any) => types.onSpawn({ tool_use_id: 'toolu_other', prompt: e.prompt, description: e.description, subagentType: e.subagent_type, model: e.model, background: false, fork: false } as any, async () => ({ model: 'm', agentId: 'a1' }))
    const out = await types.onAgentCall(env, call({ tool_use_id: 'toolu_a' }), other)
    expect(out.deny).toBe(notPreparedReason())
  })

  test('is no longer offered once its spawn has started, though its call (a foreground start) runs on', async () => {
    const types = fresh()
    const { env } = envOf()
    let end!: () => void
    const run = new Promise<void>(r => (end = r))
    const seen = seenOf()
    const spawnIt = engine(types, seen)
    const call1 = types.onAgentCall(env, call(), async e => {
      await spawnIt(e)
      expect(types.offered(TYPE, false)).toBe(false)
      await run
      return { ok: 1 }
    })
    await new Promise(r => setTimeout(r, 0))
    expect(seen.offered).toEqual([true])
    expect(types.offered(TYPE, false)).toBe(false)
    // the sub-agent of it can still be resumed
    expect(types.offered(TYPE, true)).toBe(true)
    end()
    await call1
    expect(types.offered(TYPE, false)).toBe(false)
  })

  test('whose call ends with no spawn releases its offer with the call', async () => {
    const types = fresh()
    const { env } = envOf()
    await types.onAgentCall(env, call(), async () => ({ deny: 'refused beneath' }))
    expect(types.offered(TYPE, false)).toBe(false)
  })

  test('whose call carries no tool_use_id throws before any type is made or hold set, and the hook catch refuses it naming that cause', async () => {
    const types = fresh()
    const { env, world } = envOf()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), {})
    for (const noId of [undefined, '', 7]) {
      const e = call({ tool_use_id: noId })
      let thrown: unknown
      try {
        await types.onAgentCall(env, e, next)
      } catch (err) {
        thrown = err
      }
      expect(thrown).toBeInstanceOf(Error)
      expect((thrown as Error).message).toBe('the Agent call carries no tool_use_id')
      const refused = await types.onAgentCallFailed(e, { kind: 'throw', message: (thrown as Error).message }, next)
      expect(refused.deny).toBe(typeCallFailedReason(BRIEF, 'the Agent call carries no tool_use_id'))
    }
    expect(world.reads).toEqual([])
    expect(world.registered).toEqual([])
    expect(passed).toEqual([])
    expect(types.offered(TYPE, false)).toBeNull()
  })

  test('whose Agent call hook failed is refused with the cause, and an ordinary call goes on', async () => {
    const types = fresh()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), { ok: true })
    const threw = await types.onAgentCallFailed(call(), { kind: 'throw', message: 'register blew up' }, next)
    expect(threw.deny).toBe(typeCallFailedReason(BRIEF, 'register blew up'))
    const late = await types.onAgentCallFailed(call(), { kind: 'timeout' }, next)
    expect(late.deny).toBe(typeCallFailedReason(BRIEF, 'it ran past its budget'))
    const unreadable = await types.onAgentCallFailed(call({ prompt: 'profile: work' }), { kind: 'throw', message: 'x' }, next)
    expect(unreadable.deny).toBe(briefRefusedReason('the brief is written as YAML, and the plugin reads a JSON object'))
    expect(passed).toEqual([])
    const other = call({ prompt: 'Look around.' })
    expect(await types.onAgentCallFailed(other, { kind: 'throw', message: 'x' }, next)).toEqual({ ok: true })
    expect(passed).toEqual([other])
  })

  test('whose spawn hook failed is refused with the cause, and an ordinary spawn goes on', async () => {
    const types = fresh()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), { model: 'm', agentId: 'a1' })
    const spawn = (prompt: string) => ({ tool_use_id: 't1', prompt, description: 'x', subagentType: '50arms:worker-sonnet-medium', background: false, fork: false }) as any
    expect((await types.onSpawnFailed(spawn(brief()), next)).deny).toBe(typeFailedReason(BRIEF))
    expect(passed).toEqual([])
    expect(await types.onSpawnFailed(spawn('Look around.'), next)).toEqual({ model: 'm', agentId: 'a1' })
  })

  test('that names no model or no effort in its call is refused before anything is read', async () => {
    const types = fresh()
    const { env, world } = envOf()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), {})
    expect((await types.onAgentCall(env, call({ model: undefined }), next)).deny).toBe(modelAndEffortReason(BRIEF, ['model']))
    expect((await types.onAgentCall(env, call({ effort: '' }), next)).deny).toBe(modelAndEffortReason(BRIEF, ['effort']))
    expect((await types.onAgentCall(env, call({ model: undefined, effort: undefined }), next)).deny).toBe(modelAndEffortReason(BRIEF, ['model', 'effort']))
    expect(world.reads).toEqual([])
    expect(passed).toEqual([])
  })

  test('whose brief cannot be read is refused with the reason: nothing is read and nothing starts', async () => {
    const types = fresh()
    const { env, world } = envOf()
    const passed: any[] = []
    const out = await types.onAgentCall(env, call({ prompt: brief({ card: 'nope' }) }), async e => (passed.push(e), {}))
    expect(out.deny).toBe(briefRefusedReason('"card" is not a card id (for example CP-200)'))
    expect(world.reads).toEqual([])
    expect(passed).toEqual([])
  })

  test('whose instruction cannot be read (an unknown profile or card among the causes) is refused with the reason: nothing is registered and nothing starts', async () => {
    const types = fresh()
    const { env, world } = envOf({ instruction: async () => Promise.reject(new Error('404 unknown profile')) })
    const passed: any[] = []
    const out = await types.onAgentCall(env, call(), async e => (passed.push(e), {}))
    expect(out.deny).toBe(instructionFailedReason(BRIEF, '404 unknown profile'))
    expect(world.registered).toEqual([])
    expect(passed).toEqual([])
    expect(types.offered(TYPE, false)).toBeNull()
  })

  test('whose type the engine refuses is refused with the reason, and nothing starts', async () => {
    const types = fresh()
    const { env } = envOf({ register: async () => Promise.reject(new Error('the spec is refused')) })
    const passed: any[] = []
    const out = await types.onAgentCall(env, call(), async e => (passed.push(e), {}))
    expect(out.deny).toBe(registerFailedReason(BRIEF, 'the spec is refused'))
    expect(passed).toEqual([])
  })

  test('that reaches its spawn with no type made in its call is refused, never started as the worker type', async () => {
    const types = fresh()
    const passed: any[] = []
    const spawn = { tool_use_id: 't1', prompt: brief(), description: 'build', subagentType: '50arms:worker-sonnet-medium', model: 'sonnet', background: false, fork: false } as any
    const out = await types.onSpawn(spawn, async x => (passed.push(x), { model: 'm', agentId: 'a1' }))
    expect(out.deny).toBe(notPreparedReason())
    expect(passed).toEqual([])
  })
})

describe('a start with an ordinary brief', () => {
  test('a fork goes through the spawn and its failure untouched, even with a structured brief', async () => {
    const types = fresh()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), { model: 'm', agentId: 'a1' })
    const spawn = { tool_use_id: 't1', prompt: brief(), description: 'x', subagentType: 'fork', background: false, fork: true } as any
    expect(await types.onSpawn(spawn, next)).toEqual({ model: 'm', agentId: 'a1' })
    expect(await types.onSpawnFailed(spawn, next)).toEqual({ model: 'm', agentId: 'a1' })
    expect(passed).toEqual([spawn, spawn])
  })

  test('goes on untouched and reads nothing: plain text, a profile and card first line, JSON with no profile, a fork', async () => {
    const cases = [call({ prompt: 'Build it.' }), call({ prompt: 'gate-reviewer CP-200 code-architecture' }), call({ prompt: 'work CP-200' }), call({ prompt: '{"card": "CP-200"}' }), call({ subagent_type: 'fork' }), call({ prompt: 'Look around.', subagent_type: 'Explore', model: undefined, effort: undefined })]
    for (const e of cases) {
      const types = fresh()
      const { env, world } = envOf()
      const passed: any[] = []
      const out = await types.onAgentCall(env, e, async x => (passed.push(x), { ok: true }))
      expect(out).toEqual({ ok: true })
      expect(passed).toEqual([e])
      expect(world.reads).toEqual([])
      expect(world.registered).toEqual([])
    }
  })

  test('its spawn goes on unchanged', async () => {
    const types = fresh()
    const spawn = { tool_use_id: 't1', prompt: 'Look around.', description: 'x', subagentType: 'Explore', background: false, fork: false } as any
    const passed: any[] = []
    await types.onSpawn(spawn, async x => (passed.push(x), { model: 'm', agentId: 'a1' }))
    expect(passed).toEqual([spawn])
  })
})

describe('the types a session holds', () => {
  const build = async (types: CardTypes, env: CardTypeEnv, card: string, profile = 'work') => {
    await types.onAgentCall(env, call({ prompt: brief({ card, profile }) }), engine(types, seenOf()))
  }

  test('a new registration removes the types of Done and Cancelled cards, each card read once, and keeps the others', async () => {
    const types = fresh()
    const status: Record<string, string> = { 'CP-1': 'In Progress', 'CP-2': 'In Progress', 'CP-3': 'In Progress' }
    const { env, world } = envOf({}, status)
    for (const card of ['CP-1', 'CP-2', 'CP-3']) await build(types, env, card)
    await build(types, env, 'CP-1', 'gate-reviewer')
    expect(world.disposed).toEqual([])
    status['CP-1'] = 'Done'
    status['CP-2'] = 'Cancelled'
    world.statusReads.length = 0
    await build(types, env, 'CP-200')
    expect(new Set(world.disposed)).toEqual(new Set([nth(1, 'work-cp-1'), nth(4, 'gate-reviewer-cp-1'), nth(2, 'work-cp-2')]))
    expect(world.statusReads).toEqual(['CP-1', 'CP-2', 'CP-3'])
    expect(types.offered(nth(1, 'work-cp-1'), true)).toBeNull()
    expect(types.offered(nth(2, 'work-cp-2'), true)).toBeNull()
    expect(types.offered(nth(3, 'work-cp-3'), true)).toBe(true)
  })

  test('a registration for a card keeps that card\'s other types whatever its status', async () => {
    const types = fresh()
    const { env, world } = envOf({}, { 'CP-1': 'Done' })
    await build(types, env, 'CP-1')
    await build(types, env, 'CP-1', 'gate-reviewer')
    expect(world.disposed).toEqual([])
    expect(world.statusReads).toEqual([])
  })

  test('a finished card whose status cannot be read keeps its type, and the fault is told; the start goes on', async () => {
    const types = fresh()
    const { env, world } = envOf({}, { 'CP-1': 'In Progress' })
    await build(types, env, 'CP-1')
    const failing = { ...env, statusOf: async () => Promise.reject(new Error('boom 500')) }
    const seen = seenOf()
    const out = await types.onAgentCall(failing, call(), engine(types, seen))
    expect(out.deny).toBeUndefined()
    expect(world.warned).toEqual(['The agent type of card CP-1 was kept: its status could not be read (boom 500).'])
    expect(types.offered(nth(1, 'work-cp-1'), true)).toBe(true)
  })

  test('a finished card whose type the engine fails to drop keeps it hidden, the fault is told, and the start goes on', async () => {
    const types = fresh()
    const status: Record<string, string> = { 'CP-1': 'In Progress' }
    const { env, world } = envOf({}, status)
    let failing = true
    const failDrop: CardTypeEnv = {
      ...env,
      register: async spec => {
        const agent = `50arms:${spec.name}`
        return { agent, dispose: async () => (failing && agent === nth(1, 'work-cp-1') ? Promise.reject(new Error('engine busy')) : void world.disposed.push(agent)) }
      },
    }
    await build(types, failDrop, 'CP-1')
    status['CP-1'] = 'Done'
    const seen = seenOf()
    const out = await types.onAgentCall(failDrop, call(), engine(types, seen))
    expect(out.deny).toBeUndefined()
    expect(seen.spawned[0].subagentType).toBe(nth(2))
    expect(world.warned).toEqual(['The agent type of finished card CP-1 was kept: the engine could not drop it (engine busy).'])
    // still held and still hidden from the list; dropped by the next registration once the engine can
    expect(types.offered(nth(1, 'work-cp-1'), false)).toBe(false)
    failing = false
    await types.onAgentCall(failDrop, call(), engine(types, seen))
    expect(world.disposed).toEqual([nth(1, 'work-cp-1')])
    expect(types.offered(nth(1, 'work-cp-1'), false)).toBeNull()
  })

  test('every type ends with the session', async () => {
    const types = fresh()
    const { env, world } = envOf({}, { 'CP-1': 'In Progress' })
    await build(types, env, 'CP-1')
    await build(types, env, 'CP-200')
    await types.endAll()
    expect(new Set(world.disposed)).toEqual(new Set([nth(1, 'work-cp-1'), nth(2)]))
    expect(types.offered(nth(2), true)).toBeNull()
  })
})
