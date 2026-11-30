---
name: issue-workflow
description: 'The one workflow for working a card, and every dev rule that applies while doing it: claim, context, the ideal build (tests, no legacy, fail loud, reuse), debugging, git and shell hygiene, gates, complete. Load before working a card, and before creating a card (then also references/card-creation-and-reference.md).'
---

# Issue Workflow

Dashboard Postgres is the only source of card truth; `50arms_api` is the whole surface
(routes: `50arms_api_list`; contracts: `50arms_api_spec`) — never file operations.
Creating a card: load `references/card-creation-and-reference.md` first. The type's rules come only from
`GET /api/card-types?fields={"when_to_use":true,"facts":true}`, and the create cites the part it relies on and why the card matches it; the create route's served spec gives the body.

## Two callers

| | Dispatched worker | Operator-session sub-agent |
|---|---|---|
| Worktree | prepared before you start | a builder's card worktree, which the plugin makes and starts you in when an orchestrator launches you with `work <card id>` (a repo that declares a card worktree command): a command with no path runs there, so make none and name no path in every command; any other sub-agent works in its own isolated worktree (the repo's worktree command), never the shared checkout |
| Claim | already claimed before you start — never send `pickup` | `pickup` with `manual:true` (below) |
| Gates | your dispatch instructions carry them | Gates: run by the operator session, each in its own gate worker ("Gates" below) |
| Merge + end | your dispatch instructions | push the card branch, report its tip SHA, stop; a lander lands it ("Delivery" below): push to the target branch (or open a pull request when "Delivery" below says so), then `complete` + retro |

The dispatched worker's own mechanics (how it ends, halts and merges) are in the instructions its dispatch gave it.

## Flow

1. A sub-agent or dispatch whose instruction was fetched for a card (its agent profile's `instruction` route) already
   holds the card and its plans: never read them again. A session that picked the card up itself reads it with its
   description, AC, comments, agent notes and dependencies; reads the parent if set; and, on a plan, reads its
   architecture and notes overlapping siblings.
   Any investigation that takes more than a few commands (understanding unread code,
   reproducing a bug, debugging a failing test, proving an idea works) goes to a foreground
   sub-agent; keep a single lookup inline and read directly only
   the lines you are about to edit. Everything you read stays in your context and is paid
   again on every later turn, so the larger your context and the more turns remain, the
   sooner delegating is cheaper than its ~60k-token start.
   When you delegate an investigation whose answer "Evidence records" (under Debugging) says to record, brief a
   `50arms:worker-*` agent to record it as an Evidence record on the card and to return only its `EV-<n>`
   ref and verdict, or, when its hypothesis waits on a person's approval, the ref and that it waits; brief the
   gathering again once the approval reaches you (`Explore` is read-only and cannot write one). Any other returns only its conclusion
   with file:line references: `Explore` to read, a `50arms:worker-*` agent to run things.
2. A session that picked the card up itself: claim it before any work (below). A dispatched worker, and a
   sub-agent whose instruction was fetched for the card (that fetch registered it as the card's agent): skip this
   step, the card is already yours.
3. Its PRE gates have passed ("Gates" below); build to the rules under
   "Building" below.
4. Tick every AC/checklist item, write the tests your change needs, browser-test user-facing
   changes. Run no test while you write, and none before the code reviews: push the code-complete commit, its tests written
   but not run, and let its POST gates judge it (step 5).
   Never run a type check, lint or build by hand, in any form (a make target, a bare compiler or linter, the script behind a target), as a builder, lander or reviewer or in a brief: the landing check runs them once per batch, and only the fixer of a red batch re-runs the checks that failed, fixing each forward, whatever made it fail, until every test the changes affect is green. A command's refusal to run one is the answer, never something to route around. A repo with no land command checks as "Delivery" says.
5. Pass its POST gates ("Gates" below): a `fail` is fixed and pushed, again running no test, and the gate runs again.
   Once every POST gate has passed (a card under 3 points carries none: once its code is done), run the repo's
   affected-test command once on the final commit (with none, the touched files' own tests and their direct
   dependents; a prose edit needs only the repo's text checks), then only the files that failed until green, and push
   those fixes; a test fix made after the reviews needs no new review. Never a whole suite, never module by module. A
   bug fix's test runs only there too: never first to see it fail, no pasted failure, no revert proof.
6. End: a dispatched worker follows the end order its dispatch instructions give. An
   operator-session builder stops at its pushed card branch: it reports the tip SHA and ends,
   and never lands the branch, transitions `complete` or writes the retro. Landing is the
   lander's job, and every step of it (merge first, then `complete`, then the retro) is in
   "Delivery" below.
   A phase card leaves `Notes from Phase N` as an agent note on the next phase card.
   A card with an open problem never becomes Done: `complete`, a board drop or move to Done
   and a container roll-up are refused (409 `open_problems_block_completion`).
   Get each open problem answered by a person first; remove one only when it has become irrelevant, never because it was answered.
   The one exception is the review of the card's own docs change: it never holds the card out of Done,
   whether it is open or its docs change is waiting or landing, and a person approves or withdraws the change afterwards.

## Gates

A quality gate is a step a card must pass: PRE gates (`plan-*`) run before the build, POST
gates (`code-*`) on the finished diff. The card's `quality_gates` lists the ones it
carries, and each board keeps its own text for what a gate does.

The operator session runs each gate not yet `pass` (all but `plan-design`, below) through its own gate worker, at the gate's review
grade, which the board sets: the gate instruction route answers it with its model and effort when the worker starts, and the worker is the matching `50arms:worker-<model>-<effort>`. PRE gates run
before the builder starts; POST gates run on its pushed tip. The builder only builds, at its card's build
grade, and a gate never changes that grade. A builder pushes its code-complete commit, its tests written but not
run, reports the tip SHA and stops; a reviewer never runs tests and never checks whether they ran.
Gate workers are briefed by profile and card (plan-workflow "Sub-agents"); the operator session sends the
builder only the blocking findings to fix, and once every gate passes sends it back to run the affected tests, make
them green and push (Flow step 5), then has the branch landed ("Delivery" below). Whoever runs a gate:

1. Fetch the board's gate text through `50arms_api`:
   `GET /api/quality-gates/<gate>/instruction?board=<the board the card lives on, by its ref number>`.
2. Do what that text says for the card, including any card writes it asks for (checklists,
   dependency edges), and nothing else.
3. Record the verdict through `50arms_api`: `PATCH /api/issues/<id>/quality-gates/<gate>`
   with `{status: "pass"|"fail", message: "<the real finding>", reviewed_ref: "<ref>"}`.
   Always send `reviewed_ref`, the ref of what the verdict covers. A code gate (`code-*`) covers
   a diff: send the commit (`git rev-parse HEAD` of the gated branch). A plan gate (`plan-*`)
   covers the card: send its current `content_hash`, read after your own card writes; a stale
   hash is refused 409 and the reply carries the current one. A verdict already recorded is
   replaced only by one naming a different ref, so a re-run after the work or the card changed
   records normally, and a second verdict on the same ref is refused.

A gate that only a person's answer passes takes no recorded verdict: its `PATCH` is refused
for every caller. `plan-design` is one: the builder never runs it, the operator session starts
its designer (plan-workflow "Sub-agents"), and only a person's choice of a design on the card
passes it.

Fix a `fail`, then run the gate again (the operator session re-runs a POST gate). A gate
that doesn't apply to the card is removed (`POST` the same card route with
`{action: "remove"}`) with an agent note saying why —
never passed to get it out of the way.

## Needing a human

Genuinely need a human → open a problem on the card: an `action` when only a person can do
it (access, credentials, hardware, authority), else a `question`. Changing, dropping or replacing a decision a person stated always needs that person (mantra item 3). How something looks or behaves on screen is never a text problem while designs are on: it is a design on the card, even when its design gate has passed (mantra item 3). The agent working the card makes that design itself: fetch `GET /api/agent-profiles/gate-designer/instruction?card=<card id>`, build the design as it says, publish it to the card with `mini_app_publish` and stop. You sign no gate and you end as Flow step 6 says, naming what you published: the design problem holds the card until a person chooses. An orchestrator may start `gate-designer` for it instead, to keep the build out of its own context. Never `AskUserQuestion` or
a plan-mode pause. A card needs a human exactly while it has an open problem; a person
answering its last open problem closes that need. An open problem also holds the card out of Done (Flow step 6), except the review of the card's own docs change.

A call refused 403 for a missing permission → `request_permission` with a reason (show the person its code) and keep working; blocked without it, open an action problem.

## Claiming (operator-session sub-agents only)

A dispatched worker never claims: the dashboard picked the card up before spawning it
(`In Progress`, `dispatch_id` set), so a `pickup` from it is refused 409
`dispatch_id (already dispatched)`. A builder whose `pickup` is refused 409
`design_not_chosen` stops and reports it: the card waits on a person choosing a design.

A `ToDo` card is an open dispatch request — working it unclaimed races a worker onto it.
Transition `pickup` with `manual:true`, which stops anything auto-transitioning it. The
server stamps your session id (`$CLAUDE_CODE_SESSION_ID`) as `assigned_agent` and ignores
any name you send. The reply's `next_step` says what to check and do next. The hold clears only by an
explicit transition from your session (`complete`/`cancel`/`block`/`rollback_pickup`), or,
after a connecting pickup (below), when the session connects elsewhere or leaves. A
sub-agent you run is still your card: pickup first, drive the terminal transition yourself.

A session holding no plan and no card that picks up a card on no plan also connects to it, as
`session_connect` does for a card: the reply carries `connectedByPickup: true` and `session_connect`'s answer
(`owedComments`, `missedEvents`, `naming`, the role text), so act on it as on a connect. `card_held`
refuses the pickup. A session holding a plan or another card, a card on a plan and a worker only claim.

## When to block

Block only when truly stuck on something specific to THIS card — you've read the code,
tried the obvious fix, and genuinely cannot proceed. Not just uncertain. `blocked` is a
dispatch HOLD, not a status: a card in any status can be blocked, it never moves where the
card sits, and automation may unblock it without a human. Ending a dispatch `failed` does
not block — if the cause is card-specific (e.g. a branch that can't be reconciled), block
first, then end `failed`.

- Waiting on another card to finish first → a `depends_on` dependency, not `block`.
- Two cards that can't run together → a `conflict_on` dependency.
- A human is 100% required (a decision, or an action only a person can take; changing, dropping or replacing a decision a person stated always needs that person, mantra item 3; while designs are on, a question about how something looks or behaves on screen is a design, never a text problem: mantra item 3) → open a
  problem with solutions — the problem is the hold: it keeps the card for human review
  before it can be completed. Never `block` a card for an open problem or an unanswered
  question.
- Otherwise, transition `block` with a reason.

## Mechanics

- **AC/checklists** — each item's id is under the card's `checklists[].items[]`; set it
  `passing` on its checklist item.
- **Comments** — only for talking with a person: a reply to what they wrote or asked. A
  comment you read may be its shorter version (`reduced: true`), and one with nothing worth
  keeping is left out. When the exact words matter (a person's stated decision, a provenance
  quote, which the server checks against the original), read the originals:
  `comments: {"expanded": true}` in a card's `fields` (`?expanded=true` on
  `GET /api/plans/:planId/comments`); `q: "<words>"` in the same place searches them.
- **Agent notes** — your working log on the card, `POST /api/issues/:id/notes` `{text}`:
  progress, gate results, handoffs, blockers, citing `EV-<n>` refs; a trail of what you did and
  context for the next agent. Append-only; read them as `agent_notes` on a card read.
- **Evidence records** — the answer to a question about how a system works, performs or fails
  (`EV-<n>`: its hypothesis, gathered blocks and verdict); what counts, when to record one and how:
  "Evidence records" under Debugging.
- **Decisions** — a decision record holds one consequential choice (a business rule, an
  architecture choice, a design) on its card; a plan's architecture goes in its architecture
  sections, never in decision records. Record one with
  `POST /api/issues/<id>/decision-records`: a brief `title` (at most 80 characters), its description in `text`, `made_by` (`human` when a person made it, with
  that person in `made_by_user_id`; `agent` when you did), `provenance` (where the decision
  came from: for a person's decision, their own words quoted verbatim from a comment of theirs
  or your own session with them, so the server checks them; your reasoning for your own why;
  the Evidence record it rests on. The route's served spec, `50arms_api_spec`, gives the body,
  as it does for provenance you add later to a decision as it stands), `impact` and
  `confidence` (confidence 5 for a person's decision unless they showed clear
  uncertainty). A card's description holds the background of the ask: what it is and why, who
  it is for, its timing and importance, and anything else a person needs to understand it. The
  solution lives in its AC and its decision records, and the card page lists every decision
  (its `DEC-<n>` ref and title) under the description, so the description never restates a
  decision or a solution detail. A decision is never left in a comment or agent note alone.
  Changing or deleting a person-approved record is never your call.
- **Dependencies** — only for a card already known, never a discovery scan.
- Never write a `status:` literal; transitions derive it.
- **MCP down** → a failed `50arms_api` call fails loudly: stop and report the failure. Never retry it another way.
- **Issue-ref comments** — `// CARD-ID: <reason>` on any non-obvious decision a card forced.
  Before editing a file, grep its anchored refs
  (`grep -rnE '(//|#|--|<!--|/\*|\*)[[:space:]]*[A-Z]+-[0-9]+' <files>`) and load each card.
- AC lives in `ac[]`; sub-cards are their own cards via `parent_id`; never hand-append
  `## Retro`; never escape markdown.

## Building

**Ideal correct solution.** The architecturally correct, runtime-best answer is the only
answer. Preferring A only because it is faster to write → choose B. Real trade-offs are only
ones the running system feels (latency, memory, freshness, determinism, security, a
capability gap); dev effort, another module or repo, new tests are just the cost. Pay it.

**No legacy, no fallbacks, no dead code.** One correct way per concept. Touch an area →
bring it to the new shape in the same change; out-of-scope callers fail loudly. Forbidden:
old+new format handling, `if (legacyShape)` branches, a new required field made optional
with a default (backfill instead), shims, deprecated re-exports, commented-out code,
`TODO: remove`. Deleting a feature erases every trace — a comment or test recording its
absence is dead weight too (a standing rule against a generic anti-pattern is not). Before
saving: anything my change made obsolete still here? Delete it and update every caller.
A module losing a symbol usually needs migrating, not deleting — delete only when the
capability itself is obsolete.

**Fix forward.** Something you built doesn't work perfectly → fix it, never withdraw it.
Removal is on the table only when it can harm a person or destroy data today in something
shipped and depended on — or when told to revert, it is wrong and unwanted, starting over
is genuinely faster, or it should be forgotten. Unfinished, partly working, cause not yet
understood, or a coming handoff are none of these.

**Fail loudly.** A critical failure aborts at the point of failure. Forbidden: try-A-then-B
chains, a default returned on error, `x ?? "unknown"` on a required discriminator,
swallow-and-log, `bestEffort`/`safe` wrappers on a critical path. Not fallbacks: input
validation, optional-arg defaults, a bounded timeout, a bounded retry as insurance.

**Reduce complexity.** Simplest shape that is still correct. No layer "in case", no knob
with one correct value, no helper without a caller, no delegate-only wrapper. A new layer
must name the invariant it enforces.

**Deterministic steps belong in commands, never in agent text.** A step a command or the system can do without judgement (fetch, rebase, choosing or running tests, lint, type-check, recording a result, a fixed sequence of calls) is built into that command, script, hook or route; agent text names only the command and the judgement calls it leaves to the agent.

**Reuse before you build.** Search for the capability under other names, partial coverage
(extend it) and the wrong location (move it) before writing anything new; name what you
searched. "Can't reuse it because <constraint>" is a guess until you cite the `file:line`
that enforces it.

**Tests.** 50 Arms' product docs alone define what a valid test is: what to test and what never to test,
at which layer, with which test doubles, how many tests a change gets, when they run, and when a test is deleted.
Before you write, edit or delete a test, search the product docs for `testing standard: what to test`,
read the page and follow it. Your repo's own docs may add rules for that repo.

**Existing code.** Comments are authoritative on WHY but were true only when written: confirm
the producer or mechanism they name still exists, follow a cited docblock to code. A comment
or rule you find false is corrected in the same change. Before choosing where state lives (DB
row, file, env), trace the seed and load path to what is authoritative at runtime. Recurring
jobs are incremental (delta + high-water mark): the 10th run costs what the 1st does.

**Show the work.** Browser-visible work: attach each capture with `attach_file` as the capture tool prints;
it names the step (primary first, then replaces). Frame the component you are working on with enough around
it to place it (scroll it into view, size the viewport to it), not the whole app. A browser-pane
capture is for your own viewing (an 800px-wide JPEG); attach a full-resolution PNG instead,
made by the plugin's own tool from any repo (it drives the machine's Chrome or Edge, so a
containerised dispatch with no browser cannot run it):
`node "${CLAUDE_PLUGIN_ROOT}/scripts/capture-screenshot.mjs" <url> <out.png> [--login-cmd "<sign-in command>"]
[--wait-for <selector>]` (defaults `--width 1440 --height 900 --dpr 2`; phone `--width 390 --height 844
--dpr 3`). It exits non-zero on a bad
response, a sign-in form, or a page that never becomes ready. For a live check of a local app pass the command that signs in, e.g. `--login-cmd "make live-check-session LOCALHOST=1 CARD=<id>"`: the script runs it and opens the one URL it prints, so you never carry a sign-in URL.

## Debugging

A failing test, type error or check is fixed forward, now, by whoever meets it: read the code at
the current commit and write the fix. Never run tests on an older commit, stash your change or
bisect to find which change caused it or to show it was already failing: where it started never
matters.

1. State the question in one sentence and reproduce it; can't reproduce → stop.
2. Read the Evidence records on the subject first: the card's own and those of the cards it
   depends on or names (a card's `evidence_records` field). They are a starting point, never a
   finding. A verdict settles the question only when its rounds were gathered on the code and
   environment you are working on, or when nothing changed since can affect its answer: then cite
   it as `EV-<n>` and stop. Any other verdict is a lead: start your hypothesis from it, and record
   what you find as a new round or a new verdict version of that record.
3. Hypothesis before tools: "I expect X because Y; wrong → evidence W."
4. "What does X do now" → read its current definition before `git log`/`blame`.
5. Capture evidence verbatim (file:line, exit codes, rows). Read-only probes need no
   authorization, even against production; only a write crosses the line.
6. Name the producer of the bad value: currently buggy, was buggy, wrong expectation, or
   external. A green neighbour is not the failing path — observe the exact artifact the
   consumer sees. Two plausible producers → read each one's code; green after fixing one
   proves nothing about the other.
7. Fix the mechanism, not the symptom (mechanism > architectural > observability co-shipped
   > defense). Retry as the primary fix is forbidden.
8. Before the first edit, quote the `file:line` that enforces the rule your fix must satisfy.
   Can't cite it → keep reading; doubly so when validation is expensive.

A claim over N items needs N items read. Answer the question asked, then stop.

Every user-facing bug report, one block per bug:
`## #N — <name>` then **Affects**, **Env**, **Scenario** (exact steps), **Expected**,
**Actual** (exact symptom) — never Expected and Actual in one sentence.

**Evidence records.** An Evidence record (`EV-<n>`) is the answer to a question about how a system works,
performs or fails. It is one of three things: proof that a planned thing is viable, an experiment that decides
between real options, or how a running system behaves (debugging it included). Checking how to
build something already decided is implementation: it belongs in the building card's tests and AC,
never an Evidence record. Record what you find as an Evidence record when a decision record, plan
record or answer to a person rests on it, or when finding out takes more than a quick check (an
experiment, a measurement, a reproduction). A quick read used only inside your own work stays in
your agent note. The record goes on the card it is about. Its routes are under
`/api/issues/<id>/evidence-records` (`50arms_api_list`; read a route's spec before calling it). Its
hypothesis, gather and verdict steps, its block types and the way a decision cites it (the
decision route's served spec gives the body) are in the served card procedure's "Evidence records"
section of the card procedure the dashboard serves, and any Evidence policy it binds you to; never restate them here.

## Delivery: push or pull request

Delivery lands a card's finished work on its target branch, then completes the card. It is the
lander's job: for an orchestrator, which hands landing to a sub-agent, a lander sub-agent it briefs once every
POST gate on the pushed card branch passes ("Gates"), which lands it and reports the sha, then the
orchestrator completes the card and writes the retro; else the session holding the card itself, or any
session building a card in a repo no dashboard worker serves. A builder sub-agent never lands: it pushes its
card branch, reports the tip and stops (Flow step 6). A dispatched worker ends as its dispatch
instructions say.

The order is fixed: the work reaches the target branch (or its pull request opens) first, only
then the card transitions `complete`, and the retro is written last (it 409s until the card is
terminal), citing the sha now on the target branch (on a pull request: the pull request link and
the branch tip). A docs change of the card's own never delays this: complete the card once its code is on the target
branch, whatever state the docs review is in (open, waiting or landing); a person approves or withdraws the docs change after the card is Done.

A change that makes a running path need a new setting sets or defaults it for every connected repo in the same deploy.
An operator-ordered push to the target branch never runs `make publish`: the release follows the landing.

Read the card's resolved controls: `GET /api/issues/<id>` with `fields {"controls":true}`, then
take the value of each key from the entry with that `key`:

- `git.target_branch`: the one branch finished work lands in.
- `git.pull_request.required`: `true` = open a pull request into the target branch, `false` =
  push to the target branch.
- `git.pull_request.done_on`: `opened` or `merged`, whether a card on a pull request is done
  when the pull request opens or only once it merges.
- `git.pull_request.dependent_start`: `wait_for_merge` or `branch_from_dependency`, how a dependent card
  starts (below).

A key missing from the reply means the dashboard does not know it: open an `action` problem on
the card saying which key is missing, then stop ("Needing a human"). Never guess `false`.

**`required` is `false`:** land the card branch on the target branch yourself.

1. Run the repo's land command; on a conflict, resolve it as "Git" below says and run the command again. A repo with no land command: follow its own workflow (its contributing guide, rules or CI) when it has one, else the recommended one: rebase the card branch onto `origin/<target branch>`, run the repo's own tests and checks, and push it, `git -C <worktree> push origin HEAD:<target branch>`, never forced. Either way the 50 Arms steps stay yours: the claim, the ticked AC, the risk score, notes and decisions on the card and its plan, the work on the target branch before `complete`, then the retro.
2. Transition `complete` with a summary, then write the retro citing the sha now on the target
   branch.

**`required` is `true`:** the target branch is never pushed to.

1. The pull request's head is the card branch `card/<card id>`: a sub-agent's pushed card branch, or for your own
   work that branch cut from `origin/<target branch>` (never the target branch itself), committed
   and pushed with `git push -u origin card/<card id>`. Your own `git` pushes it; no GitHub CLI is needed.
2. Open the pull request: `POST /api/issues/<id>/pull-request`, with no body. The 50 Arms GitHub App
   opens it from `card/<card id>` into the card's target branch, or reuses the open one for the branch, with the card's
   title, summary and link, and stores its URL as the card's `pull_request_url`. The answer carries
   `pull_request_url`. A refusal says what to do: the branch is not pushed yet → push it and call again; the App is
   not installed on the repo → open an `action` problem on the card telling the person to connect the repo to
   the GitHub App in Setup, then stop. Never fall back to pushing the target branch, or to any other way of
   getting the work onto it.
3. By `git.pull_request.done_on`:
   - `opened`: transition `complete` with a summary naming the pull request, and write the retro
     citing the pull request link and the branch tip.
   - `merged`: do not transition `complete`. Release your claim with `DELETE /api/issues/<id>/assigned-agent`, then say plainly that the card stays open (it shows ToDo with its
     on-a-pull-request indicator and its pull request link) until the pull request merges, and
     that the person completes it then.

**Dependent cards:** `wait_for_merge` needs nothing from you (the dashboard holds the card until they merge into
your target branch). `branch_from_dependency` releases it while one dependency's pull request is open: read your
card's `dependency_pull_requests` (per dependency: `merged`, `holding`, `branch`); before your first edit fetch, base your
branch on `origin/<the one entry's branch>` and merge your target branch into it; step 2 then opens your pull request
into that branch. Never code over a branch missing a dependency's code.

## Git

- Commit each verified, coherent unit without asking, then push. An operator-session builder
  pushes only its card branch, never the target branch: its lander lands it. The
  target branch receives work only as "Delivery" above says. Diverged → `git pull --rebase`;
  resolve conflicts by reading both sides and keeping both intents (`-Xours`/`-Xtheirs` and
  whole-file overwrites are forbidden); then test as "Flow" step 4 says. Push fails
  (auth, headless credential prompt, no upstream) → report and stop. Never force-push without
  explicit authorization.
- Never discard uncommitted work you didn't write — no `reset --hard`, `checkout`/`restore`
  of a path, `stash`, `clean -f`, or overwriting a file from HEAD or a copy. Work that must
  go is committed as-is first, then removed in a second commit citing the first. A
  "modified by user or linter" notice is someone's live work — remove only your own hunks.
  Deleted a file and need it back → stop and ask.
- Shared index: commit straight from the tree, `git commit -m "<msg>" -- <paths>`, so
  nobody's staged work lands in your commit or yours in theirs. Commit your own work
  without asking; ask only about foreign changes you can't separate from yours by path.
- Before cherry-pick/apply/rebase/merge: `git log --oneline <source>..HEAD`. A stale source
  that then changes files → diff each against HEAD and ask; never "fix" by reverting. A
  sub-agent worktree forks at its start — rebase it before integrating.
- `git fetch` before asserting anything about a remote branch.

## Shell

- Temporary files (helper scripts, logs, SQL, captures) go in the session's scratchpad
  directory when one is given, else the repo's git-ignored `.junk/`; never `/tmp`, a
  filesystem root or a tracked path. Pipe a one-off script on stdin instead of saving it.
- After a long command the next step is `RC=$?` or `&&`/`||` — a trailing
  `tail`/`grep`/`echo` hides the real exit code.
- Never leave stdin open for a prompt (`ssh`, `psql`, `sudo`, `npm login`, `-i`): close it
  (`< /dev/null`) or use the non-interactive form (`sudo -n`, `ssh -o BatchMode=yes`). Such a
  command waits in silence, but so does a long test run: read its output before calling it hung.
- Poll an LLM, dispatch or orchestrator no faster than every 60–120s.
- A literal `\n` in an MCP string is two characters — use a real line break.
- Never read or edit `dist/`/build output; `node_modules/` is read-only.
- Browser checks: run the repo's live-check command (the 50 Arms repo: `make live-check-session LOCALHOST=1 CARD=<id>`), then open the one URL it prints in your own tab. The in-app browser tool only, never a headed browser on the desktop. Open
  your own tab and pass its `tabId` on every call (none acts on the tab the user has
  fronted); close the tabs you opened. Make it with `tabs_create`, which opens it in the
  background so the person's tab and typing keep focus, then `navigate` it by `tabId`. Never
  `preview_start` or `tabs_select` for your own check: both bring a tab to the front; front
  yours only when they asked to watch. A tab that `preview_start` or `navigate` hands back as already
  open (`reused: true`) is the person's, never yours.
- Signal only a PID you spawned and captured at spawn — never `pkill -f`, `killall` or a
  pattern lookup. A dev server someone may be using is not yours to restart without asking.
- Never start a process that opens a visible window or takes the foreground; run every
  background process headless. On Windows a window comes from `cmd start` without `/b`,
  `Start-Process` without `-WindowStyle Hidden`, `wscript`/`cscript` without `//B`, or a
  spawn without `windowsHide: true`. Only a repo's own instructions may allow a window.
