import "./run-tests-with-npm-test.generated"
// CP-190 (DEC-3901, DEC-3913, EV-439): a builder sub-agent starts inside its card's worktree. The `agent.spawn` guard reads what the card's repo declares (the card's board names the repo), makes the worktree with
// the repo's own card-form command in a checkout of that repo, and rewrites the start's `cwd` to the folder the command printed. A repo that declares none, or a dashboard that serves no such field, leaves the
// start unchanged; a declaration that cannot be read, a session with no checkout, a failed command and a guard that throws each refuse the start.
import { describe, expect } from 'claude-code/testing'

import { builderGuard, type BuilderEnv } from '../hooks/builder/guard'
import { builderCardOf, cardArgv, cardFormOf, declarationFailedReason, guardFailedReason, isUnservedField, noCheckoutReason, prefixOf, repoOfCard, worktreeFailedReason } from '../hooks/builder/worktree'
import { test, dashboard, startSession } from './plan-kit'

const WORKTREE = '/work/repo/.claude/worktrees/CP-190'
const COMMAND = ['make', 'add-worktree', 'ID={card}']
const REMOTE = { owner: 'acme', repo: 'app' }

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

describe("a card's repo", () => {
  const boards = [{ issue_prefix: 'CP', repo_name: 'claude-plugins' }, { issue_prefix: 'DX', repo_name: 'danxbot' }, { issue_prefix: 'AST', repo_name: 'danxbot' }]

  test("is its board's repo, found by the card id's prefix", () => {
    expect(prefixOf('CP-190')).toBe('CP')
    expect(repoOfCard(boards, 'CP-190')).toBe('claude-plugins')
    expect(repoOfCard(boards, 'DX-8549')).toBe('danxbot')
    expect(repoOfCard(boards, 'AST-3')).toBe('danxbot')
  })

  test('a prefix no board has, or an answer with no boards, is a failure, never a default repo', () => {
    expect(() => repoOfCard(boards, 'ZZ-1')).toThrow('card prefix ZZ')
    expect(() => repoOfCard(undefined, 'CP-1')).toThrow('bad_response')
    expect(() => repoOfCard([{ issue_prefix: 'CP', repo_name: '' }], 'CP-1')).toThrow('card prefix CP')
  })
})

describe("the repo's card form of its worktree command", () => {
  test('null is no declaration; an argument list naming {card} is one, and its token is filled', () => {
    expect(cardFormOf('app', { worktree_card_command: null, github_remote: REMOTE })).toEqual({ kind: 'none' })
    expect(cardFormOf('app', { worktree_card_command: COMMAND, github_remote: REMOTE })).toEqual({ kind: 'declared', repo: 'app', template: COMMAND, remote: REMOTE })
    expect(cardFormOf('app', { worktree_card_command: COMMAND, github_remote: null })).toEqual({ kind: 'declared', repo: 'app', template: COMMAND, remote: null })
    expect(cardArgv(COMMAND, 'CP-190')).toEqual(['make', 'add-worktree', 'ID=CP-190'])
  })

  test('anything else is a failure, never no declaration', () => {
    for (const row of [{}, null, { worktree_card_command: [] }, { worktree_card_command: ['make', 'add-worktree'] }, { worktree_card_command: ['make', ''] }, { worktree_card_command: 'make add-worktree ID={card}' }, { worktree_card_command: [3] }]) {
      expect(() => cardFormOf('app', row)).toThrow('bad_response')
    }
  })

  test('a dashboard that refuses the field as unknown serves no card form; any other refusal is not that', () => {
    expect(isUnservedField(400, { error: 'unknown_field: worktree_card_command' })).toBe(true)
    expect(isUnservedField(400, { error: 'bad_request' })).toBe(false)
    expect(isUnservedField(500, { error: 'unknown_field' })).toBe(false)
    expect(isUnservedField(404, null)).toBe(false)
  })
})

describe('the agent.spawn guard of a builder start', () => {
  const start = (prompt: string, over: Record<string, unknown> = {}) => ({ prompt, description: 'build', subagentType: 'general-purpose', fork: false, ...over }) as any
  const declared = { kind: 'declared' as const, repo: 'app', template: COMMAND, remote: REMOTE }
  const env = (over: Partial<BuilderEnv> = {}): BuilderEnv => ({
    declaration: async () => declared,
    hasCheckout: async () => true,
    makeWorktree: async () => ({ path: WORKTREE }),
    ...over,
  })
  const passed = async (e: any) => ({ model: 'm', agentId: 'a1', seen: e }) as any

  test('a start whose repo declares a card form runs in the worktree its command made: its cwd is rewritten and nothing else of the start changes', async () => {
    const out: any = await builderGuard(env())(start('work CP-190', { model: 'haiku', cwd: '/work/repo' }), passed)
    expect(out.deny).toBeUndefined()
    expect(out.seen).toEqual(start('work CP-190', { model: 'haiku', cwd: WORKTREE }))
  })

  test('a repo that declares no card form leaves the start as it is: no checkout look, no command', async () => {
    let touched = false
    const out: any = await builderGuard(env({ declaration: async () => ({ kind: 'none' }), hasCheckout: async () => ((touched = true), true), makeWorktree: async () => ((touched = true), { path: '/x' }) }))(start('work DX-1', { cwd: '/work/repo' }), passed)
    expect(out.seen).toEqual(start('work DX-1', { cwd: '/work/repo' }))
    expect(touched).toBe(false)
  })

  test('a session with no checkout of the repo is refused, naming the repo; nothing is run or started', async () => {
    let ran = false
    let started = false
    const out = await builderGuard(env({ hasCheckout: async () => false, makeWorktree: async () => ((ran = true), { path: '/x' }) }))(start('work CP-190'), async e => ((started = true), passed(e)))
    expect(out.deny).toBe(noCheckoutReason('CP-190', 'app'))
    expect(ran).toBe(false)
    expect(started).toBe(false)
  })

  test('a failed command refuses the start with its reason and starts nothing', async () => {
    let started = false
    const out = await builderGuard(env({ makeWorktree: async () => ({ error: 'the worktree command `make add-worktree ID=CP-190` exited 2: shared install damaged' }) }))(start('work CP-190'), async e => ((started = true), passed(e)))
    expect(out.deny).toBe(worktreeFailedReason('CP-190', 'the worktree command `make add-worktree ID=CP-190` exited 2: shared install damaged'))
    expect(started).toBe(false)
  })

  test('a declaration that cannot be read refuses the start: nothing falls back to the shared checkout', async () => {
    const out = await builderGuard(env({ declaration: async () => { throw new Error('503: down') } }))(start('work CP-190'), passed)
    expect(out.deny).toBe(declarationFailedReason('CP-190', '503: down'))
  })

  test('only a builder start is its business: a gate, a fork, a resume, a teammate and a plain task pass untouched, and the declaration is not even read', async () => {
    const declaration = async () => { throw new Error('must not be read') }
    for (const e of [start('gate-reviewer CP-190 code-quality'), start('work CP-190', { fork: true }), start('work CP-190', { resume: { agentId: 'a0' } }), start('work CP-190', { isTeammate: true }), start('do it')]) {
      expect(((await builderGuard(env({ declaration }))(e, passed)) as any).seen).toBe(e)
    }
  })
})

describe('the guard in a session', () => {
  const GIT = { stdout: 'git@github.com:Acme/App.git\n' }
  // the team's two repos: `app` declares a card form, `other` declares none; the session's folder is a checkout of `app`
  const setup = (d: any, card: string[] | null = COMMAND) => {
    d.world.boards = [{ issue_prefix: 'CP', repo_name: 'app' }, { issue_prefix: 'DX', repo_name: 'other' }]
    d.world.repos = [
      { name: 'app', github_remote: REMOTE, worktree_card_command: card },
      { name: 'other', github_remote: { owner: 'acme', repo: 'other' }, worktree_card_command: null },
    ]
    d.world.processes['git'] = GIT
    d.world.processes['make'] = { stdout: `linking node_modules\n${WORKTREE}\n` }
  }
  const spawn = ($: any, prompt: string) => $.agent.spawn({ prompt, description: 'build', subagentType: 'general-purpose', background: false } as any)
  const standIn = (on: any) => {
    const seen: any[] = []
    on('agent.spawn', (_$: any, e: any) => (seen.push(e), { model: 'm', agentId: 'a1' }) as any)
    return seen
  }
  const makeRuns = (d: any) => d.runCalls.filter((argv: string[]) => argv[0] === 'make')

  test("a start for a card of the repo that declares a card form runs the repo's command from the session's checkout, and the builder starts in the folder it printed", async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    await startSession($, d, 'desktop')
    const started = await spawn($, 'work CP-190\nBuild it.')
    expect(started.deny).toBeUndefined()
    expect(makeRuns(d)).toEqual([['make', 'add-worktree', 'ID=CP-190']])
    expect(seen.at(-1).cwd).toBe(WORKTREE)
  })

  test("the repo is the card's, never the session's folder: a card of a repo with no card form starts unchanged although the session's own repo declares one", async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work DX-8549')).deny).toBeUndefined()
    expect(makeRuns(d)).toEqual([])
    expect(seen.at(-1).cwd).toBeUndefined()
  })

  test('a repo that declares a card form but has no checkout in this session is refused naming the repo, and no command runs', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    d.world.processes['git'] = { stdout: 'git@github.com:Acme/elsewhere.git\n' }
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work CP-190')).deny).toBe(noCheckoutReason('CP-190', 'app'))
    expect(makeRuns(d)).toEqual([])
    expect(seen).toEqual([])
  })

  test('a failed command refuses the start with its output: nothing is started', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'shared install damaged' }
    await startSession($, d, 'desktop')
    const refused = await spawn($, 'work CP-190')
    expect(refused.deny).toContain('shared install damaged')
    expect(refused.deny).toContain('make add-worktree ID=CP-190')
    expect(seen).toEqual([])
  })

  test('a command that prints no absolute path as its last line refuses the start', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    d.world.processes['make'] = { stdout: 'worktree ready at: somewhere\n' }
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work CP-190')).deny).toContain('printed no worktree path')
    expect(seen).toEqual([])
  })

  test('a dashboard that does not serve the card form field leaves the start unchanged, never refused', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    d.world.cardFieldServed = false
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work CP-190')).deny).toBeUndefined()
    expect(makeRuns(d)).toEqual([])
    expect(seen.at(-1).cwd).toBeUndefined()
  })

  test('a repo row whose declaration is malformed refuses the start with the reason', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d, ['make', 'add-worktree', 'WRONG'])
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work CP-190')).deny).toContain('declaration of CP-190')
    expect(seen).toEqual([])
  })

  test('a card whose prefix no board has refuses the start: the repo cannot be told', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work ZZ-1')).deny).toContain('card prefix ZZ')
    expect(seen).toEqual([])
  })

  test('a guard that throws refuses a builder start, so it is never started in the shared checkout; any other start is untouched', async ($, on) => {
    const seen = standIn(on)
    const d = dashboard(on)
    setup(d)
    d.world.processes['git'] = { stdout: '', throws: 'spawn git ENOENT' }
    await startSession($, d, 'desktop')
    expect((await spawn($, 'work CP-190')).deny).toBe(guardFailedReason('CP-190'))
    expect(seen).toEqual([])
    expect((await spawn($, 'Build something else')).deny).toBeUndefined()
    expect(seen).toHaveLength(1)
  })
})
