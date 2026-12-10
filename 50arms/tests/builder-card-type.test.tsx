import "./run-tests-with-npm-test.generated"
// a sub-agent whose brief is a JSON object naming an agent profile and a card (and a gate reviewer's gate) starts as its start's own agent type, registered in the engine's memory, whose system
// prompt is the plugin's base text, the profile's instruction for the card and the brief's system message, and whose effort is the call's. The engine fixes the list of types an Agent call
// may start before the call's hook runs, so a type made in the hook is never in it: the hook starts the sub-agent itself and answers the call. The fake engine below holds that rule and nothing
// else: its list of startable types is built when the Agent call begins, from its ordinary types and the registered types still offered; a start the engine runs for a call is denied for a type
// outside it; the plugin's own start is checked against no list. The tests read outcomes (what started, with what system prompt and first message, what the call answered, what the orchestrator was told).
import { describe, expect } from 'claude-code/testing'

import { CARD_TYPE_BASE } from '../hooks/bundle/floor'
import { CardTypes, START_MESSAGE, briefOf, briefRefusedReason, cardTypeName, cardTypeSpec, completedAnswer, instructionFailedReason, launchedAnswer, modelAndEffortReason, registerFailedReason, reportNotice, startFailedReason, subAgentFailedReason, typeCallFailedReason, typeFailedReason, type Brief, type CardTypeEnv, type CardTypeSpec, type Report, type Started } from '../hooks/builder/card-type'
import { test } from './plan-kit'

// the type of a fresh session's first start (the load tag is `l`), and its n-th
const TYPE = '50arms:work-cp-200-l-1'
const nth = (n: number, name = 'work-cp-200') => `50arms:${name}-l-${n}`
const INSTRUCTION = '# The mantra\n\nThe role and the card behavior policies at pin number 1.'
const BRIEF: Brief = { profile: 'work', card: 'CP-200' }
const fresh = () => new CardTypes('l')
const brief = (over: Record<string, unknown> = {}) => JSON.stringify({ profile: 'work', card: 'CP-200', message: 'Build acceptance item 95937.', ...over })
const call = (over: Record<string, unknown> = {}) => ({ tool_use_id: 'toolu_1', subagent_type: '50arms:worker-sonnet-medium', prompt: brief(), description: 'build', model: 'sonnet', effort: 'medium', ...over })
const ORDINARY = ['50arms:worker-sonnet-medium', 'general-purpose', 'Explore']

type World = {
  registered: CardTypeSpec[]
  disposed: string[]
  reads: string[]
  statusReads: string[]
  warned: string[]
  delivered: { to: string | undefined; text: string }[]
  // each start the engine ran, as its spawn hooks left it: the model's own call that went on (`call`), or the plugin's own start (`own`)
  started: { how: 'call' | 'own'; subagentType: string; prompt: string; model: string | undefined; parentAgentId?: string; agentId: string }[]
  // the spawns' prompts as the spawn hooks above the type's own hook saw them
  seenPrompts: string[]
  known: Set<string>
}

// the fake engine and its environment: `background` is what the engine does with a sub-agent, `started` what its own start answers instead of starting (undefined: it starts)
function worldOf(types: CardTypes, over: Partial<CardTypeEnv> = {}, status: Record<string, string> = {}, opts: { background?: boolean; started?: () => Promise<Started | undefined> } = {}) {
  const w: World = { registered: [], disposed: [], reads: [], statusReads: [], warned: [], delivered: [], started: [], seenPrompts: [], known: new Set() }
  let n = 0
  const env: CardTypeEnv = {
    instruction: async (profile, card, gate) => (w.reads.push([profile, card, ...(gate === undefined ? [] : [gate])].join(' ')), INSTRUCTION),
    baseText: () => CARD_TYPE_BASE,
    register: async spec => {
      w.registered.push(spec)
      const agent = `50arms:${spec.name}`
      w.known.add(agent)
      return { agent, dispose: async () => void w.disposed.push(agent) }
    },
    statusOf: async card => {
      w.statusReads.push(card)
      if (status[card] === undefined) throw new Error('boom 500')
      return status[card]
    },
    warn: text => void w.warned.push(text),
    // the plugin's own start: it raises the spawn hooks like any spawn, and the engine checks its type against no list
    start: async input => {
      const answered = await opts.started?.()
      if (answered !== undefined) return answered
      n += 1
      const spawn = { ...input, tool_use_id: `toolu_plugin_${n}`, fork: false, background: true, parentModel: 'opus' } as any
      const out: any = await types.onSpawn(spawn, async s => {
        if (!w.known.has(s.subagentType)) return { deny: 'the engine knows no such type' } as any
        w.seenPrompts.push(input.prompt)
        w.started.push({ how: 'own', subagentType: s.subagentType, prompt: s.prompt, model: s.model, ...(s.parentAgentId === undefined ? {} : { parentAgentId: s.parentAgentId }), agentId: `a${n}` })
        return { model: String(s.model), agentId: `a${n}` }
      })
      return out.deny !== undefined ? { deny: out.deny } : { agentId: String(out.agentId) }
    },
    isBackground: async () => opts.background ?? true,
    wait: run => run,
    deliver: async (to, text) => void w.delivered.push({ to, text }),
    now: async () => 0,
    ...over,
  }
  return { env, w }
}

// the model's Agent call, as the engine runs it: the list of types the call may start is fixed when the call begins (the ordinary types and the registered types still offered), the plugin's hook runs,
// and a call the hook lets go on starts the type its `subagent_type` names, denied when the list lacks it
async function agentCall(types: CardTypes, env: CardTypeEnv, w: World, e: Record<string, unknown>) {
  const list = new Set([...ORDINARY, ...[...w.known].filter(t => types.offered(t, false) !== false)])
  let wentOn = 0
  const out = await types.onAgentCall(env, e, async x => {
    wentOn += 1
    const spawn = { tool_use_id: x.tool_use_id, prompt: x.prompt, description: x.description, subagentType: x.subagent_type, model: x.model, background: false, fork: false } as any
    const started: any = await types.onSpawn(spawn, async s => {
      if (!list.has(s.subagentType)) return { deny: `Subagent spawn denied by a plugin: a hook's subagentType '${s.subagentType}' names no agent this call can dispatch (available: ${[...list].join(', ')})` } as any
      w.started.push({ how: 'call', subagentType: s.subagentType, prompt: s.prompt, model: s.model, agentId: 'a0' })
      return { model: String(s.model), agentId: 'a0' }
    })
    return started.deny === undefined ? { result: { status: 'async_launched', agentId: 'a0' } } : { deny: started.deny }
  })
  return { out, wentOn }
}

// the engine's report of a sub-agent's end, as the hooks module hands it to the types: whatever is due is delivered
async function ends(types: CardTypes, env: CardTypeEnv, r: Partial<Report> & { agentId: string }) {
  const due = types.onReport({ subagentType: TYPE, status: 'completed', text: 'All done.', ...r })
  if (due !== null) await env.deliver(due.to, due.text)
}

const settle = () => new Promise(r => setTimeout(r, 0))

describe("a sub-agent's type", () => {
  test("is named for its profile, card, gate and start and holds the base text, the instruction, then the brief system message, as its whole system prompt, at the call's effort", () => {
    expect(cardTypeName(BRIEF, 'l-1')).toBe('work-cp-200-l-1')
    expect(cardTypeName({ profile: 'gate-reviewer', card: 'CP-200', gate: 'code-architecture' }, 'l-7')).toBe('gate-reviewer-cp-200-code-architecture-l-7')
    const spec = cardTypeSpec({ ...BRIEF, systemMessage: 'Keep to the card.' }, 'l-1', CARD_TYPE_BASE, INSTRUCTION, 'high')
    expect(spec.name).toBe('work-cp-200-l-1')
    expect(spec.prompt).toBe(`${CARD_TYPE_BASE}\n\n${INSTRUCTION}\n\nKeep to the card.`)
    expect(cardTypeSpec({ ...BRIEF, systemMessage: '  ' }, 'l-1', CARD_TYPE_BASE, INSTRUCTION, 'high').prompt).toBe(`${CARD_TYPE_BASE}\n\n${INSTRUCTION}`)
    expect(spec.effort).toBe('high')
    // the model is the start's own, never the type's: a downgrade of a start's model by the usage guard stands
    expect(spec).not.toHaveProperty('model')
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
  // the regression test: on the released plugin the engine denied this start as naming no agent it can dispatch
  test('starts a sub-agent: the engine records one start of its type and the call is answered with it, not denied', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out, wentOn } = await agentCall(types, env, w, call())
    expect(out.deny).toBeUndefined()
    expect(w.started).toHaveLength(1)
    expect(w.started[0]).toMatchObject({ how: 'own', subagentType: TYPE })
    expect(out.result).toEqual(launchedAnswer('a1', 'build', brief()))
    // the engine never ran the call itself, which is what it would have denied
    expect(wentOn).toBe(0)
  })

  test("runs on a system prompt of the base text, the instruction, then the system message, with the message as its first message, the call's model and its effort", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call({ prompt: brief({ system_message: 'Keep to the card.' }), effort: 'xhigh' }))
    expect(w.reads).toEqual(['work CP-200'])
    expect(w.registered).toEqual([{ name: 'work-cp-200-l-1', description: expect.any(String), prompt: `${CARD_TYPE_BASE}\n\n${INSTRUCTION}\n\nKeep to the card.`, effort: 'xhigh' }])
    expect(w.started[0].prompt).toBe('Build acceptance item 95937.')
    expect(w.started[0].model).toBe('sonnet')
    // the hooks above the type's own see the brief itself, which the usage guard and the brief records read
    expect(w.seenPrompts).toEqual([brief({ system_message: 'Keep to the card.' })])
    expect(types.effortOf(TYPE)).toBe('xhigh')
    expect(types.effortOf('50arms:worker-sonnet-medium')).toBeNull()
  })

  test('with no message starts on the fixed first message, any profile is read for its card, and a gate is read with it', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call({ prompt: JSON.stringify({ profile: 'gate-designer', card: 'DX-8888' }) }))
    await agentCall(types, env, w, call({ prompt: JSON.stringify({ profile: 'gate-reviewer', card: 'DX-8888', gate: 'code-architecture' }) }))
    expect(w.reads).toEqual(['gate-designer DX-8888', 'gate-reviewer DX-8888 code-architecture'])
    expect(w.started.map(x => x.subagentType)).toEqual([nth(1, 'gate-designer-dx-8888'), nth(2, 'gate-reviewer-dx-8888-code-architecture')])
    expect(w.started[0].prompt).toBe(START_MESSAGE)
  })

  test('in the foreground answers the call only when the sub-agent ends, with its final text as the tool result', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, {}, {}, { background: false })
    let answered: any = null
    const running = agentCall(types, env, w, call()).then(r => (answered = r.out))
    await settle()
    expect(w.started).toHaveLength(1)
    expect(answered).toBeNull()
    await ends(types, env, { agentId: 'a1', text: 'The card is built.' })
    await running
    expect(answered.result).toEqual(completedAnswer('a1', 'The card is built.', brief(), 0))
    // a foreground start is answered, never told again as a report
    expect(w.delivered).toEqual([])
  })

  test('in the foreground, a sub-agent that failed or was stopped answers the call with that, naming what it had written', async () => {
    for (const status of ['failed', 'stopped'] as const) {
      const types = fresh()
      const { env, w } = worldOf(types, {}, {}, { background: false })
      const running = agentCall(types, env, w, call())
      await settle()
      await ends(types, env, { agentId: 'a1', status, text: 'Half way.' })
      expect((await running).out.deny).toBe(subAgentFailedReason('a1', status, 'Half way.'))
    }
  })

  test("in the background answers at once with the sub-agent's id, and tells the orchestrator its final text when it ends, once", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out } = await agentCall(types, env, w, call())
    expect(out.result.agentId).toBe('a1')
    expect(w.delivered).toEqual([])
    await ends(types, env, { agentId: 'a1', text: 'All done.' })
    expect(w.delivered).toEqual([{ to: undefined, text: reportNotice('build', 'a1', 'completed', 'All done.') }])
    // a resume of the sub-agent has a task of its own: the engine tells that report, the plugin does not
    await ends(types, env, { agentId: 'a1', text: 'Resumed.' })
    expect(w.delivered).toHaveLength(1)
  })

  test("a failed or stopped background sub-agent is told as such, and a start made from a sub-agent is told to that sub-agent and starts as its child", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call({ agentId: 'a77' }))
    expect(w.started[0].parentAgentId).toBe('a77')
    await ends(types, env, { agentId: 'a1', status: 'failed', text: '' })
    expect(w.delivered).toEqual([{ to: 'a77', text: reportNotice('build', 'a1', 'failed', '') }])
    expect(reportNotice('build', 'a1', 'stopped', 'x')).toContain('was stopped')
  })

  test("is hidden: the orchestrator's list never holds its type and no ordinary type is dropped, yet a resume of its sub-agent is offered and runs under its own type, with its own prompt", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call())
    expect(types.offered(TYPE, false)).toBe(false)
    await ends(types, env, { agentId: 'a1' })
    expect(types.offered(TYPE, false)).toBe(false)
    expect(types.offered(TYPE, true)).toBe(true)
    // a type that is no one's is left to the other offers
    for (const ordinary of ORDINARY) expect(types.offered(ordinary, false)).toBeNull()
    // a resume reaches the spawn hook and is never refused as an unknown type, nor given the brief's message again
    const resume = { tool_use_id: 'toolu_r', prompt: 'Carry on.', description: 'x', subagentType: TYPE, background: true, fork: false, resume: { agentId: 'a1' } } as any
    const passed: any[] = []
    await types.onSpawn(resume, async x => (passed.push(x), { model: 'm', agentId: 'a1' }))
    expect(passed).toEqual([resume])
  })

  test("is its own at each start: a later start of the same profile and card gets the instruction as it is then, and leaves the earlier sub-agent's prompt and its resume unchanged", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call({ prompt: brief({ system_message: 'A' }) }))
    await agentCall(types, env, w, call({ prompt: brief({ system_message: 'B' }) }))
    expect(w.reads).toEqual(['work CP-200', 'work CP-200'])
    expect(w.registered.map(s => [s.name, s.prompt.slice(-1)])).toEqual([['work-cp-200-l-1', 'A'], ['work-cp-200-l-2', 'B']])
    expect(w.started.map(x => x.subagentType)).toEqual([nth(1), nth(2)])
    expect(w.disposed).toEqual([])
    expect(types.offered(nth(1), true)).toBe(true)
  })

  test("two starts at once, of one profile and card or of different ones, each give their own sub-agent its own prompt and first message, neither waiting on the other nor answering with the other's result", async () => {
    const types = fresh()
    let release!: () => void
    const held = new Promise<void>(r => (release = r))
    let first = true
    const { env, w } = worldOf(types, {}, {}, { started: async () => (first ? ((first = false), await held, undefined) : undefined) })
    const a = agentCall(types, env, w, call({ tool_use_id: 'toolu_a', prompt: brief({ system_message: 'A', message: 'First.' }) }))
    await settle()
    const b = await agentCall(types, env, w, call({ tool_use_id: 'toolu_b', prompt: brief({ profile: 'gate-reviewer', system_message: 'B', message: 'Second.' }) }))
    expect(w.started).toHaveLength(1)
    expect(w.started[0]).toMatchObject({ subagentType: nth(2, 'gate-reviewer-cp-200'), prompt: 'Second.' })
    release()
    const answeredFirst = await a
    expect(w.started.map(x => [x.subagentType, x.prompt])).toEqual([[nth(2, 'gate-reviewer-cp-200'), 'Second.'], [nth(1), 'First.']])
    expect(answeredFirst.out.result.agentId).not.toBe(b.out.result.agentId)
    expect(w.registered.map(s => s.prompt.slice(-1))).toEqual(['A', 'B'])
  })

  test('a start after a reload of the plugin never takes the name of a type started before it', async () => {
    const one = fresh()
    const { env, w } = worldOf(one)
    await agentCall(one, env, w, call())
    const two = new CardTypes('m')
    const second = worldOf(two)
    await agentCall(two, second.env, second.w, call())
    expect([...w.registered, ...second.w.registered].map(s => s.name)).toEqual(['work-cp-200-l-1', 'work-cp-200-m-1'])
  })

  test('refuses a start that names no model or no effort before anything is read', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    expect((await agentCall(types, env, w, call({ model: undefined }))).out.deny).toBe(modelAndEffortReason(BRIEF, ['model']))
    expect((await agentCall(types, env, w, call({ effort: '' }))).out.deny).toBe(modelAndEffortReason(BRIEF, ['effort']))
    expect((await agentCall(types, env, w, call({ model: undefined, effort: undefined }))).out.deny).toBe(modelAndEffortReason(BRIEF, ['model', 'effort']))
    expect(w.reads).toEqual([])
    expect(w.started).toEqual([])
  })

  test('refuses a brief that cannot be read, with the reason: nothing is read and nothing starts', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out } = await agentCall(types, env, w, call({ prompt: brief({ card: 'nope' }) }))
    expect(out.deny).toBe(briefRefusedReason('"card" is not a card id (for example ABC-12)'))
    expect(w.reads).toEqual([])
    expect(w.started).toEqual([])
  })

  test('refuses an instruction that cannot be read (an unknown profile or card among the causes) with the reason: nothing is registered and nothing starts', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, { instruction: async () => Promise.reject(new Error('404 unknown profile')) })
    const { out } = await agentCall(types, env, w, call())
    expect(out.deny).toBe(instructionFailedReason(BRIEF, '404 unknown profile'))
    expect(w.registered).toEqual([])
    expect(w.started).toEqual([])
    expect(types.offered(TYPE, false)).toBeNull()
  })

  test('refuses a type the engine will not register, with the reason, and starts nothing', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, { register: async () => Promise.reject(new Error('the spec is refused')) })
    const { out } = await agentCall(types, env, w, call())
    expect(out.deny).toBe(registerFailedReason(BRIEF, 'the spec is refused'))
    expect(w.started).toEqual([])
  })

  test("refuses a start the engine cannot make, naming the cause, and one a spawn hook refuses (the usage guard, the worktree check) with that hook's own words, leaving no start of its type", async () => {
    const throwing = fresh()
    const t = worldOf(throwing, { start: async () => Promise.reject(new Error('the engine is full')) })
    expect((await agentCall(throwing, t.env, t.w, call())).out.deny).toBe(startFailedReason(BRIEF, 'the engine is full'))
    const refusing = fresh()
    const r = worldOf(refusing, {}, {}, { started: async () => ({ deny: 'Usage pacing refused this start.' }) })
    expect((await agentCall(refusing, r.env, r.w, call())).out.deny).toBe('Usage pacing refused this start.')
    expect(r.w.started).toEqual([])
    expect(refusing.effortOf(TYPE)).toBeNull()
  })

  test('refuses with the cause when its Agent call hook failed, and an ordinary call goes on', async () => {
    const types = fresh()
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), { ok: true })
    expect((await types.onAgentCallFailed(call(), { kind: 'throw', message: 'register blew up' }, next)).deny).toBe(typeCallFailedReason(BRIEF, 'register blew up'))
    expect((await types.onAgentCallFailed(call(), { kind: 'timeout' }, next)).deny).toBe(typeCallFailedReason(BRIEF, 'it ran past its budget'))
    expect((await types.onAgentCallFailed(call({ prompt: 'profile: work' }), { kind: 'throw', message: 'x' }, next)).deny).toBe(briefRefusedReason('the brief is written as YAML, and the plugin reads a JSON object'))
    expect(passed).toEqual([])
    const other = call({ prompt: 'Look around.' })
    expect(await types.onAgentCallFailed(other, { kind: 'throw', message: 'x' }, next)).toEqual({ ok: true })
    expect(passed).toEqual([other])
  })

  test("refuses its own spawn when the spawn hook failed, never starting it on the brief as its first message; any other spawn goes on", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call())
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), { model: 'm', agentId: 'a9' })
    const spawn = (subagentType: string, prompt: string) => ({ tool_use_id: 't1', prompt, description: 'x', subagentType, background: true, fork: false }) as any
    expect((await types.onSpawnFailed(spawn(TYPE, brief()), next)).deny).toBe(typeFailedReason(BRIEF))
    expect(passed).toEqual([])
    expect(await types.onSpawnFailed(spawn('Explore', 'Look around.'), next)).toEqual({ model: 'm', agentId: 'a9' })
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

  test("a fork of a structured brief is the engine's to answer: the Agent call goes on untouched", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const e = call({ subagent_type: 'fork' })
    const passed: any[] = []
    expect(await types.onAgentCall(env, e, async x => (passed.push(x), { deny: 'the engine refused the fork' }))).toEqual({ deny: 'the engine refused the fork' })
    expect(passed).toEqual([e])
    expect(w.reads).toEqual([])
  })

  test('goes on untouched and reads nothing: plain text, a profile and card first line, JSON with no profile', async () => {
    const cases = [call({ prompt: 'Build it.' }), call({ prompt: 'gate-reviewer CP-200 code-architecture' }), call({ prompt: 'work CP-200' }), call({ prompt: '{"card": "CP-200"}' }), call({ prompt: 'Look around.', subagent_type: 'Explore', model: undefined, effort: undefined })]
    for (const e of cases) {
      const types = fresh()
      const { env, w } = worldOf(types)
      const passed: any[] = []
      const out = await types.onAgentCall(env, e, async x => (passed.push(x), { ok: true }))
      expect(out).toEqual({ ok: true })
      expect(passed).toEqual([e])
      expect(w.reads).toEqual([])
      expect(w.registered).toEqual([])
      expect(w.started).toEqual([])
    }
  })

  test('its spawn, and a report of a sub-agent the plugin did not start, go on unchanged and tell nothing', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call())
    const spawn = { tool_use_id: 't1', prompt: 'Look around.', description: 'x', subagentType: 'Explore', background: false, fork: false } as any
    const passed: any[] = []
    await types.onSpawn(spawn, async x => (passed.push(x), { model: 'm', agentId: 'a1' }))
    expect(passed).toEqual([spawn])
    expect(types.onReport({ agentId: 'a5', subagentType: 'Explore', status: 'completed', text: 'x' })).toBeNull()
  })
})

describe('the types a session holds', () => {
  const build = async (types: CardTypes, env: CardTypeEnv, w: World, card: string, profile = 'work') => agentCall(types, env, w, call({ prompt: brief({ card, profile }) }))

  test('a new registration removes the types of Done and Cancelled cards, each card read once, and keeps the others', async () => {
    const types = fresh()
    const status: Record<string, string> = { 'CP-1': 'In Progress', 'CP-2': 'In Progress', 'CP-3': 'In Progress' }
    const { env, w } = worldOf(types, {}, status)
    for (const card of ['CP-1', 'CP-2', 'CP-3']) await build(types, env, w, card)
    await build(types, env, w, 'CP-1', 'gate-reviewer')
    expect(w.disposed).toEqual([])
    status['CP-1'] = 'Done'
    status['CP-2'] = 'Cancelled'
    w.statusReads.length = 0
    await build(types, env, w, 'CP-200')
    expect(new Set(w.disposed)).toEqual(new Set([nth(1, 'work-cp-1'), nth(4, 'gate-reviewer-cp-1'), nth(2, 'work-cp-2')]))
    expect(w.statusReads).toEqual(['CP-1', 'CP-2', 'CP-3'])
    expect(types.offered(nth(1, 'work-cp-1'), true)).toBeNull()
    expect(types.offered(nth(2, 'work-cp-2'), true)).toBeNull()
    expect(types.offered(nth(3, 'work-cp-3'), true)).toBe(true)
  })

  test("a registration for a card keeps that card's other types whatever its status", async () => {
    const types = fresh()
    const { env, w } = worldOf(types, {}, { 'CP-1': 'Done' })
    await build(types, env, w, 'CP-1')
    await build(types, env, w, 'CP-1', 'gate-reviewer')
    expect(w.disposed).toEqual([])
    expect(w.statusReads).toEqual([])
  })

  test('a finished card whose status cannot be read keeps its type, and the fault is told; the start goes on', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, {}, { 'CP-1': 'In Progress' })
    await build(types, env, w, 'CP-1')
    const failing = { ...env, statusOf: async () => Promise.reject(new Error('boom 500')) }
    const { out } = await agentCall(types, failing, w, call())
    expect(out.deny).toBeUndefined()
    expect(w.warned).toEqual(['The agent type of card CP-1 was kept: its status could not be read (boom 500).'])
    expect(types.offered(nth(1, 'work-cp-1'), true)).toBe(true)
  })

  test('a finished card whose type the engine fails to drop keeps it hidden, the fault is told, and the start goes on', async () => {
    const types = fresh()
    const status: Record<string, string> = { 'CP-1': 'In Progress' }
    const { env, w } = worldOf(types, {}, status)
    let failing = true
    const failDrop: CardTypeEnv = {
      ...env,
      register: async spec => {
        const agent = `50arms:${spec.name}`
        w.known.add(agent)
        return { agent, dispose: async () => (failing && agent === nth(1, 'work-cp-1') ? Promise.reject(new Error('engine busy')) : void w.disposed.push(agent)) }
      },
    }
    await build(types, failDrop, w, 'CP-1')
    status['CP-1'] = 'Done'
    const { out } = await agentCall(types, failDrop, w, call())
    expect(out.deny).toBeUndefined()
    expect(w.started.at(-1)?.subagentType).toBe(nth(2))
    expect(w.warned).toEqual(['The agent type of finished card CP-1 was kept: the engine could not drop it (engine busy).'])
    // still held and still hidden from the list; dropped by the next registration once the engine can
    expect(types.offered(nth(1, 'work-cp-1'), false)).toBe(false)
    failing = false
    await agentCall(types, failDrop, w, call())
    expect(w.disposed).toEqual([nth(1, 'work-cp-1')])
    expect(types.offered(nth(1, 'work-cp-1'), false)).toBeNull()
  })

  test('every type ends with the session', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, {}, { 'CP-1': 'In Progress' })
    await build(types, env, w, 'CP-1')
    await build(types, env, w, 'CP-200')
    await types.endAll()
    expect(new Set(w.disposed)).toEqual(new Set([nth(1, 'work-cp-1'), nth(2)]))
    expect(types.offered(nth(2), true)).toBeNull()
  })
})
