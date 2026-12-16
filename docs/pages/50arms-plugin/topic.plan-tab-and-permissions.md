---
id: topic.plan-tab-and-permissions
type: Topic
title: "The plan-tab keepalive, the sub-agent Browser pane tab guard and the plugin's own permission check in auto permission mode"
summary: "How the plugin keeps a desktop session's plan tab open by looking at the Browser pane from a timer with no model turn, how a sub-agent is held to tabs it opened itself, and how ownServerCheck lets the plugin's own calls through the auto mode classifier."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/relay", "50arms/hooks/plan", "50arms/types", "50arms/tests"]
why_it_matters: "The desktop app closes a session's plan tab 30 minutes after its last turn, and the auto mode classifier can refuse the plugin's own calls, which stops the relay. A keepalive that spends a model turn, navigates away a page the person reads, or a permission check that also allows the model's own calls, changes what a person sees or what the engine is allowed to do."
rules:
  - "The keepalive makes no model turn and submits no prompt: the hook looks at the Browser pane itself with $.mcp.call."
  - "Never navigate away a page the person reads: an open pane without the plan tab gets a new background tab (tabs_create, then navigate with its tabId)."
  - "Refuse a tabs_create answer with reused: true: it may be a tab the person holds."
  - "A keepalive runs only for a session the desktop app hosts (desktopHosted). A terminal session has no plan tab and is never looked at."
  - "The three Browser pane tools are allowed by ownServerCheck for a call this plugin raised only. The model's own call keeps the engine's verdict, and an engine deny or an organization ask ceiling always stands."
  - "A sub-agent acts only on Browser pane tabs it opened itself. A check that fails refuses."
  - "Never retry a classifier-refused plugin call quietly: tell the relay's wait once as events delayed, retry it on the backoff and never halt it."
watch_out_for:
  - "Whether a call to the Browser pane counts as use to the app's 30-minute timer is UNVERIFIED live."
  - "Auto permission mode and ownServerCheck are UNVERIFIED live (needs a logged-in CLI in auto mode). The test kit cannot forge a plugin origin, so plan-relay-refusal.test.tsx pins the pure handler with a fake origin; that it is seated is not tested (a source scan would read source text)."
  - "Left over in the tab guard, and not closable with what the app answers: the person closes the pane, opens it and opens a tab that gets the same id, all between two calls of one sub-agent."
provenance:
  cards: [DX-3900, DX-4805, DX-4806, DX-4982, DX-5093, CP-65, CP-71]
  plans: [PLAN-151]
---

The 50arms plugin shows a plan (a named body of work in 50 Arms) in a tab of the Claude
desktop app's **Browser pane**, the in-app browser beside the conversation. This page
explains three mechanisms that touch that pane and the engine's permissions: the
**plan-tab keepalive** (a timer that keeps the plan tab open), the **tab guard** (which
holds a sub-agent to tabs it opened itself) and the **own-server permission check** (which
lets the plugin's own calls through when the engine is in auto permission mode). The code
is in `50arms/hooks/register.tsx` (every `$` call) with the pure parts in
`50arms/hooks/relay/*` (`keepalive.ts`, `browser.ts`, `browser-guard.ts`, `refusal.ts`) and
`50arms/hooks/plan/*`. How the plugin opens no page on a press is on `topic.hooks-module`;
the relay whose calls the permission check protects is on `topic.plan-event-relay`.

## Plan-tab keepalive (DX-3900, DX-5093)

The desktop app disconnects a session's preview 1800 s after its last turn ended
(`main.log`: `[WarmLifecycle:preview] Idle timeout reached`). So the keepalive looks at the
pane before that.

### Which sessions it runs for

The keepalive runs only for a session the desktop app hosts, which is sticky
(`desktopHosted`).

- The app starts its sessions headless (`session.start` has `surface: null` with
  `$.session.surfaces()` = `['desktop']`), detaches about 5 s later and attaches again only
  while the person views the session, so the surfaces at fire time say nothing.
- `desktopHosted` is set at `session.start` when `surfaces()` lists the desktop or
  `CLAUDE_CODE_ENTRYPOINT` is `claude-desktop` (the app sets it on every process it spawns,
  so a resumed, never-viewed session still arms, DX-4806), and by any `session.attach` of
  the desktop.
- A terminal session (entrypoint `cli`, no desktop surface or attach) has no plan tab and
  is never looked at.
- It follows the plan CONNECTION, not the relay loop's health (`keepalivePlan`, set by
  `startRelay`, cleared on plan disconnect and process end).
- One `$.clock.after` timer (`hooks/relay/keepalive.ts` has the constants): an idle period
  starts at connection and at every main-loop `turn.complete`, and a turn start cancels it.

### No model turn (DX-5093)

The hook looks at the desktop's Browser pane itself. The pane's server is one of the
session's MCP servers (`Claude_Browser`, tools `mcp__Claude_Browser__*`) and `$.mcp.call`
runs a tool of any connected server by name (claude.exe 2.1.295 looks the tool up in the
session's tool list, so the app's SDK-hosted server answers like any other;
`hooks/relay/browser.ts` has the pure parts).

After `KEEPALIVE_IDLE_MS` (25 min) it calls `tabs_context`:

- a tab on the plan page's origin is held and nothing more is done;
- a closed pane is opened with `navigate` to the plan page;
- an open pane without that tab gets `tabs_create` (background) and `navigate` with the new
  `tabId`, so a page the person reads is never navigated away.

The next look is an idle period (25 min) on, the cadence the keepalive always had, so a tab
the person closes on purpose is not reopened more often than before.

Whether a call to the pane counts as use to the app's 30-minute timer is UNVERIFIED live.

### What it does not do, and how it fails

- It submits no prompt, reads no registry wording (the `tab_keepalive` event text is
  unused) and ignores the agent pause (a look costs nothing).
- A desktop-hosted, plan-connected session with no callable `Claude_Browser` server (the
  engine's "no connected MCP tool" rejection) is toasted ONCE per session
  (`browserMissingTold`, `$.state`) saying its plan tab will close and nothing reopens it,
  and is looked at again an idle period on. No prompt stands in for the pane, since a prompt
  could not tell whether the tab is missing.
- A `tabs_create` answer with `reused: true` is refused (it may be a tab the person holds).
- A failed attempt (the pane unreadable, `navigate` or `tabs_create` refused, the plan page
  not loaded) is toasted and retried every 60 s until 29 minutes after the turn ended, then
  gives up with a toast.
- A turn that starts after the app's 30 minutes had passed with no look (the computer
  slept) runs the same look at once (`recheckTab`).

### The pane tools are allowed for the plugin's own calls

The three pane tools are allowed by `ownServerCheck` (`tool.check`, like the plugin's own
server, DX-4805) for a call this plugin raised only. The model's own call to them keeps the
engine's verdict, and an engine `deny` or an organization `ask` ceiling stands. The check is
explained below.

## A sub-agent acts only on Browser pane tabs it opened itself (CP-65)

`guardPaneCall` (`hooks/relay/browser-guard.ts`; its `$` calls are `paneGuardEnv` in
`register.tsx`) judges each `mcp__Claude_Browser__*` call of a sub-agent (`subagentOf`: an
`agentId` and the engine's origin) before it runs. The main conversation's and a plugin's
own calls always run.

Refused:

- a call with no `tabId`, or a tab that sub-agent's own `tabs_create` did not answer with
  `reused: false`;
- the three calls that front a tab (`preview_start`, `tabs_select`, `tabs_create` with
  `foreground`);
- a `browser_batch` with one such action or a `tabs_create` in it;
- any pane tool the guard does not know that names no own tab.

A check that fails refuses.

### The record of owned tabs

The record is the `browserTabs` atom (`{generation, owners}`).

- The app numbers tabs from 1 again in each pane it opens and names the pane by a random
  `paneGeneration`, which only the answers that open a tab carry (Claude desktop 19.9903.1).
  An answer naming another generation, whoever made the call, empties `owners`.
- `tabs_context` names no generation, so each sub-agent call that acts on the pane runs only
  after the plugin's own look (`lookForGuard`), and any look, whoever made it, drops the
  recorded tabs of a closed pane or of a list without them (`tabsSeen`; a tab recorded while
  the look was out is kept).
- Left over, and not closable with what the app answers: the person closes the pane, opens
  it and opens a tab that gets the same id, all between two calls of one sub-agent.

### A closed pane

In a closed pane `tabs_create` opens no tab and answers that `navigate` opens the pane. So a
sub-agent's `navigate` with no `tabId` runs when `tabs_context`, asked just before, says the
pane is closed (one at a time, `paneOpening`). It makes no tab the sub-agent's
(`PANE_OPENED_LINE` tells it to call `tabs_create`).

## Auto permission mode and the plugin's own calls (DX-4805)

In auto permission mode the engine (2.1.293) puts a hook-initiated `$.mcp.call` through the
same permission path as a model's tool call, ending at the **auto mode classifier**. A call
the classifier "gave no verdict" on is refused:
`$.mcp.call(<server>, <tool>) refused: The server-side auto mode classifier gave no verdict for mcp__...`.
That is despite the typed doc of `$.mcp.call` ("No permission prompt: the plugin's call ...
is the grant"), and nothing in a plugin manifest ships a permission rule.

### ownServerCheck

So the module ships the permission as a `tool.check` hook (`ownServerCheck` in
`hooks/relay/refusal.ts`, seated by `on('tool.check', ...)` in `register.tsx`). It answers
`allow` for a call whose `next.origin.plugin` is `50arms` and that is the plugin's own
(`raisedByPlugin`: not a call of a sub-agent the plugin started) on a tool of its own
server. But an engine `deny` or an organization `ask` ceiling always stands. The host sets
the origin, so the model's own call to the same tool (origin `engine`) keeps the engine's
verdict.

UNVERIFIED live (needs a logged-in CLI in auto mode). The test kit cannot forge a plugin
origin, so `plan-relay-refusal.test.tsx` pins the pure handler with a fake origin; that it
is seated is not tested (a source scan would read source text).

### If a refusal happens anyway (DX-4982)

It is never a quiet retry.

- The relay's wait is told once as `events delayed` and retried on the backoff, never
  halted (`classifyText` -> `refused`).
- The view shows one `blocked` state (the band's second line `BLOCKED_LINE`, label
  `50 Arms: blocked by auto mode`, never Disconnected / Sign in failed) that the next
  successful load replaces and that names the plan the model's own `session_connect`
  answered (`modelPlan`, cleared by any loaded view, leave, /clear, resume or session
  start).
- The band's plan link is built by `blockedOrigin` (`hooks/plan/origin.ts`) from the load's
  origin (which `loadView` fills from the stored one), else `DANXBOT_DASHBOARD_URL`, else
  the plugin's `dashboard_url` option that the engine passes to `register`. No link is drawn
  when none of them is a valid origin.
- A refused first read of the relay start is told once (`tellRefusal`), and `api()` puts the
  fix into the error the view shows.

### The fix

The fix text is `CLASSIFIER_FIX`: an allow rule `mcp__plugin_50arms_platform__*` in
`permissions.allow` of `~/.claude/settings.json` (or `/permissions`). The plugin then
resumes on its own (restart the session only if it does not); updating the plugin does not
help. The band's line gives the same rule directly; the agent adds it on the person's yes
(CP-71: there is no start skill). This is the documented workaround for any session whose
relay never attaches in auto mode.
