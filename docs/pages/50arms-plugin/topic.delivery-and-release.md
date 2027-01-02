---
id: topic.delivery-and-release
type: Topic
title: "Delivery and release: live-checking a plugin change, how a card reaches main, how the delivery runner bumps and installs a release, and what shipped files may name"
summary: "How a plugin change is checked in a real session (live-check), how a card branch reaches main only through npm run deliver, the batch checks, the bump and the release install that make a release, the release size, and the rule that shipped files name no card, plan, problem id or internal source path."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["scripts", "50arms", ".50arms"]
why_it_matters: "A merged change ships to no consumer unless its plugin's version rose, and everything under 50arms/ except tests/ is installed on third-party machines. A hand-run publish, a merge or push to main by hand, a release size left at patch for a change running sessions cannot work with, or a card id in a shipped file each breaks a consumer or the landing process."
rules:
  - "A card reaches main only through npm run deliver. Never merge a card branch into main, never run the finalize script's push and never push to main by hand."
  - "No builder runs make bump, make install-release or scripts/update-plugins.sh to ship a change. The delivery runner bumps, installs the release and verifies it."
  - "Set the card's release size above patch (minor or major) when sessions already running cannot work with the change, and plan the quick revert on the card. No release size waits for the operator."
  - "Never test, verify, or file AC or problems about the released version reaching or loading in a new session. That is the Claude Code harness's job."
  - "A shipped file (everything under 50arms/ except tests/) never names a card, plan or problem id, a path or module in the dashboard repo's source, an internal profile or script, or an internal person or repo. A comment that needs a reason states the reason in words."
  - "A line the general-audience check fails is reworded, never allow-listed."
  - "Run make live-check-end as soon as a live check is done, a failed check included."
watch_out_for:
  - "A live check puts every desktop session on the machine on the branch while it is out. Keep it short, and make one of a change that can break running sessions only with the operator present."
  - "Routes that look like a live check silently run the old plugin: a test folder's own CLAUDE_CODE_PLUGIN_DIRS setting, a dev mod named 50arms, and a headless claude -p with only the branch's plugin (EV-1053)."
  - "Step 5 of the release install fails when a live check holds the preview folder, naming the check. Ending the check does that step."
provenance:
  cards: [CP-436, CP-397, CP-380, CP-277, CP-193, CP-194, CP-288, CP-83, DX-5786]
  plans: [PLAN-151]
---

This page covers three connected things: how a change to the plugin is checked in a real
session, how a finished card reaches `main`, and how a release then reaches this machine.
The marketplace is the `50arms` marketplace; a **plugin** is one directory with a
`.claude-plugin/plugin.json` manifest. A **batch** is the set of changes the delivery runner
merges together. The **delivery runner** is the 50 Arms process that checks a registered card
branch, moves it onto `main` and installs the release on this machine.
**Deliver** means only getting a card onto `main`; the step after the merge is the **release
install**.

## Live-checking a plugin change (CP-277)

What the plugin test runner cannot show, such as whether a hook fires in a real session's
permission mode, is checked in a real, signed-in desktop session. Every desktop session on
the machine loads the plugin from one folder, the worktree that has `main` checked out, so
the check points that folder at the card's branch for as long as it lasts. Two commands do
it (`scripts/live-check.mjs`), run from any checkout of this repo:

- **`make live-check CARD=<id>`** puts the folder at the tip of the pushed `card/<id>` and
  prints the tip and the command that puts it back. It refuses while the folder has
  uncommitted or untracked files, its `main` is not origin's `main`, or another live check
  has it. Push first: it runs what origin has.
- **`make live-check-end`** puts the folder back on `main`, brings it to origin's `main` and
  proves it is clean. Run it as soon as the check is done, a failed check included; when it
  fails, do what it names and run it again.
- **Every desktop session on the machine runs the branch while it is out**, so keep the
  check short, and make one of a change that can break running sessions only with the
  operator present. A batch that merges meanwhile fails step 5 of its release install, naming
  the check; ending the check does that step.
- **Routes that look like a live check and silently run the old plugin** (EV-1053): a test
  folder's own `CLAUDE_CODE_PLUGIN_DIRS` setting (the user setting wins), a dev mod named
  `50arms` (it does not replace the loaded plugin), and a headless `claude -p` with only the
  branch's plugin (it is not signed in, so it cannot read 50 Arms and refuses everything).
- **Confirm the branch loaded before you believe a result:** look for a text only the branch
  prints. A running session reloads the hooks when its turn ends, but keeps the agent list it
  loaded at its start, so a changed agent needs a new session.

## A card reaches main only through npm run deliver (CP-193, DEC-3915, DEC-3934)

This repo goes through the same delivery process as every repo of the project. A card's
builder registers its pushed `card/<id>` with:

`npm run deliver -- ID=<card> TITLE='<commit title>' RETRO_FILE=<retro json> [BULLETS='a|b'] [SUMMARY='<line>']`

Only the delivery runner moves the batch onto `main`, after checking it. Nothing else puts a
card on `main`: never merge a card branch into `main`, never run the finalize script's push,
never push to `main` by hand.

`npm run batch-fix-done -- CARD=<fix job card id>` and `npm run add-worktree -- ID=<id>` are the
same install commands for a red batch's fix job and a new worktree. All three run
`.50arms/50arms-command.sh` (a verbatim copy of the install's thin script), which finds the
install in the machine's record and fails naming `make record-install-location` when there
is none.

### The batch checks

The delivery profile of the repo's board (`Merge only`, on board 9) names the checks as its
checks and tests steps. The runner runs each step as `make <command>` in a clean worktree at
the batch's head. They are:

- `worker-core-pin` (`scripts/check-worker-core-pin.mjs`): the plugin's pinned copy of the
  shared worker core differs from its recorded hash (`topic.plan-event-relay`). It runs first,
  right after `bump` (CP-408).
- `frontmatter-lint` (`scripts/check-frontmatter.mjs`).
- `general-audience` (`scripts/check-general-audience.mjs`).
- `line-endings` (`scripts/check-line-endings.mjs`): a file of the batch with CRLF endings
  fails it, naming each.
- `hooks-modules` (`scripts/check-hooks-modules.mjs`).
- `injection-budget` (`scripts/text-sizes.mjs`): prints the size of the prompt stamp and of
  the repo's `CLAUDE.md` in characters, each with its budget. A text over its budget is shown
  as over and never fails the check (PLAN-202 RULE-2, CP-436); only a text that cannot be
  measured does. See "The text sizes" in `topic.behavior-bundle`.
- `tests` (`scripts/check-affected-tests.mjs`): the tests the batch's base and head affect,
  through `npm test` and so the test box, never the whole suite by default.

A check that cannot run (no `claude` CLI for `hooks-modules`, no batch range, a test command
that refused to start) prints `LANDING_CHECK_OUTCOME=no_verdict` and its reason, which is no
verdict whatever the exit code (`make` answers 2 for any failed recipe): the runner judges it
again. Any other non-zero exit is a failed check.

## A release is made by the delivery runner (CP-194, DEC-3915, DEC-3937, DEC-3940, DEC-5176)

The marketplace loader compares each plugin's `version` field
(`<plugin>/.claude-plugin/plugin.json`), never commit shas, so a merged change ships to no
consumer unless its plugin's version rose. There is no hand-run publish: nothing here bumps,
tests, commits or pushes a version by hand, and no builder runs `make bump`,
`make install-release` or `scripts/update-plugins.sh` to ship a change. The delivery runner
does all of it: the bump rides in the batch, and the release install follows the merge.

### The Makefile

The root `Makefile` holds the repo's delivery commands, each a plain `node` line: a target
per batch check (`make worker-core-pin`, `frontmatter-lint`, `general-audience`,
`line-endings`, `hooks-modules`, `injection-budget`, `tests`).

- The profile's steps name only the targets, so a check's command lives only in the
  Makefile.
- The runner starts it through Git for Windows' bash (`exec "$@"`) with its allow-listed
  `PATH`, where `make` resolves, and the scripts read `DANX_BATTERY_BASE` and
  `DANX_BATTERY_HEAD` from the environment.
- The Makefile also holds `bump` and `install-release`. The repo's board registers them and names
  them as steps of its delivery profile (the checks as checks or tests steps, `bump` before
  the merge, `install-release` after it).

### The bump

`make bump RELEASE_SIZE=<patch|minor|major>` (`scripts/bump.mjs`) runs in a clean worktree at
the batch's head, before the merge.

- For each plugin of `.claude-plugin/marketplace.json` whose directory the batch changed (its
  files between the merge base with `origin/main` and `HEAD`) it raises `version` in that
  plugin's manifest by the size, from the highest version `origin/main` ever carried for it.
  It changes nothing else: only the version value's bytes, so formatting, key order and line
  endings stay. A batch that changed no plugin's directory changes nothing.
- A plugin whose manifest version at `HEAD` is already above that highest version was raised
  by this batch and is left, so running it twice changes nothing.
- One at or below the highest version (a batch that put an old version back, or a `main`
  that fell back) is raised, because Claude Code keeps the first copy it fetched of a version
  number, so a number is never released twice (CP-288).
- A dirty tree or an unknown size refuses (exit 1).
- The runner commits what it changed into the batch's one release commit, which the batch's
  checks then judge, so the version is checked with the batch. The bump commits, pushes and
  tests nothing.

### The release size

The release size is the card's and defaults to the smallest (`patch`).

- A builder sets the card's release size above the smallest (`minor` or `major`) when
  sessions already running cannot work with the change. Examples: the plugin starts sending a
  platform-tool option that an older running server lacks (the `reply_to_file` case on
  0.17.170), or the change otherwise holds or breaks sessions already running. The builder
  also plans the quick revert on the card.
- No release size waits for the operator: every batch merges and is installed as soon as its
  checks pass (DEC-5983, which overrules DEC-3131's hold).
- A plugin change that running sessions cannot work with is refused loudly in them (see
  `topic.platform-mcp-version`, the rule that a plugin never serves an older relay): set the
  release size above `patch`, so its version says so. It still merges and is installed with no
  ask (DEC-5983).

### The release install

`make install-release MERGED_BRANCH=main` (`scripts/install-release.mjs`) runs after the merge, in a checkout
of the merged commit that the runner makes off the merge path.

- On this machine that checkout is a worktree of the runner's checkout, run from its Git Bash
  with the runner's allow-listed environment: `PATH`, `HOME`, `USERPROFILE`, `LOCALAPPDATA`.
  It has no agent variable and no `CLAUDE_*` one, so it finds the `claude` CLI itself, as the
  hooks-modules check does: `CLAUDE_BIN`, else `claude` on `PATH`, else the desktop app's own
  CLI under `%LOCALAPPDATA%/Claude-Data`.
- It bumps, commits, pushes and tests nothing.

It has six steps, each failing the command with its own message. A failed step 1 or 2 stops
everything. Steps 3 and 4 (the installed records), step 5 (the live plugin folder) and step 6
(the repo's main folder) do not depend on each other: a failed step 3 stops step 4, steps 5
and 6 run either way, and the command then fails naming every failed step, so a stale install
record never leaves every session on the old plugin:

1. Read the merged commit and the versions its manifests carry.
2. Fast-forward this machine's marketplace clone
   (`~/.claude/plugins/marketplaces/<marketplace name>`, whose origin is the marketplace's
   GitHub repo) and prove it holds the merged commit. Claude Code's `/reload-plugins` reads
   that clone and never pulls it.
3. Update this machine's installed records with `scripts/update-plugins.sh --wait`, run by
   Git for Windows' bash named by path (a bare `bash` can be WSL's). It waits for a sweep
   already holding the lock and then runs, never counting a skipped run as done. Installed
   plugin versions are recorded PER PROJECT in `~/.claude/plugins/installed_plugins.json`,
   and the desktop app disables Claude Code's own plugin auto-update, so a push alone leaves
   every project on the old version, silently.
4. Verify, with `scripts/verify-install.mjs`, that every installed plugin of the marketplace
   is recorded at the version the merged commit carries in every install row a session loads,
   and its newest cached version is that one. Which rows those are is the rule of `loadedRow`
   ("The row a session loads" in `topic.update-in-place`). `plugin update` never reaches any
   other row, such as a git worktree's own, so the check names it with its version and does
   not fail on it (CP-352).
5. Fast-forward the worktree that has `main` checked out to the merged commit, failing when
   none has, and naming the live check when one has it out. That worktree is the operator's
   preview folder `.claude/worktrees/preview`, which `CLAUDE_CODE_PLUGIN_DIRS` loads and
   hot-reloads.
6. Fast-forward the repo's main folder, the one its `.git` is in, to the merged commit
   (CP-380). Sessions are opened there, and Claude Code loads that folder's `CLAUDE.md` into
   each of them and their sub-agents, so a folder left behind gives every one of them old
   instructions. A branch checked out there moves with it. The step fails and leaves the
   folder untouched, saying why, when it has changed tracked files, stands on a commit that
   is not on `main`, or holds an untracked or ignored file the merged commit would
   overwrite. The first release install after that is cleared moves it.

So a release install moves two folders: the live plugin folder, which sessions run the plugin from
(step 5), and the main folder, which they read this repo's instructions from (step 6). A
card's worktree is never moved.

The release install is safe to run again on a commit it already installed. Updates apply to the
NEXT session; a running session keeps the versions it loaded.

`scripts/update-plugins.sh` stays as the sweep over every plugin of every project on this
machine. The release install calls it, and a `SessionStart` hook in the operator's settings also
runs it with a 6 hour throttle as a backstop. It is not a way to ship.

### The order of the checks

Before a batch merges, the checks run in this order (the delivery profile's steps):

1. The frontmatter lint.
2. The general-audience scan (`scripts/check-general-audience.mjs`). It refuses a shipped
   skill, agent, hook, script string or the mantra that names the author's own setup (a
   personal account or alias, the author's domain, a card or plan id, a repo path). It reads
   every shipped file, as its `listPluginFiles` lists them (what `git add <plugin>/` would
   commit, minus `tests/` and `node_modules/`), with comments in code excluded, and throws on
   a file type it does not know, so teach it a new type before shipping one.
3. The line endings.
4. The hooks-module `claude plugin validate`.
5. The text sizes (`injection-budget`), which report and never refuse a size.
6. The tests the batch affects (`npm test`).

### What not to test

Never test, verify, or file AC or problems about the released version reaching or loading in
a new session (operator, 2026-09-27): that is the Claude Code harness's job. The release install's
own verify step proves the records.

## Shipped files carry no card ids, source paths or internal mechanics (DX-5786, operator 2026-10-22)

Everything under `50arms/` except `tests/` is installed on third-party machines and opened by
their agents and people, who see their own cards and plans, the public dashboard API and the
MCP tools, and nothing else. So a shipped file (skill, agent, mantra, hook, script, type
declaration, manifest, and every comment in them) never names one of our card, plan or
problem ids, a path or module in the dashboard repo's source, an internal profile or script,
or an internal person or repo.

- **This overrides the issue-ref comment default** (`// CARD-ID: reason`) for shipped plugin
  files: a comment that needs a reason states the reason itself, in words. Card ids stay fine
  in commit messages, tests and the repo's instruction file.
- `scripts/check-general-audience.mjs` enforces the id and source-path parts over comments
  too. The batch check runs it on every batch, and
  `scripts/tests/check-general-audience.test.mjs` runs it over the shipped plugin. A failing
  line is reworded, never allow-listed.
