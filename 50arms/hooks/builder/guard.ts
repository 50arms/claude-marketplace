import { isCardsWorktree, movedText, refusable, refusedText, wentOnText, type CardForm, type CardWorktree, type Declared, type Standing } from './worktree'

// The worktree check of a card session. It decides for the main conversation of a session that holds a card, at two steps: just before it starts a sub-agent and just before it edits a file (Edit, Write,
// NotebookEdit). It reads the card the session holds, never one named in a brief, and it never reads a path a call names or looks at a Bash command. In this order:
//  1. the session holds no card: the step goes on;
//  2. git alone says the session stands in a linked worktree that is the card's: the step goes on, with no read of 50 Arms;
//  3. otherwise the repo's command makes the worktree and the session is moved into it. A sub-agent start then goes on, so the sub-agent begins there; an edit is refused once, naming the folder, and repeated;
//  4. anything in step 3 failed: the step is refused only while git shows a repo's main checkout or another card's branch, with the cause and the way out. Anywhere else, or when git cannot answer, the step goes on,
//     the session is told, and the worktree it stands in is remembered as accepted.
// Calls that arrive together share one decision, the git question included: the first registers it before anything is awaited.
export type Made = { path: string } | { error: string; otherRepo: boolean }
export type CheckEnv = {
  // the card the session holds, or null; throws when it cannot be read
  heldCard: () => Promise<string | null>
  record: () => Promise<CardWorktree | null>
  remember: (record: CardWorktree) => Promise<void>
  // ONE git call: where the session stands now
  standing: () => Promise<Standing>
  // what the card's repo declares; throws when it cannot be read
  declaration: (card: string) => Promise<CardForm>
  // the declared command from the session's checkout of the repo: the folder it printed, or why it made none
  makeWorktree: (card: string, form: Declared) => Promise<Made>
  // the engine's own EnterWorktree: null when the session is in, else why not
  enter: (path: string) => Promise<{ error: string } | null>
  // tells the session something it must know
  tell: (text: string) => Promise<void>
}

// The starts the check acts on: those of the main conversation that begin an agent of their own. A fork, a resumed agent, a teammate and a workflow agent already have their folder, and an agent a sub-agent starts
// (`parentAgentId`) begins where its parent is.
export const isCheckedStart = (e: { parentAgentId?: unknown; fork?: unknown; resume?: unknown; isTeammate?: unknown; workflow?: unknown }): boolean =>
  e.parentAgentId === undefined && e.fork !== true && e.resume === undefined && e.isTeammate !== true && e.workflow === undefined

export type Verdict ={ go: true; moved?: string } | { go: false; deny: string }
export type Step = 'start' | 'edit'

type Attempt = { kind: 'moved'; path: string } | { kind: 'none' } | { kind: 'failed'; cause: string; otherRepo: boolean }

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err))

// The attempt of step 3. A fix job's session is put on the worktree its connect prepared; a fix job without one is left as it is, and no card worktree is ever made for it.
async function attemptMove(env: CheckEnv, card: string, record: CardWorktree | null): Promise<Attempt> {
  let path: string
  if (record?.job) {
    if (record.job.path === null) return { kind: 'none' }
    path = record.job.path
  } else {
    let form: CardForm
    try {
      form = await env.declaration(card)
    } catch (err) {
      return { kind: 'failed', cause: `the card worktree declaration of ${card}'s repo could not be read: ${errText(err)}`, otherRepo: false }
    }
    if (form.kind === 'none') return { kind: 'none' }
    const made = await env.makeWorktree(card, form)
    if ('error' in made) return { kind: 'failed', cause: made.error, otherRepo: made.otherRepo }
    path = made.path
  }
  const refused = await env.enter(path)
  return refused === null ? { kind: 'moved', path } : { kind: 'failed', cause: `the move into ${path} failed: ${refused.error}`, otherRepo: false }
}

// What is done about a session whose folder is another repo's checkout: its repo's command cannot run there and the engine refuses a worktree of another repo, so no refusal could ever be cleared by the
// session. It is never refused: the step goes on and the session is told once. This is the one place that handles that case.
const refusedWhenOtherRepo = (otherRepo: boolean): boolean => !otherRepo

async function decide(env: CheckEnv, card: string): Promise<Verdict> {
  const standing = await env.standing()
  const kept = await env.record()
  const record = kept !== null && kept.card === card ? kept : null
  if (standing.kind === 'unknown') {
    await goOn(env, card, record, standing, `git could not say where this session stands: ${standing.why}`, false)
    return { go: true }
  }
  if (isCardsWorktree(standing, card, record?.accepted === true)) return { go: true }
  // a shared checkout already judged another repo's, and told: nothing to try again
  if (standing.kind === 'main' && record?.other === standing.top) return { go: true }
  const attempt = await attemptMove(env, card, record)
  if (attempt.kind === 'none') return { go: true }
  if (attempt.kind === 'moved') {
    await env.remember({ card, accepted: true, entered: true, job: record?.job ?? null, told: null, other: null })
    return { go: true, moved: attempt.path }
  }
  if (refusable(standing, card) && refusedWhenOtherRepo(attempt.otherRepo)) return { go: false, deny: refusedText(card, standing, attempt.cause) }
  await goOn(env, card, record, standing, attempt.cause, attempt.otherRepo)
  return { go: true }
}

// The step goes on: the session is told what failed (once per cause) and the folder is remembered, so the next step asks nothing more.
async function goOn(env: CheckEnv, card: string, record: CardWorktree | null, standing: Standing, cause: string, otherRepo: boolean): Promise<void> {
  const next: CardWorktree = {
    card,
    accepted: standing.kind === 'linked' || record?.accepted === true,
    entered: record?.entered === true,
    job: record?.job ?? null,
    told: cause,
    other: otherRepo && standing.kind === 'main' ? standing.top : (record?.other ?? null),
  }
  await env.remember(next)
  if (record?.told !== cause) await env.tell(wentOnText(card, cause))
}

let flight: { card: string; run: Promise<Verdict> } | null = null

export async function worktreeCheck(env: CheckEnv, step: Step): Promise<Verdict> {
  const card = await env.heldCard()
  if (card === null) return { go: true }
  if (flight === null || flight.card !== card) {
    const started: { card: string; run: Promise<Verdict> } = { card, run: Promise.resolve({ go: true } as Verdict) }
    started.run = decide(env, card).finally(() => {
      if (flight === started) flight = null
    })
    flight = started
  }
  const verdict = await flight.run
  return step === 'edit' && verdict.go && verdict.moved !== undefined ? { go: false, deny: movedText(card, verdict.moved) } : verdict
}

// The hook's own fault (it threw, or ran past its budget): git alone decides, as in step 4, and nothing of 50 Arms is read. A session that is not known to hold a card, or whose standing git cannot say, goes on.
export async function failedCheck(env: Pick<CheckEnv, 'heldCard' | 'standing'>, fault: string): Promise<{ deny: string } | null> {
  try {
    const card = await env.heldCard()
    if (card === null) return null
    const standing = await env.standing()
    return refusable(standing, card) ? { deny: refusedText(card, standing, `the check that puts this session in its card's worktree failed (${fault})`) } : null
  } catch {
    return null
  }
}
