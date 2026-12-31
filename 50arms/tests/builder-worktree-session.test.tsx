import "./run-tests-with-npm-test.generated"
// The worktree check in a session: a card session is in its card's worktree before it edits or starts a sub-agent, no fault leaves it unable to do either, and it is taken out when it lets go of the card. The order of
// the check alone is tested in builder-worktree.test.tsx.
import { describe, expect } from 'claude-code/testing'

import { test, answerEngineClear, dashboard, engineClears, forceRefresh, startSession } from './plan-kit'

const CARD = 'AB-7'
const REPO = '/work/repo'
const WORKTREE = `${REPO}/.claude/worktrees/AB-7`
const JOB_WORKTREE = `${REPO}/.claude/worktrees/batch-fix`
const OTHER_WORKTREE = `${REPO}/.claude/worktrees/XY-9`
// two cards below the held one, and a fix job accepted beside it
const BELOW = 'AB-8'
const BELOW_TOO = 'AB-9'
const JOB = 'JOB-AB-20'
const worktreeOf = (card: string) => `${REPO}/.claude/worktrees/${card}`
const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
const FIX_JOB = { item_id: 41, repo: 'app', worktree: { branch: 'batch-fix', commit: 'abc123' }, worktree_command: ['make', 'add-worktree', 'BRANCH={branch}', 'AT={commit}'] }
const PACING = { account: 'a', level: 'on_pace', budget: 9, resets_at: '2026-10-08T12:00:00.000Z', main_agents: 1, sub_agents: 0, reserved_agents: 0, line: 'ok', spend: null, limits: null, worst_limit: null, reason: null }

const spawn = ($: any) => $.agent.spawn({ prompt: 'Build it.', description: 'build', subagentType: 'general-purpose', background: false } as any)
const spawnFor = ($: any, card: string) => $.agent.spawn({ prompt: JSON.stringify({ profile: 'work', card }), description: 'build', subagentType: 'general-purpose', background: false } as any)
const edit = ($: any, tool = 'Write') => $.tool.call({ tool, file_path: `${REPO}/a.ts`, content: 'x' } as any)
const enter = ($: any, path = WORKTREE) => $.tool.call({ tool: 'EnterWorktree', path } as any)
const exit = ($: any) => $.tool.call({ tool: 'ExitWorktree', action: 'keep' } as any)
const leaveCard = async ($: any, d: any) => {
  d.world.card = null
  const left = await $.tool.call({ tool: CONNECT, target: CARD, disconnect: true } as any)
  await d.clock.settle()
  return left
}
// the model's own transition of a card, and what the server beneath it answers
const API = 'mcp__plugin_50arms_platform__50arms_api'
const transition = ($: any, card: string, action: string) => $.tool.call({ tool: API, method: 'POST', path: `/api/issues/${card}/transition`, body: { action } } as any)
const answersTransition = (app: any, card: string, status: number, body: unknown) => (app.answers[`POST /api/issues/${card}/transition`] = { status, body })
// the model has read the answers and sends its next message
const nextMessage = (d: any) => d.clock.advance(2000)
const turnStarts = ($: any) => $.turn.start({ turnId: 't1' } as any)
const turnEnds = ($: any) => $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'done', durationMs: 10, isAborted: false } as any)
const makeRuns = (d: any) => d.runFolders.filter((r: any) => r.argv[0] === 'make')
const toldOf = (d: any): string[] => d.relay.told.filter((t: string) => t.includes(CARD))
// real time, for the one behaviour that depends on it: a hook's own 10 s. The test engine has the timer; the plugin typings do not name it
declare const setTimeout: (fn: () => void, ms: number) => unknown
const realTime = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

// The session holds the card, whose repo `app` declares a card form, and starts in that repo's main checkout. The folders answer git as the real ones do; the app's EnterWorktree moves the session.
function build(on: any, over: { card?: string | null; stateSteps?: boolean } = {}) {
  let exitGate: (() => Promise<void>) | null = null
  const app = {
    // the app takes its time over the next ExitWorktree: `asked` resolves once it is called, and it is answered at `release`
    holdsExit() {
      let release = () => {}
      const released = new Promise<void>(resolve => (release = resolve))
      const asked = new Promise<void>(resolve => {
        exitGate = async () => {
          resolve()
          await released
        }
      })
      return { asked, release }
    },
    entered: [] as string[],
    // the folder the session stood in as the engine began each sub-agent
    began: [] as string[],
    exited: 0,
    // the app's refusal of an EnterWorktree or an ExitWorktree, and whether an accepted move shows in the session's folder
    refusesEnter: null as string | null,
    refusesExit: null as string | null,
    refusesCd: null as string | null,
    moveShows: true,
    origin: 'git@github.com:Acme/App.git',
    branches: { [WORKTREE]: 'card/AB-7', [JOB_WORKTREE]: 'batch-fix', [OTHER_WORKTREE]: 'card/XY-9', [worktreeOf(BELOW)]: `card/${BELOW}`, [worktreeOf(BELOW_TOO)]: `card/${BELOW_TOO}` } as Record<string, string>,
    claimsWhenMade: [] as number[],
    // the server's answer to the model's own 50arms_api call, by `<method> <path>`
    answers: {} as Record<string, { status: number; body: unknown }>,
  }
  const d = dashboard(on, { pacingLine: { body: PACING }, ...(over.stateSteps === true ? { stateSteps: true } : {}) })
  d.world.card = over.card === null ? null : { id: CARD, title: 'the card' }
  d.world.boards = { 9: { repo_name: 'app' } }
  d.world.cardBoards = { [CARD]: 9, [BELOW]: 9, [BELOW_TOO]: 9 }
  d.world.repos = [{ name: 'app', github_remote: { owner: 'acme', repo: 'app' }, worktree_card_command: ['make', 'add-worktree', 'ID={card}'] }]
  d.world.processes['git'] = (argv, cwd = '') => {
    // CP-344: a job's worktree command runs from the main checkout git lists first
    if (argv[1] === 'worktree') return { stdout: `worktree ${REPO}\nHEAD abc\nbranch refs/heads/main\n` }
    if (argv[1] !== 'rev-parse') return { stdout: `${app.origin}\n` }
    const top = Object.keys(app.branches).find(folder => cwd === folder || cwd.startsWith(`${folder}/`))
    return { stdout: top === undefined ? `${REPO}/.git\n${REPO}/.git\n${REPO}\nmain\n` : `${REPO}/.git/worktrees/x\n${REPO}/.git\n${top}\n${app.branches[top]}\n` }
  }
  d.world.processes['make'] = argv => {
    app.claimsWhenMade.push(d.claimsAllowed.length)
    return { stdout: `linking node_modules\n${argv.some(a => a.startsWith('BRANCH=')) ? JOB_WORKTREE : worktreeOf(argv.find(a => a.startsWith('ID='))!.slice(3))}\n` }
  }
  const standsIn = (path: string) => {
    d.world.cwd = path
    d.world.root = path
  }
  on('agent.spawn', async (_$: any, e: any) => {
    app.began.push(d.world.root)
    return { model: e.model ?? 'm', agentId: `a${d.claimsAllowed.length}` } as any
  })
  on('tool.call', { tool: 'EnterWorktree' }, (_$: any, e: any) => {
    // the app judges the call from the shell's folder, and never enters the one the shell is in
    const refused = app.refusesEnter ?? (e.path === d.world.cwd ? `Cannot enter worktree: ${e.path} is the current working directory.` : null)
    if (refused !== null) return { result: undefined, text: refused, isError: true } as any
    app.entered.push(e.path)
    if (app.moveShows) standsIn(e.path)
    return { result: {}, text: `Entered worktree at ${e.path}` } as any
  })
  on('tool.call', { tool: 'ExitWorktree' }, async () => {
    await exitGate?.()
    if (app.refusesExit !== null) return { result: undefined, text: app.refusesExit, isError: true } as any
    app.exited++
    standsIn(REPO)
    return { result: {}, text: 'Exited worktree' } as any
  })
  // a `cd` moves the shell, as the app's Bash does; the project root stays
  on('tool.call', { tool: 'Bash' }, (_$: any, e: any) => {
    const to = /^cd "([^"]+)"$/.exec(String(e.command))
    if (to !== null && app.refusesCd !== null) return { result: undefined, text: app.refusesCd, isError: true } as any
    if (to !== null) d.world.cwd = to[1]
    return { result: {}, text: 'done' } as any
  })
  on('tool.call', { tool: /^(Edit|Write|NotebookEdit)$/ }, () => ({ result: {}, text: 'done' }) as any)
  on('tool.call', { tool: API }, (_$: any, e: any) => {
    const { status, body } = app.answers[`${e.method} ${e.path}`]
    return { result: {}, text: JSON.stringify({ ok: status < 400, status, body }) } as any
  })
  on('tool.call', { tool: CONNECT }, (_$: any, e: any) => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: e.disconnect === true ? { disconnected: true } : { session: { cardId: CARD }, ...(d.world.cardConnect[CARD] ?? {}) } }) }) as any)
  return { d, app, standsIn }
}

describe('a card session in its repo\'s main checkout', () => {
  test('the card command runs with the session environment on a non-Windows host', async ($, on) => {
    const { d } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    const at = d.runCalls.findIndex((argv: string[]) => argv[0] === 'make')
    expect(d.runEnvs[at].CLAUDE_CODE_SESSION_ID).toBe(d.world.sessionId)
  })

  test('three sub-agents started together share ONE move, and every claim of a pacing slot is made after it', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    const started = await Promise.all([spawn($), spawn($), spawn($)])
    expect(started.map((s: any) => s.deny)).toEqual([undefined, undefined, undefined])
    expect(makeRuns(d).map((r: any) => r.argv)).toEqual([['make', 'add-worktree', 'ID=AB-7']])
    expect(app.entered).toEqual([WORKTREE])
    expect(app.claimsWhenMade).toEqual([0])
    expect(d.claimsAllowed).toHaveLength(3)
    expect(d.claimsReleased).toEqual([])
  })

  test("three started together still share the move when making the worktree takes longer than a hook's own 10 s", async ($, on) => {
    const { d, app } = build(on)
    // a stand-in is a hook with 10 s of its own too, so the 12 s are two processes: the check of the folder's origin and the repo's command
    const git = d.world.processes['git'] as (argv: string[], cwd?: string) => { stdout: string }
    d.world.processes['git'] = async (argv, cwd) => (argv[1] === 'remote' ? (await realTime(6000), git(argv, cwd)) : git(argv, cwd))
    d.world.processes['make'] = async () => (await realTime(6000), { stdout: `${WORKTREE}\n` })
    d.world.processes['node'] = async () => (await realTime(1000), { stdout: '' })
    await startSession($, d, 'desktop')
    const started = await Promise.all([spawn($), spawn($), spawn($)])
    expect(started.map((s: any) => s.deny)).toEqual([undefined, undefined, undefined])
    expect(app.entered).toEqual([WORKTREE])
    expect(makeRuns(d)).toHaveLength(1)
  })

  // CP-433
  test('on a Node the machine names, the process a start waits on while another moves the session runs on that Node', async ($, on) => {
    const NODE = '/opt/fifty-arms/bin/node'
    const { d } = build(on)
    d.setEnv('FIFTY_ARMS_NODE', NODE)
    d.world.files[NODE] = ''
    // the worktree is made only once another start waits for it, on whatever program it waits
    let waits = () => {}
    const waited = new Promise<void>(resolve => (waits = resolve))
    for (const program of [NODE, 'node']) d.world.processes[`${program} -e`] = () => (waits(), { stdout: '' })
    d.world.processes['make'] = async () => (await waited, { stdout: `${WORKTREE}\n` })
    await startSession($, d, 'desktop')
    await Promise.all([spawn($), spawn($)])
    const programs = d.runCalls.filter((argv: string[]) => argv[1] === '-e').map((argv: string[]) => argv[0])
    expect([...new Set(programs)]).toEqual([NODE])
  })

  test('the same three are refused with no slot claimed when the worktree cannot be made', async ($, on) => {
    const { d, app } = build(on)
    d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'damaged install' }
    await startSession($, d, 'desktop')
    for (const refused of await Promise.all([spawn($), spawn($), spawn($)])) expect(refused.deny).toContain('damaged install')
    expect(d.claimAttempts.n).toBe(0)
    expect(app.entered).toEqual([])
  })

  test('a command that fails with a long message is refused with the reason it opens with, the way out it ends with and a mark for the part left out', async ($, on) => {
    const { d } = build(on)
    const reason = `add-adhoc-worktree: refusing to make card/${CARD}: the registered commit 18eccfa459f55650291935385db9249281172cfc of AB-3, which this card depends on, does not merge cleanly onto the base built from the landing queue`
    const files = Array.from({ length: 50 }, (_, i) => `src/system-analytics/host-series-${i}.test.ts`)
    const wayOut = `To start it from the target branch alone, run make add-worktree ID=${CARD} BASE=origin/main`
    d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: `${reason}, in ${files.join(', ')}. ${wayOut}\n` }
    await startSession($, d, 'desktop')
    const refused = (await edit($)).deny
    expect(refused).toContain(reason)
    expect(refused).toContain(wayOut)
    expect(refused).toMatch(/\[… \d+ characters left out …\]/)
    expect(refused).not.toContain(files[25])
  })

  test('a first edit moves the session and is refused once, with the folder; the repeat goes through and reads nothing of 50 Arms', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    expect((await edit($)).deny).toContain(WORKTREE)
    expect(app.entered).toEqual([WORKTREE])
    await nextMessage(d)
    const reads = d.api.length
    expect((await edit($, 'Edit')).deny).toBeUndefined()
    expect(d.api.length).toBe(reads)
    expect(makeRuns(d)).toHaveLength(1)
  })

  test("only an edit and a start of a session that holds a card are held: a Bash command, a sub-agent's own edit and a session with no card are not", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    expect((await $.tool.call({ tool: 'Bash', command: 'git status' } as any)).deny).toBeUndefined()
    expect((await $.tool.call({ tool: 'Write', file_path: `${REPO}/a.ts`, content: 'x', agentId: 'sub-1' } as any)).deny).toBeUndefined()
    await leaveCard($, d)
    expect((await edit($)).deny).toBeUndefined()
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([])
    expect(makeRuns(d)).toEqual([])
  })

  // CP-323: the app refuses to enter the folder the shell is in, so the check's move is asked from the session's own folder
  test("a shell that went into the card's worktree with cd: the sub-agent start goes through, and the session is moved in", async ($, on) => {
    const { d, app } = build(on)
    d.world.cwd = WORKTREE
    await startSession($, d, 'desktop')
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([WORKTREE])
    expect(toldOf(d)).toEqual([])
  })

  // CP-334: an edit whose path already names the worktree cannot reach the shared copy, so the step of the move makes it; one naming the shared checkout in the same message is still refused
  test("a shell that went into the card's worktree with cd: a write there moves the session and is made, while a write to the shared checkout in the same message is refused to be repeated there", async ($, on) => {
    const { d, app } = build(on)
    d.world.cwd = WORKTREE
    await startSession($, d, 'desktop')
    const write = (folder: string, tool = 'Write') => $.tool.call({ tool, file_path: `${folder}/a.ts`, content: 'x' } as any)
    expect((await write(WORKTREE)).deny).toBeUndefined()
    expect((await write(REPO, 'Edit')).deny).toContain('Repeat the edit')
    expect(app.entered).toEqual([WORKTREE])
    expect(toldOf(d)).toEqual([])
  })

  test("a shell that went into the card's worktree with cd and cannot be sent back: the step is refused with the cause and the way out, and no move is tried", async ($, on) => {
    const { d, app } = build(on)
    app.refusesCd = 'the shell is busy'
    d.world.cwd = WORKTREE
    await startSession($, d, 'desktop')
    const refused = (await spawn($)).deny
    expect(refused).toContain('the shell is busy')
    expect(refused).toContain(`cd "${REPO}"`)
    expect(app.entered).toEqual([])
  })

  test("a session that left the worktree itself, or entered another card's, is moved back at its next sub-agent start", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    await exit($)
    expect((await spawn($)).deny).toBeUndefined()
    await nextMessage(d)
    await enter($, OTHER_WORKTREE)
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([WORKTREE, WORKTREE, OTHER_WORKTREE, WORKTREE])
    expect(toldOf(d)).toEqual([])
  })

  test('a session whose key a person revoked, which 50 Arms says only at the check\'s own read, is neither moved nor refused', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    d.world.signedOut = 'revoked'
    expect((await edit($)).deny).toBeUndefined()
    expect(app.entered).toEqual([])
    expect(makeRuns(d)).toEqual([])
  })

  // the project root as the app describes it, and as it would be if it followed the shell
  for (const root of [REPO, `${REPO}/frontend`]) {
    test(`the command runs in the checkout when the shell went into a subfolder and the project root is ${root}`, async ($, on) => {
      const { d } = build(on)
      d.world.cwd = `${REPO}/frontend`
      d.world.root = root
      await startSession($, d, 'desktop')
      expect((await spawn($)).deny).toBeUndefined()
      expect(makeRuns(d).map((r: any) => r.cwd)).toEqual([REPO])
    })
  }
})

describe('no fault leaves a card session unable to edit or to start a sub-agent', () => {
  test("in an outage of the whole dashboard a session in the shared checkout is refused with the way out, also after a load failed, and goes through once it entered the card's worktree by itself", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    d.world.dashboardDown = true
    await forceRefresh($, d)
    // repeating the step is no way out
    for (const step of [edit, spawn, edit, spawn]) {
      expect((await step($)).deny).toContain('EnterWorktree')
      await nextMessage(d)
    }
    expect(app.entered).toEqual([])
    await enter($)
    for (const step of [edit, spawn, edit]) {
      expect((await step($)).deny).toBeUndefined()
      await nextMessage(d)
    }
    expect(makeRuns(d)).toEqual([])
    expect(toldOf(d)).toEqual([])
  })

  // what each session cannot do by itself is shown by the app's own refusal, and by nothing else
  for (const [what, origin, isDown] of [
    ["the repo's own shared checkout in an outage", 'git@github.com:Acme/App.git', true],
    ["another repo's folder in an outage", 'git@github.com:Acme/Other.git', true],
    ['a folder whose origin names no GitHub repo', '/srv/git/app.git', false],
  ] as const) {
    test(`${what}: refused until the app has refused the session's own move into the card's worktree; then it goes on and is told once`, async ($, on) => {
      const { d, app } = build(on)
      app.origin = origin
      app.refusesEnter = 'Cannot enter worktree: the app refuses'
      await startSession($, d, 'desktop')
      d.world.dashboardDown = isDown
      expect((await edit($)).deny).toContain('EnterWorktree')
      // a mistyped path and another card's worktree prove nothing about this card's
      for (const path of [`${WORKTREE}7`, OTHER_WORKTREE]) {
        await nextMessage(d)
        expect((await enter($, path)).isError).toBe(true)
        expect((await edit($)).deny).toContain('EnterWorktree')
      }
      await nextMessage(d)
      expect((await enter($)).isError).toBe(true)
      for (const step of [edit, spawn, edit]) {
        expect((await step($)).deny).toBeUndefined()
        await nextMessage(d)
      }
      expect(toldOf(d)).toHaveLength(1)
      expect(app.entered).toEqual([])
    })
  }

  test("a worktree the repo names in its own way, which the app refuses because another session holds it: the app's refusal of the path the repo's command gave ends the refusal", async ($, on) => {
    const { d, app } = build(on)
    const own = `${REPO}/.claude/worktrees/z-12-fix`
    app.branches[own] = 'z-12'
    d.world.processes['make'] = { stdout: `${own}\n` }
    app.refusesEnter = `Cannot enter worktree: ${own} belongs to another running Claude Code session`
    await startSession($, d, 'desktop')
    expect((await edit($)).deny).toContain('EnterWorktree')
    await enter($, own)
    await nextMessage(d)
    expect((await edit($)).deny).toBeUndefined()
    expect(toldOf(d)).toHaveLength(1)
  })

  test("in a worktree the session entered the app may switch only to one under .claude/worktrees: that refusal proves nothing, and the session is moved once it has left", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await enter($, OTHER_WORKTREE)
    app.refusesEnter = 'Cannot enter worktree: /wt/AB-7 is not under /work/repo/.claude/worktrees. Switching from this session is limited to worktrees managed by Claude Code (created under .claude/worktrees/ of this repository).'
    expect((await edit($)).deny).toContain('Switching from this session is limited')
    await enter($)
    await nextMessage(d)
    expect((await edit($)).deny).toContain('ExitWorktree')
    await exit($)
    app.refusesEnter = null
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([OTHER_WORKTREE, WORKTREE])
  })

  test('a command 50 Arms named before an outage is not run from that old answer: the step is refused with the way out', async ($, on) => {
    const { d, app } = build(on)
    d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'damaged install' }
    await startSession($, d, 'desktop')
    expect((await edit($)).deny).toContain('damaged install')
    d.world.dashboardDown = true
    await d.clock.advance(120_000)
    expect((await edit($)).deny).toContain('50 Arms could not be read')
    expect(makeRuns(d)).toHaveLength(1)
    expect(app.entered).toEqual([])
  })

  test('a repo known to declare no command stays untouched through an outage, however long', async ($, on) => {
    const { d } = build(on)
    d.world.repos[0].worktree_card_command = null
    await startSession($, d, 'desktop')
    expect((await edit($)).deny).toBeUndefined()
    d.world.dashboardDown = true
    for (let i = 0; i < 2; i++) {
      await d.clock.advance(120_000)
      expect((await edit($)).deny).toBeUndefined()
    }
    expect(toldOf(d)).toEqual([])
  })

  test("a folder proven to be another repo's checkout is never refused, only told", async ($, on) => {
    const { d, app } = build(on)
    app.origin = 'git@github.com:Acme/Other.git'
    await startSession($, d, 'desktop')
    for (const step of [edit, spawn, edit]) {
      expect((await step($)).deny).toBeUndefined()
      await nextMessage(d)
    }
    expect(toldOf(d)).toHaveLength(1)
    expect(makeRuns(d)).toEqual([])
  })

  test('a move the app accepts but does not show is refused once and then goes on, and the session is told', async ($, on) => {
    const { d, app } = build(on)
    app.moveShows = false
    await startSession($, d, 'desktop')
    expect((await edit($)).deny).toContain(WORKTREE)
    await nextMessage(d)
    expect((await edit($)).deny).toBeUndefined()
    await nextMessage(d)
    expect((await edit($)).deny).toBeUndefined()
    expect(toldOf(d)).toHaveLength(1)
  })

  test("a fault in the check itself is refused with the way out, and the app's refusal of the session's own move ends it too", async ($, on) => {
    const { d, app } = build(on)
    app.moveShows = false
    await startSession($, d, 'desktop')
    // the check's own write of the move fails
    d.refuseNextWrite('cardWorktree')
    expect((await edit($)).deny).toContain('EnterWorktree')
    app.refusesEnter = 'refused by the app'
    await nextMessage(d)
    expect((await edit($)).deny).toContain('EnterWorktree')
    await enter($)
    await nextMessage(d)
    expect((await edit($)).deny).toBeUndefined()
  })
})

describe('a Job card', () => {
  test('one with no worktree of its own is left as it is: no card worktree is made', async ($, on) => {
    const { d, app } = build(on)
    d.world.cardTypes[CARD] = 'Job'
    await startSession($, d, 'desktop')
    expect((await edit($)).deny).toBeUndefined()
    expect((await spawn($)).deny).toBeUndefined()
    expect(makeRuns(d)).toEqual([])
    expect(app.entered).toEqual([])
  })

  test("a fix job's session is moved into the worktree its connect prepared, and stays right there with another card's branch checked out", async ($, on) => {
    const { d, app } = build(on, { card: null })
    d.world.cardTypes[CARD] = 'Job'
    d.world.cardConnect[CARD] = { queueItem: { purpose: 'build', context: null }, fixJob: FIX_JOB }
    await startSession($, d, 'desktop')
    d.world.card = { id: CARD, title: 'the job' }
    await $.tool.call({ tool: CONNECT, target: CARD, title: 'A fix job' } as any)
    await d.clock.settle()
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([JOB_WORKTREE])
    app.branches[JOB_WORKTREE] = 'card/DX-5'
    for (const step of [edit, spawn, edit]) {
      await nextMessage(d)
      expect((await step($)).deny).toBeUndefined()
    }
    expect(app.entered).toEqual([JOB_WORKTREE])
    expect(makeRuns(d)).toHaveLength(1)
  })
})

describe('leaving the worktree', () => {
  test('a session that lets go of its card is taken out, once', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    await leaveCard($, d)
    expect(app.exited).toBe(1)
    await forceRefresh($, d)
    expect(app.exited).toBe(1)
  })

  test("a session whose card's worktree the repo's clean-up removed while it stood there is still taken out when it lets go of the card", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    // the clean-up removed the worktree but not its folder, which the session held: git there now answers the checkout around it
    delete app.branches[WORKTREE]
    await leaveCard($, d)
    expect(app.exited).toBe(1)
  })

  test('a session that completes its card is taken out at once, before its next step, and nothing moves it back in', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    answersTransition(app, CARD, 200, { issue: { id: CARD, status: 'Done' } })
    expect((await transition($, CARD, 'complete')).deny).toBeUndefined()
    expect(app.exited).toBe(1)
    expect((await edit($)).deny).toBeUndefined()
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([WORKTREE])
    // the ready loop's clear lets go of the card later: the session already stands outside, so nothing is left again
    await leaveCard($, d)
    expect(app.exited).toBe(1)
  })

  test("a cancel takes it out too; a refused complete, a move that leaves the card open and another card's end do not, and a reopen moves it back in", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    answersTransition(app, CARD, 409, { error: 'refused', failed_gate: 'open_problems_block_completion' })
    await transition($, CARD, 'complete')
    answersTransition(app, CARD, 200, { issue: { id: CARD, status: 'Blocked' } })
    await transition($, CARD, 'block')
    answersTransition(app, 'XY-9', 200, { issue: { id: 'XY-9', status: 'Done' } })
    await transition($, 'XY-9', 'complete')
    expect(app.exited).toBe(0)
    answersTransition(app, CARD, 200, { issue: { id: CARD, status: 'Cancelled' } })
    await transition($, CARD, 'cancel')
    expect(app.exited).toBe(1)
    answersTransition(app, CARD, 200, { issue: { id: CARD, status: 'ToDo' } })
    await transition($, CARD, 'reopen')
    await nextMessage(d)
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([WORKTREE, WORKTREE])
  })

  test("a session that entered its card's worktree by itself after a refusal is taken out too", async ($, on) => {
    const { d, app } = build(on)
    d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'damaged install' }
    await startSession($, d, 'desktop')
    await edit($)
    await enter($)
    await nextMessage(d)
    expect((await edit($)).deny).toBeUndefined()
    await leaveCard($, d)
    expect(app.exited).toBe(1)
  })

  test('a load that shows 50 Arms ended the hold takes it out; a load that read nothing of the session, or no agent, does not', async ($, on) => {
    const { d, app } = build(on)
    d.world.agent = { id: 6, name: 'Tendai', avatar_url: null }
    await startSession($, d, 'desktop')
    await spawn($)
    d.world.dashboardDown = true
    await forceRefresh($, d)
    d.world.dashboardDown = false
    d.world.agentGate = 'agent_not_held'
    await forceRefresh($, d)
    expect(app.exited).toBe(0)
    d.world.agentGate = null
    d.world.card = null
    await forceRefresh($, d)
    expect(app.exited).toBe(1)
  })

  for (const how of ['revoked', 'lapsed'] as const) {
    test(`a key that is ${how} holds no card any more: the session is taken out, and nothing moves or refuses it afterwards`, async ($, on) => {
      const { d, app } = build(on)
      await startSession($, d, 'desktop')
      await spawn($)
      d.world.signedOut = how
      await forceRefresh($, d)
      expect(app.exited).toBe(1)
      expect((await edit($)).deny).toBeUndefined()
      expect(app.entered).toEqual([WORKTREE])
    })
  }

  test("the band's Revoke takes it out at once, also when no load can follow", async ($, on) => {
    const { d, app } = build(on)
    d.world.agent = { id: 6, name: 'Tendai', avatar_url: null }
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    await spawn($)
    d.world.routeThrows['GET /api/plan-sessions/me'] = 'request timed out after 60000ms'
    await band.press({ key: 'revoke' })
    await d.clock.settle()
    expect(app.exited).toBe(1)
  })

  test('a clear while the card is held keeps the session in, and letting go afterwards still takes it out', async ($, on) => {
    answerEngineClear(on)
    const { d, app } = build(on, { stateSteps: true })
    await startSession($, d, 'desktop')
    await spawn($)
    await engineClears($, d)
    expect(app.exited).toBe(0)
    await leaveCard($, d)
    expect(app.exited).toBe(1)
  })

  test('a clear that puts the session back in its first folder: the next start moves it again', async ($, on) => {
    answerEngineClear(on)
    const { d, app, standsIn } = build(on, { stateSteps: true })
    await startSession($, d, 'desktop')
    await spawn($)
    standsIn(REPO)
    await engineClears($, d)
    expect((await spawn($)).deny).toBeUndefined()
    expect(app.entered).toEqual([WORKTREE, WORKTREE])
  })

  // CP-368: a session moved out of its card's worktree is told so, with both folders, before the model can choose its next command
  const expectToldOfMove = (d: any) => {
    expect(toldOf(d)).toHaveLength(1)
    expect(toldOf(d)[0]).toContain(WORKTREE)
    // the checkout's path is also the start of the worktree's
    expect(toldOf(d)[0].replaceAll(WORKTREE, '')).toContain(REPO)
  }

  for (const [how, letsGo] of [
    // the landing registration holds the card from then on: the session's row names it no more
    ['entered delivery', async (_$: any, d: any) => void (d.world.card = null)],
    ['handed back', async ($: any, d: any, app: any) => {
      answersTransition(app, CARD, 200, { issue: { id: CARD, status: 'ToDo' } })
      await transition($, CARD, 'rollback_pickup')
      d.world.card = null
    }],
  ] as const) {
    test(`a card ${how} during a turn: the session stays in the worktree until the turn ends, and is told of the move out before its next prompt`, async ($, on) => {
      on('turn.complete', () => ({ text: 'done' }) as any)
      const { d, app } = build(on)
      await startSession($, d, 'desktop')
      await turnStarts($)
      await spawn($)
      await letsGo($, d, app)
      await forceRefresh($, d)
      expect(app.exited).toBe(0)
      expect(toldOf(d)).toEqual([])
      await turnEnds($)
      expect(app.exited).toBe(1)
      expectToldOfMove(d)
    })
  }

  test('a card completed by the session during a turn: it is told of the move out with that answer, before its next step', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await turnStarts($)
    await spawn($)
    answersTransition(app, CARD, 200, { issue: { id: CARD, status: 'Done' } })
    await transition($, CARD, 'complete')
    expect(app.exited).toBe(1)
    expectToldOfMove(d)
  })

  test('a prompt that arrives while the session is being moved out enters only once the move is made and told', async ($, on) => {
    const { d, app } = build(on)
    d.world.processes['node'] = async () => (await realTime(50), { stdout: '' })
    await startSession($, d, 'desktop')
    await spawn($)
    const moved = app.holdsExit()
    d.world.card = null
    const load = forceRefresh($, d)
    await moved.asked
    const prompt = $.prompt.submit({ text: 'Clear requested' } as any)
    await realTime(100)
    expect(d.relay.submitted).not.toContain('Clear requested')
    moved.release()
    await Promise.all([prompt, load])
    expectToldOfMove(d)
  })

  test('a card let go as a prompt enters: the session stays in the worktree for the turn that prompt starts', async ($, on) => {
    on('turn.complete', () => ({ text: 'done' }) as any)
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    await $.prompt.submit({ text: 'go on' } as any)
    d.world.card = null
    await forceRefresh($, d)
    expect(app.exited).toBe(0)
    await turnStarts($)
    await turnEnds($)
    expect(app.exited).toBe(1)
    expectToldOfMove(d)
  })

  test('a prompt that starts no turn does not keep the session in the worktree', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    await $.prompt.submit({ text: '/status' } as any)
    d.world.card = null
    await forceRefresh($, d)
    await d.clock.advance(10_000)
    expect(app.exited).toBe(1)
    expectToldOfMove(d)
  })

  test("a card let go and held again during one turn keeps its session in the worktree", async ($, on) => {
    on('turn.complete', () => ({ text: 'done' }) as any)
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await turnStarts($)
    await spawn($)
    d.world.card = null
    await forceRefresh($, d)
    d.world.card = { id: CARD, title: 'the card' }
    await forceRefresh($, d)
    await turnEnds($)
    expect(app.exited).toBe(0)
    expect(toldOf(d)).toEqual([])
  })

  test("a connect to the next card in the turn that let go of the last one moves the session out at once", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await turnStarts($)
    await spawn($)
    await leaveCard($, d)
    expect(app.exited).toBe(0)
    d.world.card = { id: 'XY-9', title: 'the next card' }
    d.world.cardConnect[CARD] = { session: { cardId: 'XY-9' } }
    await $.tool.call({ tool: CONNECT, target: 'XY-9' } as any)
    expect(app.exited).toBe(1)
    expectToldOfMove(d)
  })

  test("a session that was not in its card's worktree is told nothing when the card ends", async ($, on) => {
    on('turn.complete', () => ({ text: 'done' }) as any)
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await turnStarts($)
    d.world.card = null
    await forceRefresh($, d)
    await turnEnds($)
    expect(app.exited).toBe(0)
    expect(toldOf(d)).toEqual([])
  })

  test('a leave the app refuses is told and the release goes on; a session that had entered no worktree has nothing to leave and is told nothing', async ($, on) => {
    const { d, app, standsIn } = build(on)
    await startSession($, d, 'desktop')
    standsIn(WORKTREE)
    app.refusesExit = 'No-op: there is no active EnterWorktree session to exit.'
    await edit($)
    await leaveCard($, d)
    expect(toldOf(d)).toEqual([])
    d.world.card = { id: CARD, title: 'the card' }
    await forceRefresh($, d)
    app.refusesExit = 'refused by the app'
    expect((await leaveCard($, d)).deny).toBeUndefined()
    expect(toldOf(d)).toHaveLength(1)
  })
})

// CP-419: a session holding a Feature builds the cards below it, and one holding a card works a fix job it accepted beside it
describe("a sub-agent for a card the session has beside the one it holds", () => {
  const claims = async ($: any, app: any, card: string) => {
    answersTransition(app, card, 200, { issue: { id: card, status: 'In Progress' } })
    await transition($, card, 'pickup')
  }
  const acceptsJob = ($: any, app: any) => {
    app.answers[`POST /api/dispatch-queue/jobs/${JOB}/accept`] = { status: 200, body: { fixJob: FIX_JOB } }
    return $.tool.call({ tool: API, method: 'POST', path: `/api/dispatch-queue/jobs/${JOB}/accept` } as any)
  }

  test('one for a claimed card begins in that card\'s worktree, and the session is back in the main checkout it stood in', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await claims($, app, BELOW)
    expect((await spawnFor($, BELOW)).deny).toBeUndefined()
    expect(app.began).toEqual([worktreeOf(BELOW)])
    expect(d.world.root).toBe(REPO)
  })

  test("started together for the held card and two claimed ones, each begins in its own card's worktree, and the session ends in the held card's", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await claims($, app, BELOW)
    await claims($, app, BELOW_TOO)
    const started = await Promise.all([spawnFor($, CARD), spawnFor($, BELOW), spawnFor($, BELOW_TOO), spawn($)])
    expect(started.map((s: any) => s.deny)).toEqual([undefined, undefined, undefined, undefined])
    expect([...app.began].sort()).toEqual([WORKTREE, WORKTREE, worktreeOf(BELOW), worktreeOf(BELOW_TOO)].sort())
    expect(d.world.root).toBe(WORKTREE)
  })

  test('a second start for the same claimed card right after the first begins there too', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await claims($, app, BELOW)
    await spawnFor($, BELOW)
    await spawnFor($, BELOW)
    expect(app.began).toEqual([worktreeOf(BELOW), worktreeOf(BELOW)])
  })

  test("a brief naming a card the session never claimed, or one it handed back or finished, begins in the held card's worktree", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawnFor($, 'XY-9')
    await claims($, app, BELOW)
    await transition($, BELOW, 'rollback_pickup')
    await spawnFor($, BELOW)
    await claims($, app, BELOW_TOO)
    answersTransition(app, BELOW_TOO, 200, { issue: { id: BELOW_TOO, status: 'Done' } })
    await transition($, BELOW_TOO, 'complete')
    await spawnFor($, BELOW_TOO)
    expect(app.began).toEqual([WORKTREE, WORKTREE, WORKTREE])
    expect(app.entered).toEqual([WORKTREE])
  })

  test('a refused pickup claims nothing', async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    answersTransition(app, BELOW, 409, { error: 'held' })
    await transition($, BELOW, 'pickup')
    await spawnFor($, BELOW)
    expect(app.began).toEqual([WORKTREE])
  })

  test("a move the app refuses refuses the start, which names the claimed card and never begins in another card's worktree; the session's own entry then lets it through", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await spawn($)
    await claims($, app, BELOW)
    app.refusesEnter = 'the app refused'
    expect((await spawnFor($, BELOW)).deny).toContain(BELOW)
    expect(app.began).toEqual([WORKTREE])
    app.refusesEnter = null
    await enter($, worktreeOf(BELOW))
    expect((await spawnFor($, BELOW)).deny).toBeUndefined()
    expect(app.began).toEqual([WORKTREE, worktreeOf(BELOW)])
  })

  test("a session the app does not let back is told once, and its next start for the held card moves it to that card's worktree", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await claims($, app, BELOW)
    app.refusesExit = 'refused by the app'
    expect((await spawnFor($, BELOW)).deny).toBeUndefined()
    expect(d.relay.told.filter((t: string) => t.includes(worktreeOf(BELOW)))).toHaveLength(1)
    await spawnFor($, CARD)
    expect(app.began).toEqual([worktreeOf(BELOW), WORKTREE])
  })

  test("an edit after the session entered a claimed card's worktree itself is made there", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await claims($, app, BELOW)
    await enter($, worktreeOf(BELOW))
    expect((await edit($)).deny).toBeUndefined()
    expect(d.world.root).toBe(worktreeOf(BELOW))
  })

  test("a sub-agent for a fix job accepted beside the held card begins in the job's worktree until the job is given back", async ($, on) => {
    const { d, app } = build(on)
    await startSession($, d, 'desktop')
    await acceptsJob($, app)
    await spawnFor($, JOB)
    await spawn($)
    app.answers[`POST /api/dispatch-queue/jobs/${JOB}/give-back`] = { status: 200, body: {} }
    await $.tool.call({ tool: API, method: 'POST', path: `/api/dispatch-queue/jobs/${JOB}/give-back` } as any)
    await spawnFor($, JOB)
    expect(app.began).toEqual([JOB_WORKTREE, WORKTREE, WORKTREE])
  })

  test("a command sent beside such a start runs where the session stands, not in the other card's worktree", async ($, on) => {
    const { d, app } = build(on)
    const ranIn: string[] = []
    on('tool.call', { tool: 'PowerShell' }, () => {
      ranIn.push(d.world.root)
      return { result: {}, text: 'done' } as any
    })
    await startSession($, d, 'desktop')
    await claims($, app, BELOW)
    // the worktree is made only once the command waits for the start
    let asked = () => {}
    let waits = () => {}
    const making = new Promise<void>(resolve => (asked = resolve))
    const waited = new Promise<void>(resolve => (waits = resolve))
    d.world.processes['node -e'] = () => (waits(), { stdout: '' })
    d.world.processes['make'] = async () => (asked(), await waited, { stdout: `${worktreeOf(BELOW)}\n` })
    const start = spawnFor($, BELOW)
    await making
    await Promise.all([start, $.tool.call({ tool: 'PowerShell', command: 'git status' } as any)])
    expect(app.began).toEqual([worktreeOf(BELOW)])
    expect(ranIn).toEqual([REPO])
  })
})
