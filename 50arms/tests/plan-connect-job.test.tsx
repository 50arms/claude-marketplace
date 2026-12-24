import "./run-tests-with-npm-test.generated"
// CP-206 (DX-8681): a ready session takes a queued job by answering the connect message with `session_connect` and the named target. The connect holds the job on the server; the plugin takes and
// leaves nothing. For a fix Job card the connect's answer carries `fixJob`: the plugin runs the repo's `worktree_command` (tokens filled) from the session's checkout before the model is told the
// answer, and the answer gains one line, the path or why no worktree could be made (once per job and error). A `message` dispatch gets no worktree and no building text.
import { describe, expect } from 'claude-code/testing'

import { mainCheckoutOf } from '../hooks/builder/worktree'
import { COMMAND_OUTPUT_END_MAX, folderIsOtherRepo, folderIsRepoError, jobPlanOf, worktreePathOf } from '../hooks/ready/connect-job'
import { fromPending, StalePendingError } from '../hooks/relay/outbox'
import { test, SURFACES, dashboard, startSession } from './plan-kit'

const CARD = 'DX-90'
const ITEM = 41
const CONNECT = { tool: 'mcp__plugin_50arms_platform__session_connect', target: CARD, title: 'Tendai: DX-90 A fix job' } as any
const WORKTREE_PATH = '/work/repo/.claude/worktrees/batch-fix'
// the `fixJob` a card connect answers for a fix Job card (lockJobAnswer)
const FIX_JOB = {
  item_id: ITEM,
  repo: 'danxbot',
  target_branch: 'main',
  branch: 'batch-fix',
  red_sha: 'abc123',
  failures: [{ check: 'test', file: 'src/a.test.ts' }],
  cards: [{ card: 'DX-1', title: 'A card', sha: 'def456' }],
  last_verdict: null,
  worktree: { branch: 'batch-fix', commit: 'abc123', folder: '.claude/worktrees/batch-fix' },
  worktree_command: ['make', 'add-worktree', 'BRANCH={branch}', 'AT={commit}'],
  instruction: 'Fix every listed failure together.',
}
const BUILD = { purpose: 'build', context: null }

const makeRuns = (d: any) => d.runCalls.filter((argv: string[]) => argv[0] === 'make')
// CP-344: the folder each worktree command ran in (the kit's main checkout is `/work`; the session stands in its worktree `/work/.claude/worktrees/kit`)
const makeFolders = (d: any) => d.runFolders.filter((r: any) => r.argv[0] === 'make').map((r: any) => r.cwd)
const said = (r: any): string => ((r?.context ?? []) as string[]).join('\n')
// no route of the deleted take and leave is called
const queueCalls = (d: any) => d.api.filter((a: any) => String(a.path).startsWith('/api/dispatch-queue/'))
// the give-back of a fix Job card whose worktree could not be made (CP-215, DX-7788)
const giveBacks = (d: any) => d.api.filter((a: any) => a.method === 'DELETE' && a.path === '/api/plan-sessions/me/connect')
// the tool's own answer under the plugin's hook: the card connect envelope, with what the test scripted in `world.cardConnect`
const answersConnects = (on: any, d: any) =>
  on('tool.call', { tool: CONNECT.tool }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { session: { cardId: CARD }, ...(d.world.cardConnect[CARD] ?? {}) } }), isError: false }) as any)
const connect = async ($: any, d: any) => {
  const r = await $.tool.call(CONNECT)
  await d.clock.settle()
  return r
}

describe('how much of a failed worktree command the error quotes', () => {
  const errorOf = (stderr: string) => (worktreePathOf(['make'], { exitCode: 2, stdout: '', stderr }) as { error: string }).error
  const start = 'a'.repeat(COMMAND_OUTPUT_END_MAX)
  const end = 'z'.repeat(COMMAND_OUTPUT_END_MAX)

  test('output up to both ends\' length is quoted whole, and of a longer one only the two ends', () => {
    expect(errorOf(start + end)).toBe(`the worktree command \`make\` exited 2: ${start}${end}`)
    expect(errorOf(`${start}${'m'.repeat(50_000)}${end}`)).toBe(`the worktree command \`make\` exited 2: ${start} [… 50000 characters left out …] ${end}`)
  })
})

describe('what a connect answer asks the plugin to prepare', () => {
  test('a fix job names its worktree and command, filled with its branch and commit', () => {
    expect(jobPlanOf({ queueItem: BUILD, fixJob: FIX_JOB })).toEqual({
      itemId: ITEM,
      worktree: { branch: 'batch-fix', commit: 'abc123' },
      argv: ['make', 'add-worktree', 'BRANCH=batch-fix', 'AT=abc123'],
    })
  })

  test('no fixJob, or a message dispatch, prepares nothing', () => {
    expect(jobPlanOf({ queueItem: BUILD, fixJob: null })).toBe(null)
    expect(jobPlanOf({ queueItem: BUILD })).toBe(null)
    expect(jobPlanOf({ queueItem: { purpose: 'message', context: 'a review' }, fixJob: FIX_JOB })).toBe(null)
    expect(jobPlanOf(undefined)).toBe(null)
  })

  test('a fixJob that cannot be read is the reason, never a guess', () => {
    expect(jobPlanOf({ fixJob: { ...FIX_JOB, worktree: { branch: 'x' } } })).toEqual({ malformed: 'the connect answered a fixJob with no worktree branch or commit', itemId: ITEM })
    expect(jobPlanOf({ fixJob: { ...FIX_JOB, worktree_command: [] } })).toMatchObject({ malformed: expect.stringContaining('no worktree_command'), itemId: ITEM })
    expect(jobPlanOf({ fixJob: { ...FIX_JOB, item_id: 'x' } })).toMatchObject({ malformed: expect.stringContaining('no item_id'), itemId: null })
  })
})

describe('an outbox entry an older module saved', () => {
  test('one that holds an offer fails loud as a stale entry, with no fallback reader', () => {
    const saved = { planId: 23, cursor: 'c1', text: 'x', urgent: false, acks: [], offer: { item_id: ITEM, assignment_id: 7 } }
    expect(() => fromPending([saved], 23, 1)).toThrow(StalePendingError)
    const { offer, ...plain } = saved
    expect(fromPending([plain], 23, 1)).toHaveLength(1)
  })
})

for (const surface of SURFACES) {
  describe(`a ready session answering a connect message on ${surface}`, () => {
    test('a fix Job card: the filled worktree command runs before the model is told the answer, which gains the path; nothing is taken or left', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { stdout: `starting pass\n${WORKTREE_PATH}\n` }
      await startSession($, d, surface)
      const r = await connect($, d)
      expect(d.runCalls).toContainEqual(['make', 'add-worktree', 'BRANCH=batch-fix', 'AT=abc123'])
      expect(said(r)).toContain(WORKTREE_PATH)
      expect(said(r)).toContain('on batch-fix at abc123')
      expect(queueCalls(d)).toEqual([])
    })

    test('a session standing in a card worktree runs the command from the repo main checkout, never inside that worktree', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { stdout: `${WORKTREE_PATH}\n` }
      await startSession($, d, surface)
      await connect($, d)
      expect(makeFolders(d)).toEqual(['/work'])
    })

    test('a repo whose main checkout git cannot name runs no command; the job goes back with why', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['git'] = (argv: string[]) => (argv[1] === 'worktree' ? { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' } : { stdout: '' })
      await startSession($, d, surface)
      const r = await connect($, d)
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).toContain('fatal: not a git repository')
      expect(giveBacks(d)).toEqual([expect.objectContaining({ body: { worktree_error: 'checkout_unverified' } })])
    })

    describe('the repo command runs under the right bash with the session environment', () => {
      const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe'
      const bashJob = (d: any) => {
        d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: { ...FIX_JOB, worktree_command: ['bash', 'scripts/50arms-command.sh', 'add-worktree', 'BRANCH={branch}'] } }
        d.world.processes[GIT_BASH] = { stdout: `${WORKTREE_PATH}\n` }
        d.world.processes['bash'] = { stdout: `${WORKTREE_PATH}\n` }
      }
      const onWindows = (d: any) => {
        d.setEnv('SystemDrive', 'C:')
        d.setEnv('ProgramFiles', 'C:\\Program Files')
      }

      test('Windows with a Git bash: it runs by its path, with the session variables', async ($, on) => {
        const d = dashboard(on)
        answersConnects(on, d)
        bashJob(d)
        onWindows(d)
        d.world.files['/Program Files/Git/bin/bash.exe'] = 'x'
        await startSession($, d, surface)
        const r = await connect($, d)
        const at = d.runCalls.findIndex((argv: string[]) => argv[0] === GIT_BASH)
        expect(d.runCalls[at]).toEqual([GIT_BASH, 'scripts/50arms-command.sh', 'add-worktree', 'BRANCH=batch-fix'])
        expect(d.runEnvs[at].CLAUDE_CODE_SESSION_ID).toBe(d.world.sessionId)
        expect(said(r)).toContain(WORKTREE_PATH)
      })

      test('Windows with no Git bash: nothing runs and the failure names where it looked', async ($, on) => {
        const d = dashboard(on)
        answersConnects(on, d)
        bashJob(d)
        onWindows(d)
        await startSession($, d, surface)
        const r = await connect($, d)
        expect(d.runCalls.filter((argv: string[]) => argv[0] === 'bash' || argv[0] === GIT_BASH)).toEqual([])
        expect(said(r)).toContain("Git for Windows' bash")
        expect(said(r)).toContain('C:\\Program Files\\Git\\bin\\bash.exe')
      })

      test('a host that is not Windows runs bash as given, still with the session variables', async ($, on) => {
        const d = dashboard(on)
        answersConnects(on, d)
        bashJob(d)
        await startSession($, d, surface)
        await connect($, d)
        const at = d.runCalls.findIndex((argv: string[]) => argv[0] === 'bash')
        expect(at).toBeGreaterThan(-1)
        expect(d.runEnvs[at].CLAUDE_CODE_SESSION_ID).toBe(d.world.sessionId)
      })

      test('a hookEnv that rejects is a named failure and no run', async ($, on) => {
        const d = dashboard(on)
        answersConnects(on, d)
        bashJob(d)
        d.hookEnvFails()
        await startSession($, d, surface)
        const r = await connect($, d)
        expect(d.runCalls.filter((argv: string[]) => argv[0] === 'bash')).toEqual([])
        expect(said(r)).toContain('plugin data folder')
      })
    })

    test('a connect answer with no fix job runs no command and adds nothing', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: null }
      await startSession($, d, surface)
      const r = await connect($, d)
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).not.toContain('worktree')
      expect(queueCalls(d)).toEqual([])
    })

    test('a message dispatch reaches the model with its purpose and context as written, prepares no worktree and tells it to build nothing', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: { purpose: 'message', context: 'A reviewer asked about the retry delay.' }, fixJob: FIX_JOB }
      await startSession($, d, surface)
      const r = await connect($, d)
      expect(makeRuns(d)).toEqual([])
      expect(JSON.parse(String(r?.text)).body.queueItem).toEqual({ purpose: 'message', context: 'A reviewer asked about the retry delay.' })
      expect(said(r)).not.toMatch(/worktree|build/i)
      expect(queueCalls(d)).toEqual([])
    })

    test('a failed worktree command is one failure line naming its exit and output; the job is given back with only the error', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'fatal: origin has no commit abc123' }
      await startSession($, d, surface)
      const r = await connect($, d)
      expect(said(r)).toContain(`the queued job for ${CARD}`)
      expect(said(r)).not.toContain(String(ITEM))
      expect(said(r)).toContain('`make add-worktree BRANCH=batch-fix AT=abc123`')
      expect(said(r)).toContain('exited 2')
      expect(said(r)).toContain('fatal: origin has no commit abc123')
      expect(said(r)).toContain('gave the job back to the queue')
      expect(said(r)).not.toContain('still holds')
      expect(queueCalls(d)).toEqual([])
      expect(giveBacks(d)).toEqual([{ method: 'DELETE', path: '/api/plan-sessions/me/connect', query: { target: CARD }, body: { worktree_error: 'command_failed:2' } }])
    })

    test('a give-back the dashboard refuses is told as it is and is not sent again, not even by a reconnect of the holder', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'shared install damaged' }
      d.world.giveBack = { status: 403, body: { error: 'not your job' } }
      await startSession($, d, surface)
      const r = await connect($, d)
      expect(said(r)).toContain('dashboard refused')
      expect(said(r)).toContain('not your job')
      expect(said(r)).toContain('did not try again')
      expect(said(await connect($, d))).toBe('')
      expect(giveBacks(d)).toHaveLength(1)
    })

    test('a worktree command the engine cannot run, and an answer with no path, are failure lines too', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { stdout: '', throws: 'spawn make ENOENT' }
      await startSession($, d, surface)
      expect(said(await connect($, d))).toContain('spawn make ENOENT')
      d.world.processes['make'] = { stdout: 'worktree ready at: somewhere\n' }
      expect(said(await connect($, d))).toContain('printed no worktree path as its last line')
      expect(giveBacks(d).map((a: any) => a.body)).toEqual([{ worktree_error: 'command_not_run' }, { worktree_error: 'unusable_worktree' }])
    })

    test('a fixJob that cannot be read runs no command and says why', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: { ...FIX_JOB, worktree: { branch: 'batch-fix' } } }
      await startSession($, d, surface)
      const r = await connect($, d)
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).toContain('no worktree branch or commit')
      expect(giveBacks(d).map((a: any) => a.body)).toEqual([{ worktree_error: 'unsupported_command' }])
      expect(queueCalls(d)).toEqual([])
    })

    test('the model is told the same failure of the same job once; a different error, another job, or a failure after a success is told', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'shared install damaged' }
      await startSession($, d, surface)
      expect(said(await connect($, d))).toContain('shared install damaged')
      // the holder's reconnect: the same answer, the same failure, no second line
      expect(said(await connect($, d))).toBe('')
      d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'no space left on device' }
      expect(said(await connect($, d))).toContain('no space left on device')
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: { ...FIX_JOB, item_id: ITEM + 1 } }
      expect(said(await connect($, d))).toContain(`the queued job for ${CARD}`)
      // a success starts the job over
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { stdout: `${WORKTREE_PATH}\n` }
      expect(said(await connect($, d))).toContain(WORKTREE_PATH)
      d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'no space left on device' }
      expect(said(await connect($, d))).toContain('no space left on device')
    })

    test('a reload while the worktree is prepared leaves the hold: the plugin calls no queue route during it, and a state record of the old take leaves nothing', async ($, on) => {
      const d = dashboard(on)
      answersConnects(on, d)
      d.world.cardConnect[CARD] = { queueItem: BUILD, fixJob: FIX_JOB }
      d.world.processes['make'] = { stdout: `${WORKTREE_PATH}\n` }
      // what a module of the previous release kept while it took a job: nothing reads it, nothing is left
      d.seedState('queueJobTaking', { item_id: ITEM, assignment_id: 7 })
      await startSession($, d, surface)
      let release!: () => void
      d.world.processHolds.push({ command: 'make add-worktree BRANCH=batch-fix AT=abc123', hold: new Promise<void>(resolve => (release = resolve)) })
      const pending = $.tool.call(CONNECT)
      await d.clock.settle()
      expect(queueCalls(d)).toEqual([])
      release()
      expect(said(await pending)).toContain(WORKTREE_PATH)
      await d.clock.settle()
      expect(queueCalls(d)).toEqual([])
    })
  })
}

// CP-218 (DX-9096), CP-344: a session holding a plan or a card accepts a queued Job card beside it on the general accept route; for a fix job the answer is `{fixJob}` like a connect's, and the plugin
// prepares the worktree the same way, in the job's repo only, from its main checkout
const ACCEPT = { tool: 'mcp__plugin_50arms_platform__50arms_api', method: 'POST', path: `/api/dispatch-queue/jobs/${CARD}/accept` } as any
const GIVE_BACK = `/api/dispatch-queue/jobs/${CARD}/give-back`
const answersAccept = (on: any, answer: { ok: boolean; status: number; body: any }) =>
  on('tool.call', { tool: ACCEPT.tool }, () => ({ result: {}, text: JSON.stringify(answer), isError: !answer.ok }) as any)
const accept = async ($: any, d: any) => {
  const r = await $.tool.call(ACCEPT)
  await d.clock.settle()
  return r
}
const OK_ACCEPT = { ok: true, status: 200, body: { fixJob: FIX_JOB } }
// the main checkout `/work` is a clone of `origin`: git's worktree list names it, its origin is asked there
const inRepo = (d: any, origin: { stdout: string; exitCode?: number; stderr?: string }) => {
  d.world.processes['git'] = (argv: string[], cwd: string | undefined) =>
    argv[1] === 'worktree' ? { stdout: 'worktree /work\nHEAD abc\nbranch refs/heads/main\n\nworktree /work/.claude/worktrees/kit\nHEAD def\nbranch refs/heads/card/DX-77\n' } : argv[1] === 'remote' && cwd === '/work' ? origin : { exitCode: 2, stdout: '', stderr: `unexpected git ${argv.join(' ')} in ${cwd}` }
}
const inJobRepo = (d: any) => {
  d.world.repos = [{ name: 'danxbot', github_remote: { owner: 'Flytedesk', repo: 'danxbot' } }]
  inRepo(d, { stdout: 'https://github.com/Flytedesk/danxbot.git' })
}

describe('the repo main checkout git names (pure)', () => {
  test('the first worktree listed is the main checkout, from a linked worktree too', () => {
    expect(mainCheckoutOf({ exitCode: 0, stdout: 'worktree C:/r\r\nHEAD a\r\nbranch refs/heads/main\r\n\r\nworktree C:/r/.claude/worktrees/X-1\r\nHEAD b\r\n', stderr: '' })).toEqual({ path: 'C:/r' })
  })
  test('a bare repo, an empty list and a git that fails are each the reason, never a path', () => {
    expect(mainCheckoutOf({ exitCode: 0, stdout: 'worktree /r.git\nbare\n', stderr: '' })).toEqual({ error: expect.stringContaining('bare') })
    expect(mainCheckoutOf({ exitCode: 0, stdout: '', stderr: '' })).toEqual({ error: expect.stringContaining('no main checkout') })
    expect(mainCheckoutOf({ exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' })).toEqual({ error: expect.stringContaining('fatal: not a git repository') })
  })
})

describe('whether a folder is the job repo checkout (pure)', () => {
  test('only the repo whose remote is the folder origin passes; every other case is the reason', () => {
    expect(folderIsRepoError('danxbot', { origin: 'Flytedesk/danxbot' }, 'flytedesk/danxbot')).toBe(null)
    expect(folderIsRepoError('danxbot', { origin: 'Flytedesk/other' }, 'Flytedesk/danxbot')).toContain('not the danxbot checkout')
    expect(folderIsRepoError('danxbot', { error: 'it has no origin remote' }, 'Flytedesk/danxbot')).toContain('it has no origin remote')
    expect(folderIsRepoError('danxbot', { origin: 'Flytedesk/danxbot' }, null)).toContain('no GitHub remote')
    expect(folderIsRepoError(null, { origin: 'a/b' }, 'a/b')).toContain('names no repo')
    expect(folderIsOtherRepo({ origin: 'a/b' }, 'A/c')).toBe(true)
    expect(folderIsOtherRepo({ origin: 'a/b' }, 'A/B')).toBe(false)
    expect(folderIsOtherRepo({ error: 'x' }, 'a/b')).toBe(false)
    expect(folderIsOtherRepo({ origin: 'a/b' }, null)).toBe(false)
  })
})

for (const surface of SURFACES) {
  describe(`a session accepting a queued job beside its plan or card on ${surface}`, () => {
    test('the accept answer gains the worktree path after the filled command runs in the job repo main checkout', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, OK_ACCEPT)
      inJobRepo(d)
      d.world.processes['make'] = { stdout: `starting pass
${WORKTREE_PATH}
` }
      await startSession($, d, surface)
      const r = await accept($, d)
      expect(d.runCalls).toContainEqual(['make', 'add-worktree', 'BRANCH=batch-fix', 'AT=abc123'])
      expect(makeFolders(d)).toEqual(['/work'])
      expect(said(r)).toContain(WORKTREE_PATH)
      expect(said(r)).toContain('on batch-fix at abc123')
    })

    test('a job of another kind answers no fixJob: nothing runs and nothing is added', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, { ok: true, status: 200, body: {} })
      inJobRepo(d)
      await startSession($, d, surface)
      const r = await accept($, d)
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).toBe('')
    })

    test('an accept on the older fix-job route is prepared the same way and gives back on that route', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, OK_ACCEPT)
      inJobRepo(d)
      inRepo(d, { stdout: 'https://github.com/Flytedesk/other-repo.git' })
      await startSession($, d, surface)
      const r = await $.tool.call({ ...ACCEPT, path: `/api/dispatch-queue/fix-jobs/${CARD}/accept` })
      await d.clock.settle()
      expect(said(r)).toContain('gave the job back')
      expect(d.api.filter((a: any) => a.method === 'POST' && String(a.path).endsWith('/give-back')).map((a: any) => a.path)).toEqual([`/api/dispatch-queue/fix-jobs/${CARD}/give-back`])
    })

    test('a failing command is one failure line naming its exit; the accept stands', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, OK_ACCEPT)
      inJobRepo(d)
      d.world.processes['make'] = { exitCode: 2, stdout: '', stderr: 'fatal: origin has no commit abc123' }
      await startSession($, d, surface)
      const r = await accept($, d)
      expect(said(r)).toContain('exited 2')
      expect(said(r)).toContain('fatal: origin has no commit abc123')
      expect(said(r)).toContain(`POST ${GIVE_BACK}`)
      expect(said(r)).toContain('accept the job again')
      expect(said(await accept($, d))).toBe('')
    })

    test('a refused accept runs nothing and adds nothing', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, { ok: false, status: 409, body: { error: 'job_taken' } })
      inJobRepo(d)
      await startSession($, d, surface)
      const r = await accept($, d)
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).toBe('')
    })

    test('a folder that is another repo runs no command, the hook gives the job back itself and tells the model once', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, OK_ACCEPT)
      inJobRepo(d)
      inRepo(d, { stdout: 'https://github.com/Flytedesk/other-repo.git' })
      await startSession($, d, surface)
      const r = await accept($, d)
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).toContain('Flytedesk/other-repo, not the danxbot checkout')
      expect(said(r)).toContain('gave the job back')
      expect(said(r)).not.toContain('POST /api/dispatch-queue')
      expect(d.api.filter((a: any) => a.method === 'POST' && a.path === GIVE_BACK)).toHaveLength(1)
      expect(said(await accept($, d))).toBe('')
    })

    test('a refused give-back reaches the model as it answered and is not retried', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, OK_ACCEPT)
      inJobRepo(d)
      inRepo(d, { stdout: 'https://github.com/Flytedesk/other-repo.git' })
      d.world.fixJobGiveBack = { status: 409, body: { error: 'not_holder' } }
      await startSession($, d, surface)
      const r = await accept($, d)
      expect(said(r)).toContain('50 Arms refused')
      expect(said(r)).toContain('not_holder')
      expect(said(r)).toContain('does not retry')
      expect(d.api.filter((a: any) => String(a.path).endsWith('/give-back'))).toHaveLength(1)
    })

    test('a doubt that is not another repo (no origin remote) gives nothing back and keeps the failure line', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, OK_ACCEPT)
      inJobRepo(d)
      inRepo(d, { exitCode: 2, stdout: '', stderr: 'fatal: no origin' })
      await startSession($, d, surface)
      const r = await accept($, d)
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).toContain('it has no origin remote')
      expect(said(r)).toContain(GIVE_BACK)
      expect(d.api.filter((a: any) => String(a.path).endsWith('/give-back'))).toEqual([])
    })

    test('another path of 50arms_api is untouched', async ($, on) => {
      const d = dashboard(on)
      answersAccept(on, OK_ACCEPT)
      inJobRepo(d)
      await startSession($, d, surface)
      const r = await $.tool.call({ ...ACCEPT, path: '/api/issues/DX-90' })
      await d.clock.settle()
      expect(makeRuns(d)).toEqual([])
      expect(said(r)).toBe('')
    })
  })
}
