import "./run-tests-with-npm-test.generated"
// a sub-agent whose brief is a JSON object naming an agent profile and one target (a card and a gate reviewer's gate, a plan, a behavior policy or group, the behavior library) starts as its start's
// own agent type, registered in the engine's memory, whose system prompt is the plugin's base text, the profile's instruction for the target and the brief's system message, whose tools are the
// role's as the instruction answers them, and whose effort is the call's. The engine fixes the list of types an Agent call
// may start before the call's hook runs, so a type made in the hook is never in it: the hook starts the sub-agent itself and answers the call. The fake engine below holds that rule and nothing
// else: its list of startable types is built when the Agent call begins, from its ordinary types and the registered types still offered; a start the engine runs for a call is denied for a type
// outside it; the plugin's own start is checked against no list. The tests read outcomes (what started, with what system prompt and first message, what the call answered, what the orchestrator was told).
import { describe, expect, test as baseTest } from 'claude-code/testing'

import { CARD_TYPE_BASE } from '../hooks/bundle/floor'
import { CardTypes, START_MESSAGE, SUB_AGENT_START_REASON, briefOf, briefRefusedReason, cardTypeName, gradeUnsetReason, cardTypeSpec, completedAnswer, instructionFailedReason, instructionQuery, isolationRefusedReason, launchedAnswer, modelAndEffortReason, ownHandbackEnded, ownHandbackStarted, ownReportReceived, ownReportSettled, ownReportsOwed, ownStartRecorded, registerFailedReason, reportNotice, resumedRun, retiredBriefReason, startFailedReason, subAgentFailedReason, toolsFailedReason, toolsOf, typeCallFailedReason, typeFailedReason, type Brief, type CardTypeEnv, type CardTypeSpec, type Report, type Started, waitingNotice } from '../hooks/builder/card-type'
import { test, SURFACES, dashboard, finishes, makeTest, startSession } from './plan-kit'

// the type of a fresh session's first start (the load tag is `l`), and its n-th
const TYPE = '50arms:work-cp-200-l-1'
const nth = (n: number, name = 'work-cp-200') => `50arms:${name}-l-${n}`
const INSTRUCTION = '# The mantra\n\nThe role and the card behavior policies at pin number 1.'
const BRIEF: Brief = { profile: 'work', target: { kind: 'card', id: 'CP-200' } }
// the model and effort the instruction names for the role
const HINTS = { name: 'high', model: 'opus', effort: 'medium' }
// the role's tools as the instruction route answers them, and as the type takes them in an operator session (the plugin's own platform server)
const TOOLS_ANSWER = { builtin: ['Bash', 'Read', 'Edit', 'Task'], platform: ['50arms_api', 'docs_read'] }
const TOOLS = ['Bash', 'PowerShell', 'Read', 'Edit', 'Agent', 'mcp__plugin_50arms_platform__50arms_api', 'mcp__plugin_50arms_platform__docs_read', 'mcp__Claude_Browser__*']
const fresh = () => new CardTypes('l')
// CP-315: the engine's answer to `$.agent.register` as measured on claude 2.1.345 (EV-1340): `agent` is its one own enumerable key, and `dispose` is a function it carries that a copy of its keys loses
const engineHandle = (agent: string, dispose: () => Promise<void>) => Object.defineProperty({ agent }, 'dispose', { value: dispose, enumerable: false }) as { agent: string; dispose: () => Promise<void> }
const brief = (over: Record<string, unknown> = {}) => JSON.stringify({ profile: 'work', card: 'CP-200', message: 'Build acceptance item 95937.', ...over })
const call = (over: Record<string, unknown> = {}) => ({ tool_use_id: 'toolu_1', subagent_type: 'general-purpose', prompt: brief(), description: 'build', model: 'sonnet', effort: 'medium', ...over })
const ORDINARY = ['general-purpose', 'Explore']

type World = {
  registered: CardTypeSpec[]
  disposed: string[]
  reads: string[]
  statusReads: string[]
  warned: string[]
  // each start the engine ran, as its spawn hooks left it: the model's own call that went on (`call`), or the plugin's own start (`own`)
  started: { how: 'call' | 'own'; subagentType: string; prompt: string; model: string | undefined; name?: string; agentId: string }[]
  // the spawns' prompts as the spawn hooks above the type's own hook saw them
  seenPrompts: string[]
  known: Set<string>
  // the start name each instruction read named, and what 50 Arms was told of each: the sub-agent it became, or null (given up)
  startNames: string[]
  ended: [string, string | null][]
}

// the fake engine and its environment: `background` is what the engine does with a sub-agent, `started` what its own start answers instead of starting (undefined: it starts)
function worldOf(types: CardTypes, over: Partial<CardTypeEnv> = {}, status: Record<string, string> = {}, opts: { background?: boolean; started?: () => Promise<Started | undefined> } = {}) {
  const w: World = { registered: [], disposed: [], reads: [], statusReads: [], warned: [], started: [], seenPrompts: [], known: new Set(), startNames: [], ended: [] }
  let n = 0
  const env: CardTypeEnv = {
    instruction: async (profile, query, startName) => (w.startNames.push(startName), w.reads.push([profile, ...Object.entries(query).map(([k, v]) => `${k}=${v}`)].join(' ')), { instruction: INSTRUCTION, tools: TOOLS_ANSWER, hints: HINTS }),
    endStartName: (startName, agentId) => void w.ended.push([startName, agentId]),
    server: async () => 'plugin:50arms:platform',
    baseText: () => CARD_TYPE_BASE,
    register: async spec => {
      w.registered.push(spec)
      const agent = `50arms:${spec.name}`
      w.known.add(agent)
      return engineHandle(agent, async () => void w.disposed.push(agent))
    },
    statusOf: async card => {
      w.statusReads.push(card)
      if (status[card] === undefined) throw new Error('boom 500')
      return status[card]
    },
    warn: text => void w.warned.push(text),
    designerCheck: async () => null,
    inFiftyArmsSession: async () => true,
    // the plugin's own start: it raises the spawn hooks like any spawn, and the engine checks its type against no list
    start: async input => {
      const answered = await opts.started?.()
      if (answered !== undefined) return answered
      n += 1
      const spawn = { ...input, tool_use_id: `toolu_plugin_${n}`, fork: false, parentModel: 'opus' } as any
      const out: any = await types.onSpawn(spawn, async s => {
        if (!w.known.has(s.subagentType)) return { deny: 'the engine knows no such type' } as any
        w.seenPrompts.push(input.prompt)
        w.started.push({ how: 'own', subagentType: s.subagentType, prompt: s.prompt, model: s.model, ...(s.name === undefined ? {} : { name: s.name }), agentId: `a${n}` })
        return { model: String(s.model), agentId: `a${n}` }
      })
      return out.deny !== undefined ? { deny: out.deny } : {}
    },
    isBackground: async () => opts.background ?? true,
    wait: run => run,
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

// the engine's report of a sub-agent's end, as the hooks module hands it to the types (it answers a foreground start's call)
async function ends(types: CardTypes, _env: CardTypeEnv, r: Partial<Report> & { agentId: string }) {
  types.onReport({ subagentType: TYPE, status: 'completed', text: 'All done.', ...r })
}

const settle = () => new Promise(r => setTimeout(r, 0))

describe("a sub-agent's type", () => {
  test("is named for its profile, card, gate and start and holds the base text, the instruction, then the brief system message, as its whole system prompt, at the call's effort", () => {
    expect(cardTypeName(BRIEF, 'l-1')).toBe('work-cp-200-l-1')
    expect(cardTypeName({ ...BRIEF, profile: 'gate-reviewer', gate: 'code-architecture' }, 'l-7')).toBe('gate-reviewer-cp-200-code-architecture-l-7')
    const spec = cardTypeSpec({ ...BRIEF, systemMessage: 'Keep to the card.' }, 'l-1', CARD_TYPE_BASE, INSTRUCTION, TOOLS, 'high')
    expect(spec.name).toBe('work-cp-200-l-1')
    expect(spec.prompt).toBe(`${CARD_TYPE_BASE}\n\n${INSTRUCTION}\n\nKeep to the card.`)
    expect(cardTypeSpec({ ...BRIEF, systemMessage: '  ' }, 'l-1', CARD_TYPE_BASE, INSTRUCTION, TOOLS, 'high').prompt).toBe(`${CARD_TYPE_BASE}\n\n${INSTRUCTION}`)
    expect(spec.effort).toBe('high')
    expect(spec.tools).toEqual(TOOLS)
    expect(spec.description).toBe('A work sub-agent of card CP-200, started by the plugin for its orchestrator.')
    // the model is the start's own, never the type's
    expect(spec).not.toHaveProperty('model')
  })

  test('of a target that is no card is named for its ref (the behavior library as library) and describes it', () => {
    const of = (target: Brief['target']): Brief => ({ profile: 'policy-writer', target })
    expect(cardTypeName(of({ kind: 'plan', id: 'PLAN-12' }), 'l-1')).toBe('policy-writer-plan-12-l-1')
    expect(cardTypeName(of({ kind: 'behavior_policy', id: 'BPC-3' }), 'l-2')).toBe('policy-writer-bpc-3-l-2')
    expect(cardTypeName(of({ kind: 'behavior_group', id: 'BPG-4' }), 'l-3')).toBe('policy-writer-bpg-4-l-3')
    expect(cardTypeName(of({ kind: 'behavior_library' }), 'l-4')).toBe('policy-writer-library-l-4')
    expect(cardTypeSpec(of({ kind: 'behavior_group', id: 'BPG-4' }), 'l-3', CARD_TYPE_BASE, INSTRUCTION, TOOLS, 'high').description).toBe('A policy-writer sub-agent of behavior group BPG-4, started by the plugin for its orchestrator.')
    expect(cardTypeSpec(of({ kind: 'behavior_library' }), 'l-4', CARD_TYPE_BASE, INSTRUCTION, TOOLS, 'high').description).toBe('A policy-writer sub-agent of the behavior library, started by the plugin for its orchestrator.')
  })
})

describe("a role's tools", () => {
  test("are its built-in tools by this session's names (Task is Agent, Bash brings PowerShell), its platform tools named for the session's own server, and the browser pane", () => {
    expect(toolsOf(TOOLS_ANSWER, 'plugin:50arms:platform')).toEqual({ tools: TOOLS })
    // a dispatched agent's dashboard server is `platform`
    expect(toolsOf(TOOLS_ANSWER, 'platform')).toEqual({ tools: ['Bash', 'PowerShell', 'Read', 'Edit', 'Agent', 'mcp__platform__50arms_api', 'mcp__platform__docs_read', 'mcp__Claude_Browser__*'] })
    // no Bash, no PowerShell; a name given twice is held once; a role with no tools of its own still has the browser pane
    expect(toolsOf({ builtin: ['Read', 'Agent', 'Task', 'Read'], platform: [] }, 'platform')).toEqual({ tools: ['Read', 'Agent', 'mcp__Claude_Browser__*'] })
    expect(toolsOf({ builtin: [], platform: [] }, 'platform')).toEqual({ tools: ['mcp__Claude_Browser__*'] })
  })

  test('that are not answered, or answered malformed, are refused with the cause: never every tool in their place', () => {
    const why = (raw: unknown) => (toolsOf(raw, 'platform') as { refuse: string }).refuse
    expect(why(undefined)).toBe('the answer carried no "tools": the 50 Arms dashboard is older than this plugin')
    expect(why(null)).toContain('older than this plugin')
    expect(why(['Bash'])).toBe('the answer\'s "tools" is not an object of "builtin" and "platform" tool names')
    expect(why('Bash')).toContain('is not an object')
    expect(why({ builtin: ['Bash'] })).toBe('the answer\'s "tools" has no "platform" list')
    expect(why({ platform: [] })).toBe('the answer\'s "tools" has no "builtin" list')
    expect(why({ builtin: ['Bash', 7], platform: [] })).toBe('the answer\'s "tools.builtin" holds 7, which is no tool name')
    expect(why({ builtin: ['mcp__x__y'], platform: [] })).toContain('"tools.builtin" holds "mcp__x__y"')
    expect(why({ builtin: [], platform: ['mcp__platform__docs_read'] })).toContain('"tools.platform" holds "mcp__platform__docs_read"')
  })
})

describe('a brief', () => {
  test('is a JSON object holding a profile and a card, with a gate, a system message and a message that may be left out', () => {
    expect(briefOf(brief())).toEqual({ brief: { profile: 'work', target: { kind: 'card', id: 'CP-200' }, gate: undefined, systemMessage: undefined, message: 'Build acceptance item 95937.' } })
    expect(briefOf(`  ${brief({ profile: 'gate-reviewer', card: 'DX-8888', gate: 'code-quality', system_message: 'Kept.', message: undefined })}\n`)).toEqual({ brief: { profile: 'gate-reviewer', target: { kind: 'card', id: 'DX-8888' }, gate: 'code-quality', systemMessage: 'Kept.', message: undefined } })
  })

  test('names exactly one target: a card, a plan, a behavior policy, a behavior group or the behavior library', () => {
    const target = (over: Record<string, unknown>) => (briefOf(JSON.stringify({ profile: 'policy-writer', ...over })) as { brief: Brief }).brief.target
    expect(target({ plan: 'PLAN-12' })).toEqual({ kind: 'plan', id: 'PLAN-12' })
    expect(target({ behavior_policy: 'BP-3' })).toEqual({ kind: 'behavior_policy', id: 'BP-3' })
    expect(target({ behavior_policy: 'BPC-3' })).toEqual({ kind: 'behavior_policy', id: 'BPC-3' })
    expect(target({ behavior_group: 'BPG-4' })).toEqual({ kind: 'behavior_group', id: 'BPG-4' })
    expect(target({ behavior_group: 'BPGC-4' })).toEqual({ kind: 'behavior_group', id: 'BPGC-4' })
    expect(target({ behavior_library: true })).toEqual({ kind: 'behavior_library' })
  })

  test('asks the instruction route for its target (a plan by its number alone) and a gate reviewer for its gate', () => {
    const query = (over: Record<string, unknown>) => instructionQuery((briefOf(JSON.stringify({ profile: 'work', ...over })) as { brief: Brief }).brief)
    expect(query({ card: 'CP-200' })).toEqual({ card: 'CP-200' })
    expect(query({ card: 'CP-200', gate: 'code-quality' })).toEqual({ card: 'CP-200', gate: 'code-quality' })
    expect(query({ plan: 'PLAN-12' })).toEqual({ plan: '12' })
    expect(query({ behavior_policy: 'BPC-3' })).toEqual({ behavior_policy: 'BPC-3' })
    expect(query({ behavior_group: 'BPG-4' })).toEqual({ behavior_group: 'BPG-4' })
    expect(query({ behavior_library: true })).toEqual({ behavior_library: 'true' })
  })

  test('that is plain text, or JSON naming no profile, is an ordinary brief', () => {
    for (const prompt of ['Build acceptance item 95937.', 'Review CP-200', 'work on CP-200 now', 'work CP-200 Code', 'work library code-quality', 'work card CP-200', 'Look around.\nwork CP-200', '', '{not json at all', '{"a": 1}', '[1, 2]', '{"card": "CP-1"}', 7, undefined]) expect(briefOf(prompt)).toBeNull()
  })

  test('in the retired plain-text form (its first line a profile and a target, a card with its gate) is refused with the JSON form that says the same', () => {
    const retired = (prompt: string) => (briefOf(prompt) as { retired: { line: string; form: string } }).retired
    expect(retired('work CP-200')).toEqual({ line: 'work CP-200', form: '{"profile": "work", "card": "CP-200", "message": "<the rest of the brief>"}' })
    expect(retired('  gate-reviewer DX-8888 code-architecture\r\nReview it.')).toEqual({ line: 'gate-reviewer DX-8888 code-architecture', form: '{"profile": "gate-reviewer", "card": "DX-8888", "gate": "code-architecture", "message": "<the rest of the brief>"}' })
    expect(retired('gate-designer CP-200\n\nDraw it.').form).toBe('{"profile": "gate-designer", "card": "CP-200", "message": "<the rest of the brief>"}')
    expect(retired('planner PLAN-12').form).toBe('{"profile": "planner", "plan": "PLAN-12", "message": "<the rest of the brief>"}')
    expect(retired('policy-writer BP-3').form).toBe('{"profile": "policy-writer", "behavior_policy": "BP-3", "message": "<the rest of the brief>"}')
    expect(retired('policy-writer BPC-3').form).toBe('{"profile": "policy-writer", "behavior_policy": "BPC-3", "message": "<the rest of the brief>"}')
    expect(retired('policy-writer BPG-4').form).toBe('{"profile": "policy-writer", "behavior_group": "BPG-4", "message": "<the rest of the brief>"}')
    expect(retired('policy-writer BPGC-4').form).toBe('{"profile": "policy-writer", "behavior_group": "BPGC-4", "message": "<the rest of the brief>"}')
    expect(retired('policy-writer library').form).toBe('{"profile": "policy-writer", "behavior_library": true, "message": "<the rest of the brief>"}')
  })

  test('that names a profile but cannot be read is refused with its reason', () => {
    const why = (prompt: string) => (briefOf(prompt) as { refuse: string }).refuse
    expect(why('profile: work\ncard: CP-200')).toContain('YAML')
    expect(why('{"profile": "work", "card": ')).toContain('not valid JSON')
    expect(why(brief({ card: undefined }))).toBe('the brief names no target: it names exactly one of card, plan, behavior_policy, behavior_group, behavior_library')
    expect(why(brief({ plan: 'PLAN-1' }))).toBe('the brief names card and plan: it names exactly one target')
    expect(why(brief({ card: undefined, plan: 'PLAN-1', behavior_library: true }))).toBe('the brief names plan and behavior_library: it names exactly one target')
    expect(why(brief({ card: undefined, plan: '12' }))).toContain('"plan" is not a plan ref')
    expect(why(brief({ card: undefined, behavior_policy: 'BPG-1' }))).toContain('"behavior_policy" is not a behavior policy ref')
    expect(why(brief({ card: undefined, behavior_group: 'BP-1' }))).toContain('"behavior_group" is not a behavior group ref')
    expect(why(brief({ card: undefined, behavior_library: 'yes' }))).toBe('"behavior_library" is not true')
    expect(why(brief({ card: undefined, plan: 'PLAN-1', gate: 'code-quality' }))).toBe('"gate" is given only with "card" (a gate reviewer\'s start)')
    expect(why(brief({ profile: 'Work' }))).toContain('"profile" is not the name')
    expect(why(brief({ profile: 7 }))).toContain('"profile" is not the name')
    expect(why(brief({ gate: 'Code Quality' }))).toContain('"gate" is not the name of a quality gate')
    expect(why(brief({ gate: 7 }))).toContain('"gate" is not the name of a quality gate')
    expect(why(brief({ message: 7 }))).toContain('"message" is not text')
    expect(why(brief({ system_message: ['x'] }))).toContain('"system_message" is not text')
    expect(why(brief({ model: 'opus' }))).toContain('has no field "model"')
  })
})

// CP-337: the card ids 50 Arms accepts, and so the ones a brief may name
describe('the card a structured brief names', () => {
  test('is any card id 50 Arms accepts, a Job card and an imported card included', () => {
    const ids = ['CP-200', 'A1-7', 'JOB-DX-10476', 'DX-1-IMPORT', 'DX-1-IMPORTED-3', 'JOB-DX-5-IMPORT-2']
    expect(ids.map(id => briefOf(brief({ card: id })))).toMatchObject(ids.map(id => ({ brief: { target: { kind: 'card', id } } })))
  })

  test('is refused when 50 Arms accepts no such card id', () => {
    const ids = ['cp-200', 'job-dx-5', 'JOB-DX', 'JOB-JOB-DX-5', 'DX-1-FOO', 'DX-1 ', 'card/DX-1']
    expect(ids.map(id => briefOf(brief({ card: id })))).toEqual(ids.map(() => ({ refuse: '"card" is not a card id (for example ABC-12)' })))
  })
})

describe('a start with a structured brief', () => {
  // CP-337
  test("that names a Job card starts the sub-agent with the Job card's instruction in its system prompt", async () => {
    const types = fresh()
    const { env, w } = worldOf(types, { instruction: async (_profile, query) => ({ instruction: `The card ${query.card}.`, tools: TOOLS_ANSWER, hints: HINTS }) })
    const { out } = await agentCall(types, env, w, call({ prompt: brief({ card: 'JOB-DX-10476' }) }))
    expect(out.deny).toBeUndefined()
    expect(w.started.map(s => s.subagentType)).toEqual([nth(1, 'work-job-dx-10476')])
    expect(w.registered[0].prompt).toContain('The card JOB-DX-10476.')
  })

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
    expect(w.reads).toEqual(['work card=CP-200'])
    expect(w.registered).toEqual([{ name: 'work-cp-200-l-1', description: expect.any(String), prompt: `${CARD_TYPE_BASE}\n\n${INSTRUCTION}\n\nKeep to the card.`, tools: TOOLS, effort: 'xhigh' }])
    expect(w.started[0].prompt).toBe('Build acceptance item 95937.')
    expect(w.started[0].model).toBe('sonnet')
    // the hooks above the type's own see the brief itself, which the usage guard and the brief records read
    expect(w.seenPrompts).toEqual([brief({ system_message: 'Keep to the card.' })])
  })

  // CP-312: the designer floor is judged on the model's own call, the one place its effort is, before the type is registered; the start then runs as a type carrying that effort. It is judged against
  // the hints of the one instruction read for the start (CP-434)
  test("is judged by the designer check on the model's own call, against the hints of the instruction read for it: a refusal registers and starts nothing; a pass starts a type at the call's effort", async () => {
    const types = fresh()
    const judged: unknown[] = []
    const { env, w } = worldOf(types, { designerCheck: async (c, hints) => (judged.push([c, hints]), c.effort === 'low' ? { deny: 'below the floor' } : null) })
    const design = brief({ profile: 'gate-designer' })
    const low = call({ prompt: design, model: 'opus', effort: 'low' })
    expect((await agentCall(types, env, w, low)).out).toEqual({ deny: 'below the floor' })
    expect(judged).toEqual([[low, HINTS]])
    expect(w.reads).toEqual(['gate-designer card=CP-200'])
    expect(w.registered).toEqual([])
    expect(w.started).toEqual([])
    const medium = call({ prompt: design, model: 'opus', effort: 'medium' })
    expect((await agentCall(types, env, w, medium)).out.deny).toBeUndefined()
    expect(judged).toEqual([[low, HINTS], [medium, HINTS]])
    expect(w.registered.map(s => s.effort)).toEqual(['medium'])
    expect(w.started.map(s => [s.subagentType, s.model])).toEqual([[nth(2, 'gate-designer-cp-200'), 'opus']])
    expect(types.isOwnStart(nth(2, 'gate-designer-cp-200'))).toBe(true)
    expect(types.isOwnStart('general-purpose')).toBe(false)
  })

  test('with no message starts on the fixed first message, any profile is read for its card, and a gate is read with it', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call({ prompt: JSON.stringify({ profile: 'gate-designer', card: 'DX-8888' }) }))
    await agentCall(types, env, w, call({ prompt: JSON.stringify({ profile: 'gate-reviewer', card: 'DX-8888', gate: 'code-architecture' }) }))
    expect(w.reads).toEqual(['gate-designer card=DX-8888', 'gate-reviewer card=DX-8888 gate=code-architecture'])
    expect(w.started.map(x => x.subagentType)).toEqual([nth(1, 'gate-designer-dx-8888'), nth(2, 'gate-reviewer-dx-8888-code-architecture')])
    expect(w.started[0].prompt).toBe(START_MESSAGE)
  })

  test("CP-360: the plugin's own start asks the engine to run the sub-agent in the background exactly when the session runs its sub-agents there", async () => {
    for (const background of [true, false]) {
      const types = fresh()
      const { env, w } = worldOf(types, {}, {}, { background })
      const asked: boolean[] = []
      const seen: CardTypeEnv = { ...env, start: input => (asked.push((input as { background?: unknown }).background === true), env.start(input)) }
      const running = agentCall(types, seen, w, call())
      await settle()
      if (!background) await ends(types, seen, { agentId: 'a1' })
      await running
      expect(asked).toEqual([background])
    }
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
    // a foreground start has reported, so its spawn owes nothing more for it
    expect(types.ownStart({ subagentType: TYPE, fork: false } as any)).toBeNull()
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

  test("in the background answers at once with the sub-agent's id, and the plugin owes its final text to the main conversation", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out } = await agentCall(types, env, w, call())
    expect(out.result.agentId).toBe('a1')
    expect(types.ownStart({ subagentType: TYPE, fork: false } as any)).toEqual({ to: null, description: 'build', deliver: true })
    // a start of another type, a fork and a resume are no start of the plugin's own
    expect(types.ownStart({ subagentType: 'Explore', fork: false } as any)).toBeNull()
    expect(types.ownStart({ subagentType: TYPE, fork: true } as any)).toBeNull()
    expect(types.ownStart({ subagentType: TYPE, fork: false, resume: { agentId: 'a1' } } as any)).toBeNull()
  })

  test("carries the call's name to the start, and refuses an isolation, which a start of the plugin's own cannot take, before anything is read", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call({ name: 'builder' }))
    expect(w.started[0]).toMatchObject({ name: 'builder' })
    await agentCall(types, env, w, call())
    expect(w.started[1]).not.toHaveProperty('name')
    const reads = w.reads.length
    for (const isolation of ['worktree', 'remote']) expect((await agentCall(types, env, w, call({ isolation }))).out.deny).toBe(isolationRefusedReason(BRIEF, isolation))
    expect(w.reads).toHaveLength(reads)
    expect(w.started).toHaveLength(2)
  })

  test('CP-453: made by a sub-agent is refused, whether or not its brief can be read, saying who can make it: nothing is read, registered or started', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const unreadable = JSON.stringify({ profile: 'work' })
    for (const over of [{}, { prompt: unreadable }, { prompt: 'work CP-200' }, { model: undefined }]) {
      expect(await agentCall(types, env, w, call({ agentId: 'a77', ...over }))).toEqual({ out: { deny: SUB_AGENT_START_REASON }, wentOn: 0 })
    }
    expect([w.reads, w.registered, w.started]).toEqual([[], [], []])
  })

  test("CP-453: a sub-agent's ordinary start goes on untouched", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { wentOn } = await agentCall(types, env, w, call({ agentId: 'a77', prompt: 'Find the callers of the search box.', subagent_type: 'Explore' }))
    expect(wentOn).toBe(1)
    expect(w.started).toMatchObject([{ how: 'call', subagentType: 'Explore' }])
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

  // the orchestrator's instructions list the types it is offered: a type registered per start must never join them, or they would grow at every start
  test("of any target is never offered to the orchestrator, however many starts there are; only a resume of its sub-agent is", async () => {
    const types = fresh()
    const { env, w } = worldOf(types, {}, { 'CP-1': 'In Progress' })
    const briefs = [brief(), brief({ card: 'CP-1', profile: 'gate-reviewer', gate: 'code-quality' }), JSON.stringify({ profile: 'planner', plan: 'PLAN-12' }), JSON.stringify({ profile: 'policy-writer', behavior_policy: 'BP-3' }), JSON.stringify({ profile: 'policy-writer', behavior_group: 'BPGC-4' }), JSON.stringify({ profile: 'policy-writer', behavior_library: true })]
    for (const prompt of briefs) await agentCall(types, env, w, call({ prompt }))
    expect(w.known.size).toBe(briefs.length)
    for (const type of w.known) {
      expect(types.offered(type, false)).toBe(false)
      expect(types.offered(type, true)).toBe(true)
    }
    // what a later call is offered is the ordinary types alone
    const list = [...ORDINARY, ...[...w.known].filter(t => types.offered(t, false) !== false)]
    expect(list).toEqual(ORDINARY)
  })

  test("is its own at each start: a later start of the same profile and card gets the instruction as it is then, and leaves the earlier sub-agent's prompt and its resume unchanged", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call({ prompt: brief({ system_message: 'A' }) }))
    await agentCall(types, env, w, call({ prompt: brief({ system_message: 'B' }) }))
    expect(w.reads).toEqual(['work card=CP-200', 'work card=CP-200'])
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

  test('refuses an Explore call that names neither model nor effort, naming both, before anything starts', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out, wentOn } = await agentCall(types, env, w, call({ subagent_type: 'Explore', prompt: 'Find where the clock is read.', model: undefined, effort: undefined }))
    expect(out.deny).toBe(gradeUnsetReason(['model', 'effort']))
    expect(wentOn).toBe(0)
    expect(w.started).toEqual([])
  })

  test('refuses a general-purpose call that names a model and no effort, naming the effort', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out, wentOn } = await agentCall(types, env, w, call({ prompt: 'Fix the hotfix.', model: 'sonnet', effort: undefined }))
    expect(out.deny).toBe(gradeUnsetReason(['effort']))
    expect(wentOn).toBe(0)
  })

  test('refuses a general-purpose call that names an effort and no model, naming the model', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out } = await agentCall(types, env, w, call({ prompt: 'Fix the hotfix.', model: '', effort: 'high' }))
    expect(out.deny).toBe(gradeUnsetReason(['model']))
  })

  test('lets an Explore call and a general-purpose call that name both start as they came, reading nothing', async () => {
    const types = fresh()
    let asked = 0
    const { env, w } = worldOf(types, { inFiftyArmsSession: async () => (asked++, true) })
    for (const subagent_type of ORDINARY) {
      const { out, wentOn } = await agentCall(types, env, w, call({ subagent_type, prompt: 'Find where the clock is read.', model: 'haiku', effort: 'low' }))
      expect(out.deny).toBeUndefined()
      expect(wentOn).toBe(1)
    }
    expect(w.started.map(s => [s.subagentType, s.prompt, s.model])).toEqual(ORDINARY.map(t => [t, 'Find where the clock is read.', 'haiku']))
    expect(asked).toBe(0)
    expect(w.reads).toEqual([])
  })

  test("lets a fork that names neither model nor effort start: it runs on its parent's", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    // the test's engine lists no fork type, so only the hand-on to the engine is read, never its answer
    const { out, wentOn } = await agentCall(types, env, w, call({ subagent_type: 'fork', prompt: 'Try the other branch.', model: undefined, effort: undefined }))
    expect(out.deny).not.toBe(gradeUnsetReason(['model', 'effort']))
    expect(wentOn).toBe(1)
  })

  test('lets a call that names neither start in a session not signed in to 50 Arms', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, { inFiftyArmsSession: async () => false })
    const { out, wentOn } = await agentCall(types, env, w, call({ subagent_type: 'Explore', prompt: 'Find where the clock is read.', model: undefined, effort: undefined }))
    expect(out.deny).toBeUndefined()
    expect(wentOn).toBe(1)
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
    expect(refusing.ownStart({ subagentType: TYPE, fork: false } as any)).toBeNull()
  })

  test('refuses with the cause when its Agent call hook failed, and an ordinary call goes on', async () => {
    const types = fresh()
    const { env } = worldOf(types)
    const passed: any[] = []
    const next = async (e: any) => (passed.push(e), { ok: true })
    expect((await types.onAgentCallFailed(env, call(), { kind: 'throw', message: 'register blew up' }, next)).deny).toBe(typeCallFailedReason(BRIEF, 'register blew up'))
    expect((await types.onAgentCallFailed(env, call(), { kind: 'timeout' }, next)).deny).toBe(typeCallFailedReason(BRIEF, 'it ran past its budget'))
    expect((await types.onAgentCallFailed(env, call({ prompt: 'profile: work' }), { kind: 'throw', message: 'x' }, next)).deny).toBe(briefRefusedReason('the brief is written as YAML, and the plugin reads a JSON object'))
    expect(passed).toEqual([])
    const other = call({ prompt: 'Look around.' })
    expect(await types.onAgentCallFailed(env, other, { kind: 'throw', message: 'x' }, next)).toEqual({ ok: true })
    expect(passed).toEqual([other])
  })

  test('refuses an answer with no tools list, or a malformed one, with the cause: nothing is registered and nothing starts', async () => {
    for (const [tools, cause] of [[undefined, 'the answer carried no "tools": the 50 Arms dashboard is older than this plugin'], [{ builtin: ['Bash'] }, 'the answer\'s "tools" has no "platform" list']] as const) {
      const types = fresh()
      const { env, w } = worldOf(types, { instruction: async () => ({ instruction: INSTRUCTION, tools }) })
      const { out } = await agentCall(types, env, w, call())
      expect(out.deny).toBe(toolsFailedReason(BRIEF, cause))
      expect(w.registered).toEqual([])
      expect(w.started).toEqual([])
    }
  })

  test("names its platform tools for the server the session runs: a dispatched agent's is platform", async () => {
    const types = fresh()
    const { env, w } = worldOf(types, { server: async () => 'platform' })
    await agentCall(types, env, w, call())
    expect(w.registered[0].tools).toEqual(['Bash', 'PowerShell', 'Read', 'Edit', 'Agent', 'mcp__platform__50arms_api', 'mcp__platform__docs_read', 'mcp__Claude_Browser__*'])
  })

  test("of a plan, a behavior policy or group or the behavior library reads the instruction for that target and starts as a type of its own, which no card's end removes", async () => {
    const types = fresh()
    const status: Record<string, string> = { 'CP-1': 'In Progress' }
    const { env, w } = worldOf(types, {}, status)
    const targets = [{ plan: 'PLAN-12' }, { behavior_policy: 'BPC-3' }, { behavior_group: 'BPG-4' }, { behavior_library: true }]
    for (const target of targets) await agentCall(types, env, w, call({ prompt: JSON.stringify({ profile: 'policy-writer', ...target }) }))
    expect(w.reads).toEqual(['policy-writer plan=12', 'policy-writer behavior_policy=BPC-3', 'policy-writer behavior_group=BPG-4', 'policy-writer behavior_library=true'])
    expect(w.started.map(x => [x.subagentType, x.prompt])).toEqual([
      [nth(1, 'policy-writer-plan-12'), START_MESSAGE],
      [nth(2, 'policy-writer-bpc-3'), START_MESSAGE],
      [nth(3, 'policy-writer-bpg-4'), START_MESSAGE],
      [nth(4, 'policy-writer-library'), START_MESSAGE],
    ])
    // only a card's status is read, and only a card's end removes its types
    await agentCall(types, env, w, call({ prompt: brief({ card: 'CP-1' }) }))
    status['CP-1'] = 'Done'
    await agentCall(types, env, w, call())
    expect(w.statusReads).toEqual(['CP-1'])
    expect(w.disposed).toEqual([nth(5, 'work-cp-1')])
    for (const n of [1, 2, 3, 4]) expect(types.offered(w.started[n - 1].subagentType, true)).toBe(true)
  })

  test('in the retired plain-text form is refused, saying the instruction is never fetched by the sub-agent any more and giving the JSON form; nothing is read and nothing starts', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out, wentOn } = await agentCall(types, env, w, call({ prompt: 'gate-reviewer CP-200 code-architecture\n\nReview the diff.' }))
    expect(out.deny).toBe(retiredBriefReason('gate-reviewer CP-200 code-architecture', '{"profile": "gate-reviewer", "card": "CP-200", "gate": "code-architecture", "message": "<the rest of the brief>"}'))
    expect(out.deny).toContain('A sub-agent never fetches its instruction any more')
    expect((await agentCall(types, env, w, call({ prompt: 'work CP-200' }))).out.deny).toBe(retiredBriefReason('work CP-200', '{"profile": "work", "card": "CP-200", "message": "<the rest of the brief>"}'))
    // refused the same when the Agent call hook itself failed
    expect((await types.onAgentCallFailed(env, call({ prompt: 'policy-writer library' }), { kind: 'throw', message: 'x' }, async () => ({ ok: true }))).deny).toBe(retiredBriefReason('policy-writer library', '{"profile": "policy-writer", "behavior_library": true, "message": "<the rest of the brief>"}'))
    expect(wentOn).toBe(0)
    expect(w.reads).toEqual([])
    expect(w.started).toEqual([])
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

// CP-400 (DEC-7600): a gate reviewer's instruction read claims its gate before the reviewer has an id, so it names a start name, which ends once: as the sub-agent it became, or given up
describe('the start name an instruction is read under', () => {
  const review = (over: Record<string, unknown> = {}) => call({ prompt: brief({ profile: 'gate-reviewer', gate: 'code-architecture' }), ...over })

  test('is one of its own for each start, across a reload of the plugin too, and never main', async () => {
    const before = fresh()
    const one = worldOf(before)
    await agentCall(before, one.env, one.w, review({ tool_use_id: 'toolu_a' }))
    await agentCall(before, one.env, one.w, review({ tool_use_id: 'toolu_b' }))
    const reloaded = new CardTypes('m')
    const two = worldOf(reloaded)
    await agentCall(reloaded, two.env, two.w, review({ tool_use_id: 'toolu_c' }))
    const names = [...one.w.startNames, ...two.w.startNames]
    expect(new Set(names).size).toBe(3)
    expect(names.every(n => /^start-[A-Za-z0-9_-]+$/.test(n))).toBe(true)
  })

  test('is tied once to the id of the sub-agent that started', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    const { out } = await agentCall(types, env, w, review())
    expect(w.ended).toEqual([[w.startNames[0], out.result.agentId]])
  })

  test('is tied while a foreground sub-agent still runs, and stays tied when that sub-agent fails', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, {}, {}, { background: false })
    const running = agentCall(types, env, w, call())
    await settle()
    expect(w.ended).toEqual([[w.startNames[0], 'a1']])
    await ends(types, env, { agentId: 'a1', status: 'failed', text: '' })
    expect((await running).out.deny).toBeDefined()
    expect(w.ended).toHaveLength(1)
  })

  const refused: [string, Partial<CardTypeEnv>][] = [
    ['whose instruction read fails, since 50 Arms may have claimed the gate all the same', { instruction: async () => Promise.reject(new Error('timeout')) }],
    ['the designer check refuses', { designerCheck: async () => ({ deny: 'below the floor' }) }],
    ['whose role answers no tools', { instruction: async () => ({ instruction: INSTRUCTION, tools: undefined, hints: HINTS }) }],
    ['whose type the engine will not register', { register: async () => Promise.reject(new Error('the spec is refused')) }],
    ['the engine cannot make', { start: async () => Promise.reject(new Error('the engine is full')) }],
    ['a spawn hook refuses', { start: async () => ({ deny: 'Usage pacing refused this start.' }) }],
    ['the engine answers with no agent id', { start: async () => ({}) }],
  ]
  for (const [what, over] of refused)
    test(`is given up, once, by a start ${what}`, async () => {
      const types = fresh()
      const { env, w } = worldOf(types, over)
      expect((await agentCall(types, env, w, review())).out.deny).toBeDefined()
      expect(w.ended).toEqual([['start-l-1', null]])
    })

  test('is given up when the Agent call hook itself fails after the read', async () => {
    const types = fresh()
    const { env, w } = worldOf(types, { isBackground: async () => Promise.reject(new Error('limits blew up')) })
    await expect(agentCall(types, env, w, review())).rejects.toThrow('limits blew up')
    await types.onAgentCallFailed(env, review(), { kind: 'throw', message: 'limits blew up' }, async () => ({ ok: true }))
    expect(w.ended).toEqual([[w.startNames[0], null]])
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

  test('goes on untouched and reads nothing: plain text, a card id that is not on a retired first line, JSON with no profile', async () => {
    const cases = [call({ prompt: 'Build it.' }), call({ prompt: 'Review CP-200 and report.\nwork CP-200' }), call({ prompt: '{"card": "CP-200"}' }), call({ prompt: 'Look around.', subagent_type: 'Explore', model: 'haiku', effort: 'low' })]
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
    // its report is no one's to tell: it ends no foreground wait and owes nothing
    expect(types.onReport({ agentId: 'a5', subagentType: 'Explore', status: 'completed', text: 'x' })).toBeNull()
  })
})

describe("what the plugin owes for a start of its own or a resumed run (kept in `$.state`)", () => {
  const report = (over: Partial<Report> = {}): Report => ({ agentId: 'a1', subagentType: TYPE, status: 'completed', text: 'All done.', ...over })

  test("a background start's first report becomes its notice, owed until it is settled; a later report changes nothing", () => {
    let cur = ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: true })
    expect(ownReportsOwed(cur)).toEqual([])
    const first = ownReportReceived(cur, report(), false)
    expect(first.first).toBe(true)
    cur = first.next
    expect(ownReportsOwed(cur)).toEqual([{ run: 'a1', entry: { to: null, description: 'build', deliver: true, notice: reportNotice('build', 'a1', 'completed', 'All done.') }, notice: reportNotice('build', 'a1', 'completed', 'All done.') }])
    // a resume's report is the engine's to tell
    expect(ownReportReceived(cur, report({ text: 'Resumed.' }), false)).toEqual({ next: cur, first: false })
    expect(ownReportsOwed(ownReportSettled(cur, 'a1'))).toEqual([])
    // a report of an agent the plugin did not start is no one's
    expect(ownReportReceived(cur, report({ agentId: 'a9' }), false)).toEqual({ next: cur, first: false })
  })

  test("a foreground start's first report is its finish and owes nothing: the call is answered with it", () => {
    const cur = ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: false })
    expect(ownReportReceived(cur, report(), false)).toEqual({ next: {}, first: true })
  })

  test('a failed or stopped sub-agent is told as such', () => {
    const cur = ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: true })
    expect(ownReportsOwed(ownReportReceived(cur, report({ status: 'failed', text: '' }), false).next)).toEqual([{ run: 'a1', entry: { to: null, description: 'build', deliver: true, notice: reportNotice('build', 'a1', 'failed', '') }, notice: reportNotice('build', 'a1', 'failed', '') }])
  })

  test('CP-415: the first report of a sub-agent that waits for its own command is told as that, once; the report of the run that command wakes it for is the engine\'s to tell', () => {
    const waiting = ownReportReceived(ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: true }), report({ text: 'Built.' }), true).next
    expect(ownReportsOwed(waiting).map(o => o.notice)).toEqual([waitingNotice('build', 'a1', 'Built.')])
    expect(ownReportReceived(ownReportSettled(waiting, 'a1'), report({ text: 'Nothing new.' }), false)).toEqual({ next: {}, first: false })
  })

  test("the spawn's record never overwrites an entry an early report already wrote", () => {
    const early = ownReportReceived(ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: true }), report(), false).next
    expect(ownStartRecorded(early, 'a1', { to: null, description: 'build', deliver: true })).toBe(early)
    expect(ownReportsOwed(ownStartRecorded(early, 'a1', { to: null, description: 'other', deliver: false }))).toHaveLength(1)
  })

  test('the record evicts nothing: every start is owed until its report is told', () => {
    let cur = {}
    for (let i = 0; i < 300; i++) cur = ownStartRecorded(cur, `a${i}`, { to: null, description: 'x', deliver: true })
    expect(Object.keys(cur)).toHaveLength(300)
    expect(Object.keys(cur)[0]).toBe('a0')
  })

  // CP-309 (EV-1311): on an engine that gives the sub-agent a SubagentHandback tool, the engine delivers its report and raises agent.report inside that call, before it answers
  test('a report that arrives while its sub-agent hands it back through the engine waits for the hand-back: answered, it is settled; failed, it is owed', () => {
    const notice = reportNotice('build', 'a1', 'completed', 'All done.')
    const handing = ownHandbackStarted(ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: true }), 'a1')
    const received = ownReportReceived(handing, report(), false)
    expect(received.first).toBe(true)
    expect(ownReportsOwed(received.next)).toEqual([])
    expect(ownHandbackEnded(received.next, 'a1', true)).toEqual({})
    expect(ownReportsOwed(ownHandbackEnded(received.next, 'a1', false))).toEqual([{ run: 'a1', entry: { to: null, description: 'build', deliver: true, notice }, notice }])
  })

  test('a hand-back the engine answered before the report arrived leaves that report owing nothing but its finish', () => {
    const delivered = ownHandbackEnded(ownHandbackStarted(ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: true }), 'a1'), 'a1', true)
    expect(ownReportReceived(delivered, report(), false)).toEqual({ next: {}, first: true })
  })

  test('CP-448: the caller of a resumed run whose report was handed back through the engine is told that the run ended, without the report', () => {
    const owed = ownStartRecorded({}, resumedRun('a1', 't2'), { to: 'a77', description: 'build', deliver: true, resumedBy: 'caller' })
    const handed = ownHandbackEnded(ownReportReceived(ownHandbackStarted(owed, 'a1'), report(), false).next, 'a1', true)
    expect(ownReportsOwed(handed).map(o => o.notice)).toEqual([reportNotice('build', 'a1', 'completed', '')])
  })

  test('CP-448: a caller that resumed a waiting sub-agent twice is owed its end once', () => {
    const entry = { to: 'a77', description: 'build', deliver: true, resumedBy: 'caller' } as const
    const twice = ownStartRecorded(ownStartRecorded({}, resumedRun('a1', 't2'), entry), resumedRun('a1', 't3'), entry)
    expect(ownReportsOwed(ownReportReceived(twice, report(), false).next).map(o => o.run)).toEqual([resumedRun('a1', 't3')])
  })

  test('a hand-back of an agent the plugin did not start, or of a start whose report is already owed, changes nothing', () => {
    const owedAlready = ownReportReceived(ownStartRecorded({}, 'a1', { to: null, description: 'build', deliver: true }), report(), false).next
    expect(ownHandbackStarted(owedAlready, 'a1')).toBe(owedAlready)
    expect(ownHandbackStarted(owedAlready, 'a9')).toBe(owedAlready)
    expect(ownHandbackEnded(owedAlready, 'a9', true)).toBe(owedAlready)
  })

  test("the first report of a start the plugin made returns its record once, for a report that comes before the owed record is written; the report of an agent that is not the start's returns none", async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call())
    // a type belongs to one start, so the report is matched by its type alone
    expect(types.onReport({ agentId: 'a9', subagentType: 'Explore', status: 'completed', text: 'x' })).toBeNull()
    expect(types.onReport({ agentId: 'a1', subagentType: TYPE, status: 'completed', text: 'x' })).toEqual({ to: null, description: 'build', deliver: true })
    expect(types.onReport({ agentId: 'a1', subagentType: TYPE, status: 'completed', text: 'x' })).toBeNull()
  })

  test('a start that has already reported owes nothing more from its spawn, so the spawn writes no entry after an early report', async () => {
    const types = fresh()
    const { env, w } = worldOf(types)
    await agentCall(types, env, w, call())
    types.onReport({ agentId: 'a1', subagentType: TYPE, status: 'completed', text: 'x' })
    expect(types.ownStart({ subagentType: TYPE, fork: false } as any)).toBeNull()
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
        return engineHandle(agent, async () => (failing && agent === nth(1, 'work-cp-1') ? Promise.reject(new Error('engine busy')) : void w.disposed.push(agent)))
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

// CP-269 (CHK-94273): the end of a start the plugin made itself, through the whole plugin and the kit's stand-in dashboard. The engine gives such a start no task notice, so its first report is its end: the brief and the
// agent's context end, the finish is recorded where every sub-agent's is (naming the description and the cards its brief named), and the report is told to the main conversation from `$.state` until it is delivered.
// The test engine answers a plugin's own `$.agent.spawn` with no agent id (the live engine's core sets it), so the start itself cannot run here: each case seeds what the spawn hook records at the start (the owed record, the
// spawn record, the brief's cards) and raises the engine's report. The start's own steps are the cases above.
// The engine's answer to a start the plugin makes itself, held: a plugin's own `$.agent.spawn` runs beneath the plugin, so a plugin of a tier beneath it stands in for the engine, and it answers only after a minute of the harness clock.
// The test engine drops the agent id from such an answer, so the start never completes here; while it is held, the test starts the sub-agent itself, as the engine would, which runs the spawn hook the plugin records the owed report in.
const heldEngine = {
  name: 'held-engine',
  tier: 'append',
  register(on: any) {
    // the Agent call's own start is held; the test's own spawn after it is answered at once, as the engine answers a start it made
    let calls = 0
    on('agent.spawn', async ($: any) => {
      if (++calls > 1) return { model: 'm', agentId: 'a1' }
      await $.clock.sleep(60_000)
      return { model: 'm' }
    })
  },
}
const testWithHeldEngine = makeTest((name, options, body) => (baseTest as any)(name, { ...options, plugins: [heldEngine] }, body))

// CP-400: the same through the whole plugin: what 50 Arms receives
describe('the start name 50 Arms receives', () => {
  const REVIEW = brief({ profile: 'gate-reviewer', gate: 'code-architecture' })
  const READ = '/api/agent-profiles/gate-reviewer/instruction'
  const answer = { status: 200, body: { instruction: INSTRUCTION, tools: TOOLS_ANSWER, hints: HINTS } }

  async function reviewSession($: any, on: any) {
    on('classic.SessionStart', () => ({}) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('agent.limits', () => ({ value: { concurrent: 20, depth: 3, isBackgroundEnabled: true } }) as any)
    const types: string[] = []
    on('agent.register', (_$: any, e: any) => (types.push(`50arms:${e.name}`), { value: { agent: `50arms:${e.name}` } }) as any)
    const d = dashboard(on)
    d.world.routeAnswers[`GET ${READ}`] = answer
    await startSession($, d, 'desktop')
    const sent = (match: (path: string) => boolean) => d.calls.filter((c: any) => c.tool === '50arms_api' && match(c.args.path)).map((c: any) => c.args)
    const reports = () => sent(p => p.includes('/start-names/'))
    const readName = () => sent(p => p === READ)[0].conversation
    const start = () => $.tool.call({ tool: 'Agent', ...call({ prompt: REVIEW }) } as any)
    return { d, types, sent, reports, readName, start }
  }

  testWithHeldEngine("is the conversation of the instruction read, and is tied to the sub-agent's id by a call of the main conversation", async ($, on) => {
    const { d, types, reports, readName, start } = await reviewSession($, on)
    const running = start()
    await d.clock.settle()
    // the held engine starts the sub-agent
    await $.agent.spawn({ subagentType: types[0], prompt: REVIEW, description: 'build', model: 'sonnet', background: true } as any)
    await d.clock.advance(60_000)
    expect(((await running) as any).deny).toBeUndefined()
    await d.clock.settle()
    expect(readName()).toMatch(/^start-/)
    expect(reports()).toMatchObject([{ method: 'POST', path: `/api/plan-sessions/me/start-names/${readName()}/started`, body: { agent_id: 'a1' }, conversation: 'main' }])
  })

  test('is given up when the start is refused after the read', async ($, on) => {
    const { d, reports, readName, start } = await reviewSession($, on)
    d.world.routeAnswers[`GET ${READ}`] = { status: 200, body: { instruction: INSTRUCTION, hints: HINTS } }
    expect(((await start()) as any).deny).toBeDefined()
    await d.clock.settle()
    expect(reports().map((r: any) => r.path)).toEqual([`/api/plan-sessions/me/start-names/${readName()}/given-up`])
  })

  // a start whose name 50 Arms answers with `answers`, in order, the last again and again
  async function givenUpAgainst($: any, on: any, answers: { status: number; body: unknown }[]) {
    const k = await reviewSession($, on)
    const { d } = k
    let read = ''
    // the name is known once the read is sent, before its end is reported
    d.world.routeAnswers[`GET ${READ}`] = () => {
      read = k.sent(p => p === READ).at(-1)?.conversation ?? read
      d.world.routeAnswers[`POST /api/plan-sessions/me/start-names/${read}/given-up`] = () => (answers.length > 1 ? answers.shift()! : answers[0])
      return { status: 200, body: { instruction: INSTRUCTION, hints: HINTS } }
    }
    await k.start()
    await d.clock.settle()
    const toasts = () => d.toasts.filter((t: string) => t.startsWith('Telling 50 Arms that a sub-agent did not start failed'))
    return { ...k, toasts }
  }

  test('is sent again after a failure that may pass, until 50 Arms takes it', async ($, on) => {
    const { d, reports, toasts } = await givenUpAgainst($, on, [{ status: 503, body: { error: 'down' } }, { status: 200, body: { outcome: 'recorded' } }])
    expect(reports()).toHaveLength(1)
    await d.clock.advance(60_000)
    expect(reports()).toHaveLength(2)
    expect(toasts()).toEqual([])
  })

  test('that 50 Arms never takes stops being sent after ten tries, and the person is shown it', async ($, on) => {
    const { d, reports, toasts } = await givenUpAgainst($, on, [{ status: 503, body: { error: 'down' } }])
    for (let minute = 0; minute < 15; minute++) await d.clock.advance(60_000)
    expect(reports()).toHaveLength(10)
    expect(toasts()).toHaveLength(1)
  })

  test('is not sent again after a refusal no retry changes, which the person is shown', async ($, on) => {
    const { d, reports, toasts } = await givenUpAgainst($, on, [{ status: 409, body: { error: 'start_name_ended' } }])
    await d.clock.advance(60_000)
    expect(reports()).toHaveLength(1)
    expect(toasts()).toHaveLength(1)
  })

  test("of an agent whose key belongs to no session is not 50 Arms' to end: the refusal is no failure", async ($, on) => {
    const { d, reports, toasts } = await givenUpAgainst($, on, [{ status: 403, body: { error: 'start_name_needs_session_key' } }])
    await d.clock.advance(60_000)
    expect(reports()).toHaveLength(1)
    expect(toasts()).toEqual([])
  })
})

for (const surface of SURFACES) {
  describe(`the end of a structured start on ${surface}`, () => {
    const TYPE_OF_START = '50arms:work-cp-200-l-1'
    const REPORT = reportNotice('build', 'a1', 'completed', 'All done.')
    // told to the main conversation, a report is a sub-agent's report, not a plan event
    const NOTICE = REPORT
    const owedRecord = (over: Record<string, unknown> = {}) => ({ a1: { to: null, description: 'build', deliver: true, notice: null, ...over } })
    // the same for a run of a1 that the sub-agent a77 resumed with a message
    const RESUMED = resumedRun('a1', 'toolu_r')
    const resumedRecord = (over: Record<string, unknown> = {}) => ({ [RESUMED]: { to: 'a77', description: 'build', deliver: true, notice: null, resumedBy: 'caller', ...over } })
    const spawned = (over: Record<string, unknown> = {}) => ({ a1: { description: 'build', background: true, direct: true, parent: null, messageWaiting: false, runEnded: false, ownWorkLeft: false, ...over } })

    // `agents` and `drop` are set before the session starts: a report owed at the load is told by the load's own pass
    async function started($: any, on: any, seed: { owed?: Record<string, unknown>; spawned?: Record<string, unknown>; agents?: any[]; drop?: boolean; send?: 'refused' } = {}) {
      on('classic.SessionStart', () => ({}) as any)
      // the engine's own answer to a report: the text as it stands
      on('agent.report', (_$: any, e: any) => ({ text: e.text }) as any)
      const d = dashboard(on)
      d.seedState('ownStartReports', seed.owed ?? owedRecord())
      d.seedState('spawnedAgents', seed.spawned ?? spawned())
      d.seedState('agentBriefs', { byAgent: { a1: ['CP-200'] }, resumed: {} })
      if (seed.agents !== undefined) d.world.agents = seed.agents
      if (seed.drop === true) d.relay.dropPrompts('busy')
      if (seed.send !== undefined) d.setSendMode(seed.send)
      await startSession($, d, surface)
      return d
    }
    const reportOf = ($: any, over: Record<string, unknown> = {}) =>
      $.agent.report({ agentId: 'a1', subagentType: TYPE_OF_START, status: 'completed', text: 'All done.', provider: { plugin: '50arms', tier: 'user' }, ...over } as any)
    const owed = (d: any) => (d.stateWrites.filter((w: any) => w.key === 'ownStartReports').at(-1)?.value ?? {}) as Record<string, any>
    const finishRecords = (d: any) => d.stateWrites.filter((w: any) => w.key === 'finishedAgentRecords').flatMap((w: any) => w.value as { id: string; label: string }[])
    const briefsOf = (d: any) => (d.stateWrites.filter((w: any) => w.key === 'agentBriefs').at(-1)?.value as any)?.byAgent ?? {}
    const toldReports = (d: any) => d.relay.submitted.filter((t: string) => t.includes('[50 Arms sub-agent report]'))

    test("its first report ends it: the plugin records its finish as every sub-agent's is, naming the cards its brief named, and is told to the orchestrator once", async ($, on) => {
      const d = await started($, on)
      await reportOf($)
      await d.clock.settle()
      expect(toldReports(d)).toEqual([NOTICE])
      expect(owed(d)).toEqual({})
      expect(finishRecords(d)).toContainEqual({ id: 'a1', label: '"build" (a1) (its brief named CP-200)' })
      expect(briefsOf(d)['a1']).toEqual(['CP-200'])
      // a resume's report is the engine's: the plugin tells nothing more
      await reportOf($, { text: 'Resumed.' })
      await d.clock.settle()
      expect(toldReports(d)).toEqual([NOTICE])
    })

    testWithHeldEngine("the spawn hook writes the owed record of a start the plugin made, so its first report is told once and its finish names the brief's cards", async ($, on) => {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('turn.complete', () => ({ text: 'All done.' }) as any)
      on('agent.report', (_$: any, e: any) => ({ text: e.text }) as any)
      on('agent.limits', () => ({ value: { concurrent: 20, depth: 3, isBackgroundEnabled: true } }) as any)
      const types: string[] = []
      on('agent.register', (_$: any, e: any) => (types.push(`50arms:${e.name}`), { value: { agent: `50arms:${e.name}` } }) as any)
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      const d = dashboard(on)
      d.world.routeAnswers['GET /api/agent-profiles/work/instruction'] = { status: 200, body: { instruction: INSTRUCTION, tools: TOOLS_ANSWER } }
      await startSession($, d, surface)
      // the Agent call registers its type and waits on the held engine; meanwhile the sub-agent starts
      const running = $.tool.call({ tool: 'Agent', ...call() } as any)
      await d.clock.settle()
      expect(types).toHaveLength(1)
      await $.agent.spawn({ subagentType: types[0], prompt: brief(), description: 'build', model: 'sonnet', background: true } as any)
      expect(owed(d)['a1']).toMatchObject({ to: null, description: 'build', deliver: true, notice: null })
      await $.classic.SubagentStart({ agent_id: 'a1', agent_type: types[0] })
      // its activity row closes at that report, not at the end of its turn: the plugin recorded the start as its own
      await $.turn.complete({ reason: 'answer', answer: 'All done.', durationMs: 10, isAborted: false, turnId: 't1', agentId: 'a1' } as any)
      await d.clock.settle()
      expect(finishes(d)).toEqual([])
      await reportOf($, { subagentType: types[0] })
      await d.clock.settle()
      expect(finishes(d)).toHaveLength(1)
      expect(toldReports(d)).toEqual([NOTICE])
      expect(owed(d)).toEqual({})
      expect(finishRecords(d)).toContainEqual({ id: 'a1', label: '"build" (a1) (its brief named CP-200)' })
      await d.clock.advance(60_000)
      await running
    })

    testWithHeldEngine("a start whose report came before the spawn hook recorded it owes nothing afterwards: a resume's report adds no second finish record and tells no second report", async ($, on) => {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('agent.report', (_$: any, e: any) => ({ text: e.text }) as any)
      on('agent.limits', () => ({ value: { concurrent: 20, depth: 3, isBackgroundEnabled: true } }) as any)
      const types: string[] = []
      on('agent.register', (_$: any, e: any) => (types.push(`50arms:${e.name}`), { value: { agent: `50arms:${e.name}` } }) as any)
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      const d = dashboard(on)
      d.world.routeAnswers['GET /api/agent-profiles/work/instruction'] = { status: 200, body: { instruction: INSTRUCTION, tools: TOOLS_ANSWER } }
      await startSession($, d, surface)
      const running = $.tool.call({ tool: 'Agent', ...call() } as any)
      await d.clock.settle()
      expect(types).toHaveLength(1)
      // the start's report arrives before the spawn hook has recorded its owed entry
      await reportOf($, { subagentType: types[0] })
      await d.clock.settle()
      await $.agent.spawn({ subagentType: types[0], prompt: brief(), description: 'build', model: 'sonnet', background: true } as any)
      await d.clock.settle()
      expect(owed(d)['a1']).toBeUndefined()
      expect(toldReports(d)).toEqual([NOTICE])
      const toldBefore = toldReports(d).length
      const finishesBefore = finishRecords(d).filter((r: { id: string }) => r.id === 'a1').length
      // a resume's report is the engine's: nothing is owed, recorded or told again
      await reportOf($, { subagentType: types[0], text: 'Resumed.' })
      await d.clock.settle()
      expect(owed(d)).toEqual({})
      expect(toldReports(d)).toHaveLength(toldBefore)
      expect(finishRecords(d).filter((r: { id: string }) => r.id === 'a1')).toHaveLength(finishesBefore)
      await d.clock.advance(60_000)
      await running
    })

    testWithHeldEngine("CP-360: a background start of the plugin's own that a SendMessage reaches as it ends is finished once, after its last stop, naming the cards of its brief and of the message and no behavior policy or rule", async ($, on) => {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('classic.SubagentStop', () => ({}) as any)
      on('agent.report', (_$: any, e: any) => ({ text: e.text }) as any)
      on('agent.limits', () => ({ value: { concurrent: 20, depth: 3, isBackgroundEnabled: true } }) as any)
      const types: string[] = []
      on('agent.register', (_$: any, e: any) => (types.push(`50arms:${e.name}`), { value: { agent: `50arms:${e.name}` } }) as any)
      on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
      const d = dashboard(on)
      d.world.routeAnswers['GET /api/agent-profiles/work/instruction'] = { status: 200, body: { instruction: INSTRUCTION, tools: TOOLS_ANSWER } }
      await startSession($, d, surface)
      // the Agent call names no run_in_background; background tasks are on, so the engine runs the start in the background
      const running = $.tool.call({ tool: 'Agent', ...call() } as any)
      await d.clock.settle()
      expect(types).toHaveLength(1)
      // the engine starts the sub-agent as the plugin's start asks: in the background (the start's input says so, as the case above pins)
      await $.agent.spawn({ subagentType: types[0], prompt: brief(), description: 'build', model: 'sonnet', background: true } as any)
      const agent = { agent_id: 'a1', agent_type: types[0] }
      await $.classic.SubagentStart(agent)
      await $.session.send({ to: 'a1', text: 'Sign BP-17 rules BPR-439 and BPR-129, and check CP-201 too.' })
      // its run ends with the message still queued: the engine resumes it with the message
      await $.classic.SubagentStop({ ...agent, background_tasks: [] } as any)
      await reportOf($, { subagentType: types[0] })
      await d.clock.settle()
      expect(finishRecords(d).filter((r: { id: string }) => r.id === 'a1')).toEqual([])
      await $.classic.SubagentStart(agent)
      await $.classic.SubagentStop({ ...agent, background_tasks: [] } as any)
      await reportOf($, { subagentType: types[0], text: 'Signed.' })
      await d.clock.settle()
      expect(finishRecords(d).filter((x: { id: string }) => x.id === 'a1')).toEqual([])
      // the engine's one task notice, after the resumed run: it carries the finish, and nothing before it did
      const r = await $.prompt.submit({ text: `<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent "build" finished</summary>\n<result>Signed.</result>\n</task-notification>`, origin: { kind: 'task-notification' } } as any)
      await d.clock.settle()
      expect(((r as any).context ?? []).filter((t: string) => t.startsWith('Finished: '))).toEqual([expect.stringContaining('Finished: "build" (a1) (its brief named CP-200, CP-201).')])
      // ... and nothing after it tells it again
      const next = await $.prompt.submit({ text: 'go on', origin: { kind: 'composer' } } as any)
      expect(((next as any).context ?? []).filter((t: string) => t.startsWith('Finished: '))).toEqual([])
      await d.clock.advance(60_000)
      await running
    })

    test("a foreground start's report answers its call: it owes nothing and is told to no one, but its end is recorded", async ($, on) => {
      const d = await started($, on, { owed: owedRecord({ deliver: false }) })
      await reportOf($)
      await d.clock.settle()
      expect(toldReports(d)).toEqual([])
      expect(d.sends).toEqual([])
      expect(owed(d)).toEqual({})
      expect(finishRecords(d)).toContainEqual({ id: 'a1', label: '"build" (a1) (its brief named CP-200)' })
    })

    test('a report the session refuses is a toast and is told again until it is delivered, not lost', async ($, on) => {
      const d = await started($, on)
      d.relay.dropPrompts('busy')
      await reportOf($)
      await d.clock.settle()
      expect(d.toasts.some((t: string) => /was not told to the session, and is tried again/.test(t))).toBe(true)
      expect(owed(d)['a1']).toMatchObject({ notice: REPORT })
      d.relay.acceptPrompts()
      await d.clock.advance(60_000)
      expect(toldReports(d)).toEqual([NOTICE])
      expect(owed(d)).toEqual({})
    })

    // CP-364: the engine keeps a submitted prompt until the running turn ends, so a report sent as one came up to 22 minutes late and started a turn of its own
    test('a report that arrives in a running turn is read in that turn, whole, and starts no turn after it', async ($, on) => {
      on('tool.call', { tool: 'Bash' }, () => ({ result: 'ok' }) as any)
      on('turn.complete', () => ({ text: 'done' }) as any)
      const d = await started($, on)
      await $.turn.start({ turnId: 't1' } as any)
      await reportOf($)
      await d.clock.settle()
      expect(d.relay.told).toEqual([NOTICE])
      await $.tool.call({ tool: 'Bash', command: 'true', tool_use_id: 'toolu_1' } as any)
      await $.turn.complete({ reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any)
      await d.clock.advance(60_000)
      expect(d.relay.submitted).toEqual([])
      expect(d.relay.told).toEqual([NOTICE])
    })

    test('a report the running turn refuses is told again until it is delivered, not lost', async ($, on) => {
      const d = await started($, on)
      await $.turn.start({ turnId: 't1' } as any)
      d.relay.rejectAppends('append refused')
      await reportOf($)
      await d.clock.settle()
      expect(d.relay.told).toEqual([])
      d.relay.acceptAppends()
      await d.clock.advance(60_000)
      expect(d.relay.told).toEqual([NOTICE])
    })

    test('a report owed when the plugin reloads is told by the reloaded plugin', async ($, on) => {
      const d = await started($, on, { owed: owedRecord({ notice: REPORT }) })
      await d.clock.settle()
      expect(toldReports(d)).toEqual([NOTICE])
      expect(owed(d)).toEqual({})
    })

    for (const [what, caller] of [
      ['that has ended', { background: true, ownWorkLeft: false }],
      ['in the foreground that ended with work of its own left', { background: false, ownWorkLeft: true }],
    ] as const) {
      test(`the report of a run resumed by a sub-agent ${what} is never sent to it, since a message would resume it, and Claude Code told the main conversation`, async ($, on) => {
        const a77 = { description: 'caller', direct: true, parent: null, messageWaiting: false, runEnded: false, ...caller }
        const d = await started($, on, { owed: resumedRecord(), spawned: { ...spawned({ direct: false, parent: 'a77' }), a77 } })
        d.world.agents = [{ id: 'a77', type: 'general-purpose', description: 'caller', status: 'completed' }]
        await reportOf($)
        await d.clock.settle()
        expect(d.sends).toEqual([])
        expect(toldReports(d)).toEqual([])
        expect(owed(d)).toEqual({})
      })
    }

    test("a report that arrives while another is being told is told too, though the first prompt settles only at the turn's end", async ($, on) => {
      const d = await started($, on, { owed: { ...owedRecord({ notice: REPORT }), a2: { to: null, description: 'second', deliver: true, notice: null } } })
      const held = d.relay.holdPrompts()
      await d.clock.settle()
      expect(d.relay.attempts.map((a: { text: string }) => a.text)).toEqual([REPORT])
      await reportOf($, { agentId: 'a2', text: 'Second.' })
      await d.clock.settle()
      expect(d.relay.attempts.map((a: { text: string }) => a.text)).toEqual([REPORT, reportNotice('second', 'a2', 'completed', 'Second.')])
      held.release()
      await d.clock.settle()
      expect(owed(d)).toEqual({})
    })

    test("a refused send to one calling sub-agent holds back no report owed to the main conversation", async ($, on) => {
      const d = await started($, on, { owed: { ...resumedRecord({ notice: REPORT }), a2: { to: null, description: 'second', deliver: true, notice: reportNotice('second', 'a2', 'completed', 'Second.') } }, agents: [{ id: 'a77', type: 'general-purpose', description: 'caller', status: 'running' }], send: 'refused' })
      await d.clock.settle()
      expect(toldReports(d)).toEqual([reportNotice('second', 'a2', 'completed', 'Second.')])
      expect(owed(d)[RESUMED]).toMatchObject({ to: 'a77', notice: REPORT })
      expect(owed(d)['a2']).toBeUndefined()
    })

    test("refused reports are shown as a failure once, however many are refused and however often they are tried again", async ($, on) => {
      const d = await started($, on, { owed: { ...owedRecord({ notice: REPORT }), a2: { to: null, description: 'second', deliver: true, notice: reportNotice('second', 'a2', 'completed', 'Second.') } }, drop: true })
      await d.clock.settle()
      await d.clock.advance(60_000)
      expect(d.toasts.filter((t: string) => /was not told to the session, and is tried again/.test(t))).toHaveLength(1)
      expect(Object.keys(owed(d)).sort()).toEqual(['a1', 'a2'])
    })

    test("two reports that come while the first is being told are both told, in order, once", async ($, on) => {
      const d = await started($, on, { owed: { ...owedRecord({ notice: REPORT }), a2: { to: null, description: 'second', deliver: true, notice: reportNotice('second', 'a2', 'completed', 'Second.') } } })
      await d.clock.settle()
      expect(toldReports(d)).toEqual([REPORT, reportNotice('second', 'a2', 'completed', 'Second.')])
      expect(owed(d)).toEqual({})
    })

    // CP-309 (EV-1311): the engine of the sub-agent's SubagentHandback call raises the start's report inside it and answers whether it delivered it
    const handsBack = (on: any, $: any, result: unknown) => on('tool.call', { tool: /^SubagentHandback$/ }, async () => (await reportOf($), result) as any)
    const handBack = ($: any) => $.tool.call({ tool: 'SubagentHandback', tool_use_id: 'toolu_hb', message: 'All done.', agentId: 'a1' } as any)
    const DELIVERED = { result: { success: true, message: 'Report delivered to your caller.' }, text: '{"success":true,"message":"Report delivered to your caller."}' }

    test("a report the engine hands back to the orchestrator is not told again, and the start ends as every start's does", async ($, on) => {
      handsBack(on, $, DELIVERED)
      const d = await started($, on)
      await handBack($)
      await d.clock.settle()
      expect(toldReports(d)).toEqual([])
      expect(owed(d)).toEqual({})
      expect(finishRecords(d)).toContainEqual({ id: 'a1', label: '"build" (a1) (its brief named CP-200)' })
      expect(briefsOf(d)['a1']).toEqual(['CP-200'])
    })

    test("a hand-back the engine answered without delivering it (its review withheld the report) is the engine's verdict: the plugin does not tell the report around it", async ($, on) => {
      handsBack(on, $, { result: { success: false, message: 'The report was withheld.' }, text: '{"success":false}' })
      const d = await started($, on)
      await handBack($)
      await d.clock.settle()
      expect(toldReports(d)).toEqual([])
      expect(owed(d)).toEqual({})
    })

    test('a hand-back call that fails delivered nothing: the plugin tells the report once', async ($, on) => {
      on('tool.call', { tool: /^SubagentHandback$/ }, async () => {
        await reportOf($)
        throw new Error('the hand-back could not be delivered')
      })
      const d = await started($, on)
      await handBack($).catch(() => undefined)
      await d.clock.settle()
      expect(toldReports(d)).toEqual([NOTICE])
      expect(owed(d)).toEqual({})
    })

    test('a send the engine refuses to a running caller is a toast and is tried again', async ($, on) => {
      const d = await started($, on, { owed: resumedRecord({ notice: REPORT }), agents: [{ id: 'a77', type: 'general-purpose', description: 'caller', status: 'running' }], send: 'refused' })
      await d.clock.settle()
      expect(d.toasts.some((t: string) => /was not delivered/.test(t))).toBe(true)
      expect(owed(d)[RESUMED]).toMatchObject({ to: 'a77', notice: REPORT })
      d.setSendMode('delivered')
      await d.clock.advance(60_000)
      expect(d.sends).toContainEqual({ to: 'a77', text: REPORT })
      expect(owed(d)).toEqual({})
    })
  })
}

// CP-312: a screen designer started from a structured brief, through the whole plugin and the kit's stand-in dashboard (the designer's instruction names Opus at medium). The plugin answers the model's
// Agent call itself and starts the sub-agent with `$.agent.spawn`; the engine then checks that start's own Agent run, whose input names the registered type and no effort (the spawn takes none). The
// test engine raises no such check, so the test asks it with `$.tool.check` while the held engine keeps the start open. On 0.24.0 that check refused every designer as naming no effort.
describe('a designer start with a structured brief, through the whole plugin', () => {
  const DESIGN_BRIEF = JSON.stringify({ profile: 'gate-designer', card: 'CP-200', message: 'Draw the screen.' })
  const designCall = (effort: string) => ({ tool_use_id: 'toolu_d', subagent_type: 'general-purpose', prompt: DESIGN_BRIEF, description: 'design', model: 'opus', effort })

  async function designerSession($: any, on: any, answer: { status: number; body: unknown } = { status: 200, body: { instruction: INSTRUCTION, tools: TOOLS_ANSWER, hints: HINTS } }) {
    on('classic.SessionStart', () => ({}) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('agent.limits', () => ({ value: { concurrent: 20, depth: 3, isBackgroundEnabled: true } }) as any)
    // the engine's own verdict beneath the plugin's check: the call may run
    on('tool.check', () => ({ decision: 'allow' }) as any)
    const registered: { agent: string; effort: unknown }[] = []
    on('agent.register', (_$: any, e: any) => (registered.push({ agent: `50arms:${e.name}`, effort: e.effort }), { value: { agent: `50arms:${e.name}` } }) as any)
    const d = dashboard(on)
    d.world.routeAnswers['GET /api/agent-profiles/gate-designer/instruction'] = answer
    await startSession($, d, 'desktop')
    return { d, registered }
  }

  testWithHeldEngine("a call at the grade its instruction names starts as a type at the call's effort, and the engine's check of the plugin's own start, which names no effort, does not refuse it", async ($, on) => {
    const { d, registered } = await designerSession($, on)
    const running = $.tool.call({ tool: 'Agent', ...designCall('medium') } as any)
    await d.clock.settle()
    expect(registered).toHaveLength(1)
    expect(registered[0].agent).toMatch(/^50arms:gate-designer-cp-200-/)
    expect(registered[0].effort).toBe('medium')
    // the engine's check of the start's own Agent run, as it names it: the registered type, the brief, the model and no effort
    const checked = await $.tool.check({ tool: 'Agent', input: { subagent_type: registered[0].agent, prompt: DESIGN_BRIEF, description: 'design', model: 'opus' } } as any)
    expect(String(checked.reason ?? '')).not.toMatch(/names no effort/)
    expect(checked.decision).not.toBe('deny')
    await d.clock.advance(60_000)
    // the test engine answers the plugin's own start with no agent id, so the start ends there, past every designer check
    expect(((await running) as any).deny).toBe(startFailedReason((briefOf(DESIGN_BRIEF) as { brief: Brief }).brief, 'the engine answered no agent id'))
  })

  test('a call below the grade its instruction names on effort is refused naming the effort it named, on that one read, before anything is registered', async ($, on) => {
    const { d, registered } = await designerSession($, on)
    const out: any = await $.tool.call({ tool: 'Agent', ...designCall('low') } as any)
    expect(out.deny).toMatch(/instruction for this card names opus at medium effort/)
    expect(out.deny).toMatch(/runs on opus at low effort/)
    expect(out.deny).not.toMatch(/names no effort/)
    expect(registered).toEqual([])
    expect(d.api.map(a => a.path).filter(p => p.endsWith('/instruction'))).toEqual(['/api/agent-profiles/gate-designer/instruction'])
  })

  test('a call is refused with the cause when its instruction names no model and no effort', async ($, on) => {
    const { registered } = await designerSession($, on, { status: 200, body: { instruction: INSTRUCTION, tools: TOOLS_ANSWER, hints: {} } })
    const out: any = await $.tool.call({ tool: 'Agent', ...designCall('medium') } as any)
    expect(out.deny).toMatch(/its hints name model undefined and effort undefined/)
    expect(registered).toEqual([])
  })

  test('a call is refused with the cause when its instruction cannot be read', async ($, on) => {
    const { registered } = await designerSession($, on, { status: 500, body: { error: 'instruction boom' } })
    const out: any = await $.tool.call({ tool: 'Agent', ...designCall('medium') } as any)
    expect(out.deny).toMatch(/instruction boom/)
    expect(registered).toEqual([])
  })

  // a fork's call is answered by no `tool.call` hook, so the tool check reads the designer's instruction and judges it
  test("a fork given a designer's brief is judged by the tool check against the same instruction", async ($, on) => {
    await designerSession($, on)
    const checked = await $.tool.check({ tool: 'Agent', input: { ...designCall('low'), subagent_type: 'fork' } } as any)
    expect(checked.decision).toBe('deny')
    expect(String(checked.reason)).toMatch(/runs on opus at low effort/)
  })
})

// an ordinary Agent call (a plain brief) through the whole plugin and the kit's stand-in dashboard: one that leaves its model or its effort to a default is refused before the engine's Agent tool runs;
// one that names both reaches the engine's Agent tool as it came. The test's own `tool.call` answer stands for the engine's Agent tool and keeps each call it was handed.
describe('an ordinary Agent call, through the whole plugin', () => {
  async function plainSession($: any, on: any, options: Record<string, unknown> = {}) {
    on('classic.SessionStart', () => ({}) as any)
    on('tool.check', () => ({ decision: 'allow' }) as any)
    const ran: Record<string, unknown>[] = []
    on('tool.call', (_$: any, e: any) => (e.tool === 'Agent' && ran.push(e), { result: { status: 'async_launched', agentId: 'a0' }, text: 'ran', isError: false }) as any)
    const d = dashboard(on, options)
    await startSession($, d, 'desktop')
    return { d, ran }
  }
  const plain = (over: Record<string, unknown> = {}) => ({ tool: 'Agent', subagent_type: 'Explore', prompt: 'Find where the clock is read.', description: 'find the clock', ...over })

  for (const subagent_type of ORDINARY) {
    test(`a signed-in session's ${subagent_type} call naming neither model nor effort is refused, naming both, and the Agent tool never runs`, async ($, on) => {
      const { ran } = await plainSession($, on)
      const out: any = await $.tool.call(plain({ subagent_type }) as any)
      expect(out.deny).toBe(gradeUnsetReason(['model', 'effort']))
      expect(ran).toEqual([])
    })

    test(`a signed-in session's ${subagent_type} call naming both reaches the Agent tool unchanged`, async ($, on) => {
      const { ran } = await plainSession($, on)
      const out: any = await $.tool.call(plain({ subagent_type, model: 'haiku', effort: 'low' }) as any)
      expect(out.deny).toBeUndefined()
      expect(ran).toHaveLength(1)
      expect(ran[0]).toMatchObject({ subagent_type, prompt: 'Find where the clock is read.', description: 'find the clock', model: 'haiku', effort: 'low' })
    })
  }

  test('a session not signed in to 50 Arms lets a call naming neither run', async ($, on) => {
    const { d, ran } = await plainSession($, on, { signedOut: 'signed-out' })
    d.world.tools = 'signed-out'
    const out: any = await $.tool.call(plain() as any)
    expect(out.deny).toBeUndefined()
    expect(ran).toHaveLength(1)
  })
})
