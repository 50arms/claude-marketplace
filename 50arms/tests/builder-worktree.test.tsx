import "./run-tests-with-npm-test.generated"
// A card session is in its card's worktree before it edits or starts a sub-agent: what git and the dashboard's rows say, and the decision table of hooks/builder/guard.ts, with a fake environment. The same in a session, with
// the registrations, the app's moves and the leave, is builder-worktree-session.test.tsx.
import { describe, expect } from 'claude-code/testing'

import { faultVerdict, isCheckedStart, noteOwnMove, noteRefusedEntry, worktreeCheck, type CheckEnv, type Step } from '../hooks/builder/guard'
import { gitBashCandidates, worktreeProgram, cardArgv, cardFormOf, cardRowOf, heldCard, isCardsWorktree, isRightPlace, movedCardOf, repoOfBoard, sameFolder, standingOf, unknownStanding, type CardWorktree, type Standing } from '../hooks/builder/worktree'
import { test } from './plan-kit'

// the test engine has the timer; the plugin typings do not name it
declare const setTimeout: (fn: () => void, ms: number) => unknown

const CARD = 'AB-7'
const WORKTREE = '/work/repo/.claude/worktrees/AB-7'
const JOB_WORKTREE = '/work/repo/.claude/worktrees/batch-fix'
const COMMAND = ['make', 'add-worktree', 'ID={card}']
const DECLARED = { kind: 'declared' as const, repo: 'app', template: COMMAND, remote: 'acme/app' }

const MAIN: Standing = { kind: 'main', top: '/work/repo' }
const linked = (branch: string | null, folder: string): Standing => ({ kind: 'linked', branch, top: `/work/repo/.claude/worktrees/${folder}` })
const HELD: CardWorktree = heldCard(CARD)
// an edit of a file in the shared checkout, and one of the same file in the card's worktree
const EDIT: Step = { edit: `${MAIN.top}/a.ts` }
const EDIT_IN_WORKTREE: Step = { edit: `${WORKTREE}/a.ts` }

describe('where git says the session stands', () => {
  const git = (gitDir: string, common: string, top: string, head: string) => standingOf({ exitCode: 0, stdout: [gitDir, common, top, head].join('\n') + '\n', stderr: '' })

  test('a main checkout has equal git dirs; a linked worktree differs, and has no branch while HEAD is detached', () => {
    expect(git('/r/.git', '/r/.git', '/r', 'main')).toEqual({ kind: 'main', top: '/r' })
    expect(git('/r/.git/worktrees/AB-7', '/r/.git', '/r/w/AB-7', 'card/AB-7')).toEqual({ kind: 'linked', branch: 'card/AB-7', top: '/r/w/AB-7' })
    expect(git('/r/.git/worktrees/AB-7', '/r/.git', '/r/w/AB-7', 'HEAD')).toEqual({ kind: 'linked', branch: null, top: '/r/w/AB-7' })
  })

  test('git that cannot answer is unknown, never a guess', () => {
    expect(standingOf({ exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' }).kind).toBe('unknown')
    expect(standingOf({ exitCode: 0, stdout: 'only\ntwo\n', stderr: '' }).kind).toBe('unknown')
  })

  test("the card's worktree is one on its branch or named after it, and a fix job's or the one the repo's command named, whatever branch is there; a settled folder is right too, but is not the card's", () => {
    expect(isCardsWorktree(linked('card/AB-7', 'x'), HELD)).toBe(true)
    expect(isCardsWorktree(linked(null, 'ab-7'), HELD)).toBe(true)
    expect(isCardsWorktree(linked(null, 'elsewhere'), HELD)).toBe(false)
    expect(isCardsWorktree(MAIN, { ...HELD, tree: WORKTREE })).toBe(false)
    expect(isCardsWorktree(MAIN, { ...HELD, tree: MAIN.top, job: MAIN.top })).toBe(false)
    expect(isCardsWorktree(linked('card/XY-9', 'batch-fix'), { ...HELD, job: JOB_WORKTREE })).toBe(true)
    expect(isCardsWorktree(linked('card/XY-9', 'elsewhere'), { ...HELD, tree: '/work/repo/.claude/worktrees/elsewhere' })).toBe(true)
    const settled = { ...HELD, stays: '/work/repo' }
    expect([isCardsWorktree(MAIN, settled), isRightPlace(MAIN, settled), isRightPlace(MAIN, HELD)]).toEqual([false, true, false])
  })

  test("one folder is the same in git's spelling and in Windows'", () => {
    expect(sameFolder('C:\\work\\Repo\\', 'c:/work/repo')).toBe(true)
    expect(sameFolder('/work/repo', '/work/repo2')).toBe(false)
  })
})

describe("a card's repo and the repo's card form", () => {
  test("the card's row names its board and whether it is a Job, the board its repo", () => {
    expect(cardRowOf({ id: CARD, type: 'Story', board_id: 9 }, CARD)).toEqual({ boardId: 9, isJob: false })
    expect(cardRowOf({ id: CARD, type: 'Job', board_id: 9 }, CARD)).toEqual({ boardId: 9, isJob: true })
    expect(repoOfBoard({ id: 9, repo_name: 'claude-plugins' }, 9)).toBe('claude-plugins')
  })

  test('an answer with no board or no type, or a board with no repo, is a failure, never a default', () => {
    for (const issue of [{}, null, { type: 'Story', board_id: '9' }, { type: 'Story', board_id: 0 }, { type: 'Story', board_id: 1.5 }, { board_id: 9 }]) expect(() => cardRowOf(issue, CARD)).toThrow('bad_response')
    for (const board of [{}, null, { repo_name: '' }, { repo_name: 7 }]) expect(() => repoOfBoard(board, 9)).toThrow('bad_response')
  })

  test('null is no declaration; an argument list naming {card} is one, and its token is filled', () => {
    const github_remote = { owner: 'acme', repo: 'app' }
    expect(cardFormOf('app', { worktree_card_command: null, github_remote })).toEqual({ kind: 'none' })
    expect(cardFormOf('app', { worktree_card_command: COMMAND, github_remote })).toEqual(DECLARED)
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

describe('the decision table', () => {
  // the time of every world: one decision serves the calls of one message, so each world, and each message in it, is later than the last
  let clock = 0
  const nextMessage = () => void (clock += 60_000)

  // a fake environment: where the session stands follows the app's accepted move, unless a test says otherwise
  function world(over: Partial<CheckEnv> = {}, standing: Standing = MAIN, record: CardWorktree | null = HELD) {
    nextMessage()
    const seen = { standing, record, commands: 0, entered: [] as string[], told: [] as string[], stop: new AbortController() }
    const env: CheckEnv = {
      record: async () => seen.record,
      beside: async () => [],
      remember: async (card, change) => void (seen.record = seen.record?.card === card ? { ...seen.record, ...change } : seen.record),
      standing: async () => seen.standing,
      worktree: async () => (seen.commands++, { path: WORKTREE }),
      // the shell stands in the session's own folder
      folders: async () => ({ shell: MAIN.top, root: MAIN.top }),
      cd: async () => null,
      enter: async path => {
        seen.entered.push(path)
        seen.standing = { kind: 'linked', branch: 'wt', top: path }
        return null
      },
      exit: async () => null,
      tell: async text => void seen.told.push(text),
      now: async () => clock,
      waitFor: run => run,
      signal: seen.stop.signal,
      ...over,
    }
    return { env, seen }
  }
  // a step of the model's next message: whether it went on
  const goes = async (env: CheckEnv, step: Step = EDIT) => {
    nextMessage()
    return (await worktreeCheck(env, step)).go
  }
  // the app refuses the session's own EnterWorktree into `at`, asked from the session's own folder unless a test says otherwise
  const appRefuses = async (env: CheckEnv, at: Standing, over: { shell?: Standing; text?: string } = {}) => noteRefusedEntry(env, { at, shell: over.shell ?? (await env.standing()), text: over.text ?? 'Cannot enter worktree' })
  const UNREADABLE: Partial<CheckEnv> = { worktree: async () => { throw new Error('503 from 50 Arms') } }
  const COMMAND_FAILS: Partial<CheckEnv> = { worktree: async () =>({ error: 'the worktree command exited 2', isOtherRepo: false }) }
  const MOVE_REFUSED: Partial<CheckEnv> = { enter: async () => ({ error: 'the app refused' }) }

  test('no card held: the step goes on, and git is not even asked', async () => {
    const { env } = world({ standing: async () => { throw new Error('asked') } }, MAIN, null)
    expect(await worktreeCheck(env, EDIT)).toEqual({ go: true })
  })

  test("the right place: the step goes on and nothing of 50 Arms is read", async () => {
    const { env, seen } = world({}, linked('card/AB-7', 'whatever'))
    expect(await goes(env)).toBe(true)
    expect([seen.commands, seen.entered.length]).toEqual([0, 0])
  })

  test("the worktree is made and the session moved in: a start goes on, an edit is refused once, and the folder is right from then on, also on another card's branch", async () => {
    const start = world()
    expect(await goes(start.env, 'start')).toBe(true)
    const edit = world()
    expect(await goes(edit.env)).toBe(false)
    expect(edit.seen.entered).toEqual([WORKTREE])
    edit.seen.standing = { kind: 'linked', branch: 'card/XY-9', top: WORKTREE }
    expect(await goes(edit.env)).toBe(true)
    expect(edit.seen.commands).toBe(1)
  })

  test("a fix job's session is moved into the worktree its connect prepared and no card worktree is made; a repo that declares nothing leaves the session as it is", async () => {
    const job = world({}, MAIN, { ...HELD, job: JOB_WORKTREE })
    expect(await goes(job.env, 'start')).toBe(true)
    expect([job.seen.entered, job.seen.commands]).toEqual([[JOB_WORKTREE], 0])
    const none = world({ worktree: async () => null })
    expect(await goes(none.env)).toBe(true)
    expect([none.seen.entered.length, none.seen.told.length]).toEqual([0, 0])
  })

  // CP-337
  test("a failed move on a Job card's branch is refused as on any other card's branch", async () => {
    const { env } = world(COMMAND_FAILS, linked('card/JOB-XY-9', 'fix'))
    expect(await goes(env)).toBe(false)
  })

  for (const [what, standing] of [['a main checkout', MAIN], ["another card's branch", linked('card/XY-9', 'XY-9')]] as const) {
    for (const [cause, failure] of [['50 Arms cannot be read', UNREADABLE], ['the command fails', COMMAND_FAILS], ['the app refuses the move', MOVE_REFUSED]] as const) {
      test(`${cause} on ${what}: refused however often it is repeated, until the app refuses the session's own move into the card's worktree; then on, told once, and nothing is tried again`, async () => {
        const { env, seen } = world(failure, standing)
        // before any refusal, the app's answer to the session says nothing about the way out
        await appRefuses(env, linked('card/AB-7', 'AB-7'))
        for (const step of [EDIT, 'start', EDIT] as const) expect(await goes(env, step)).toBe(false)
        for (const noProof of [unknownStanding('no such folder'), linked('card/XY-9', 'XY-9'), MAIN]) await appRefuses(env, noProof)
        expect(await goes(env)).toBe(false)
        expect(seen.told).toEqual([])
        await appRefuses(env, linked('card/AB-7', 'AB-7'))
        expect(await goes(env, 'start')).toBe(true)
        env.worktree = async () => { throw new Error('tried again') }
        expect(await goes(env)).toBe(true)
        expect(seen.told).toHaveLength(1)
        expect(seen.record?.stays).toBe(standing.top)
      })
    }
  }

  test("a refusal the session cleared is over: after a step in the card's worktree, the shared checkout is judged afresh, one it had settled in included", async () => {
    const { env, seen } = world(UNREADABLE)
    expect(await goes(env)).toBe(false)
    for (const settles of [false, true]) {
      if (settles) {
        await appRefuses(env, linked('card/AB-7', 'AB-7'))
        expect(await goes(env)).toBe(true)
      }
      seen.standing = linked('card/AB-7', 'AB-7')
      expect(await goes(env)).toBe(true)
      seen.standing = MAIN
      expect(await goes(env)).toBe(false)
    }
  })

  test('a refusal the app gives for another reason than the worktree itself is no proof: a shell in another folder than the session, or input the tool never ran on', async () => {
    const { env } = world(MOVE_REFUSED)
    const at = linked('card/AB-7', 'AB-7')
    expect(await goes(env)).toBe(false)
    for (const over of [{ shell: at }, { shell: unknownStanding('not a git repository') }, { text: 'InputValidationError: path' }]) await appRefuses(env, at, over)
    expect(await goes(env)).toBe(false)
  })

  test("a worktree the repo calls by a name of its own counts once the repo's command named it, and no other then does; before that, any worktree on no other card's branch may be it", async () => {
    const own = linked('z-12', 'z-12-fix')
    const named = world({ ...MOVE_REFUSED, worktree: async () => ({ path: own.top }) })
    expect(await goes(named.env)).toBe(false)
    await appRefuses(named.env, linked('feature/x', 'x'))
    expect(await goes(named.env)).toBe(false)
    await appRefuses(named.env, own)
    expect(await goes(named.env)).toBe(true)
    const unnamed = world(UNREADABLE)
    expect(await goes(unnamed.env)).toBe(false)
    await appRefuses(unnamed.env, own, { text: 'Cannot enter: this worktree belongs to another running Claude Code session' })
    expect(await goes(unnamed.env)).toBe(false)
    await appRefuses(unnamed.env, own)
    expect(await goes(unnamed.env)).toBe(true)
  })

  test('a failure where nothing is refused goes on at once: a worktree of no other card, a folder proven to be another repo\'s, and git that cannot answer. Each is told once', async () => {
    const places: [Partial<CheckEnv>, Standing][] = [
      [COMMAND_FAILS, linked('feature/x', 'x')],
      [{ worktree: async () => ({ error: "this session's folder is acme/other", isOtherRepo: true }) }, MAIN],
      [{}, unknownStanding('git is not installed')],
    ]
    for (const [over, standing] of places) {
      const { env, seen } = world(over, standing)
      for (const step of [EDIT, 'start', EDIT] as const) expect(await goes(env, step)).toBe(true)
      expect(seen.told).toHaveLength(1)
      expect(seen.entered).toEqual([])
    }
  })

  test('a move the app accepted and git does not show goes on at the next step, told once', async () => {
    const { env, seen } = world({ enter: async () => null })
    expect(await goes(env)).toBe(false)
    expect(await goes(env)).toBe(true)
    expect(await goes(env)).toBe(true)
    expect(seen.told).toHaveLength(1)
    expect(seen.commands).toBe(1)
  })

  test('the calls of one message share ONE decision, together or one after the other: one command, one move; an edit among them whose path may name the shared copy is refused, one inside the worktree is made', async () => {
    const moved = world()
    const out = await Promise.all((['start', EDIT, EDIT_IN_WORKTREE, 'start', EDIT] as const).map(step => worktreeCheck(moved.env, step)))
    expect(out.map(v => v.go)).toEqual([true, false, true, true, false])
    expect((await worktreeCheck(moved.env, EDIT)).go).toBe(false)
    expect((await worktreeCheck(moved.env, EDIT_IN_WORKTREE)).go).toBe(true)
    expect([moved.seen.commands, moved.seen.entered.length]).toEqual([1, 1])
    expect(await goes(moved.env)).toBe(true)
  })

  test("on the step of a move only a path below the worktree's own folder counts as inside it: a sibling folder sharing its name, a path that climbs out with .., and an edit naming no path are refused; slashes and case do not matter", async () => {
    const refused: Step[] = [{ edit: `${WORKTREE}-old/a.ts` }, { edit: `${WORKTREE}/../../a.ts` }, { edit: null }]
    const verdicts = []
    for (const step of refused) verdicts.push((await worktreeCheck(world().env, step)).go)
    expect(verdicts).toEqual([false, false, false])
    const windows = world({ worktree: async () => ({ path: 'C:\\work\\repo\\.claude\\worktrees\\AB-7' }) })
    expect((await worktreeCheck(windows.env, { edit: 'c:/Work/Repo/.claude/worktrees/ab-7/src/a.ts' })).go).toBe(true)
  })

  test("the session's own move ends what the decision before it found, the one a message's calls share and a settled folder included: the next step is judged afresh", async () => {
    const { env, seen } = world()
    expect((await worktreeCheck(env, 'start')).go).toBe(true)
    seen.standing = MAIN
    await noteOwnMove(env)
    expect((await worktreeCheck(env, 'start')).go).toBe(true)
    expect(seen.entered).toEqual([WORKTREE, WORKTREE])
    const settled = world(COMMAND_FAILS, MAIN, { ...HELD, stays: MAIN.top })
    expect(await goes(settled.env)).toBe(true)
    await noteOwnMove(settled.env)
    expect(await goes(settled.env)).toBe(false)
  })

  test('a step stopped while its command runs holds up nobody: a call that waited on it decides for itself, and the stopped one does nothing more, whatever its command then answers', async () => {
    for (const late of [{ path: WORKTREE }, { error: 'the worktree command was killed', isOtherRepo: false }]) {
      const { env, seen } = world()
      let finish = () => {}
      const begun = new Promise<void>(begin => {
        env.worktree = () => (begin(), new Promise(resolve => void (finish = () => resolve(late))))
      })
      const stopped = worktreeCheck(env, EDIT)
      await begun
      const waiting = worktreeCheck({ ...env, signal: new AbortController().signal, worktree: async () => ({ path: JOB_WORKTREE }) }, 'start')
      seen.stop.abort()
      await stopped
      expect(await waiting).toEqual({ go: true, moved: JOB_WORKTREE })
      const after = seen.record
      finish()
      await new Promise<void>(resolve => setTimeout(resolve, 0))
      expect(seen.entered).toEqual([JOB_WORKTREE])
      expect(seen.record).toEqual(after)
    }
  })

  test('a card let go of while its worktree is made: the session is not moved', async () => {
    const { env, seen } = world()
    env.worktree = async () => ((seen.record = null), { path: WORKTREE })
    expect(await goes(env, 'start')).toBe(true)
    expect(seen.entered).toEqual([])
  })

  test('a fault in the check itself is judged like any failed move, by the same record: refused in a main checkout until the way out is shown shut; never in the right place or a settled folder', async () => {
    const { env, seen } = world()
    for (let i = 0; i < 3; i++) expect((await faultVerdict(env, 'timeout')).go).toBe(false)
    await appRefuses(env, linked('card/AB-7', 'AB-7'))
    for (let i = 0; i < 2; i++) expect((await faultVerdict(env, 'timeout')).go).toBe(true)
    expect(seen.told).toHaveLength(1)
    expect((await faultVerdict(world({}, linked('card/AB-7', 'AB-7')).env, 'timeout')).go).toBe(true)
    expect((await faultVerdict(world({}, MAIN, null).env, 'timeout')).go).toBe(true)
  })

  test('what cannot be read or written down never refuses: a refusal that could not be remembered would have no end', async () => {
    const broken = async () => { throw new Error('the state is broken') }
    const writes = world({ ...UNREADABLE, remember: broken })
    expect(await goes(writes.env)).toBe(true)
    expect(writes.seen.told).toHaveLength(1)
    expect((await faultVerdict(world({ record: broken }).env, 'boom')).go).toBe(true)
    expect((await faultVerdict(world({ standing: broken }).env, 'boom')).go).toBe(true)
  })
})

describe('the program a repo worktree command runs under', () => {
  const ENV = { ProgramFiles: 'C:\\Program Files', programFilesX86: 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }
  const BASH = ['bash', 'scripts/50arms-command.sh', 'add-worktree', 'ID=AB-7']

  test('the candidates come from the environment only, in order, and an unset folder names none', () => {
    expect(gitBashCandidates(ENV)).toEqual(['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe', 'C:\\Users\\u\\AppData\\Local\\Programs\\Git\\bin\\bash.exe'])
    expect(gitBashCandidates({})).toEqual([])
  })

  test('Windows with a Git bash found runs it by its path with the other arguments untouched', () => {
    expect(worktreeProgram(BASH, true, gitBashCandidates(ENV), 'C:\\Program Files\\Git\\bin\\bash.exe')).toEqual({ argv: ['C:\\Program Files\\Git\\bin\\bash.exe', ...BASH.slice(1)] })
  })

  test('Windows with none found fails naming where it looked, never the bare bash', () => {
    const r = worktreeProgram(BASH, true, gitBashCandidates(ENV), null) as { error: string }
    expect(r.error).toContain("Git for Windows' bash")
    expect(r.error).toContain('C:\\Program Files\\Git\\bin\\bash.exe')
    expect(worktreeProgram(BASH, true, [], null)).toHaveProperty('error')
  })

  test('a WSL or Linux host, and a first word that is not exactly bash, run as given', () => {
    expect(worktreeProgram(BASH, false, [], null)).toEqual({ argv: BASH })
    expect(worktreeProgram(['make', 'add-worktree'], true, [], null)).toEqual({ argv: ['make', 'add-worktree'] })
    expect(worktreeProgram(['bash.exe', 'x'], true, [], null)).toEqual({ argv: ['bash.exe', 'x'] })
  })
})

describe("what a card's transition answers of it", () => {
  test('Done and Cancelled end its work, any other state leaves it open, and an answer with no card row is a failure', () => {
    expect(movedCardOf({ issue: { id: CARD, status: 'Done' } })).toEqual({ card: CARD, ended: true })
    expect(movedCardOf({ issue: { id: CARD, status: 'Cancelled' } })).toEqual({ card: CARD, ended: true })
    expect(movedCardOf({ issue: { id: CARD, status: 'In Progress' } })).toEqual({ card: CARD, ended: false })
    expect(() => movedCardOf({ issue: { id: CARD } })).toThrow('bad_response')
    expect(() => movedCardOf({})).toThrow('bad_response')
  })
})
