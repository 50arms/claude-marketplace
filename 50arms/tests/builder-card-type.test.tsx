import "./run-tests-with-npm-test.generated"
// CP-200 (AC 95937, 95938; EV-603, EV-624): a card orchestrator's build sub-agent starts as its card's own agent type, registered in the engine's memory, whose system prompt is the plugin's
// base text and the `work` profile's instruction for the card. The type is offered only from that build start's own Agent call until its spawn has started (EV-624: a type never offered
// cannot be a rewrite's target, one always offered joins the orchestrator's list), the start is rewritten to it, and the call's model and effort stand. Each registration replaces the card's type and removes
// the types of Done or Cancelled cards; every type ends with the session.
import { describe, expect } from 'claude-code/testing'

import { CARD_TYPE_BASE } from '../hooks/bundle/floor'
import { CardTypes, cardTypeCallFailedReason, cardTypeName, cardTypeSpec, instructionFailedReason, modelAndEffortReason, notPreparedReason, registerFailedReason, startOfCall, type CardTypeEnv, type CardTypeSpec } from '../hooks/builder/card-type'
import { test } from './plan-kit'

const HELD = 'card:CP-200'
const TYPE = '50arms:card-cp-200'
const INSTRUCTION = '# The mantra\n\nThe role and the card behavior policies at pin number 1.'
const call = (over: Record<string, unknown> = {}) => ({ tool_use_id: 'toolu_1', subagent_type: '50arms:worker-sonnet-medium', prompt: 'Build acceptance item 95937.', description: 'build', model: 'sonnet', effort: 'medium', ...over })

type World = { registered: CardTypeSpec[]; disposed: string[]; reads: string[]; statusReads: string[]; warned: string[] }

function envOf(over: Partial<CardTypeEnv> = {}, status: Record<string, string> = {}) {
  const world: World = { registered: [], disposed: [], reads: [], statusReads: [], warned: [] }
  const env: CardTypeEnv = {
    roleKey: async () => HELD,
    instruction: async card => (world.reads.push(card), INSTRUCTION),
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

// the engine beneath the Agent call: it asks the offer of the type the start is rewritten to, then raises the spawn
function engine(types: CardTypes, env: CardTypeEnv, seen: { offered: (boolean | null)[]; spawned: any[] }) {
  return async (e: any) => {
    const spawn = { tool_use_id: e.tool_use_id, prompt: e.prompt, description: e.description, subagentType: e.subagent_type, model: e.model, background: false, fork: false } as any
    return types.onSpawn(env, spawn, async x => {
      seen.offered.push(types.offered(x.subagentType, false))
      seen.spawned.push(x)
      return { model: String(x.model), agentId: 'a1' }
    })
  }
}

describe("a card's build sub-agent type", () => {
  test('is named for its card and holds the base text, then the instruction, as its whole system prompt', () => {
    expect(cardTypeName('CP-200')).toBe('card-cp-200')
    const spec = cardTypeSpec('CP-200', CARD_TYPE_BASE, INSTRUCTION)
    expect(spec.name).toBe('card-cp-200')
    expect(spec.prompt).toBe(`${CARD_TYPE_BASE}\n\n${INSTRUCTION}`)
    expect(spec).not.toHaveProperty('model')
    expect(spec).not.toHaveProperty('effort')
  })

  test('the base text tells the sub-agent its role and policies are already in hand: it fetches nothing and never holds the card', () => {
    expect(CARD_TYPE_BASE).toContain('never fetch that instruction')
    expect(CARD_TYPE_BASE).toContain('never connect to, pick up or hold the card')
  })

  test('an Agent call is read as the start it becomes: a sub-agent call names its parent, a fork is its type', () => {
    expect(startOfCall(call()).tool_use_id).toBe('toolu_1')
    expect(startOfCall(call()).parentAgentId).toBeUndefined()
    expect(startOfCall(call({ agentId: 'a9' })).parentAgentId).toBe('a9')
    expect(startOfCall(call({ subagent_type: 'fork' })).fork).toBe(true)
    expect(startOfCall({ prompt: 'x' }).subagentType).toBe('general-purpose')
  })
})

describe('a build start', () => {
  test('registers its card type from the instruction, offers it only while its own call runs, and starts as it with the call model', async () => {
    const types = new CardTypes()
    const { env, world } = envOf()
    const seen = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    const out = await types.onAgentCall(env, call(), engine(types, env, seen))
    expect(out.deny).toBeUndefined()
    expect(world.reads).toEqual(['CP-200'])
    expect(world.registered).toEqual([cardTypeSpec('CP-200', CARD_TYPE_BASE, INSTRUCTION)])
    expect(seen.offered).toEqual([true])
    expect(seen.spawned[0].subagentType).toBe(TYPE)
    expect(seen.spawned[0].model).toBe('sonnet')
    // hidden from every offer outside its call: the orchestrator's list never holds it
    expect(types.offered(TYPE, false)).toBe(false)
    // a resume of an agent of it is offered, so the agent can be messaged again
    expect(types.offered(TYPE, true)).toBe(true)
    // a type that is no card's is left to the other offers
    expect(types.offered('50arms:worker-sonnet-medium', false)).toBeNull()
  })

  test('is registered again at each start, replacing the card type, so one card never holds two and each start reads the card as it is', async () => {
    const types = new CardTypes()
    const { env, world } = envOf()
    const seen = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    await types.onAgentCall(env, call(), engine(types, env, seen))
    await types.onAgentCall(env, call(), engine(types, env, seen))
    expect(world.reads).toEqual(['CP-200', 'CP-200'])
    expect(world.registered.map(s => s.name)).toEqual(['card-cp-200', 'card-cp-200'])
    expect(world.disposed).toEqual([])
  })

  test('two build starts of one card at once: the type stays offered until the last of their spawns has started', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    let release!: () => void
    const held = new Promise<void>(r => (release = r))
    const first = types.onAgentCall(env, call({ tool_use_id: 'toolu_a' }), async () => (await held, { ok: 1 }))
    const seen = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    await types.onAgentCall(env, call({ tool_use_id: 'toolu_b' }), engine(types, env, seen))
    // B's own spawn closed B's hold; A has not spawned, so the type is still offered to it
    expect(types.offered(TYPE, false)).toBe(true)
    release()
    await first
    expect(types.offered(TYPE, false)).toBe(false)
  })

  test('two parallel starts of one card with the same description and brief each release only their own hold', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    let go!: () => void
    const gate = new Promise<void>(r => (go = r))
    const seenA = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    const seenB = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    const a = types.onAgentCall(env, call({ tool_use_id: 'toolu_a' }), async e => (await gate, engine(types, env, seenA)(e)))
    await new Promise(r => setTimeout(r, 0))
    const b = await types.onAgentCall(env, call({ tool_use_id: 'toolu_b' }), engine(types, env, seenB))
    expect(b.deny).toBeUndefined()
    // B's spawn and B's call end released B's hold only: A has not spawned and still holds the offer
    expect(types.offered(TYPE, false)).toBe(true)
    go()
    const out = await a
    expect(out.deny).toBeUndefined()
    expect(seenA.offered).toEqual([true])
    expect(seenA.spawned[0].subagentType).toBe(TYPE)
    expect(types.offered(TYPE, false)).toBe(false)
  })

  test('a spawn another plugin rewrote the prompt of is still admitted: it is tied to its call by the call id, never by its words', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    const seen = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    const rewriting = async (e: any) => engine(types, env, seen)({ ...e, prompt: `${e.prompt}
(rewritten above)`, description: 'rewritten' })
    const out = await types.onAgentCall(env, call(), rewriting)
    expect(out.deny).toBeUndefined()
    expect(seen.spawned[0].subagentType).toBe(TYPE)
  })

  test('a spawn that names a call which holds no offer is refused, though another call of the card holds one', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    const other = async (e: any) => {
      const spawn = { tool_use_id: 'toolu_other', prompt: e.prompt, description: e.description, subagentType: e.subagent_type, model: e.model, background: false, fork: false } as any
      return types.onSpawn(env, spawn, async () => ({ model: 'm', agentId: 'a1' }))
    }
    const out = await types.onAgentCall(env, call({ tool_use_id: 'toolu_a' }), other)
    expect(out.deny).toBe(notPreparedReason('CP-200'))
  })

  test('is no longer offered once its spawn has started, though its call (a foreground start) runs on', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    let end!: () => void
    const run = new Promise<void>(r => (end = r))
    const seen = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    const spawnIt = engine(types, env, seen)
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
    const types = new CardTypes()
    const { env } = envOf()
    await types.onAgentCall(env, call(), async () => ({ deny: 'refused beneath' }))
    expect(types.offered(TYPE, false)).toBe(false)
  })

  test('whose call carries no tool_use_id throws before any type is made or hold set, and the hook catch refuses it naming that cause', async () => {
    const types = new CardTypes()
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
      const refused = await types.onAgentCallFailed(env, e, { kind: 'throw', message: (thrown as Error).message }, next)
      expect(refused.deny).toBe(cardTypeCallFailedReason('CP-200', 'the Agent call carries no tool_use_id'))
    }
    expect(world.reads).toEqual([])
    expect(world.registered).toEqual([])
    expect(passed).toEqual([])
    expect(types.offered(TYPE, false)).toBeNull()
  })

  test('whose Agent call hook failed is refused with the cause, and a call that is no build start goes on', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), { ok: true })
    const threw = await types.onAgentCallFailed(env, call(), { kind: 'throw', message: 'roleKey blew up' }, next)
    expect(threw.deny).toBe(cardTypeCallFailedReason('CP-200', 'roleKey blew up'))
    const late = await types.onAgentCallFailed(env, call(), { kind: 'timeout' }, next)
    expect(late.deny).toBe(cardTypeCallFailedReason('CP-200', 'it ran past its budget'))
    expect(passed).toEqual([])
    const other = call({ subagent_type: 'Explore' })
    expect(await types.onAgentCallFailed(env, other, { kind: 'throw', message: 'x' }, next)).toEqual({ ok: true })
    expect(passed).toEqual([other])
  })

  test('that names no model or no effort in its call is refused before anything is read', async () => {
    const types = new CardTypes()
    const { env, world } = envOf()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), {})
    expect((await types.onAgentCall(env, call({ model: undefined }), next)).deny).toBe(modelAndEffortReason('CP-200', ['model']))
    expect((await types.onAgentCall(env, call({ effort: '' }), next)).deny).toBe(modelAndEffortReason('CP-200', ['effort']))
    expect((await types.onAgentCall(env, call({ model: undefined, effort: undefined }), next)).deny).toBe(modelAndEffortReason('CP-200', ['model', 'effort']))
    expect(world.reads).toEqual([])
    expect(passed).toEqual([])
  })

  test('whose instruction cannot be read is refused with the reason: nothing is registered and nothing starts', async () => {
    const types = new CardTypes()
    const { env, world } = envOf({ instruction: async () => Promise.reject(new Error('403 forbidden')) })
    const passed: any[] = []
    const out = await types.onAgentCall(env, call(), async e => (passed.push(e), {}))
    expect(out.deny).toBe(instructionFailedReason('CP-200', '403 forbidden'))
    expect(world.registered).toEqual([])
    expect(passed).toEqual([])
  })

  test('whose type the engine refuses is refused with the reason, and nothing starts', async () => {
    const types = new CardTypes()
    const { env } = envOf({ register: async () => Promise.reject(new Error('the spec is refused')) })
    const passed: any[] = []
    const out = await types.onAgentCall(env, call(), async e => (passed.push(e), {}))
    expect(out.deny).toBe(registerFailedReason('CP-200', 'the spec is refused'))
    expect(passed).toEqual([])
  })

  test('that reaches its spawn with no type made in its call is refused, never started as the worker type', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    const passed: any[] = []
    const spawn = { tool_use_id: 't1', prompt: 'Build it.', description: 'build', subagentType: '50arms:worker-sonnet-medium', model: 'sonnet', background: false, fork: false } as any
    const out = await types.onSpawn(env, spawn, async x => (passed.push(x), { model: 'm', agentId: 'a1' }))
    expect(out.deny).toBe(notPreparedReason('CP-200'))
    expect(passed).toEqual([])
  })
})

describe('a start that is no build start', () => {
  test('goes on untouched and reads nothing: a sub-agent own call, a profile brief, a session holding no card, another type', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [call({ agentId: 'a9' }), HELD],
      [call({ prompt: 'gate-reviewer CP-200 code-architecture' }), HELD],
      [call({ prompt: 'gate-designer CP-200' }), HELD],
      [call(), 'plan:151'],
      [call(), 'none'],
      [call({ subagent_type: 'Explore' }), HELD],
      [call({ subagent_type: 'general-purpose', model: undefined, effort: undefined }), HELD],
    ]
    for (const [e, key] of cases) {
      const types = new CardTypes()
      const { env, world } = envOf({ roleKey: async () => key })
      const passed: any[] = []
      const out = await types.onAgentCall(env, e, async x => (passed.push(x), { ok: true }))
      expect(out).toEqual({ ok: true })
      expect(passed).toEqual([e])
      expect(world.reads).toEqual([])
      expect(world.registered).toEqual([])
    }
  })

  test('its spawn goes on unchanged', async () => {
    const types = new CardTypes()
    const { env } = envOf()
    const spawn = { tool_use_id: 't1', prompt: 'Look around.', description: 'x', subagentType: 'Explore', background: false, fork: false } as any
    const passed: any[] = []
    await types.onSpawn(env, spawn, async x => (passed.push(x), { model: 'm', agentId: 'a1' }))
    expect(passed).toEqual([spawn])
  })
})

describe('the types a session holds', () => {
  const build = async (types: CardTypes, env: CardTypeEnv, card: string) => {
    const at = { ...env, roleKey: async () => `card:${card}` }
    await types.onAgentCall(at, call(), engine(types, at, { offered: [], spawned: [] }))
  }

  test('a new registration removes the types of Done and Cancelled cards and keeps the others', async () => {
    const types = new CardTypes()
    const status: Record<string, string> = { 'CP-1': 'In Progress', 'CP-2': 'In Progress', 'CP-3': 'In Progress' }
    const { env, world } = envOf({}, status)
    for (const card of ['CP-1', 'CP-2', 'CP-3']) await build(types, env, card)
    expect(world.disposed).toEqual([])
    status['CP-1'] = 'Done'
    status['CP-2'] = 'Cancelled'
    world.statusReads.length = 0
    await build(types, env, 'CP-200')
    expect(world.disposed).toEqual(['50arms:card-cp-1', '50arms:card-cp-2'])
    expect(world.statusReads).toEqual(['CP-1', 'CP-2', 'CP-3'])
    expect(types.offered('50arms:card-cp-1', true)).toBeNull()
    expect(types.offered('50arms:card-cp-2', true)).toBeNull()
    expect(types.offered('50arms:card-cp-3', true)).toBe(true)
  })

  test('a finished card whose status cannot be read keeps its type, and the fault is told; the build start goes on', async () => {
    const types = new CardTypes()
    const { env, world } = envOf({}, { 'CP-1': 'In Progress' })
    await build(types, env, 'CP-1')
    const failing = { ...env, statusOf: async () => Promise.reject(new Error('boom 500')) }
    const seen = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    const out = await types.onAgentCall(failing, call(), engine(types, failing, seen))
    expect(out.deny).toBeUndefined()
    expect(world.warned).toEqual(['The agent type of card CP-1 was kept: its status could not be read (boom 500).'])
    expect(types.offered('50arms:card-cp-1', true)).toBe(true)
  })

  test('a finished card whose type the engine fails to drop keeps it hidden, the fault is told, and the build start goes on', async () => {
    const types = new CardTypes()
    const status: Record<string, string> = { 'CP-1': 'In Progress' }
    const { env, world } = envOf({}, status)
    let failing = true
    const failDrop = (card: string): CardTypeEnv => ({
      ...env,
      roleKey: async () => `card:${card}`,
      register: async spec => {
        const agent = `50arms:${spec.name}`
        return { agent, dispose: async () => (failing && agent === '50arms:card-cp-1' ? Promise.reject(new Error('engine busy')) : void world.disposed.push(agent)) }
      },
    })
    await types.onAgentCall(failDrop('CP-1'), call(), engine(types, failDrop('CP-1'), { offered: [], spawned: [] }))
    status['CP-1'] = 'Done'
    const seen = { offered: [] as (boolean | null)[], spawned: [] as any[] }
    const out = await types.onAgentCall(failDrop('CP-200'), call(), engine(types, failDrop('CP-200'), seen))
    expect(out.deny).toBeUndefined()
    expect(seen.spawned[0].subagentType).toBe(TYPE)
    expect(world.warned).toEqual(['The agent type of finished card CP-1 was kept: the engine could not drop it (engine busy).'])
    // still held and still hidden from the list; dropped by the next registration once the engine can
    expect(types.offered('50arms:card-cp-1', false)).toBe(false)
    failing = false
    await types.onAgentCall(failDrop('CP-200'), call(), engine(types, failDrop('CP-200'), seen))
    expect(world.disposed).toEqual(['50arms:card-cp-1'])
    expect(types.offered('50arms:card-cp-1', false)).toBeNull()
  })

  test('every type ends with the session', async () => {
    const types = new CardTypes()
    const { env, world } = envOf({}, { 'CP-1': 'In Progress' })
    await build(types, env, 'CP-1')
    await build(types, env, 'CP-200')
    await types.endAll()
    expect(new Set(world.disposed)).toEqual(new Set(['50arms:card-cp-1', TYPE]))
    expect(types.offered(TYPE, true)).toBeNull()
  })
})
