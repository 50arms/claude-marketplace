import { isRefusable, isRightPlace, movedText, refusedText, sameFolder, wentOnText, type CardWorktree, type Standing } from './worktree'

// The worktree check of a card session. It decides for the main conversation of a session that holds a card, just before it starts a sub-agent and just before it edits a file (Edit, Write, NotebookEdit). It reads
// the card the session holds, never one named in a brief, and never a path a call names or a Bash command.
//
// THE RULE: no fault leaves a session unable to edit or to start a sub-agent, and none lets it work in a shared checkout because it asked twice. A refusal names a way out the session takes by itself, without 50 Arms; it
// stands until the session has taken that way out, or the app has shown it does not work. The first row that fits decides.
// "Told": one line to the session. "Settled": the folder is remembered, so later steps there go on and nothing is tried again for this card.
//  1. no card is known to be held, or the plugin's own state cannot be read: goes on;
//  2. the right place (`isRightPlace`: the card's worktree, a fix job's, the one the plugin moved the session to, a settled folder): goes on, with no read of 50 Arms;
//  3. git cannot say where the session is: goes on, told, settled;
//  4. the app accepted the plugin's move at the last decision and git does not show the session there: goes on, told, settled;
//  5. a Job card with no worktree, or a repo that declares no command: goes on, untouched;
//  6. the worktree is made and the app accepts the move: a start goes on, so the sub-agent begins there; an edit is refused once, to be repeated there;
//  7. the move failed in a worktree that is not on another card's branch: goes on, told, settled;
//  8. the move failed because the folder is proven to be another repo's, and the app refuses a worktree of another repo: goes on, told, settled;
//  9. the move failed in a main checkout or on another card's branch, and since the refusal the app has refused the session's OWN EnterWorktree into this card's worktree (`noteRefusedEntry`): goes on, told, settled;
// 10. every other failed move there, however often the step is repeated, 50 Arms being unreadable and a folder of unknown origin included: refused, with the cause and the way out.
// Whatever the check throws, or running past its time, is a failed move like any other (`faultVerdict`).
export type CheckEnv = {
  // what the session holds, as 50 Arms last answered it, and what the check did about it; null: no card
  record: () => Promise<CardWorktree | null>
  // changes the record while the session still holds that card
  remember: (card: string, change: Partial<CardWorktree>) => Promise<void>
  // ONE git call: where the session stands now
  standing: () => Promise<Standing>
  // the card's worktree, made from the checkout `top` by the command its repo declares; null: none is wanted (row 5). Throws when 50 Arms cannot be read
  worktree: (card: string, top: string) => Promise<{ path: string } | { error: string; isOtherRepo: boolean } | null>
  // the engine's own EnterWorktree: null when the session is in, else why not
  enter: (path: string) => Promise<{ error: string } | null>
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
    // what an earlier decision left is over: the shared checkout, also one the session had settled in, is judged afresh when it goes back there
    if (record.last !== null || !sameFolder(record.stays ?? '', standing.top)) await env.remember(card, { stays: standing.top, last: null })
    return { go: true }
  }
  if (standing.kind === 'unknown') return goOn(env, card, standing, `git could not say where this session stands: ${standing.why}`)
  if (record.last === 'moved') return goOn(env, card, standing, 'the app accepted the move, but git does not show the session there')
  const made = record.job === null ? await env.worktree(card, standing.top) : { path: record.job }
  // the command can run for minutes: for a session that was stopped or let go of the card meanwhile, nothing is done
  if (made === null || env.signal.aborted || (await env.record())?.card !== card) return { go: true }
  if ('error' in made) return failed(env, record, standing, made.error, made.isOtherRepo)
  const refused = await env.enter(made.path)
  if (refused !== null) return failed(env, record, standing, `the move into ${made.path} failed: ${refused.error}`)
  await env.remember(card, { stays: made.path, last: 'moved' })
  return { go: true, moved: made.path }
}

// Rows 7 to 10. The refusal is written down before it is given: row 9 is found by that mark, so one that could not be written would have no end.
async function failed(env: CheckEnv, { card, last }: CardWorktree, standing: Standing, cause: string, isOtherRepo = false): Promise<Verdict> {
  if (last === 'shut' || isOtherRepo || !isRefusable(standing, card)) return goOn(env, card, standing, cause)
  if (last !== 'refused') await env.remember(card, { last: 'refused' })
  return { go: false, deny: refusedText(card, standing, cause) }
}

// The app refused the session's own EnterWorktree into the folder `at`, as git describes it. After a refusal of the check that proves the way out shut, when the folder is this card's worktree: a mistyped path, a worktree
// not made yet or another card's proves nothing.
export async function noteRefusedEntry(env: Pick<CheckEnv, 'record' | 'remember'>, at: Standing): Promise<void> {
  const record = await env.record()
  if (record?.last === 'refused' && at.kind === 'linked' && isRightPlace(at, record)) await env.remember(record.card, { last: 'shut' })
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
    if (record === null) return { go: true }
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

export async function worktreeCheck(env: CheckEnv, step: 'start' | 'edit'): Promise<Verdict> {
  const record = await env.record()
  if (record === null) return { go: true }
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
  return step === 'edit' && verdict.go && verdict.moved !== undefined ? { go: false, deny: movedText(record.card, verdict.moved) } : verdict
}
