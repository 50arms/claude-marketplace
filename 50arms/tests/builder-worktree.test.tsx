import "./run-tests-with-npm-test.generated"
// CP-190 (DEC-3901, DEC-3913, EV-439): a builder sub-agent starts inside its card's worktree. The orchestrator prepares the worktree with the plugin's `prepare_builder_worktree` tool, which runs the
// repo's own card worktree command; the `agent.spawn` guard only looks the folder up and rewrites the start's `cwd`, and refuses a builder start with none prepared. A repo that declares no card form is untouched.
import { describe, expect } from 'claude-code/testing'

import { builderGuard } from '../hooks/builder/guard'
import { PREPARED_KEPT, PREPARE_TOOL, builderCardOf, cardArgv, cardCommandOf, declarationFailedReason, noWorktreeReason, preparedWith, worktreeGoneReason } from '../hooks/builder/worktree'
import { test, dashboard, startSession } from './plan-kit'

const TOOL = `mcp__50arms__${PREPARE_TOOL}`
const WORKTREE = '/work/repo/.claude/worktrees/CP-190'
const COMMAND = ['make', 'add-worktree', 'ID={card}']

describe('a builder brief', () => {
  test('names its card on its first line: work <card id>', () => {
    expect(builderCardOf('work CP-190')).toBe('CP-190')
    expect(builderCardOf('work DX-8549\n\nDo the thing.')).toBe('DX-8549')
    expect(builderCardOf('  work PBLM-12\r\nmore')).toBe('PBLM-12')
  })

  test('is no other start: a gate, a designer, a card named later, a lowercase id or no card', () => {
    for (const prompt of ['gate-reviewer CP-190 code-quality', 'gate-designer CP-190', 'Build it.\nwork CP-190', 'work cp-190', 'work', 'work CP-190x', 'working CP-190', undefined, 7]) {
      expect(builderCardOf(prompt)).toBeNull()
    }
  })
})

describe("the repo's card form of its worktree command", () => {
  test('null is no declaration; an argument list naming {card} is one, and its token is filled', () => {
    expect(cardCommandOf({ worktree_card_command: null })).toEqual({ kind: 'none' })
    expect(cardCommandOf({ worktree_card_command: COMMAND })).toEqual({ kind: 'declared', template: COMMAND })
    expect(cardArgv(COMMAND, 'CP-190')).toEqual(['make', 'add-worktree', 'ID=CP-190'])
  })

  test('anything else is a failure, never no declaration', () => {
    for (const row of [{}, null, { worktree_card_command: [] }, { worktree_card_command: ['make', 'add-worktree'] }, { worktree_card_command: ['make', ''] }, { worktree_card_command: 'make add-worktree ID={card}' }, { worktree_card_command: [3] }]) {
      expect(() => cardCommandOf(row)).toThrow('bad_response')
    }
  })
})

describe('the prepared worktrees', () => {
  test('a card prepared again takes the newest place and its new path, and only the newest are kept', () => {
    expect(Object.keys(preparedWith(preparedWith({}, 'A-1', '/a'), 'B-2', '/b'))).toEqual(['A-1', 'B-2'])
    expect(preparedWith(preparedWith(preparedWith({}, 'A-1', '/a'), 'B-2', '/b'), 'A-1', '/a2')).toEqual({ 'B-2': '/b', 'A-1': '/a2' })
    let cur = {}
    for (let i = 0; i < PREPARED_KEPT + 5; i++) cur = preparedWith(cur, `C-${i}`, `/c${i}`)
    expect(Object.keys(cur)).toHaveLength(PREPARED_KEPT)
    expect(Object.keys(cur)[0]).toBe('C-5')
  })
})

describe('the agent.spawn guard of a builder start', () => {
  const start = (prompt: string, over: Record<string, unknown> = {}) => ({ prompt, description: 'build', subagentType: 'general-purpose', fork: false, ...over }) as any
  const env = (over: Partial<Parameters<typeof builderGuard>[0]> = {}) => ({
    declaration: async () => ({ kind: 'declared' as const, template: COMMAND }),
    prepared: async (card: string) => (card === 'CP-190' ? WORKTREE : null),
    exists: async () => true,
    ...over,
  })
  const passed = async (e: any) => ({ model: 'm', agentId: 'a1', seen: e }) as any

  test('a start with a prepared worktree runs in it: its cwd is rewritten and nothing else of the start changes', async () => {
    const out: any = await builderGuard(env())(start('work CP-190', { model: 'haiku', cwd: '/work/repo' }), passed)
    expect(out.deny).toBeUndefined()
    expect(out.seen).toEqual(start('work CP-190', { model: 'haiku', cwd: WORKTREE }))
  })

  test('a start with none prepared is refused, naming the preparing tool; it is never started', async () => {
    let started = false
    const out = await builderGuard(env())(start('work DX-1'), async e => ((started = true), passed(e)))
    expect(out.deny).toBe(noWorktreeReason('DX-1'))
    expect(out.deny).toContain(PREPARE_TOOL)
    expect(started).toBe(false)
  })

  test('a prepared folder that is gone refuses the start and names the tool', async () => {
    const out = await builderGuard(env({ exists: async () => false }))(start('work CP-190'), passed)
    expect(out.deny).toBe(worktreeGoneReason('CP-190', WORKTREE))
    expect(out.deny).toContain(PREPARE_TOOL)
  })

  test('a declaration that cannot be read refuses the start: nothing falls back to the shared checkout', async () => {
    const out = await builderGuard(env({ declaration: async () => { throw new Error('503: down') } }))(start('work CP-190'), passed)
    expect(out.deny).toBe(declarationFailedReason('CP-190', '503: down'))
  })

  test('a repo that declares no card form is left as it is: the start passes unchanged, with no lookup of a folder', async () => {
    let looked = false
    const out: any = await builderGuard(env({ declaration: async () => ({ kind: 'none' }), prepared: async () => ((looked = true), null) }))(start('work DX-1', { cwd: '/work/repo' }), passed)
    expect(out.seen).toEqual(start('work DX-1', { cwd: '/work/repo' }))
    expect(looked).toBe(false)
  })

  test('only a builder start is its business: a gate, a fork, a resume, a teammate and a plain task pass untouched, and the declaration is not even read', async () => {
    const declaration = async () => { throw new Error('must not be read') }
    for (const e of [start('gate-reviewer CP-190 code-quality'), start('work CP-190', { fork: true }), start('work CP-190', { resume: { agentId: 'a0' } }), start('work CP-190', { isTeammate: true }), start('do it')]) {
      expect(((await builderGuard(env({ declaration }))(e, passed)) as any).seen).toBe(e)
    }
  })
})

describe('the preparing tool and the guard, in a session', () => {
  const GIT = { stdout: 'git@github.com:Acme/App.git\n' }
  const declared = (d: any, card: string[] | null) => {
    d.world.repos = [{ name: 'app', github_remote: { owner: 'acme', repo: 'app' }, worktree_card_command: card }]
    d.world.processes['git'] = GIT
  }
  const spawn = ($: any, prompt: string) => $.agent.spawn({ prompt, description: 'build', subagentType: 'general-purpose', background: false } as any)
  const standIn = (on: any) => {
    const seen: any[] = []
    on('agent.spawn', (_$: any, e: any) => (seen.push(e), { model: 'm', agentId: 'a1' }) as any)
    return seen
  }
  const makeRuns = (d: any) => d.runCalls.filter((argv: string[]) => argv[0] === 'make')

  test('the tool is declared at the session start', async ($, on) => {
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    expect(d.tools).toContain(PREPARE_TOOL)
  })

  test("the tool runs the repo's command for the card from the session's checkout, keeps the path it printed, and the next builder start runs in it", async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    declared(d, COMMAND)
    d.world.processes['make'] = { stdout: `linking node_modules\n${WORKTREE}\n` }
    d.world.files[`${WORKTREE}/.git`] = ''
    await startSession($, d, 'desktop')
    const prepared = (await $.tool.call({ tool: TOOL, card: 'CP-190' } as any)) as any
    expect(prepared.deny).toBeUndefined()
    expect(prepared.result).toContain(WORKTREE)
    expect(d.runCalls).toContainEqual(['make', 'add-worktree', 'ID=CP-190'])
    const started = await spawn($, 'work CP-190\nBuild it.')
    expect(started.deny).toBeUndefined()
    expect(seen.at(-1).cwd).toBe(WORKTREE)
  })

  test('a start for a card nobody prepared is refused and names the tool; no worktree command ran', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    declared(d, COMMAND)
    d.world.processes['make'] = { stdout: `${WORKTREE}\n` }
    await startSession($, d, 'desktop')
    const refused = await spawn($, 'work CP-190')
    expect(refused.deny).toBe(noWorktreeReason('CP-190'))
    expect(seen).toEqual([])
    expect(makeRuns(d)).toEqual([])
  })

  test('a failed command refuses the call with its output and prepares nothing: the start stays refused', async ($, on) => {
    standIn(on)
    const d = dashboard(on)
    declared(d, COMMAND)
    d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'shared install damaged' }
    await startSession($, d, 'desktop')
    const prepared = (await $.tool.call({ tool: TOOL, card: 'CP-190' } as any)) as any
    expect(prepared.deny).toContain('shared install damaged')
    expect(prepared.deny).toContain('make add-worktree ID=CP-190')
    expect((await spawn($, 'work CP-190')).deny).toBe(noWorktreeReason('CP-190'))
  })

  test('a command that prints no absolute path as its last line refuses the call', async ($, on) => {
    const d = dashboard(on)
    declared(d, COMMAND)
    d.world.processes['make'] = { stdout: 'worktree ready at: somewhere\n' }
    await startSession($, d, 'desktop')
    expect(((await $.tool.call({ tool: TOOL, card: 'CP-190' } as any)) as any).deny).toContain('printed no worktree path')
  })

  test('a repo that declares none: the call says there is nothing to prepare, and a builder start passes unchanged', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    declared(d, null)
    await startSession($, d, 'desktop')
    expect(((await $.tool.call({ tool: TOOL, card: 'CP-190' } as any)) as any).result).toContain('declares no card worktree command')
    expect((await spawn($, 'work CP-190')).deny).toBeUndefined()
    expect(seen.at(-1).cwd).toBeUndefined()
    expect(makeRuns(d)).toEqual([])
  })

  test('a folder that is no registered repo declares none: its builder starts are unchanged', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    d.world.repos = []
    d.world.processes['git'] = GIT
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work CP-190')).deny).toBeUndefined()
    expect(seen).toHaveLength(1)
  })

  test('a repo row whose declaration is malformed refuses the builder start with the reason, never starting it in the shared checkout', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    declared(d, ['make', 'add-worktree', 'WRONG'])
    await startSession($, d, 'desktop')
    const refused = await spawn($, 'work CP-190')
    expect(refused.deny).toContain('declaration could not be read')
    expect(seen).toEqual([])
  })

  test('the tool refuses a call whose card is no card id', async ($, on) => {
    const d = dashboard(on)
    declared(d, COMMAND)
    await startSession($, d, 'desktop')
    for (const card of [undefined, '', 'cp-190', 'CP-190; rm']) expect(((await $.tool.call({ tool: TOOL, card } as any)) as any).deny).toContain(PREPARE_TOOL)
    expect(makeRuns(d)).toEqual([])
  })
})
