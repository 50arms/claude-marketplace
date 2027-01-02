# claude-plugins

Source of truth for the `50arms` marketplace (`50arms/claude-marketplace`, install `50arms@50arms`). Its plugins reach every Claude Code session on this machine and 50 Arms' container workers (through 50 Arms' catalog).

This file holds only the rules for working here. How each part works is on this repo's docs pages, `docs/pages` (start at `system.claude-plugins` and `area.50arms-plugin`): find a page with `docs_search` and `source: {kind: "dir", path: "<checkout>/docs/pages"}`, then `docs_read` it, before you change the part a rule below names. Put new explanation on its page, never here. Its budget is 30,000 characters: `make injection-budget` prints its size, and being over blocks nothing.

## Agent texts come from the behavior bundle (CP-146)
- Never add a mantra, start, resume, compaction, sub-agent or briefing text to this repo: 50 Arms owns each one as a behavior policy, and a change to one is made in the app.
- Never take a bundle body from a tool result: fetch it with `reply_to_file` and check its SHA-256 against the reply file's hash.
- Never test with a bundle smaller than the one 50 Arms hosts.
- Never refuse, deny or delay a tool call because a bundle fetch failed: hold the context, tell it, and let every tool call run.
- Never let a text that cannot be delivered disappear: it holds its context and is owed again.
- Never write a `plugin.context` text to a file: split it into consecutive entries within the 99,000-character entry limit, and keep one delivery at or under 132,000 characters.
- Never call `$.prompt.submit` outside the courier (`runCourier`), since Claude Code refuses it from anything a running hook started: submit through `submitEvent`, or `handToCourier` where only the call must be made (CP-273, CP-362).
- Never reword a spawn refusal in this repo: change its policy.
- Never call the dashboard except through the session's own server (`$.mcp.call`), never by spawning the platform-mcp CLI.
Read `topic.behavior-bundle`.

## Main conversation moments (CP-236)
- Never tell a moment twice or drop one: each occurrence stays in exactly one place (waiting, being told, owed or told).
- Never change a try's state outside its own state write: every step that takes, marks or delivers asks `isHeard` inside that write.
- Never read the role alone while a moment is waiting, owed or being read.
Read `topic.conversation-moments`.

## The role and the card's policy parts (DX-8624, CP-199)
- Never keep a copy of the role in the plugin, and never put it in the bundle: it is fetched from `GET /api/plan-sessions/me/role`.
- Never join the role or a card policy part with another text into one `plugin.context` entry.
- Never count a cut role preview as told: only a complete role counts.
Read `topic.role-and-card-policies`.

## Texts the plugin still tells itself
- Never move a plugin-owned text into the bundle unless the policy catalog has its event and slots.
- Use the plugin's own dashboard server for every call except the usage-pacing calls, which find the server the session has.
Read `topic.plugin-own-texts`.

## The machine's disk notice (CP-1)
- Never warn a machine that has no `<Windows home>/.danxbot/` folder.
- Never measure the root of the home directory: use the Windows system drive (`SystemDrive`, or `/mnt/c` in WSL).
Read `topic.plugin-own-texts`.

## The rebase notice (CP-144)
- Never make an extra request for `app_version`: read it only off answers the session already got.
- Release a plugin that reads `app_version` only after the MCP that sends it is the registry's `latest`.
Read `topic.plugin-own-texts`.

## The session's team agent and the band
- Never mix the band's two buttons: Disconnect only leaves the plan or card (`session_connect` with `disconnect: true`); Revoke only calls `POST /api/plan-sessions/me/person-disconnect`. Neither calls the other's route.
- `session_connect` is the one connect tool: add no second tool and no alias for the old plan or card tools.
- Never make a `session_connect` from a timer, except the registration watch's with `registration_only: true`.
- Release the team agent (`DELETE /api/plan-sessions/me/agent`) only when the process really ends, never on a `/clear` or `/resume`.
- Run every write of the desktop app's session title under `underTitleLock`.
- Add a toast only for an event nothing else on screen shows, and name the event and why in the toast's code; never toast a step that is only not up yet: report it to the one `startupControl` record.
- Never show, prompt, toast, log or report the one-time code of `/50arms connect`, its secret, the start command or Docker's error text: they stay in `$.state` and the program's arguments.
Read `topic.team-agent-and-band`.

## A card session is in its card's worktree
- Change what the worktree check does only in the one table at the top of `50arms/hooks/builder/guard.ts`, never as a case beside it.
- No fault may leave a session unable to edit or to start a sub-agent, and none may let it work in a shared checkout because it repeated the step.
- Never name a worktree command in the plugin: it is the repo's `worktree_card_command`, run through `runWorktreeCommand`.
- Keep the worktree check the FIRST step of the one `agent.spawn` hook, before `spawnGuard`; never add a second `agent.spawn` registration without a matcher.
- Make a hook wait on another hook through `waitForHook`, never a bare promise or `$.clock.sleep`.
- Never refuse Bash or read a path a call names in this check.
- Start a sub-agent for a card the session claimed, or a fix job it accepted, only through `startInPlace`: a brief naming any other card never moves the session (CP-419).
- Never take a session out of a worktree without telling it both folders before its next command, and never in the middle of a turn except within the model's own call (`leaveOwed`, CP-368).
Read `topic.card-worktree-and-subagents`.

## A sub-agent starts as its own agent type
- A sub-agent brief is JSON naming `profile` and exactly one target; infer nothing from the held card, the agent type or the brief's wording.
- Refuse a sub-agent's Agent call whose brief names a profile before anything is read or registered: Claude Code lets only the main session's start run (CP-453).
- Register one agent type per start and start it with `$.agent.spawn` from the Agent call's own hook; never leave the start to the engine (a type registered in that hook is not in its list) and never reuse a type for a later start.
- Read a start's instruction under its own start name, never `main`, and end every start name once: tied to the sub-agent's id, or given up (CP-400).
- Answer an Agent call's hook only in the Agent tool's own output shape (an object, never a string).
- Refuse an Agent call that names no `model` or no `effort`; refuse a start whose instruction answer has no `tools`.
Read `topic.card-worktree-and-subagents`.

## The ready-agent loop (CP-43)
- Never write the ready mark or call `PUT`/`DELETE /api/plan-sessions/me/ready`: the dashboard marks a session at sign-in; report a typed `ready` but never join or leave the list on it, and add no rule of your own for when a job has ended (`ended` is the dashboard's verdict).
- Run the clear as `/clear` alone, once per `releaseId`, and spend the release in `$.store` only after `$.session.id()` changed; never start it while a turn, sub-agent or background shell runs, and never report it from a session that left the loop.
- `leaveReady` ends only the plugin's loop and sends nothing; never leave the list from the loop.
- Never take or hand back a queued job in the plugin: the model's own `session_connect` takes it; a fix job's worktree is made by `withJobWorktree` from the repo's main checkout, never inside a card's worktree.
- Never move a session between repos: every `plan_events_wait` names `session_root`, and a server that refuses it stops the relay with the update step, never waits without it.
- Free `clearInProgress` in the `finally` of whoever took it; `clearForCompaction` never takes or frees it.
Read `topic.ready-loop`.

## The reports are function hooks (DX-4235)
- Make every `50arms_api` call a hook makes through `api()` (it passes `background: true`); never pass `background` on the agent's own calls, and keep `d.unmarked` in the test kit empty.
- Never swallow a report the dashboard refuses: toast it. The one exception is a failed `text_sizes` report, dropped with a debug log line: its loss costs only an older figure, the next session start sends a fresh one, and the person has nothing to do (CP-440).
- Never send 50 Arms a command, its output, Claude Code's refusal or other text of a failure: send a code of `hooks/reports/failure-codes.ts` and tell the words to the session's own agent (CP-413).
- Post every owed close before a leave or move to another plan, in one call bounded by `LEAVE_CLOSE_DEADLINE_MS`.
- Never retry a call without the `background` key after a stale MCP refuses it (DX-5062); fail once with `staleMcpLine`.
- Never block the end of a main turn to ask for work on cards: 50 Arms sends every such reminder (CP-210).
- Close a sub-agent's activity row and its place in `runningAgents` together, through `noteRunEnded`, when its run ends (`outlivesTurn`), not when its turn does.
- Tell what a person typed by the prompt's origin (`composer`, `bridge`), never by its text, and never send the words (CP-366).
Read `topic.dashboard-reports`.

## An open permission prompt is reported, or refused with the bundle's text (CP-292)
- Report a prompt only once it has stayed open 10 s, always with the time it opened, and report none open at every session start, forced.
- Settle the OLDEST open prompt of the same agent context and tool on its end: the engine's permission request names no call id.
- Refuse a prompt only with the text the current bundle gives `permission_prompt.refused` (`deny` with that message, no interrupt), and send no waiting report for it; no text, a held context or no bundle leaves the prompt to its person.
- Keep the newest unsent report until 50 Arms takes it or a newer one replaces it; toast a refusal no retry changes, never swallow it.
Read `topic.permission-prompts`.

## The hooks module, the relay and the plan tab (DX-4232)
- Every hook is a function hook of the one module `50arms/hooks/register.tsx`: never add a `hooks` key to `hooks.json`, a script hook or a second module.
- Keep every `$` call in `register.tsx` and every `$.state` atom in the file that reads it; `hooks/plan/*` stays pure.
- Open a page from the band only as a link inside a `Markdown` element (`mdLink`), never a `Link` element or a `Claude_Browser` call, and never on a press.
- A suite built on the plan kit imports `test` from `./plan-kit`, never from `claude-code/testing`.
- Run `claude plugin validate 50arms` on every module change; on a new desktop CLI re-run it and a whole suite, then update `.claude-code-version` and the validated CLI line in the page.
Read `topic.hooks-module`.

## The plan event relay (DX-5398, DX-5602, CP-301)
- Never await a delivery in the relay loop: it only takes events, queues them in the outbox and polls on from the newest cursor it took.
- Never leave a long `$.mcp.call` open as a main turn ends: Claude Code serves no queued message until it is over (CP-290).
- Count an event delivered when `$.prompt.submit` or the note append is called for it, never when its promise settles; issue events strictly in the server's order and put a refused one back at its place.
- Write every queued event to the `relayOutbox` atom before the poll that acknowledges it, and remove it only after its cursor is stored.
- Bound every host call `issueOutbox` and `settleOutbox` await with `hostCall`; never leave the outbox head waiting unbounded.
- Never submit an `idleOnly` record from `issueOutbox`: hold it in `heldNudge` for `lookAtHeldNudge`.
- Never submit the dispatch queue's ask to a ready agent (`askCard`, not urgent) from `issueOutbox`: hold it in `heldAsk` for `lookAtHeldAsk` (CP-370).
- Drop a held nudge for the session's own call only when the dashboard is sure to have counted that call (`dropOutdatedNudge`); dropped for any other, a queued-job nudge never comes again.
- Refuse a server older than the plugin (a record without `urgent`, `idleOnly` or `acks`, or a stale outbox entry) loudly with the update step; never serve it on a degraded path, retry it or read a default.
- Answer every plan load within `LOAD_DEADLINE_MS` or show it as an error.
Read `topic.plan-event-relay`.

## The plan tab, the Browser pane and auto permission mode (DX-5093, CP-65, DX-4805)
- Keep the plan-tab keepalive free of model turns and prompts: look at the pane with `$.mcp.call`, never navigate away a page the person reads, and refuse a `tabs_create` answer with `reused: true`.
- Let a sub-agent act only on Browser pane tabs it opened itself (`guardPaneCall`); a guard check that fails refuses.
- Let `ownServerCheck` allow only calls this plugin raised; never allow the model's own call or override an engine `deny` or organization `ask`.
- Never retry a classifier-refused plugin call quietly: tell it once as `events delayed`, retry on the backoff and never halt.
Read `topic.plan-tab-and-permissions`.

## A desktop session updates in place onto a new version (CP-241, PLAN-169)
- Update a session where it stands: never start, detach, pin or archive a session for an update, and never wait for running work.
- Never change the platform server's start entry (`mcpServers.platform`: command, args, env, the start script, the root file's place, the launcher's path) except in a release made with the operator present; put anything new in the launcher.
- Keep the start script one line with no `${`, no line break, no double quote and no command metacharacter.
- End the session's own server and no other, only after `proveOwnServer` (the one proof) passes, and with SIGKILL on every system, never SIGTERM or SIGINT.
- After a failed or skipped update the compaction or clear reports nothing and still runs; take `clearInProgress` before a release is spent.
- Never take a second way after a failed check (PLAN-169 RULE-3). Never tell the agent an older server's own "restart or /mcp" fix text.
- Name a fix that a newer plugin or server brings through `fixNow` (`fixFor`), never a bare restart, new session or reverted release (CP-378).
Read `topic.update-in-place`.

## Tests run in ONE place: a Linux Docker container (DX-5648)
- Run tests only with `npm test`, as `npm test -- <files>`: only the files a change affects and their direct dependents; a skill, agent or other prose edit needs none. Run the whole suite only for a broad change across the hooks module.
- Never run a test file, `node --test` or `claude plugin test` on the Windows checkout, a bare WSL shell or CI, and never the same suite in two environments: a result from anywhere else is not a test result.
- Start every `.mjs` test file with `import "./designated-test-container.mjs"` (from `scripts/tests`: `../../50arms/tests/designated-test-container.mjs`).
- Never start a test container by hand or work around the test box: when no box runs or it refuses a run, `npm test` exits non-zero; add no fallback and no retry by another route.
Read `topic.running-tests`.

## The plugin's store file (DX-5577, CP-297)
- Make every `$.store` call through `storeOp`, never a bare `$.store.x`.
- Recover only the malformed-file error, matched from the start of the host's own message; never anchor the match to the test runner's `<plugin>: $.store.<op>: ` prefix.
- Write a key only when its value changed, and detach housekeeping writes so they never delay what they follow.
Read `topic.plugin-store`.

## The platform MCP's version and older relays (DX-4321, DX-5314, CP-301)
- Name no `@50arms/platform-mcp` version in the plugin; release the plugin right after the registry's `latest` moves to an MCP the change needs.
- Never fall back to `latest` for an invalid dist-tag or one the registry lacks: the start fails.
- Keep the refresh a detached child with all stdio ignored, and never let it fail silently: it appends one line to `refresh.log`.
- Lease every installed version a process runs, so no prune removes a version a live session runs.
- Test whether a call is the plugin's own only with `raisedByPlugin`.
- Never serve an older relay, platform server, dashboard or stored state on a degraded path: refuse it loudly with its update step. Never default a field an older relay lacks or switch a feature quietly off, and never wait for older relays to age out.
- When a running session cannot work with a change, set the release size above the smallest.
Read `topic.platform-mcp-version`.

## The Node the plugin runs on (CP-433)
- Start a script of the plugin from a hook only with the program `nodeProgram($)` answers, never a bare `node`; never put the named Node on `PATH` and never fall back when it is missing.
Read `topic.plugin-node`.

## The compaction handshake (DX-5231, DX-5222)
- Never run a second compaction for one release: one session spends one release once (a compare-and-set on `claimedRelease` before any other await), keyed by `usedReleaseKey(hostId, releaseId)`, never by the engine id, which a clear moves.
- Never set `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, and never arm the main agent to compact: only sub-agents are armed (`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`), only while `hostRunsSessionCompact` holds, and the variable is taken back when the handshake ends.
- Never let a `/clear` run beside a working sub-agent or background command: a `clear` ready then compacts and spends its release. Take `clearInProgress` with no await between decision and flag, and free it only in the caller that took it.
- Never read the control file on a degraded path: `mode`, `agents` and `valves` are all required, a file missing one is `bad`, and the gate fails open.
- Never guess a sub-agent's size or valve: an unknown one is a `skip`, told once. A `manual` trigger always passes and spends a waiting release.
- Never start a turn for a compaction that cannot be shown to be the main agent's, and never touch the main `turn` state from a sub-agent's `turn.start` or `turn.complete`.
Read `topic.compaction-handshake`.

## Delivering a card and a release (CP-193, CP-194)
- A card reaches `main` only through `npm run deliver`: never merge a card branch into `main`, never run the finalize script's push, never push to `main` by hand.
- Never write a check's command anywhere but the root `Makefile`; the delivery profile names only targets.
- No builder runs `make bump`, `make install-release` or `scripts/update-plugins.sh` to ship a change: the delivery runner bumps, installs the release and verifies it.
- Set the card's release size above `patch` when sessions already running cannot work with the change, and plan the quick revert on the card. No release size waits for the operator.
- Never test, verify or file AC or problems about the delivered version reaching or loading in a new session.
- Run `make live-check-end` as soon as a live check is done, a failed one included, and keep a live check short.
Read `topic.delivery-and-release`.

## Shipped files carry no internal names (DX-5786)
- Everything under `50arms/` except `tests/` names no card, plan or problem id, no path or module of the dashboard repo's source, no internal profile or script, and no internal person or repo; a comment that needs a reason states it in words.
- Reword a line `scripts/check-general-audience.mjs` fails, never allow-list it; teach it a new file type before shipping one.
Read `topic.delivery-and-release`.
