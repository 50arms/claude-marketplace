import "./run-tests-with-npm-test.generated"
// A card session is in its card's worktree before it edits or starts a sub-agent. The order of the check is pure and is tested with a fake environment; the registrations are tested in a session, where the move, the claim of a
// pacing slot, the refusals and the way out are the behaviour.
import { describe, expect } from 'claude-code/testing'

import { failedCheck, isCheckedStart, worktreeCheck, type CheckEnv } from '../hooks/builder/guard'
import { boardIdOf, cardArgv, cardFormOf, isCardsWorktree, movedText, otherCardOf, refusable, repoOfBoard, standingOf, type CardWorktree, type Standing } from '../hooks/builder/worktree'
import { test, dashboard, startSession } from './plan-kit'

const CARD = 'AB-7'
const WORKTREE = '/work/repo/.claude/worktrees/AB-7'
const COMMAND = ['make', 'add-worktree', 'ID={card}']
const REMOTE = { owner: 'acme', repo: 'app' }
const DECLARED = { kind: 'declared' as const, repo: 'app', template: COMMAND, remote: REMOTE }

const MAIN: Standing = { kind: 'main', top: '/work/repo' }
const linked = (branch: string | null, folder: string): Standing => ({ kind: 'linked', branch, folder })

describe('where git says the session stands', () => {
  const git = (gitDir: string, common: string, top: string, head: string) => standingOf({ exitCode: 0, stdout: [gitDir, common, top, head].join('\n') + '\n', stderr: '' })

  test('a main checkout has equal git dirs; a linked worktree differs, and its branch is empty while HEAD is detached', () => {
    expect(git('/r/.git', '/r/.git', '/r', 'main')).toEqual({ kind: 'main', top: '/r' })
    expect(git('/r/.git/worktrees/AB-7', '/r/.git', '/r/.claude/worktrees/AB-7', 'card/AB-7')).toEqual({ kind: 'linked', branch: 'card/AB-7', folder: 'AB-7' })
    expect(git('/r/.git/worktrees/AB-7', '/r/.git', 'C:\\r\\.claude\\worktrees\\AB-7\\', 'HEAD')).toEqual({ kind: 'linked', branch: null, folder: 'AB-7' })
  })

  test('git that cannot answer is unknown, never a guess', () => {
    expect(standingOf({ exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' }).kind).toBe('unknown')
    expect(standingOf({ exitCode: 0, stdout: 'only\ntwo\n', stderr: '' }).kind).toBe('unknown')
  })

  test("a worktree is the card's by its branch, its folder's name or the plugin's earlier acceptance; another card's branch ends an acceptance", () => {
    expect(isCardsWorktree(linked('card/AB-7', 'x'), CARD, false)).toBe(true)
    expect(isCardsWorktree(linked(null, 'ab-7'), CARD, false)).toBe(true)
    expect(isCardsWorktree(linked(null, 'elsewhere'), CARD, false)).toBe(false)
    expect(isCardsWorktree(linked(null, 'elsewhere'), CARD, true)).toBe(true)
    expect(isCardsWorktree(linked('card/XY-9', 'elsewhere'), CARD, true)).toBe(false)
    expect(isCardsWorktree(MAIN, CARD, true)).toBe(false)
  })

  test("a step is refusable only in a main checkout or on another card's branch", () => {
    expect(refusable(MAIN, CARD)).toBe(true)
    expect(refusable(linked('card/XY-9', 'XY-9'), CARD)).toBe(true)
    expect(otherCardOf(linked('card/XY-9', 'XY-9'), CARD)).toBe('XY-9')
    for (const standing of [linked('card/AB-7', 'AB-7'), linked('feature/x', 'x'), linked(null, 'x'), { kind: 'unknown', why: 'no git' } as Standing]) expect(refusable(standing, CARD)).toBe(false)
  })
})

describe("a card's repo and the repo's card form", () => {
  test("the repo is its board's: the card's board_id, then the board's repo_name", () => {
    expect(boardIdOf({ id: CARD, board_id: 9 }, CARD)).toBe(9)
    expect(repoOfBoard({ id: 9, repo_name: 'claude-plugins' }, 9)).toBe('claude-plugins')
  })

  test('an answer with no board, or a board with no repo, is a failure, never a default repo', () => {
    for (const issue of [{}, null, { board_id: '9' }, { board_id: 0 }, { board_id: 1.5 }]) expect(() => boardIdOf(issue, CARD)).toThrow('bad_response')
    for (const board of [{}, null, { repo_name: '' }, { repo_name: 7 }]) expect(() => repoOfBoard(board, 9)).toThrow('bad_response')
  })

  test('null is no declaration; an argument list naming {card} is one, and its token is filled', () => {
    expect(cardFormOf('app', { worktree_card_command: null, github_remote: REMOTE })).toEqual({ kind: 'none' })
    expect(cardFormOf('app', { worktree_card_command: COMMAND, github_remote: REMOTE })).toEqual(DECLARED)
    expect(cardFormOf('app', { worktree_card_command: COMMAND, github_remote: null })).toEqual({ ...DECLARED, remote: null })
    expect(cardArgv(COMMAND, CARD)).toEqual(['make', 'add-worktree', 'ID=AB-7'])
  })

  test('anything else is a failure, never no declaration', () => {
    for (const row of [{}, null, { worktree_card_command: [] }, { worktree_card_command: ['make', 'add-worktree'] }, { worktree_card_command: ['make', ''] }, { worktree_card_command: 'make add-worktree ID={card}' }, { worktree_card_command: [3] }]) {
      expect(() => cardFormOf('app', row)).toThrow('bad_response')
    }
  })
})

describe('the starts the check acts on', () => {
  test("only the main conversation's own start: not a fork, a resume, a teammate, a workflow agent or an agent a sub-agent starts", () => {
    expect(isCheckedStart({})).toBe(true)
    for (const over of [{ fork: true }, { resume: { agentId: 'a0' } }, { isTeammate: true }, { workflow: {} }, { parentAgentId: 'a1' }]) expect(isCheckedStart(over)).toBe(false)
  })
})

describe('the order of the check', () => {
  // a fake environment that counts what the check asks
  function world(over: Partial<CheckEnv> = {}, standing: Standing = MAIN, record: CardWorktree | null = null) {
    const asked = { standing: 0, declaration: 0, command: 0, enter: [] as string[], told: [] as string[] }
    const kept: { record: CardWorktree | null } = { record }
    const env: CheckEnv = {
      heldCard: async () => CARD,
      record: async () => kept.record,
      remember: async r => void (kept.record = r),
      standing: async () => (asked.standing++, standing),
      declaration: async () => (asked.declaration++, DECLARED),
      makeWorktree: async () => (asked.command++, { path: WORKTREE }),
      enter: async path => (asked.enter.push(path), null),
      tell: async text => void asked.told.push(text),
      ...over,
    }
    return { env, asked, kept }
  }

  test('a session that holds no card goes on, and git is not even asked', async () => {
    const w = world({ heldCard: async () => null })
    expect(await worktreeCheck(w.env, 'edit')).toEqual({ go: true })
    expect(w.asked.standing).toBe(0)
  })

  test("a session already in the card's worktree goes on with no read of 50 Arms: by branch, by folder name and by the earlier acceptance", async () => {
    for (const [standing, record] of [
      [linked('card/AB-7', 'whatever'), null],
      [linked(null, 'AB-7'), null],
      [linked(null, 'elsewhere'), { card: CARD, accepted: true, entered: false, job: null, told: null, other: null }],
    ] as [Standing, CardWorktree | null][]) {
      const w = world({}, standing, record)
      expect(await worktreeCheck(w.env, 'edit')).toEqual({ go: true })
      expect([w.asked.declaration, w.asked.command, w.asked.enter.length]).toEqual([0, 0, 0])
    }
  })

  test('from a main checkout the repo\'s command makes the worktree and the session is moved in: a start goes on, an edit is refused once naming the folder', async () => {
    const start = world()
    expect(await worktreeCheck(start.env, 'start')).toEqual({ go: true, moved: WORKTREE })
    expect(start.asked.enter).toEqual([WORKTREE])
    expect(start.kept.record).toEqual({ card: CARD, accepted: true, entered: true, job: null, told: null, other: null })
    const edit = world()
    expect(await worktreeCheck(edit.env, 'edit')).toEqual({ go: false, deny: movedText(CARD, WORKTREE) })
    expect(movedText(CARD, WORKTREE)).toContain(WORKTREE)
  })

  test('a repo that declares no card form leaves every session as it is, also in its main checkout: no command, no move', async () => {
    const w = world({ declaration: async () => ({ kind: 'none' }) })
    expect(await worktreeCheck(w.env, 'edit')).toEqual({ go: true })
    expect(w.asked.enter).toEqual([])
  })

  test("a failure is refused in a main checkout and on another card's branch, with the cause and the way out that needs nothing from 50 Arms", async () => {
    const failures: Partial<CheckEnv>[] = [
      { declaration: async () => { throw new Error('503 from 50 Arms') } },
      { makeWorktree: async () => ({ error: 'the worktree command exited 2: damaged install', otherRepo: false }) },
      { enter: async () => ({ error: 'the app asks the person' }) },
    ]
    const causes = ['503 from 50 Arms', 'damaged install', 'the app asks the person']
    for (const standing of [MAIN, linked('card/XY-9', 'XY-9')]) {
      for (const [i, failure] of failures.entries()) {
        const w = world(failure, standing)
        const out: any = await worktreeCheck(w.env, 'edit')
        expect(out.go).toBe(false)
        expect(out.deny).toContain(causes[i])
        expect(out.deny).toContain('EnterWorktree')
        expect(w.asked.told).toEqual([])
      }
    }
  })

  test("a failure anywhere else goes on: the session is told once, the worktree it stands in is remembered as the card's, and the next step asks nothing", async () => {
    const w = world({ makeWorktree: async () => ({ error: 'the worktree command exited 2', otherRepo: false }) }, linked('feature/x', 'x'))
    expect(await worktreeCheck(w.env, 'edit')).toEqual({ go: true })
    expect(w.asked.told).toHaveLength(1)
    expect(w.kept.record).toMatchObject({ card: CARD, accepted: true })
    const commandsBefore = w.asked.command
    expect(await worktreeCheck(w.env, 'start')).toEqual({ go: true })
    expect(w.asked.command).toBe(commandsBefore)
    expect(w.asked.told).toHaveLength(1)
  })

  test('git that cannot answer never refuses: the step goes on and the session is told once', async () => {
    const w = world({}, { kind: 'unknown', why: 'git is not installed' })
    expect(await worktreeCheck(w.env, 'edit')).toEqual({ go: true })
    expect(await worktreeCheck(w.env, 'start')).toEqual({ go: true })
    expect(w.asked.told).toHaveLength(1)
    expect(w.asked.told[0]).toContain('git is not installed')
    expect([w.asked.declaration, w.asked.command, w.asked.enter.length]).toEqual([0, 0, 0])
  })

  test("a session whose folder is another repo's checkout is never refused (no worktree of another repo can be entered): it goes on, is told once and nothing is tried again", async () => {
    const w = world({ makeWorktree: async () => ({ error: "this session's folder is acme/other, not the app checkout", otherRepo: true }) })
    expect(await worktreeCheck(w.env, 'edit')).toEqual({ go: true })
    expect(await worktreeCheck(w.env, 'start')).toEqual({ go: true })
    expect(w.asked.told).toHaveLength(1)
    expect(w.asked.command).toBe(0)
    expect(w.asked.declaration).toBe(1)
  })

  test("a fix job's session is moved onto the worktree its connect prepared, and no card worktree is made; one without a worktree is left as it is", async () => {
    const withPath = world({}, MAIN, { card: CARD, accepted: false, entered: false, job: { path: '/work/repo/.claude/worktrees/landing-fix' }, told: null, other: null })
    expect(await worktreeCheck(withPath.env, 'start')).toEqual({ go: true, moved: '/work/repo/.claude/worktrees/landing-fix' })
    expect([withPath.asked.declaration, withPath.asked.command]).toEqual([0, 0])
    const without = world({}, MAIN, { card: CARD, accepted: false, entered: false, job: { path: null }, told: null, other: null })
    expect(await worktreeCheck(without.env, 'edit')).toEqual({ go: true })
    expect([without.asked.declaration, without.asked.command, without.asked.enter.length]).toEqual([0, 0, 0])
  })

  test('calls that arrive together share ONE decision, the git question included: one command, one move, and every edit among them is refused', async () => {
    const w = world()
    const out = await Promise.all([worktreeCheck(w.env, 'start'), worktreeCheck(w.env, 'edit'), worktreeCheck(w.env, 'start'), worktreeCheck(w.env, 'edit')])
    expect(out).toEqual([{ go: true, moved: WORKTREE }, { go: false, deny: movedText(CARD, WORKTREE) }, { go: true, moved: WORKTREE }, { go: false, deny: movedText(CARD, WORKTREE) }])
    expect([w.asked.standing, w.asked.declaration, w.asked.command, w.asked.enter.length]).toEqual([1, 1, 1, 1])
  })

  test('a failed decision is not kept: the next call decides afresh', async () => {
    let fail = true
    const w = world({ declaration: async () => { if (fail) throw new Error('down'); return DECLARED } })
    expect((await worktreeCheck(w.env, 'start') as any).go).toBe(false)
    fail = false
    expect(await worktreeCheck(w.env, 'start')).toEqual({ go: true, moved: WORKTREE })
  })

  test("a fault in the check itself is judged by git alone: refused for a session known to hold a card in a main checkout or on another card's branch, passed anywhere else or when nothing can be told", async () => {
    const env = (card: string | null, standing: Standing | Error) => ({ heldCard: async () => card, standing: async () => { if (standing instanceof Error) throw standing; return standing } })
    expect(((await failedCheck(env(CARD, MAIN), 'boom')) as any).deny).toContain('EnterWorktree')
    expect(await failedCheck(env(CARD, linked('card/XY-9', 'XY-9')), 'boom')).not.toBeNull()
    expect(await failedCheck(env(CARD, linked('card/AB-7', 'AB-7')), 'boom')).toBeNull()
    expect(await failedCheck(env(CARD, { kind: 'unknown', why: 'x' }), 'boom')).toBeNull()
    expect(await failedCheck(env(null, MAIN), 'boom')).toBeNull()
    expect(await failedCheck(env(CARD, new Error('git failed')), 'boom')).toBeNull()
    expect(await failedCheck({ heldCard: async () => { throw new Error('no state') }, standing: async () => MAIN }, 'boom')).toBeNull()
  })
})

describe('the check in a session', () => {
  const ORIGIN = 'git@github.com:Acme/App.git\n'
  const spawn = ($: any, prompt = 'Build it.') => $.agent.spawn({ prompt, description: 'build', subagentType: 'general-purpose', background: false } as any)
  const edit = ($: any, tool = 'Write') => $.tool.call({ tool, file_path: '/work/repo/a.ts', content: 'x' } as any)

  // The session holds the card; its repo `app` declares a card form. The session starts in the repo's main checkout; the engine's EnterWorktree moves it, which git then shows.
  function build(on: any, over: { make?: { exitCode?: number; stdout: string; stderr?: string }; card?: string | null } = {}) {
    const state = { inWorktree: false, entered: [] as string[], exited: 0, claimsWhenMade: [] as number[], gitQuestions: 0, moveShows: true, exitFails: false }
    const d = dashboard(on, { pacingLine: { body: { account: 'a', level: 'on_pace', budget: 9, resets_at: '2026-10-08T12:00:00.000Z', main_agents: 1, sub_agents: 0, reserved_agents: 0, line: 'ok', spend: null, limits: null, worst_limit: null, reason: null } } })
    d.world.card = over.card === null ? null : { id: CARD, title: 'the card' }
    d.world.boards = { 9: { repo_name: 'app' } }
    d.world.cardBoards = { [CARD]: 9 }
    d.world.repos = [{ name: 'app', github_remote: REMOTE, worktree_card_command: COMMAND }]
    d.world.processes['git'] = argv => {
      if (argv[1] === 'rev-parse') {
        state.gitQuestions++
        return state.inWorktree
          ? { stdout: '/work/repo/.git/worktrees/AB-7\n/work/repo/.git\n/work/repo/.claude/worktrees/AB-7\ncard/AB-7\n' }
          : { stdout: '/work/repo/.git\n/work/repo/.git\n/work/repo\nmain\n' }
      }
      return { stdout: ORIGIN }
    }
    d.world.processes['make'] = () => {
      state.claimsWhenMade.push(d.claimsAllowed.length)
      return over.make ?? { stdout: `linking node_modules\n${WORKTREE}\n` }
    }
    on('agent.spawn', async (_$: any, e: any) => ({ model: e.model ?? 'm', agentId: `a${state.claimsWhenMade.length}` }) as any)
    on('tool.call', { tool: 'EnterWorktree' }, (_$: any, e: any) => {
      state.entered.push(e.path)
      state.inWorktree = state.moveShows
      return { result: {}, text: `Entered worktree at ${e.path}`, isError: false } as any
    })
    on('tool.call', { tool: 'ExitWorktree' }, () => {
      if (state.exitFails) return { result: {}, text: 'refused by the app', isError: true } as any
      state.exited++
      state.inWorktree = false
      return { result: {}, text: 'Exited worktree', isError: false } as any
    })
    on('tool.call', { tool: /^(Edit|Write|NotebookEdit)$/ }, () => ({ result: {}, text: 'written', isError: false }) as any)
    // the tool's own answer to the model's leave of the card
    on('tool.call', { tool: 'mcp__plugin_50arms_platform__session_connect' }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { disconnected: true } }), isError: false }) as any)
    return { d, state }
  }
  const makeRuns = (d: any) => d.runCalls.filter((argv: string[]) => argv[0] === 'make')

  test("three sub-agents started together from the shared checkout share ONE move, and every claim of a pacing slot is made after it: the check runs before the pacing guard", async ($, on) => {
    const { d, state } = build(on)
    await startSession($, d, 'desktop')
    const started = await Promise.all([spawn($), spawn($), spawn($)])
    expect(started.map((s: any) => s.deny)).toEqual([undefined, undefined, undefined])
    expect(makeRuns(d)).toEqual([['make', 'add-worktree', 'ID=AB-7']])
    expect(state.entered).toEqual([WORKTREE])
    expect(state.gitQuestions).toBe(1)
    // the command ran before any slot was taken, and three slots were taken after it
    expect(state.claimsWhenMade).toEqual([0])
    expect(d.claimsAllowed).toHaveLength(3)
    expect(d.claimsReleased).toEqual([])
  })

  test('the same three are refused with no slot claimed when the move fails in a main checkout', async ($, on) => {
    const { d, state } = build(on, { make: { exitCode: 2, stdout: '', stderr: 'damaged install' } })
    await startSession($, d, 'desktop')
    const refused = await Promise.all([spawn($), spawn($), spawn($)])
    for (const r of refused) {
      expect(r.deny).toContain('damaged install')
      expect(r.deny).toContain('EnterWorktree')
    }
    expect(d.claimAttempts.n).toBe(0)
    expect(d.claimsAllowed).toEqual([])
    expect(state.entered).toEqual([])
  })

  test('a first edit moves the session and is refused once, naming the folder; the repeat goes through and asks nothing of 50 Arms', async ($, on) => {
    const { d, state } = build(on)
    await startSession($, d, 'desktop')
    const first = await edit($)
    expect(first.deny).toBe(movedText(CARD, WORKTREE))
    expect(state.entered).toEqual([WORKTREE])
    // the repo is found with two card-level reads, never the boards list a session's key may not view
    expect(d.api.filter((a: any) => a.method === 'GET' && /^\/api\/(issues\/AB-7|boards)/.test(a.path)).map((a: any) => a.path)).toEqual(['/api/issues/AB-7', '/api/boards/9'])
    const reads = d.api.length
    const again = await edit($, 'Edit')
    expect(again.deny).toBeUndefined()
    expect(d.api.length).toBe(reads)
    expect(makeRuns(d)).toHaveLength(1)
  })

  test("nothing is held for a worktree but an edit and a start of a session that holds a card: a Bash command, a read, a session holding no card and a sub-agent's own edit go through untouched", async ($, on) => {
    const { d, state } = build(on)
    on('tool.call', { tool: 'Bash' }, () => ({ result: {}, text: 'ran', isError: false }) as any)
    await startSession($, d, 'desktop')
    expect((await $.tool.call({ tool: 'Bash', command: 'git status' } as any)).deny).toBeUndefined()
    expect((await $.tool.call({ tool: 'Write', file_path: '/work/repo/a.ts', content: 'x', agentId: 'sub-1' } as any)).deny).toBeUndefined()
    expect(state.entered).toEqual([])
    expect(makeRuns(d)).toEqual([])
  })

  test('a session that holds no card is never held', async ($, on) => {
    const { d, state } = build(on, { card: null })
    await startSession($, d, 'desktop')
    expect((await edit($)).deny).toBeUndefined()
    expect((await spawn($)).deny).toBeUndefined()
    expect(state.entered).toEqual([])
  })

  test('with 50 Arms unreadable an edit in the shared checkout is refused with the cause and the way out; the session enters the worktree itself and every step then goes through, the read still failing', async ($, on) => {
    const { d, state } = build(on)
    d.world.boards = {}
    await startSession($, d, 'desktop')
    const refused = await edit($)
    expect(refused.deny).toContain('could not be read')
    expect(refused.deny).toContain('EnterWorktree')
    expect(state.entered).toEqual([])
    // the session takes the way out by itself
    await $.tool.call({ tool: 'EnterWorktree', path: WORKTREE } as any)
    expect((await edit($)).deny).toBeUndefined()
    expect((await spawn($)).deny).toBeUndefined()
    expect(makeRuns(d)).toEqual([])
  })

  test("a fault in the check itself is decided by the registration's catch with git alone: refused in the shared checkout with the same way out, never in a worktree", async ($, on) => {
    const { d, state } = build(on)
    // the app's answer says the session moved, but git still shows the shared checkout: only the fault itself is under test
    state.moveShows = false
    await startSession($, d, 'desktop')
    // the check's own write of what it remembered fails, after the move
    d.refuseNextWrite('cardWorktree')
    const refused = await edit($)
    expect(refused.deny).toContain('EnterWorktree')
    expect(refused.deny).toContain('failed')
  })

  test('the session is taken out of the worktree when it lets go of its card, with ExitWorktree and keep, once', async ($, on) => {
    const { d, state } = build(on)
    await startSession($, d, 'desktop')
    await edit($)
    expect(state.inWorktree).toBe(true)
    d.world.card = null
    await $.tool.call({ tool: 'mcp__plugin_50arms_platform__session_connect', target: CARD, disconnect: true } as any)
    await d.clock.settle()
    expect(state.exited).toBe(1)
    expect(state.inWorktree).toBe(false)
    await d.clock.settle()
    expect(state.exited).toBe(1)
  })

  test('a leave the engine refuses is told with the one call to make, and the release goes on', async ($, on) => {
    const { d, state } = build(on)
    await startSession($, d, 'desktop')
    await edit($)
    state.exitFails = true
    d.world.card = null
    const left = await $.tool.call({ tool: 'mcp__plugin_50arms_platform__session_connect', target: CARD, disconnect: true } as any)
    await d.clock.settle()
    expect(left.deny).toBeUndefined()
    expect(state.inWorktree).toBe(true)
    expect(d.relay.told.join('\n')).toContain('ExitWorktree')
  })
})
