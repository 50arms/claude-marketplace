---
id: topic.hooks-module
type: Topic
title: "The 50arms plugin's one native hooks module: layout, the $ rule, links in the band, tests, the hooks-modules landing check and the validated Claude Code CLI"
summary: "How the 50arms plugin's hooks are one function-hook module the engine loads whole or not at all, where each kind of code lives, how band controls open pages, how its tests run, what the hooks-modules landing check needs and which Claude Code CLI version is validated."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/plan", "50arms/hooks/relay", "50arms/scripts", "50arms/tests", "50arms/types", "scripts"]
why_it_matters: "The engine loads the plugin's module whole or not at all, and in the desktop app a module that fails to load says nothing. A change that puts a `$` call in the wrong file, opens a page from a press, or skips the validate step can silently disable every hook the plugin has."
rules:
  - "Every hook of the plugin is a native function hook of the one module 50arms/hooks/register.tsx. hooks.json has a modules key and no hooks key."
  - "Every `$` call stays in register.tsx, and every $.state atom is declared in the file that reads it. hooks/plan/* is pure drawing, shaping and constants."
  - "A control in the band that opens a page is a link inside a Markdown element (mdLink), never a Link element and never a Claude_Browser tool call."
  - "A test suite built on the plan kit imports test from ./plan-kit, never from claude-code/testing."
  - "Run claude plugin validate 50arms on every change to the module: a module that fails to load says nothing in the desktop app."
  - "On every new desktop CLI, re-run claude plugin validate and a whole-suite run, update .claude-code-version and the validated CLI line of this page."
watch_out_for:
  - "Function hooks are an early-access API that changes between Claude Code CLI releases."
  - "The suite still runs only on the pinned 2.1.317, so 2.1.317 stays the validated suite line until .claude-code-version and a whole-suite run move to a newer CLI."
provenance:
  cards: [DX-4232, DX-4630, DX-4883, DX-4793, DX-4854, DX-5093, DX-5222, CP-65, CP-80, CP-148, CP-225, CP-226]
  plans: [PLAN-151]
---

The 50arms plugin reaches a Claude Code session through **function hooks**: functions
that the Claude Code engine calls at moments of a session (a prompt, a tool call, a
session start, a compaction) and that can read the session and call tools through a
host object written `$`. The plugin ships its hooks as **one module**, and this page
explains how that module is laid out, how its band controls open pages, how its tests
run, what the `hooks-modules` landing check does, and which Claude Code CLI version the
plugin is validated on. The relay, the plan tab and the permission check that live in
this module have their own pages: `topic.plan-event-relay` and
`topic.plan-tab-and-permissions`.

## One module, loaded whole or not at all (DX-4232)

`50arms/hooks/hooks.json` is `{"modules": ["./register.tsx"], "description": ...}` and has
no `hooks` key. Every hook the plugin has is a native function hook of that module: the
plan band, `/50arms-plan`, the relay, the stamp and event text, and the reports.

The engine loads a module whole or not at all, and `claude plugin validate` names a
module that would fail to load. So no hook runs half-broken beside the others, and the
`hooks-modules` landing check refuses a batch whose module does not validate (see the
landing check below).

`50arms/scripts/` holds only:

- the MCP server launcher (`dashboard-mcp-server.mjs` and `lib/dashboard-mcp-package.mjs`),
- the update step of an outdated session's restart (`update-for-restart.mjs` and
  `lib/plugin-update.mjs`, CP-225),
- the screenshot tool (`capture-screenshot.mjs` and its `lib/` helpers).

## Where code lives

- `50arms/hooks/register.tsx` holds everything that takes `$`. The engine follows `$` only
  into a function in the same file, and `$.state` atoms must be declared in the file that
  reads them.
- `50arms/hooks/plan/*` is pure drawing, shaping and constants.
- The `$.state` contract is `50arms/types/index.d.ts`, named by `plugin.json`'s `"types"`.

## Band controls that open a page are Markdown links (DX-4630)

Every control in the band that opens a page (the plan, the open-problem count, a problem,
a card, the sign-in and permission approval pages) is a link inside a `Markdown` element
(`hooks/plan/links.tsx`, `mdLink`), never a `Link` element and never a `Claude_Browser`
tool call.

- A `Link` opens the external browser. A Markdown link with no `onLinkPress` takes the path
  a conversation link takes, in the app's in-app browser at once (proven live, desktop,
  CLI 2.1.286).
- The plugin opens no page itself on a press and keeps no browser tab for it. The plugin
  looks at the Browser pane itself in two places only, never on a press: the plan-tab
  keepalive, run by a timer (DX-5093), and the tab guard before a sub-agent's pane call,
  which opens nothing (CP-65). Both are explained in `topic.plan-tab-and-permissions`.
- A sign-in or permission request is drawn as its link and confirm code the moment it
  exists.

## Tests

- `50arms/tests/plan-*.test.tsx` run under `claude plugin test 50arms` inside the test
  container (`npm test`; each over `['terminal','desktop']`), with the stand-in dashboard in
  `50arms/tests/plan-kit.tsx`.
- A suite built on the kit imports `test` from `./plan-kit`, never from
  `claude-code/testing`. The kit's `test` gives each case a 60 s budget, because a long
  mocked-clock case pays real time per mocked minute and passes the runner's 5 s default
  under load (DX-4883).
- `claude plugin validate 50arms` is the loud check: in the desktop app a module that fails
  to load says nothing.

## The `hooks-modules` landing check and the `tests` check

The `hooks-modules` landing check (`make hooks-modules`) runs `claude plugin validate` for
any plugin whose `hooks.json` declares `modules`. The `tests` check runs the affected tests
(`npm test`). Either failing makes the batch red.

**The validate step needs the `claude` CLI.** When it is not on PATH it uses `CLAUDE_BIN`,
then the session's `CLAUDE_CODE_EXECPATH`, then the desktop app's newest CLI. With none it
gives no verdict (exit 79). The suite runs its own CLI in the container: the version
`.claude-code-version` pins, which `Dockerfile.test` installs.

## The validated CLI (CAV-1, DX-4793, DX-4854, DX-5222, CP-80, CP-226)

**Validated CLI: 2.1.335** (CP-226, 2026-12-05). It is the desktop CLI, which has
`$.process.hookEnv`. The whole `npm test` in the container on commit 85d56807 gave:

- node suites 341 pass, 0 fail;
- plugin tests 2807 pass and 26 fail, all fixed in CP-226: 24 restart tests (the kit now
  answers `process.hookEnv`) and 2 in `plan-band.test.tsx` (2.1.335 draws the band's row
  inside the composed area above the prompt, beside other plugins' rows, so the test finds
  the row by its `band-line` key);
- then `plan-band.test.tsx` 23 pass, 0 fail, and `restart-hooks.test.tsx` and
  `restart-handshake.test.tsx` green.

The line before it was 2.1.317 (`npm test` 2074 pass, 0 fail), then 2.1.299, then 2.1.295,
then 2.1.293, then 2.1.288.

`claude plugin validate 50arms` also passed on the desktop's 2.1.325 (CP-148 publish,
2026-11-20). The suite still runs only on the pinned 2.1.317, so 2.1.317 stays the
validated line until `.claude-code-version` and a whole-suite run move to a newer CLI.

Function hooks are an early-access API that changes between CLI releases: re-run both
(`claude plugin validate` and a whole-suite run) on every new desktop CLI, update
`.claude-code-version` and this line.

Since 2.1.293 the test kit lets the plugin's own `$.session.append` through and calls the
test's `session.append` hook with the row (`d.relay.told` in `50arms/tests/plan-kit.tsx`).
2.1.288 and earlier rejected it with "no implementation for session.append".
