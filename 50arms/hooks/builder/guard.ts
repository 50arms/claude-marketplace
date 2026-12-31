import { briefOf } from './card-type'
import { backFailedText, isBelowFolder, isCardsWorktree, isRefusable, isRightPlace, movedText, otherCardOf, refusedText, sameFolder, wentOnText, type CardWorktree, type Standing } from './worktree'

// The worktree check of a card session. It decides for the main conversation of a session that holds a card, just before it starts a sub-agent and just before it edits a file (Edit, Write, NotebookEdit). It reads
// the card the session holds, and the session's cards BESIDE it: those it claimed (a Feature is built through the cards below it) and the fix jobs it accepted. A card a brief names counts only when it is one of these.
// It never reads a path a call names to choose a folder, nor a Bash command.
//
// THE RULE: no fault leaves a session unable to edit or to start a sub-agent, and none lets it work in a shared checkout because it asked twice. A refusal names a way out the session takes by itself, without 50 Arms; it
// stands until the session has taken that way out, or the app has shown it does not work. The first row that fits decides.
// "Told": one line to the session. "Settled": the folder is remembered, so later steps there go on and nothing is tried again for this card, until a step finds the session in its card's worktree or it moves itself.
//  1. no card is known to be held (a key 50 Arms ended holds none), the card's work is over (Done or Cancelled), or the plugin's own state cannot be read: goes on;
//  2. the card's worktree (`isCardsWorktree`, the one question every row asks of a folder) or a settled folder: goes on, with no read of 50 Arms;
//  3. git cannot say where the session is: goes on, told, settled;
//  4. the app accepted the plugin's move at the last decision, the session has not moved itself since (`noteOwnMove`) and git does not show it there: goes on, told, settled;
//  5. a Job card with no worktree, or a repo that declares no command: goes on, untouched;
//  6. the worktree is made and the app accepts the move, asked from the session's own folder (a shell elsewhere is sent back there first): a start goes on, so the sub-agent begins there; an edit whose path is not below
//     the worktree is refused once, to be repeated there, and one below it is made;
//  7. the move failed in a worktree that is not on another card's branch: goes on, told, settled;
//  8. the move failed because the folder is proven to be another repo's, and the app refuses a worktree of another repo: goes on, told, settled;
//  9. the move failed in a main checkout or on another card's branch, and since the refusal the app has refused the session's OWN EnterWorktree into the card's worktree, asked from the session's own folder
//     (`noteRefusedEntry`): goes on, told, settled. A refusal that names another running session's worktree is no proof while the path is only guessed; for the path the command named it ends the refusal. Trade-off kept on purpose, so a repo with worktree names of its own is never locked: before the repo's
//     command has named a path, a refusal entering any linked worktree on no other card's branch counts;
// 10. every other failed move there, however often the step is repeated, 50 Arms being unreadable and a folder of unknown origin included: refused, with the cause and the way out.
// A card beside the held one:
// 11. a start whose brief names it is decided by rows 1 to 10 for THAT card, on a record of its own, and begins in its worktree; then the session goes back to where it stood (a running sub-agent keeps the folder it began
//     in). Where those rows let the start go on without the move, it goes on as a start for the held card does. A session that cannot go back is told, and its next step for the held card moves it;
// 12. an edit while the session stands in such a card's worktree, where only its own EnterWorktree leaves it, goes on;
// 13. while the session has such a card, its starts and edits go one at a time, from the check until the sub-agent has begun or the edit is made, so none acts in a folder another one moved the session to.
// Whatever the check throws, or running past its time, is a failed move like any other (`faultVerdict`).
export type CheckEnv = {
  // what the session holds, as 50 Arms last answered it, and what the check did about it; null: no card
  record: () => Promise<CardWorktree | null>
  // the session's cards beside the held one, each with a record of its own
  beside: () => Promise<CardWorktree[]>
  // changes the record of that card, the held one or one beside it, while the session still has it
  remember: (card: string, change: Partial<CardWorktree>) => Promise<void>
  // ONE git call: where the session stands now
  standing: () => Promise<Standing>
  // the card's worktree, made from the checkout `top` by the command its repo declares; null: none is wanted (row 5). Throws when 50 Arms cannot be read
  worktree: (card: string, top: string) => Promise<{ path: string } | { error: string; isOtherRepo: boolean } | null>
  // where the shell stood when this step began, and the session's own folder (its project root, which a shell's `cd` does not move)
  folders: () => Promise<{ shell: string; root: string }>
  // the shell's own `cd` into `folder`, through the engine's Bash: null when it ran, else why not
  cd: (folder: string) => Promise<{ error: string } | null>
  // the engine's own EnterWorktree: null when the session is in, else why not
  enter: (path: string) => Promise<{ error: string } | null>
  // the engine's own ExitWorktree with `keep`, back to the folder the session was opened in: null when it is there, else why not
  exit: () => Promise<{ error: string } | null>
  tell: (text: string) => Promise<void>
  now: () => Promise<number>
  // waits for what another hook is doing without spending this hook's own 10 s
  waitFor: <T>(run: Promise<T>) => Promise<T>
  // aborted when the engine gave this hook up (a person's Stop)
  signal: AbortSignal
}

// The starts the check acts on: those of the main conversation that begin an agent of their own. A fork, a resumed agent, a teammate and a workflow agent already have their folder, and an agent a sub-agent starts
// (`parentAgentId`) begins where its parent is.
export const isCheckedStart = (e: { parentAgentId?: unknown; fork?: unknown; resume?: unknown; isTeammate?: unknown; workflow?: unknown }): boolean =>
  e.parentAgentId === undefined && e.fork !== true && e.resume === undefined && e.isTeammate !== true && e.workflow === undefined

export type Verdict = { go: true; moved?: string } | { go: false; deny: string }

async function decide(env: CheckEnv, record: CardWorktree): Promise<Verdict> {
  const { card } = record
  const standing = await env.standing()
  if (isRightPlace(standing, record)) {
    // in the card's worktree what an earlier decision left is over: the shared checkout, also one the session had settled in, is judged afresh when it goes back there
    const isKnown = record.last === null && record.stays === null && sameFolder(record.tree ?? '', standing.top)
    if (!isKnown && isCardsWorktree(standing, record)) await env.remember(card, { tree: standing.top, stays: null, last: null })
    return { go: true }
  }
  if (standing.kind === 'unknown') return goOn(env, card, standing, `git could not say where this session stands: ${standing.why}`)
  if (record.last === 'moved') return goOn(env, card, standing, 'the app accepted the move, but git does not show the session there')
  const made = record.job === null ? await env.worktree(card, standing.top) : { path: record.job }
  // the command can run for minutes: for a session that was stopped or let go of the card meanwhile, nothing is done
  if (made === null || env.signal.aborted || (await env.record())?.card !== card) return { go: true }
  if ('error' in made) return failed(env, record, standing, made.error, made.isOtherRepo)
  // known before the move is tried, so that the app's refusal of this very path counts whatever the repo calls its worktrees
  await env.remember(card, { tree: made.path })
  // the app judges EnterWorktree from the shell's folder and never enters the one the shell is in, so the move is asked from the session's own folder
  const { shell, root } = await env.folders()
  if (!sameFolder(shell, root)) {
    const back = await env.cd(root)
    if (back !== null) return failed(env, record, standing, `the shell could not go back to ${root} before the move into ${made.path}: ${back.error}`)
  }
  const refused = await env.enter(made.path)
  if (refused !== null) return failed(env, record, standing, `the move into ${made.path} failed: ${refused.error}`)
  await env.remember(card, { stays: null, last: 'moved' })
  return { go: true, moved: made.path }
}

// Rows 7 to 10. The refusal is written down before it is given: row 9 is found by that mark, so one that could not be written would have no end.
async function failed(env: CheckEnv, { card, last }: CardWorktree, standing: Standing, cause: string, isOtherRepo = false): Promise<Verdict> {
  if (last === 'shut' || isOtherRepo || !isRefusable(standing, card)) return goOn(env, card, standing, cause)
  if (last !== 'refused') await env.remember(card, { last: 'refused' })
  return { go: false, deny: refusedText(card, standing, cause) }
}

// The app accepted the session's own EnterWorktree or ExitWorktree: the session stands where IT went, so nothing an earlier decision found about its place says anything now, the decision the calls of one message share included.
export async function noteOwnMove(env: Pick<CheckEnv, 'record' | 'beside' | 'remember'>): Promise<void> {
  shared = null
  for (const record of await allRecords(env)) if (record.last !== null || record.stays !== null) await env.remember(record.card, { stays: null, last: null })
}

async function allRecords(env: Pick<CheckEnv, 'record' | 'beside'>): Promise<CardWorktree[]> {
  const held = await env.record()
  return held === null ? [] : [held, ...(await env.beside())]
}

// What the app answers to a call the session can make good by itself: input the tool never ran on (it was not loaded, or its arguments are wrong), and a session that entered one worktree and may go straight only to one under
// `.claude/worktrees`, until it has left the first (`refusedText` says so).
const NO_PROOF = /InputValidationError|limited to worktrees managed by Claude Code/
// A worktree that belongs to another running Claude Code session: no proof when the worktree was only guessed to be the card's (the repo's command has named no path); the path the command named is the card's, so its refusal ends it.
const OTHER_SESSION = /(?:belongs|held|owned)\b[^.\n]*\banother (?:running )?Claude Code session/i

// The app refused the session's own EnterWorktree into the folder `at`, with `text`, while its shell stood in `shell`. After a refusal of the check that proves the way out shut, when both hold:
// - `at` is the card's worktree. A mistyped path, a worktree not made yet or another card's proves nothing. Before the repo's command has ever named the path, a worktree on no other card's branch may be it: entered, row 7 would take it.
// - The shell stood in the session's own folder. The app judges the call from the shell's folder, and refuses the very worktree a shell went into with `cd`, or every one from a folder outside the repo, until it goes back.
type RefusedEntry = { at: Standing; shell: Standing; text: string }
export async function noteRefusedEntry(env: Pick<CheckEnv, 'record' | 'beside' | 'remember' | 'standing'>, entry: RefusedEntry): Promise<void> {
  for (const record of await allRecords(env)) await noteRefusedFor(env, record, entry)
}

async function noteRefusedFor(env: Pick<CheckEnv, 'remember' | 'standing'>, record: CardWorktree, { at, shell, text }: RefusedEntry): Promise<void> {
  if (record.last !== 'refused' || at.kind !== 'linked' || NO_PROOF.test(text)) return
  const mayBeCards = record.tree === null && record.job === null && otherCardOf(at, record.card) === null
  if (!mayBeCards && !isCardsWorktree(at, record)) return
  if (mayBeCards && OTHER_SESSION.test(text)) return
  if (sameFolder(shell.top, (await env.standing()).top)) await env.remember(record.card, { last: 'shut' })
}

async function goOn(env: CheckEnv, card: string, standing: Standing, cause: string): Promise<Verdict> {
  await env.remember(card, { stays: standing.top, last: null })
  await env.tell(wentOnText(card, cause))
  return { go: true }
}

// The check failed: git and the record decide, and nothing of 50 Arms is read. What cannot be read or written down goes on.
export async function faultVerdict(env: CheckEnv, fault: string): Promise<Verdict> {
  let card: string | null = null
  try {
    const record = await env.record()
    if (record === null || record.ended) return { go: true }
    card = record.card
    const standing = await env.standing()
    return isRightPlace(standing, record) ? { go: true } : await failed(env, record, standing, fault)
  } catch {
    if (card !== null) await env.tell(wentOnText(card, fault)).catch(() => undefined)
    return { go: true }
  }
}

// ONE decision serves every call that arrives while it is made and for SAME_MESSAGE_MS after it: the calls of one message, which the model wrote before it read any answer. Edits run one after the other, so without that second
// the second edit of a message would go through right after the move, with a path chosen for the old folder. `run` is null when the hook that was deciding was stopped: its calls may never settle, so what waits on it is let go.
const SAME_MESSAGE_MS = 1000
type Shared = { card: string; run: Promise<Verdict | null>; endedAt: number | null }
let shared: Shared | null = null

const stopOf = (signal: AbortSignal) => new Promise<null>(resolve => (signal.aborted ? resolve(null) : signal.addEventListener('abort', () => resolve(null), { once: true })))

async function share(env: CheckEnv, record: CardWorktree, mine: Shared): Promise<Verdict | null> {
  try {
    const verdict = await Promise.race([decide(env, record).catch(err => faultVerdict(env, err instanceof Error ? err.message : String(err))), stopOf(env.signal)])
    if (verdict !== null) mine.endedAt = await env.now()
    return verdict
  } finally {
    if (mine.endedAt === null && shared === mine) shared = null
  }
}

// A sub-agent start, or an edit with the file path it names (null: it names none)
export type Step = 'start' | { edit: string | null }

// On the step that moved the session an edit is refused once, since its path was chosen before the move and may name the shared copy; one whose path is below the worktree it was moved into cannot, so it is made.
const refusedByMove = (step: Step, moved: string): boolean => step !== 'start' && (step.edit === null || !isBelowFolder(step.edit, moved))

export async function worktreeCheck(env: CheckEnv, step: Step): Promise<Verdict> {
  const record = await env.record()
  if (record === null || record.ended) return { go: true }
  const now = await env.now()
  // nothing is awaited between this look and the new decision's place in `shared`
  const other = shared !== null && shared.card === record.card && (shared.endedAt === null || now - shared.endedAt < SAME_MESSAGE_MS) ? shared : null
  let verdict: Verdict | null
  if (other !== null) {
    verdict = await (other.endedAt === null ? env.waitFor(other.run) : other.run)
    if (verdict === null) return worktreeCheck(env, step)
  } else {
    const mine: Shared = { card: record.card, run: Promise.resolve(null), endedAt: null }
    shared = mine
    mine.run = share(env, record, mine)
    verdict = (await mine.run) ?? { go: true }
  }
  return verdict.go && verdict.moved !== undefined && refusedByMove(step, verdict.moved) ? { go: false, deny: movedText(record.card, verdict.moved) } : verdict
}

// Rows 11 to 13. The session has ONE folder, and a sub-agent begins where the session stands at that moment.
let turnTaken: Promise<unknown> | null = null
// waits until no step has the session's folder to itself
export async function placeSettled(waitFor: CheckEnv['waitFor']): Promise<void> {
  while (turnTaken !== null) await waitFor(turnTaken)
}
export const isPlaceTaken = (): boolean => turnTaken !== null

async function inTurn<T>(env: CheckEnv, run: () => Promise<T>): Promise<T> {
  while (turnTaken !== null) await env.waitFor(turnTaken)
  // nothing is awaited between the last look and this step's place, so of two steps that waited one takes it; a stopped hook may never settle, so its stop lets the next step in
  const mine = run()
  const taken: Promise<unknown> = Promise.race([mine.catch(() => null), stopOf(env.signal)]).then(() => {
    if (turnTaken === taken) turnTaken = null
  })
  turnTaken = taken
  return mine
}

type Denied = { deny: string }
type Beside = { env: CheckEnv; record: CardWorktree }

// The check's environment for the card a start's brief names, when it is one beside the held card: the same table, on that card's own record. null: the start is the held card's.
async function besideOf(env: CheckEnv, prompt: unknown): Promise<Beside | null> {
  const read = briefOf(prompt)
  if (read === null || !('brief' in read) || read.brief.target.kind !== 'card' || (await env.record()) === null) return null
  const card = read.brief.target.id
  const recordOf = async () => (await env.beside()).find(record => record.card === card) ?? null
  const record = await recordOf()
  return record === null ? null : { env: { ...env, record: recordOf }, record }
}

async function startForHeld<T>(env: CheckEnv, start: () => Promise<T>): Promise<T | Denied> {
  const verdict = await worktreeCheck(env, 'start')
  return verdict.go ? start() : { deny: verdict.deny }
}

// A sub-agent start in the worktree of the card it is for. `start` settles once the sub-agent has begun.
export async function startInPlace<T>(env: CheckEnv, prompt: unknown, start: () => Promise<T>): Promise<T | Denied> {
  if ((await env.beside()).length === 0) return startForHeld(env, start)
  return inTurn(env, async () => {
    const other = await besideOf(env, prompt)
    return other === null ? startForHeld(env, start) : startBeside(env, other, start)
  })
}

async function startBeside<T>(env: CheckEnv, other: Beside, start: () => Promise<T>): Promise<T | Denied> {
  const home = await env.standing()
  try {
    const verdict = await decide(other.env, other.record).catch(err => faultVerdict(other.env, err instanceof Error ? err.message : String(err)))
    if (!verdict.go) return { deny: verdict.deny }
    const record = await other.env.record()
    return record !== null && isCardsWorktree(await env.standing(), record) ? await start() : await startForHeld(env, start)
  } finally {
    await goBack(env, other, home)
  }
}

// Only a session that stands in the other card's worktree was moved for it: a start that went on as the held card's stands where the held card's rows put it.
async function goBack(env: CheckEnv, other: Beside, home: Standing): Promise<void> {
  const { card } = other.record
  const now = await env.standing()
  const record = (await other.env.record()) ?? other.record
  if (home.kind === 'unknown' || sameFolder(now.top, home.top) || !isCardsWorktree(now, record)) return
  // the move showed, so nothing of it is left to judge the next start by
  await env.remember(card, { last: null })
  let refused = home.kind === 'linked' ? await env.enter(home.top) : await env.exit()
  // the folder a session was opened in can be one the app enters no session into: leaving returns to it
  if (refused !== null && home.kind === 'linked' && (await env.exit()) === null && sameFolder((await env.standing()).top, home.top)) refused = null
  if (refused === null) return
  shared = null
  await env.tell(backFailedText(card, now.top, home.top, refused.error))
}

// An edit of the main conversation, which `edit` makes
export async function editInPlace<T>(env: CheckEnv, path: string | null, edit: () => Promise<T>): Promise<T | Denied> {
  const checked = async () => {
    const verdict = await worktreeCheck(env, { edit: path })
    return verdict.go ? edit() : { deny: verdict.deny }
  }
  if ((await env.beside()).length === 0) return checked()
  return inTurn(env, async () => {
    const [standing, beside] = [await env.standing(), await env.beside()]
    return beside.some(record => isCardsWorktree(standing, record)) ? edit() : checked()
  })
}

// a fault of the check on a start, judged for the card the start is for
export const startFault = async (env: CheckEnv, prompt: unknown, fault: string): Promise<Verdict> => faultVerdict((await besideOf(env, prompt))?.env ?? env, fault)
