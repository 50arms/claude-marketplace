import "./run-tests-with-npm-test.generated"
// CP-249: a ready session that takes a card of another repo moves into that repo's folder and clears, so the card is worked under that repo's own instructions. The model's connect is answered without the card, the look at the
// turn's end moves the session with the app's own tool, waits until it stands there and clears it by the compaction clear's path; a session that cannot move gives the card back with the reason.
import { describe, expect } from 'claude-code/testing'

import { compactionClearMarkKey } from '../hooks/compaction/control'
import { LOCK_STALE_MS } from '../hooks/plan/config'
import { READY_TICK_MS } from '../hooks/ready/loop'
import { PERSON_CAME, MOVE_POLL_MS, MOVE_WAIT_MS, REPO_MOVE_WAITS, CHANGE_DIRECTORY_TOOL, isPersonsPrompt, judgeRepoMove, settleVerdict } from '../hooks/ready/repo-move'
import { SESSION_REPOS_FILE, sessionReposOf, sessionReposPath, sessionReposText, trustedFoldersOf, trustFilePath } from '../hooks/ready/session-repos'
import type { RepoMove, RepoMoveFacts } from '../hooks/ready/repo-move'
import { test, dashboard, startSession, bindRole, roleEntry, HOME_DIR, OWN_SESSION, SESSION_ID, CLOCK_START } from './plan-kit'

const CARD = 'PL-3'
const OTHER_CARD = 'PL-4'
const APP = '/work/app'
const PLUGINS = '/work/plugins'
const DOCS = '/work/docs'
const ORIGINS: Record<string, string> = { [APP]: 'git@github.com:acme/app.git', [PLUGINS]: 'git@github.com:acme/plugins.git', [DOCS]: 'git@github.com:acme/docs.git' }
const TRUST_FILE = `${HOME_DIR}/.claude.json`
// a checkout with no origin remote
const LOCAL_ONLY = '/work/local-only'
const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
const HOST_VAR = 'CLAUDE_CODE_HOST_SESSION_ID'
const HOST = 'local_move-test'
const AGENT = { id: 6, name: 'Tendai', avatar_url: null }
const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'completed' }

const facts = (over: Partial<RepoMoveFacts> = {}): RepoMoveFacts => ({
  card: CARD,
  repo: 'plugins',
  folderIs: 'other',
  repoRemote: 'acme/plugins',
  folders: [{ remote: 'acme/plugins', folder: PLUGINS }],
  mode: 'bypassPermissions',
  refused: new Map(),
  conversation: false,
  holds: [CARD],
  standing: null,
  ...over,
})

describe('the machine names the repos a session may move to, and the one judgement of a move', () => {
  test("the repos a session may move into come from the folders the Claude config file trusts by their own entry: either spelling of a Windows folder counts, another host's key, a share and an untrusted folder never do; no file trusts nothing; a file that is not the record fails loud", () => {
    const record = (projects: unknown) => JSON.stringify({ numStartups: 3, projects })
    expect(trustedFoldersOf(null, TRUST_FILE)).toEqual([])
    expect(trustedFoldersOf(JSON.stringify({ numStartups: 1 }), TRUST_FILE)).toEqual([])
    expect(
      trustedFoldersOf(
        record({
          [PLUGINS]: { hasTrustDialogAccepted: true },
          [APP]: { hasTrustDialogAccepted: false },
          'C:\\work\\win': { hasTrustDialogAccepted: true },
          'C:/work/win': { hasTrustDialogAccepted: false },
          'C:/work/forward': { hasTrustDialogAccepted: true },
          'C:\\work\\forward': { hasTrustDialogAccepted: true },
          'wsl:ubuntu:/home/u/app': { hasTrustDialogAccepted: true },
          'ssh:host:/srv/app': { hasTrustDialogAccepted: true },
          '\\\\server\\share': { hasTrustDialogAccepted: true },
          '/work/unanswered': {},
        }),
        TRUST_FILE,
      ),
    ).toEqual([PLUGINS, 'C:\\work\\win', 'C:/work/forward'])
    // the app's own file may begin with a byte-order mark
    expect(trustedFoldersOf(`\uFEFF${record({ [DOCS]: { hasTrustDialogAccepted: true } })}`, TRUST_FILE)).toEqual([DOCS])
    for (const text of ['{', '[]', 'null', '"x"', record([]), record(7)]) expect(() => trustedFoldersOf(text, TRUST_FILE)).toThrow(`bad_config: ${TRUST_FILE}`)
    expect(trustFilePath(HOME_DIR, undefined)).toBe(TRUST_FILE)
    expect(trustFilePath(HOME_DIR, '')).toBe(TRUST_FILE)
    expect(trustFilePath(HOME_DIR, '/cfg')).toBe('/cfg/.claude.json')
  })

  test('the generated list holds one entry per checkout folder, sorted, in the documented shape', () => {
    const repos = sessionReposOf([
      { remote: 'acme/plugins', folder: PLUGINS },
      { remote: 'Acme/App', folder: APP },
      { remote: 'acme/plugins', folder: 'C:\\Work\\Plugins' },
      { remote: 'acme/plugins', folder: 'c:/work/plugins' },
    ])
    expect(repos).toEqual([
      { remote: 'Acme/App', folder: APP },
      { remote: 'acme/plugins', folder: '/work/plugins' },
      { remote: 'acme/plugins', folder: 'C:\\Work\\Plugins' },
    ])
    expect(JSON.parse(sessionReposText(repos, '2026-12-08T00:00:00.000Z', TRUST_FILE))).toEqual({ schema: 1, generated_at: '2026-12-08T00:00:00.000Z', trust_file: TRUST_FILE, repos })
    expect(sessionReposPath(HOME_DIR)).toBe(`${HOME_DIR}/.config/danxbot/${SESSION_REPOS_FILE}`)
  })

  test('a prompt is a person\'s unless the engine names a machine-made origin: a missing, unclassified or unknown origin fails closed', () => {
    for (const origin of [{ kind: 'composer' }, { kind: 'bridge' }, { kind: 'sdk' }, { kind: 'unclassified' }, { kind: 'auto-continuation' }, { kind: 'slack-ping' }, { kind: 'a-kind-from-a-newer-engine' }, {}, undefined, null]) expect(isPersonsPrompt(origin as any)).toBe(true)
    for (const origin of [{ kind: 'task-notification' }, { kind: 'projects-relay' }, { kind: 'channel' }, { kind: 'peer' }, { kind: 'peer-send-message' }, { kind: 'scheduled-trigger' }, { kind: 'coordinator' }, { kind: 'observer' }, { kind: 'plugin', name: 'another' }]) expect(isPersonsPrompt(origin as any)).toBe(false)
  })

  test('a recorded move is settled by where the session stands: dropped when it expires while the session is elsewhere, waited on while it is elsewhere, cleared when it landed late for the queue\'s card, moved back in every other case, and never expired while the session stands in the card folder', () => {
    const move: RepoMove = { card: CARD, repo: 'plugins', folder: PLUGINS, origin: APP, failed: false, backAsked: false, until: 1000 }
    const at = (over: Partial<Parameters<typeof settleVerdict>[1]> = {}) => ({ now: 500, root: PLUGINS, queueJob: CARD as string | null, personSpoke: false, ...over })
    expect(settleVerdict(move, at({ now: 1001, root: APP }))).toBe('drop')
    expect(settleVerdict(move, at({ now: 1001, root: '/work/elsewhere' }))).toBe('drop')
    // the folder and the conversation disagree for as long as the session stands in the card folder, however old the record
    expect(settleVerdict(move, at({ now: 1001 }))).toBe('clear')
    expect(settleVerdict({ ...move, failed: true }, at({ now: 1001 }))).toBe('back')
    expect(settleVerdict(move, at({ root: APP }))).toBe('wait')
    expect(settleVerdict(move, at({ root: '/work/plugins/.claude/worktrees/x' }))).toBe('wait')
    expect(settleVerdict(move, at())).toBe('clear')
    expect(settleVerdict(move, at({ root: 'C:\\Work\\Plugins\\' }))).toBe('wait')
    expect(settleVerdict({ ...move, folder: 'c:/work/plugins' }, at({ root: 'C:\\Work\\Plugins\\' }))).toBe('clear')
    expect(settleVerdict({ ...move, failed: true }, at())).toBe('back')
    expect(settleVerdict(move, at({ queueJob: null }))).toBe('back')
    expect(settleVerdict(move, at({ queueJob: OTHER_CARD }))).toBe('back')
    expect(settleVerdict(move, at({ personSpoke: true }))).toBe('back')
  })

  test('a session moves only when it is proven to stand in another repo and nothing says no; every other no gives the card back with its coded reason and its words', () => {
    expect(judgeRepoMove(facts())).toEqual({ kind: 'move', repo: 'plugins', folder: PLUGINS })
    // where it stands is not proven to be another repo's: it stays, as it always did
    expect(judgeRepoMove(facts({ folderIs: 'same' }))).toEqual({ kind: 'stay' })
    expect(judgeRepoMove(facts({ folderIs: 'unknown', conversation: true }))).toEqual({ kind: 'stay' })
    expect(judgeRepoMove(facts({ conversation: true }))).toMatchObject({ kind: 'give-back', reason: 'person_in_conversation', text: expect.stringContaining('person is talking') })
    // an earlier refused move's own reason goes with every later card of that repo
    for (const reason of ['app_refused_move', 'move_not_shown'] as const) expect(judgeRepoMove(facts({ refused: new Map([['plugins', { reason, text: 'the app said no' }]]) }))).toMatchObject({ kind: 'give-back', reason, text: expect.stringContaining('the app said no') })
    // no trusted checkout of the card's repo, or several: the card goes back, naming the list
    expect(judgeRepoMove(facts({ folders: [] }))).toMatchObject({ kind: 'give-back', reason: 'no_folder_for_repo', text: expect.stringContaining(SESSION_REPOS_FILE) })
    expect(judgeRepoMove(facts({ folders: [{ remote: 'acme/app', folder: APP }] }))).toMatchObject({ kind: 'give-back', reason: 'no_folder_for_repo', text: expect.stringContaining('acme/plugins') })
    expect(judgeRepoMove(facts({ folders: [{ remote: 'acme/plugins', folder: PLUGINS }, { remote: 'acme/plugins', folder: '/elsewhere/plugins' }] }))).toMatchObject({
      kind: 'give-back',
      reason: 'several_folders_for_repo',
      text: expect.stringContaining('2 trusted checkouts'),
    })
    // the remote is matched whatever its case
    expect(judgeRepoMove(facts({ repoRemote: 'Acme/Plugins' }))).toEqual({ kind: 'move', repo: 'plugins', folder: PLUGINS })
    // only a permission mode that asks no person lets the app move the session
    expect(judgeRepoMove(facts({ mode: 'auto' }))).toEqual({ kind: 'move', repo: 'plugins', folder: PLUGINS })
    for (const mode of ['default', 'acceptEdits', 'plan', null]) expect(judgeRepoMove(facts({ mode }))).toMatchObject({ kind: 'give-back', reason: 'permission_mode_asks', text: expect.stringContaining('permission mode') })
    expect(judgeRepoMove(facts({ holds: [CARD, 'PLAN-23'] }))).toMatchObject({ kind: 'give-back', reason: 'session_holds_more', text: expect.stringContaining('PLAN-23') })
    expect(judgeRepoMove(facts({ holds: [OTHER_CARD] }))).toMatchObject({ kind: 'give-back' })
    // the connect's own answer has not refreshed what the session holds: that is not read yet, and is no refusal
    expect(judgeRepoMove(facts({ holds: null }))).toEqual({ kind: 'move', repo: 'plugins', folder: PLUGINS })
  })

  test("a session standing in the card folder of a recorded move works no card there: every other card, of any repo, goes back with the reason; the record's own card, while the move is not given up, is the move under way", () => {
    const move: RepoMove = { card: CARD, repo: 'plugins', folder: PLUGINS, origin: APP, failed: true, backAsked: true, until: 1000 }
    const owed = { kind: 'give-back', reason: 'move_back_owed', text: expect.stringContaining(`stands in ${PLUGINS}, where it was moved for ${CARD}, while its conversation began in ${APP}`) }
    // a card of the folder's own repo (proven the same) and a card of a third repo alike
    expect(judgeRepoMove(facts({ card: OTHER_CARD, folderIs: 'same', standing: move }))).toMatchObject(owed)
    expect(judgeRepoMove(facts({ card: 'DC-1', repo: 'docs', repoRemote: 'acme/docs', folders: [{ remote: 'acme/docs', folder: DOCS }], standing: move }))).toMatchObject(owed)
    // the record's own card once the move was given up
    expect(judgeRepoMove(facts({ folderIs: 'same', standing: move }))).toMatchObject(owed)
    // the record's own card while the move is under way: the look clears into it, unless a person spoke
    expect(judgeRepoMove(facts({ folderIs: 'same', standing: { ...move, failed: false, backAsked: false } }))).toEqual({ kind: 'move', repo: 'plugins', folder: PLUGINS })
    expect(judgeRepoMove(facts({ folderIs: 'same', conversation: true, standing: { ...move, failed: false, backAsked: false } }))).toMatchObject({ kind: 'give-back', reason: 'person_in_conversation', text: expect.stringContaining('person is talking') })
  })
})

describe('a ready session takes a card of another repo', () => {
  // The session is signed in with its team agent in the checkout of `app`; the dashboard hands it a card of the `plugins` board, and the app's own tool moves it when asked
  // CP-249 (DEC-5448 v2): the folders the person trusted for Claude, as the Claude config file records them, each with a file on the fixture's disk so the folder exists
  const trust = (d: any, folders: readonly string[]) => {
    d.world.files[TRUST_FILE] = JSON.stringify({ projects: Object.fromEntries(folders.map(f => [f, { hasTrustDialogAccepted: true }])) })
    for (const folder of folders) d.world.files[`${folder}/.claude/settings.json`] = '{}'
  }
  // the replies the stand-in connect answered, by `ref`; and the role envelope its next reply carries beside `body` (the MCP's role and the card's policy parts), null for none
  let coreReplies: string[] = []
  let connectRole: { role: unknown } | null = null
  async function ready($: any, on: any, over: { trusted?: readonly string[]; before?: (d: any) => void; connected?: boolean; seed?: (d: any) => void } = {}) {
    coreReplies = []
    connectRole = null
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SessionStart', () => ({}) as any)
    // a /clear as the engine runs it ends the conversation first
    on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
    const d = dashboard(on, { connected: over.connected ?? false, stateSteps: true })
    const app = { moves: [] as string[], refuses: null as string | null, shows: true }
    // the connect's reply in the shape core answers an MCP tool: content blocks, the text joined, and the `ref` of the messages core keeps and shows the model verbatim when a hook hands it back (`coreReplies`)
    on('tool.call', { tool: CONNECT }, (_$: any, e: any) => {
      const text = JSON.stringify({ ok: true, status: 200, body: e.disconnect === true ? { disconnected: true } : { session: { cardId: e.target }, card: { id: e.target, title: 'The whole card text' } }, ...(connectRole === null ? {} : connectRole) })
      coreReplies.push(text)
      return { ref: coreReplies.length, result: [{ type: 'text', text }], text } as any
    })
    on('tool.call', { tool: CHANGE_DIRECTORY_TOOL }, (_$: any, e: any) => {
      if (app.refuses !== null) return { result: undefined, text: app.refuses, isError: true } as any
      app.moves.push(e.path)
      if (app.shows) {
        d.world.cwd = e.path
        d.world.root = e.path
      }
      return { result: {}, text: `Moving the session to ${e.path}` } as any
    })
    d.world.agent = AGENT
    d.world.readyMark = 'app'
    d.world.cwd = APP
    d.world.root = APP
    d.world.boards = { 9: { repo_name: 'plugins' }, 8: { repo_name: 'app' } }
    d.world.cardBoards = { [CARD]: 9, [OTHER_CARD]: 9, 'AP-1': 8 }
    d.world.repos = [
      { name: 'plugins', github_remote: { owner: 'acme', repo: 'plugins' } },
      { name: 'app', github_remote: { owner: 'acme', repo: 'app' } },
    ]
    d.world.processes['git'] = (argv: string[], cwd = '') => {
      const folder = [...Object.keys(ORIGINS), LOCAL_ONLY].find(f => cwd === f || cwd.startsWith(`${f}/`)) ?? APP
      if (argv[1] === 'rev-parse') return { stdout: `${folder}/.git\n${folder}/.git\n${folder}\nmain\n` }
      return ORIGINS[folder] === undefined ? { exitCode: 2, stdout: '', stderr: "error: No such remote 'origin'" } : { stdout: `${ORIGINS[folder]}\n` }
    }
    trust(d, over.trusted ?? [APP, PLUGINS])
    over.before?.(d)
    d.setEnv(HOST_VAR, HOST)
    await startSession($, d, 'desktop')
    // the conversation starts in the app's folder: no person has spoken in it (the plugin counts a conversation it did not see begin as a person's)
    await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: SESSION_ID, transcript_path: '/work/main.jsonl' } as any)
    await d.clock.settle()
    // what the state holds when the hooks module reloads mid-conversation (a reload sees no start)
    over.seed?.(d)
    return { d, app }
  }
  // the server hands the session a card: it holds it, and the server's loop takes it as its job
  const handCard = (d: any, card = CARD) => {
    d.world.readyMark = null
    d.world.card = { id: card, title: 'The card' }
    d.world.cards.push({ id: card, title: 'The card', problems: [] } as any)
    d.world.cardStatus[card] = 'In Progress'
    d.world.readyLoop = { repo: 'app', job: { kind: 'card', id: card }, ended: false }
  }
  const connect = ($: any, card = CARD) => $.tool.call({ tool: CONNECT, target: card } as any)
  const turnEnds = async ($: any, d: any) => {
    await $.turn.complete(TURN)
    await d.clock.settle()
  }
  const givenBack = (d: any) => d.api.filter((a: any) => a.method === 'DELETE' && a.path === '/api/plan-sessions/me/connect')
  // CP-296: the code each give-back sent, which the queue decides its later offers by
  const reasonsSent = (d: any) => givenBack(d).map((a: any) => a.body.reason)
  // CP-326: what the model reads of a connect, as core decides it: the messages a `ref` names, verbatim, else a hook's own result blocks (a changed `text` beside a `ref` reaches nobody)
  const modelReads = (r: any): string => (r.ref !== undefined ? coreReplies[r.ref - 1] : (r.result as { text: string }[]).map(b => b.text).join(''))
  const textOf = (r: any) => JSON.parse(modelReads(r))

  test('the connect is answered without the card, nothing moves while the turn runs, and the look at its end moves the session, waits until it stands there and clears it holding the card', async ($, on) => {
    const { d, app } = await ready($, on)
    let release = () => {}
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    handCard(d)
    const answer = await connect($)
    const body = textOf(answer).body
    expect(body.repoMove).toContain(PLUGINS)
    expect(body.repoMove).toContain('plugins')
    // none of the card is read under the old repo's instructions
    expect(modelReads(answer)).not.toContain('The whole card text')
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    await turnEnds($, d)
    expect(app.moves).toEqual([PLUGINS])
    // the clear is the compaction clear's: the new conversation is briefed and reconnected to the card, so the mark names it
    expect(d.stored.get(compactionClearMarkKey(HOST))).toMatchObject({ holds: [CARD] })
    release()
    await d.clock.settle()
    expect(d.clearRuns).toHaveLength(1)
    expect(givenBack(d)).toEqual([])
  })

  // CP-326: a connect reply that carries the card's role and its policy parts whole, in a session whose bundle tells `session.bind`; the session's start told the role of a session on no card
  const NO_CARD_ROLE = 'ROLE of a session on no card.'
  const CARD_ROLE = 'ROLE of the card from the role route.'
  const CARD_PART = 'PARTA of the card from the role route.'
  const withRole = { before: (d: any) => {
    bindRole(d, 99_000)
    d.world.role = roleEntry(NO_CARD_ROLE)
  } }
  const cardRoleServed = (d: any) => {
    d.world.role = roleEntry(CARD_ROLE)
    d.world.cardPolicies = [{ ...roleEntry(CARD_PART), key: 'card_policies' }]
    connectRole = { role: { computed: roleEntry(`${CARD_ROLE} Carried by the reply.`), card_policies: [{ ...roleEntry(`${CARD_PART} Carried by the reply.`), key: 'card_policies' }] } }
  }
  // a role read that waits until released, as one past the hook's deadline does: `reached` says whether any read came to it
  const holdRoleRead = (d: any) => {
    const read = { reached: false, release: () => {} }
    d.world.roleHold = { reached: () => void (read.reached = true), until: new Promise<void>(r => (read.release = r)) }
    return read
  }
  const bash = async ($: any) => ((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any).context ?? []
  const count = (seen: readonly string[], text: string) => seen.filter(s => s.includes(text)).length

  test("a connect answered with a move tells the card's role and parts nowhere in the conversation it leaves, even with a role read that would time out, and the conversation the move clears into is told them once", async ($, on) => {
    on('tool.call', { tool: 'Bash' }, () => ({ result: {}, text: 'done' }) as any)
    const { d, app } = await ready($, on, withRole)
    // the session's start is told (its own moment read) before the card is handed
    await bash($)
    cardRoleServed(d)
    const read = holdRoleRead(d)
    handCard(d)
    const answer = await connect($)
    // the model reads the plugin's own answer: the move, none of the card's reply
    expect(textOf(answer).body.repoMove).toContain(PLUGINS)
    expect(modelReads(answer)).not.toContain('ROLE')
    const before = [modelReads(answer), ...(answer.context ?? []), ...(await bash($))]
    await d.clock.settle()
    before.push(...(await bash($)))
    expect(count(before, 'ROLE')).toBe(0)
    expect(count(before, 'PARTA')).toBe(0)
    expect(read.reached).toBe(false)
    expect(d.world.roleReads).toEqual([])
    read.release()
    let release = () => {}
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    await turnEnds($, d)
    expect(app.moves).toEqual([PLUGINS])
    // the engine's /clear around the plugin's command: the conversation ends, $.state is emptied, the new conversation starts in the card's folder
    const cleared = `${OWN_SESSION.session_id}-cleared-1`
    await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
    d.wipeState()
    d.world.sessionId = cleared
    await $.classic.SessionStart({ source: 'clear', cwd: PLUGINS, session_id: cleared, transcript_path: '/work/cleared.jsonl' } as any)
    release()
    await d.clock.settle()
    expect(d.clearRuns).toHaveLength(1)
    // the cleared conversation: what the plugin started it with, and its next prompt and tool call
    const after = [...d.relay.submitted, ...((await $.prompt.submit({ text: 'next' })).context ?? []), ...(await bash($))]
    expect(count(after, CARD_ROLE)).toBe(1)
    expect(count(after, CARD_PART)).toBe(1)
    expect(count([...before, ...after], 'Carried by the reply')).toBe(0)
  })

  test("a connect answered with the card given back tells the card's role and parts nowhere: the model reads the give-back, and the session that holds nothing reads no role", async ($, on) => {
    on('tool.call', { tool: 'Bash' }, () => ({ result: {}, text: 'done' }) as any)
    const { d } = await ready($, on, withRole)
    await $.prompt.submit({ text: 'hello', origin: { kind: 'composer' } } as any)
    cardRoleServed(d)
    holdRoleRead(d)
    handCard(d)
    const answer = await connect($)
    expect(textOf(answer).body.message).toContain('person is talking')
    const seen = [modelReads(answer), ...(answer.context ?? []), ...(await bash($))]
    await d.clock.settle()
    seen.push(...(await bash($)), ...((await $.prompt.submit({ text: 'next' })).context ?? []), ...(await bash($)))
    expect(count(seen, CARD_ROLE)).toBe(0)
    expect(count(seen, CARD_PART)).toBe(0)
    expect(d.world.roleReads).toEqual([])
  })

  test("a card of the repo the session stands in is judged once and answered as it always was: no move, no clear", async ($, on) => {
    const { d, app } = await ready($, on)
    handCard(d, 'AP-1')
    const answer = await connect($, 'AP-1')
    expect(textOf(answer).body.card.title).toBe('The whole card text')
    await turnEnds($, d)
    await d.clock.advance(60_000)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(givenBack(d)).toEqual([])
  })

  test('a Job card is never moved for', async ($, on) => {
    const { d, app } = await ready($, on)
    d.world.cardTypes[CARD] = 'Job'
    handCard(d)
    expect(textOf(await connect($)).body.card.title).toBe('The whole card text')
    await turnEnds($, d)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
  })

  test('a session a person has talked in gives the card back at once, with the reason, and never moves', async ($, on) => {
    const { d, app } = await ready($, on)
    await $.prompt.submit({ text: 'hello', origin: { kind: 'composer' } } as any)
    handCard(d)
    const answer = await connect($)
    expect(textOf(answer).body.message).toContain('person is talking')
    expect(reasonsSent(d)).toEqual(['person_in_conversation'])
    expect(givenBack(d)[0].query).toEqual({ target: CARD })
    await turnEnds($, d)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
  })

  test("a relay's message is no conversation: the session still moves", async ($, on) => {
    const { d, app } = await ready($, on)
    await $.prompt.submit({ text: 'Connect to PL-3', origin: { kind: 'projects-relay' } } as any)
    handCard(d)
    await connect($)
    await turnEnds($, d)
    expect(app.moves).toEqual([PLUGINS])
  })

  test('a session that joins the ready list writes the list of trusted checkouts on the machine: a trusted folder that is gone, a worktree, a subfolder or one with no GitHub origin is left out', async ($, on) => {
    const LINKED = `${PLUGINS}/.claude/worktrees/x`
    const SUB = `${APP}/packages/ui`
    const GONE = '/work/gone'
    const { d } = await ready($, on, {
      trusted: [APP, PLUGINS, LINKED, SUB, LOCAL_ONLY, GONE],
      before: (d: any) => {
        delete d.world.files[`${GONE}/.claude/settings.json`]
      },
    })
    // the list was written from the trust record as the session joined
    const written = JSON.parse(d.world.files[sessionReposPath(HOME_DIR)])
    expect(written).toMatchObject({ schema: 1, trust_file: TRUST_FILE, repos: [{ remote: 'acme/app', folder: APP }, { remote: 'acme/plugins', folder: PLUGINS }] })
    expect(typeof written.generated_at).toBe('string')
  })

  test('a write of the list file that the machine refuses is a toast, and the move is judged on the built list and still goes through', async ($, on) => {
    const { d, app } = await ready($, on, {
      before: (d: any) => {
        d.world.fsWriteDeniedFor = SESSION_REPOS_FILE
      },
    })
    expect(d.toasts.some((t: string) => t.includes('Listing the repos this session may move into failed'))).toBe(true)
    expect(d.world.files[sessionReposPath(HOME_DIR)]).toBeUndefined()
    handCard(d)
    await connect($)
    await turnEnds($, d)
    expect(app.moves).toEqual([PLUGINS])
  })

  test("a repo with no checkout in a folder the person trusted gives the card back naming the list, and the session never moves", async ($, on) => {
    const { d, app } = await ready($, on, { trusted: [APP] })
    handCard(d)
    const answer = await connect($)
    expect(textOf(answer).body.message).toContain(SESSION_REPOS_FILE)
    expect(textOf(answer).body.message).toContain('acme/plugins')
    expect(reasonsSent(d)).toEqual(['no_folder_for_repo'])
    await turnEnds($, d)
    expect(app.moves).toEqual([])
  })

  test("a session whose permission mode asks a person gives the card back with its mode, and the app is never asked to move it", async ($, on) => {
    const { d, app } = await ready($, on)
    d.world.appRecord.permissionMode = 'default'
    handCard(d)
    const answer = await connect($)
    expect(textOf(answer).body.message).toContain('permission mode (default)')
    expect(reasonsSent(d)).toEqual(['permission_mode_asks'])
    await turnEnds($, d)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
  })

  test('a session that holds a plan as well is not moved: the card goes back at the look, with the reason', async ($, on) => {
    const { d, app } = await ready($, on, { connected: true })
    handCard(d)
    expect(textOf(await connect($)).body.repoMove).toBeDefined()
    await turnEnds($, d)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(reasonsSent(d)).toEqual(['session_holds_more'])
    expect(d.toasts.some((t: string) => t.includes(CARD) && t.includes('given back'))).toBe(true)
  })

  test('the app refusing the move gives the card back with its words, and no later card of that repo is taken here', async ($, on) => {
    const { d, app } = await ready($, on)
    app.refuses = 'the folder is outside the trusted workspace'
    handCard(d)
    await connect($)
    await turnEnds($, d)
    expect(reasonsSent(d)).toEqual(['app_refused_move'])
    expect(d.toasts.some((t: string) => t.includes('the folder is outside the trusted workspace'))).toBe(true)
    expect(d.clearRuns).toEqual([])
    // the next card of the same repo is given back at its connect, with no move asked of the app
    handCard(d, OTHER_CARD)
    const again = await connect($, OTHER_CARD)
    expect(textOf(again).body.message).toContain('refused')
    expect(reasonsSent(d)).toEqual(['app_refused_move', 'app_refused_move'])
    expect(app.moves).toEqual([])
  })

  test('a session the app never shows in the folder gives the card back once the wait is over, and clears nothing', async ($, on) => {
    const { d, app } = await ready($, on)
    app.shows = false
    handCard(d)
    await connect($)
    await $.turn.complete(TURN)
    await d.clock.advance(MOVE_WAIT_MS + 2000)
    await d.clock.settle()
    // the app was asked to move it, and then to move it back, so a late move cannot leave it in the other folder
    expect(app.moves).toEqual([PLUGINS, APP])
    expect(reasonsSent(d)).toEqual(['move_not_shown'])
    expect(d.clearRuns).toEqual([])
  })

  test('a move back the app does not show is said plainly, never reported as done, and it is asked once, and no look takes a card while the session still stands in the card folder', async ($, on) => {
    const { d, app } = await ready($, on)
    app.shows = false
    handCard(d)
    await connect($)
    await $.turn.complete(TURN)
    await d.clock.advance(2000)
    // the move landed, then a person spoke, and the move back is not shown
    d.world.root = PLUGINS
    await $.prompt.submit({ text: 'stop', origin: { kind: 'composer' } } as any)
    await d.clock.advance(MOVE_WAIT_MS + 4000)
    await d.clock.settle()
    expect(d.world.root).toBe(PLUGINS)
    expect(d.toasts.some((t: string) => t.includes('could not be shown back') && t.includes(APP))).toBe(true)
    expect(d.toasts.some((t: string) => t.includes(`asked to move back to ${APP}, where its conversation began`))).toBe(false)
    expect(d.clearRuns).toEqual([])
    // asked once: later looks put no second change of folder to the person
    const asked = app.moves.length
    app.shows = true
    await d.clock.advance(READY_TICK_MS * 3)
    await d.clock.settle()
    expect(app.moves).toHaveLength(asked)
    expect(d.world.root).toBe(PLUGINS)
    // the app gets there by itself (the person moved it): the session stands in its first folder again, and a later landing is asked back anew
    d.world.root = APP
    await d.clock.advance(READY_TICK_MS)
    d.world.root = PLUGINS
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
    expect(app.moves).toHaveLength(asked + 1)
    expect(d.world.root).toBe(APP)
    expect(d.clearRuns).toEqual([])
  })

  // the compaction control file of a session that asked for a clear: it starts a clear whenever no other clear holds the guard
  const CONTROL_FILE = `${HOME_DIR}/.config/danxbot/compaction/${OWN_SESSION.session_id}.json`
  const askClear = (d: any) => {
    const control = { floorTokens: 250_000, passAtTokens: 907_000, windowTokens: 1_000_000, releaseUntilMs: CLOCK_START + 3_600_000, releaseId: 'r1', agents: {}, valves: { 'claude-opus-4-8': 907_000 }, mode: 'clear' }
    d.world.context = { tokens: 120_000, window: 1_000_000 }
    d.world.files[CONTROL_FILE] = JSON.stringify({ v: 1, sessionId: OWN_SESSION.session_id, control, askedAt: null })
  }

  test('the clear guard is held through the refused clear move back, so no compaction clear starts meanwhile, and is free once the move back is done', async ($, on) => {
    const { d, app } = await ready($, on)
    app.shows = false
    handCard(d)
    await connect($)
    await $.turn.complete(TURN)
    await d.clock.advance(2000)
    // the move lands, a person speaks, and the app never shows the move back: the wait runs on while the guard is held
    await $.prompt.submit({ text: 'wait', origin: { kind: 'composer' } } as any)
    d.world.root = PLUGINS
    await d.clock.advance(MOVE_POLL_MS * 2)
    askClear(d)
    await $.turn.start({ prompt: 'go', turnId: 't2' } as any)
    await $.turn.complete(TURN)
    // the move back is still waited for (shorter than its wait)
    await d.clock.advance(MOVE_POLL_MS * 4)
    expect(d.clearRuns).toEqual([])
    await d.clock.advance(MOVE_WAIT_MS + 4000)
    await d.clock.settle()
    expect(givenBack(d)).toHaveLength(1)
    // the guard is free now: the compaction's own clear runs at the next turn's end
    await $.turn.start({ prompt: 'go', turnId: 't3' } as any)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(d.clearRuns.length).toBeGreaterThan(0)
  })

  test('a card of the own repo of the session is worked at a look while a compaction clear holds the guard, since its repo was judged already', async ($, on) => {
    const { d } = await ready($, on)
    handCard(d, 'AP-1')
    await turnEnds($, d)
    const before = working(d).length
    expect(before).toBeGreaterThan(0)
    // a compaction clear starts and holds the guard
    let release = () => {}
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    askClear(d)
    await $.turn.start({ prompt: 'go', turnId: 't2' } as any)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(d.world.clearsStarted).toBe(1)
    // a look in that moment goes on to the card instead of ending on the held guard
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
    expect(working(d).length).toBeGreaterThan(before)
    release()
    await d.clock.settle()
  })

  test('a throw before the clear gives the guard back, so a later clear is not blocked for the rest of the process', async ($, on) => {
    const { d, app } = await ready($, on)
    app.shows = false
    handCard(d)
    await connect($)
    await $.turn.complete(TURN)
    await d.clock.advance(2000)
    // the session's id cannot be turned into text while the move lands: the step before the clear throws
    let poisoned = false
    const id = d.world.sessionId
    Object.defineProperty(d.world, 'sessionId', {
      configurable: true,
      get: () => (poisoned ? { toString: () => { throw new Error('the engine could not name the session') } } : id),
      set() {},
    })
    poisoned = true
    d.world.root = PLUGINS
    await d.clock.advance(MOVE_POLL_MS * 2)
    await d.clock.settle()
    poisoned = false
    askClear(d)
    await $.turn.start({ prompt: 'go', turnId: 't2' } as any)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(d.clearRuns.length).toBeGreaterThan(0)
  })

  const sessionReads = (d: any) => d.api.filter((a: any) => a.method === 'GET' && a.path === '/api/plan-sessions/me').length
  const working = (d: any) => d.stateWrites.filter((w: any) => w.key === 'readyLoop' && w.value?.phase === 'working')
  // the dashboard took the card back: the session holds no job
  const takenBack = (d: any) => {
    d.world.readyLoop = { repo: 'app', job: null, ended: false }
    d.world.card = null
  }
  // a third repo the machine has a trusted checkout of: its card is neither the folder's repo nor the conversation's
  const DOCS_CARD = 'DC-1'
  const withDocs = (d: any) => {
    d.world.boards[7] = { repo_name: 'docs' }
    d.world.cardBoards[DOCS_CARD] = 7
    d.world.repos.push({ name: 'docs', github_remote: { owner: 'acme', repo: 'docs' } })
    trust(d, [APP, PLUGINS, DOCS])
  }
  const owedToast = (d: any, card: string) => d.toasts.some((t: string) => t.includes(card) && t.includes('given back') && t.includes(`where it was moved for ${CARD}`))

  test('while a move back is owed and not shown, the look gives the queue card back with the reason, even one of the repo of the folder the session stands in, and the record outlives its expiry while the session stands there', async ($, on) => {
    // the queue hands the session another card of the plugins repo
    const { d, app } = await ready($, on, {
      seed: (d: any) => {
        landed({ failed: true, backAsked: true })(d)
        handCard(d, OTHER_CARD)
      },
    })
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
    expect(givenBack(d)).toHaveLength(1)
    expect(givenBack(d)[0].query).toEqual({ target: OTHER_CARD })
    expect(owedToast(d, OTHER_CARD)).toBe(true)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    // never worked in the wrong folder
    expect(working(d)).toEqual([])
    // the record is kept, even past its expiry, while the session stands in the card folder
    takenBack(d)
    await d.clock.advance(3_600_000 * 2)
    await d.clock.settle()
    expect(app.moves).toEqual([])
    expect(d.stateWrites.filter((w: any) => w.key === 'repoMove' && w.value === null)).toEqual([])
  })

  test("while a move back is owed, the model's own connect to a queue card of the folder's repo is answered with the card given back and its reason, never with the card", async ($, on) => {
    const { d, app } = await ready($, on, {
      seed: (d: any) => {
        landed({ failed: true, backAsked: true })(d)
        handCard(d, OTHER_CARD)
      },
    })
    const answer = await connect($, OTHER_CARD)
    expect(modelReads(answer)).not.toContain('The whole card text')
    expect(textOf(answer).body.leftCard).toEqual({ id: OTHER_CARD })
    expect(textOf(answer).body.message).toContain(`where it was moved for ${CARD}`)
    expect(reasonsSent(d)).toEqual(['move_back_owed'])
    takenBack(d)
    await turnEnds($, d)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(working(d)).toEqual([])
  })

  test("while a move back is owed, the model's own connect to a queue card of a third repo is given back with the reason, never answered as a move the look would then hold unworked", async ($, on) => {
    const { d, app } = await ready($, on, {
      seed: (d: any) => {
        withDocs(d)
        landed({ failed: true, backAsked: true })(d)
        handCard(d, DOCS_CARD)
      },
    })
    const answer = await connect($, DOCS_CARD)
    expect(textOf(answer).body.repoMove).toBeUndefined()
    expect(textOf(answer).body.leftCard).toEqual({ id: DOCS_CARD })
    expect(textOf(answer).body.message).toContain(`where it was moved for ${CARD}`)
    expect(givenBack(d)).toHaveLength(1)
    takenBack(d)
    await turnEnds($, d)
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(givenBack(d)).toHaveLength(1)
  })

  test("a person's /clear in the card folder ends the record: the new conversation is that folder's, it is not carried across, and the next queue card of that repo is worked there", async ($, on) => {
    const { d, app } = await ready($, on, { seed: landed({ failed: true, backAsked: true }) })
    takenBack(d)
    await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
    d.wipeState()
    d.world.sessionId = 'cleared-by-the-person'
    await $.classic.SessionStart({ source: 'clear', cwd: PLUGINS, session_id: d.world.sessionId, transcript_path: '/work/cleared.jsonl' } as any)
    await d.clock.settle()
    expect(d.stateWrites.filter((w: any) => w.key === 'repoMove').at(-1)?.value).toBeNull()
    // a queue card of the plugins repo is now the folder's own: worked where the session stands, nothing given back, nothing moved
    handCard(d, OTHER_CARD)
    expect(textOf(await connect($, OTHER_CARD)).body.card.title).toBe('The whole card text')
    await turnEnds($, d)
    expect(givenBack(d)).toEqual([])
    expect(app.moves).toEqual([])
    expect(working(d).length).toBeGreaterThan(0)
  })

  test('a /clear while the session stands in the folder its conversation began in keeps the record (a late landing is still found)', async ($, on) => {
    const { d } = await ready($, on, {
      seed: (d: any) => {
        landed({ failed: true })(d)
        d.world.cwd = APP
        d.world.root = APP
      },
    })
    takenBack(d)
    await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
    d.wipeState()
    d.world.sessionId = 'cleared-in-app'
    await $.classic.SessionStart({ source: 'clear', cwd: APP, session_id: d.world.sessionId, transcript_path: '/work/cleared.jsonl' } as any)
    await d.clock.settle()
    expect(d.stateWrites.filter((w: any) => w.key === 'repoMove').at(-1)?.value).toMatchObject({ card: CARD, folder: PLUGINS, failed: true })
  })

  test('a clear that fails keeps the guard through its move back: a compaction asking for its clear in that very moment starts none until the move back is done, and its clear runs after', async ($, on) => {
    const { d, app } = await ready($, on)
    handCard(d)
    await connect($)
    d.world.clearFails = 'the engine refused the clear'
    // right after the failed clear, before its move back: a turn's end finds the control asking for a clear, and starts it unless a clear holds the guard
    d.beforeWriteWhere('compactionClear', (v: any) => v === null, async () => {
      askClear(d)
      await $.turn.complete(TURN)
    })
    let startedByTheMoveBack = -1
    d.beforeWriteWhere('repoMove', (v: any) => v?.failed === true, async () => {
      startedByTheMoveBack = d.world.clearsStarted
    })
    await turnEnds($, d)
    expect(app.moves).toEqual([PLUGINS, APP])
    expect(reasonsSent(d)).toEqual(['clear_failed'])
    expect(d.toasts.some((t: string) => t.includes(CARD) && t.includes('clearing the session afterwards failed'))).toBe(true)
    // only the repo move's own clear had started when its move back was done
    expect(startedByTheMoveBack).toBe(1)
    // the guard is free once the move back is done: the compaction's clear runs at its next check
    d.world.clearFails = undefined
    await d.clock.advance(5000)
    await d.clock.settle()
    expect(d.clearRuns).toHaveLength(1)
  })

  test('a clear that fails keeps the guard through its move back: a look that takes over in that very moment judges nothing and works nothing', async ($, on) => {
    const { d, app } = await ready($, on)
    handCard(d)
    await connect($)
    // the clear waits until the look has been held past its stale time, then fails
    let release = () => {}
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    await turnEnds($, d)
    expect(app.moves).toEqual([PLUGINS])
    await d.clock.advance(LOCK_STALE_MS + 1000)
    d.world.clearFails = 'the engine refused the clear'
    // right after the failed clear, before its move back: a turn's end starts a look, which takes over the stale one (detached, so the step lets it run to its end, or to a working write)
    d.beforeWriteWhere('compactionClear', (v: any) => v === null, async () => {
      const lookedBefore = sessionReads(d)
      await $.turn.complete(TURN)
      for (let i = 0; i < 40 && working(d).length === 0; i++) await new Promise(resolve => setTimeout(resolve, 0))
      tookOver = sessionReads(d) > lookedBefore
    })
    let tookOver = false
    let workedBeforeTheMoveBack = -1
    let movedBack = () => {}
    const moveBackDone = new Promise<void>(resolve => (movedBack = resolve))
    d.beforeWriteWhere('repoMove', (v: any) => v?.failed === true, async () => {
      workedBeforeTheMoveBack = working(d).length
      movedBack()
    })
    release()
    // the step lets real time pass, which the harness clock's settle does not wait for
    await Promise.race([moveBackDone, new Promise(resolve => setTimeout(resolve, 3000))])
    await d.clock.settle()
    expect(tookOver).toBe(true)
    expect(workedBeforeTheMoveBack).toBe(0)
    expect(app.moves).toEqual([PLUGINS, APP])
    expect(givenBack(d)).toHaveLength(1)
    expect(d.world.clearsStarted).toBe(1)
  })

  test('a move the app accepted and lands after the plugin gave it up is found by a later look and moved back, not worked in', async ($, on) => {
    const { d, app } = await ready($, on)
    app.shows = false
    handCard(d)
    await connect($)
    await $.turn.complete(TURN)
    await d.clock.advance(MOVE_WAIT_MS + 2000)
    await d.clock.settle()
    expect(givenBack(d)).toHaveLength(1)
    // the late move lands
    app.shows = true
    d.world.cwd = PLUGINS
    d.world.root = PLUGINS
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
    expect(d.world.root).toBe(APP)
    expect(app.moves.at(-1)).toBe(APP)
    expect(d.clearRuns).toEqual([])
  })

  // a record of a move the plugin asked for, as a reload mid-wait leaves it, with the session already standing in the card's folder and nobody having spoken
  const landed = (over: Partial<RepoMove> = {}, spoke = false) => (d: any) => {
    d.seedState('repoMove', { card: CARD, repo: 'plugins', folder: PLUGINS, origin: APP, failed: false, backAsked: false, until: CLOCK_START + 3_600_000, ...over })
    d.seedState('personSpoke', spoke)
    d.world.cwd = PLUGINS
    d.world.root = PLUGINS
    handCard(d)
  }

  test('a move that landed after the plugin stopped waiting for it (a reload mid-wait) is cleared into at the next look, for the card the queue still holds', async ($, on) => {
    const { d, app } = await ready($, on, { seed: landed() })
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
    expect(d.clearRuns).toHaveLength(1)
    expect(app.moves).toEqual([])
    expect(givenBack(d)).toEqual([])
  })

  test('a person who speaks while that clear is being decided keeps their conversation: no clear, the card goes back and the session is moved back', async ($, on) => {
    // the move lands, and the look reads what the session holds (the card read waits): the person's message comes in that very await, after the look read that nobody had spoken
    const { d, app } = await ready($, on, { seed: (d: any) => d.seedState('repoMove', { card: CARD, repo: 'plugins', folder: PLUGINS, origin: APP, failed: false, backAsked: false, until: CLOCK_START + 3_600_000 }) })
    d.world.cwd = PLUGINS
    d.world.root = PLUGINS
    handCard(d)
    let release = () => {}
    d.world.cardReadHold = new Promise<void>(resolve => (release = resolve))
    await d.clock.advance(READY_TICK_MS)
    await $.prompt.submit({ text: 'hold on', origin: { kind: 'composer' } } as any)
    release()
    await d.clock.settle()
    expect(d.clearRuns).toEqual([])
    expect(givenBack(d)).toHaveLength(1)
    expect(app.moves).toEqual([APP])
    expect(d.world.root).toBe(APP)
  })

  test('a recorded move that expired while the session stands outside the card folder is dropped and nothing is asked of the app', async ($, on) => {
    const { d, app } = await ready($, on, {
      seed: (d: any) => {
        landed({ failed: true, until: CLOCK_START - 1 })(d)
        d.world.cwd = APP
        d.world.root = APP
        takenBack(d)
      },
    })
    await d.clock.advance(READY_TICK_MS)
    await d.clock.settle()
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(d.stateWrites.filter((w: any) => w.key === 'repoMove').at(-1)?.value).toBeNull()
  })

  test('a clear that reported a failure but ran (the session id changed) is a clear: the card stays, nothing is moved back', async ($, on) => {
    const { d, app } = await ready($, on)
    let release = () => {}
    d.world.clearHold = new Promise<void>(resolve => (release = resolve))
    handCard(d)
    await connect($)
    await turnEnds($, d)
    expect(app.moves).toEqual([PLUGINS])
    d.world.clearFails = 'the engine reported a failure'
    d.world.sessionId = 'changed-by-the-clear'
    release()
    await d.clock.settle()
    expect(givenBack(d)).toEqual([])
    expect(app.moves).toEqual([PLUGINS])
  })

  test('a sub-agent still running holds the move, and nothing is given back or cleared meanwhile', async ($, on) => {
    const { d, app } = await ready($, on)
    handCard(d)
    await connect($)
    await $.classic.SubagentStart({ agent_id: 'a1b2c3', agent_type: '50arms:worker-sonnet-high' } as any)
    await turnEnds($, d)
    await d.clock.advance(READY_TICK_MS)
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(givenBack(d)).toEqual([])
  })

  test("a card the model connected to on its own, not the job the queue handed the session, is never judged: it is worked where the session stands", async ($, on) => {
    const { d, app } = await ready($, on)
    // the queue handed no job (a person asked the session to work the card), then a job that is another card
    d.world.card = { id: CARD, title: 'The card' }
    d.world.cards.push({ id: CARD, title: 'The card', problems: [] } as any)
    for (const loop of [null, { repo: 'app', job: { kind: 'card' as const, id: 'AP-1' }, ended: false }]) {
      d.world.readyLoop = loop
      expect(textOf(await connect($)).body.card.title).toBe('The whole card text')
      await turnEnds($, d)
    }
    expect(app.moves).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(givenBack(d)).toEqual([])
  })

  test('a person who speaks while the session is being moved keeps their conversation: no clear, the card goes back and the session is asked to return to its first folder', async ($, on) => {
    const { d, app } = await ready($, on)
    app.shows = false
    handCard(d)
    await connect($)
    await $.turn.complete(TURN)
    await d.clock.advance(2000)
    expect(app.moves).toEqual([PLUGINS])
    app.shows = true
    await $.prompt.submit({ text: 'wait, what are you doing?', origin: { kind: 'composer' } } as any)
    d.world.cwd = PLUGINS
    d.world.root = PLUGINS
    await d.clock.advance(2000)
    await d.clock.settle()
    expect(d.clearRuns).toEqual([])
    expect(reasonsSent(d)).toEqual(['person_in_conversation'])
    expect(app.moves).toEqual([PLUGINS, APP])
    expect(d.toasts.some((t: string) => t.includes(PERSON_CAME.text) && t.includes(`move back to ${APP}`))).toBe(true)
  })

  test('a turn that begins while the session is being moved is not cleared either', async ($, on) => {
    const { d, app } = await ready($, on)
    app.shows = false
    handCard(d)
    await connect($)
    await $.turn.complete(TURN)
    await d.clock.advance(2000)
    await $.turn.start({ prompt: 'go on', turnId: 't2' } as any)
    app.shows = true
    d.world.root = PLUGINS
    await $.turn.complete(TURN)
    await d.clock.advance(2000)
    await d.clock.settle()
    expect(d.clearRuns).toEqual([])
    expect(app.moves).toEqual([PLUGINS, APP])
    expect(reasonsSent(d)).toEqual(['session_became_busy'])
  })

  test("what a person said and the repos a move was refused for are kept in the plugin's state, so a reload of the hooks module does not forget them", async ($, on) => {
    const { d } = await ready($, on)
    await $.prompt.submit({ text: 'hello', origin: { kind: 'composer' } } as any)
    const kept = d.stateWrites.filter((w: any) => w.key === 'personSpoke' && w.value === true)
    expect(kept.length).toBeGreaterThan(0)
  })

  test('a background task still running holds the move and says so once; the move is made when it has ended', async ($, on) => {
    on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' }, text: 'running' }) as any)
    on('classic.Stop', () => ({}) as any)
    const { d, app } = await ready($, on)
    await $.tool.call({ tool: 'Bash', command: 'sleep 100', run_in_background: true, description: 'sleep' } as any)
    handCard(d)
    await connect($)
    await turnEnds($, d)
    await d.clock.advance(READY_TICK_MS)
    expect(app.moves).toEqual([])
    expect(givenBack(d)).toEqual([])
    expect(d.toasts.filter((t: string) => t === REPO_MOVE_WAITS)).toHaveLength(1)
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'bg1', status: 'running', type: 'shell' }] } as any)
    await d.clock.advance(READY_TICK_MS)
    expect(app.moves).toEqual([])
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
    await d.clock.advance(READY_TICK_MS)
    expect(app.moves).toEqual([PLUGINS])
  })
})
