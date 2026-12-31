---
id: topic.platform-mcp-version
type: Topic
title: "The plugin carries no platform MCP version: the registry's tag decides, the launcher refreshes and installs it, and the plugin never serves an older relay"
summary: "How the 50arms plugin chooses, refreshes, installs, leases and prunes the @50arms/platform-mcp server it launches, how own calls are told from a sub-agent model's, and why an older relay, server or dashboard is refused loudly rather than served."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/scripts", "50arms/scripts/lib", "50arms/hooks", "50arms/hooks/relay", "50arms/hooks/context", "50arms/tests"]
why_it_matters: "Claude Code hot-loads every new plugin version into every live session, but a session's platform MCP relay keeps its version until its server restarts, so a new plugin often runs beside an older relay. A plugin that required a field the old relay lacked once disabled the compaction handshake in every live session for hours. Knowing how the version is chosen and how an older one is refused is what keeps a release from stranding sessions."
rules:
  - "The plugin names no @50arms/platform-mcp version. No plugin file carries a version literal of the package (a test scans for one)."
  - "An invalid dist-tag name or a tag the registry lacks fails the start, never falling back to latest."
  - "The launcher is the one thing that refreshes and installs the server. The refresh is a detached child with all stdio ignored, and a refresh is never silent: its failure is one line in refresh.log that the next launcher prints."
  - "The server starts on the recorded version at once: a start never waits for the refresh or any network install, which has no bound inside Claude Code's 30 s connect limit."
  - "Every process that runs an installed version leases it, so another session's prune never removes a version a live session runs."
  - "An older relay, platform MCP server, dashboard or stored state is refused loudly with its update step, never served on a degraded path. The plugin keeps no path for an older relay and never waits for older relays to age out."
  - "A field the plugin requires and an older relay lacks, and a key it sends and an older server refuses, are each a refusal naming the fix, never a default and never a feature quietly switched off."
  - "Use raisedByPlugin (hooks/relay/refusal.ts) as the one test every own-call check uses."
  - "When a running session cannot work with a change, set the release size above the smallest."
watch_out_for:
  - "A platform server from before 0.1.809 refuses the conversation argument as an unknown key: the plugin's own call fails as staleMcpLine (isStaleMcpRefusal), which holds the session with the line naming the fix."
  - "On Windows a detached refresh child gets a hard terminate, so its npm and stage are left to the next prune."
  - "Claude Code starts an MCP server in the folder the session stands in, which can be a card's worktree: the launcher moves to CLAUDE_PROJECT_DIR before it starts any child, or a running server keeps a Done card's worktree from being removed on Windows."
provenance:
  cards: [CP-221, CP-298, CP-299, CP-301, CP-317, CP-330, CP-340, CP-396, DX-4321, DX-5075, DX-5314]
  plans: [PLAN-151]
---

The 50arms plugin launches a **platform MCP server** (the npm package
`@50arms/platform-mcp`), which carries a session's calls to the 50 Arms dashboard.
This page explains which version of that package a session runs, how the launcher
refreshes and installs it, how the plugin tells its own calls from a sub-agent
model's, and the rule for a plugin that meets an older relay (the part of the server
that streams events to the session).

## The plugin carries no `@50arms/platform-mcp` version (DX-4321)

The version is the npm registry's version for the session's dist-tag (CP-221):

- `latest`, or the tag the session folder's `.claude/settings.local.json` /
  `.claude/settings.json` names in `env.DANXBOT_MCP_DIST_TAG` (a canary install's
  folder names `canary`).
- A tag that reaches the environment from the shell or a user setting is refused, as
  for `DANXBOT_DASHBOARD_URL`.
- An invalid tag name or a tag the registry lacks fails the start, never falling back
  to `latest`.

It is recorded per tag: `latest` in `${CLAUDE_PLUGIN_DATA}/dashboard-mcp/current`, any
other in `current-<tag>`; the per-version install directories are shared. The refresh
child is started with the tag as its last argument.

The MCP server launcher (`50arms/scripts/dashboard-mcp-server.mjs`, through
`50arms/scripts/lib/dashboard-mcp-package.mjs`) is the one thing that refreshes and
installs it. Which Node and npm it runs on is `topic.plugin-node`.

## The folder the launcher stands in (CP-396)

Claude Code starts a plugin's MCP server in the folder the session stands in at that
moment. A session the plugin has moved into a card's worktree (a separate checkout under
`.claude/worktrees/<card id>`) therefore started its launcher and server in that
worktree whenever its MCP servers restarted (a plugin update restarts them). Moving the
session out later does not move a running process. On Windows a folder that a running
process has as its working directory cannot be renamed or removed, so the worktree of a
Done card stayed on disk until the session ended (EV-2011).

The launcher's first step is therefore to move itself to the session's project folder,
Claude Code's `CLAUDE_PROJECT_DIR`: the folder the session was started in, where Claude
Code's own process stands. npm, the refresh and the server inherit that folder; a folder
that cannot be entered fails the start, naming it. A tool call that reads or writes the
session's files does not act in the server's own folder: it acts in the folder its
tool-use file names (`session_root`, CP-361), else in the one the relay named on its
latest wait.

## The refresh and the install

- The server starts at once on the RECORDED version (installed first if it is not;
  with no record at all, the registry's answer is resolved, installed and recorded
  first, since there is nothing else to run).
- Beside it the launcher starts the refresh in a detached child and never waits for
  it (CP-340). The child asks the registry for `latest`, installs it (node, no bash,
  no shell, into `${CLAUDE_PLUGIN_DATA}/dashboard-mcp/<version>/`; an install already
  there is skipped) and records it, never restarting the running server.
- A 50 Arms publish therefore runs from the session start after the one that found
  it, with no plugin release. The update path (`update-for-restart.mjs`) installs and
  records the release itself before it starts the new server, so it runs the release
  at once.
- Why no wait: Claude Code gives the server 30 s to connect, and a network install
  has no bound that fits inside it. Until CP-340 a start waited up to 22 s for the
  refresh (DX-5075, so the first session after a publish ran it), and the first
  session after the 0.1.818 publish timed out and lost its 50 Arms tools (EV-1477 on
  CP-340). The operator chose to start the installed version at once (PBLM-7538).
- A refresh that fails keeps the recorded version and appends one line to
  `dashboard-mcp/refresh.log`; the next launcher prints that line to its stderr at its
  start.

## Pruning and leases

- Old installs are pruned after the refresh, as a separate step with its own failure
  line (a prune that fails is never reported as a failed refresh): every staging
  directory and every version directory over an hour old, except the version this
  session runs, the recorded one, and any version a live process leases.
- Every process that runs an installed version (the server launcher, and the detached
  refresh child, which leases the version its launcher ran) writes
  `<version>/.leases/<pid>` while it runs and removes it at exit, so another session's
  prune never removes a version a live session runs.
- A lease whose process is gone (a crash) holds nothing: every prune reads the leases
  of every version directory, kept and young ones included, and deletes the dead
  ones.

## The refresh is a detached child (DX-5314, never waited for since CP-340)

The launcher starts the child before the server (`node dashboard-mcp-server.mjs
--run-refresh <recorded version>`, node only, no shell, `detached`, `unref`ed at
once, ALL stdio ignored: it holds none of the launcher's pipes, because the MCP
transport may wait for stderr to close) and exits when the server does, without
waiting for it or stopping it.

A refresh needs about 7 s, and the old in-launcher refresh was aborted silently by
every launcher shorter than that (a 2 s probe), so `current` sat three versions behind
while only short launchers ran.

The child installs into its own staging directory (a fresh `.stage-*` per install),
leases the version the launcher ran (`<version>/.leases/<child pid>`) while it works,
prunes after it, and appends ONE line to
`${CLAUDE_PLUGIN_DATA}/dashboard-mcp/refresh.log` when it fails, times out or is
stopped. SIGINT / SIGTERM kill its npm and remove its stage; that clean stop is
POSIX-only: on Windows a detached child gets a hard terminate, so its npm and stage
are left to the next prune.

The NEXT launcher prints the lines in that file to its stderr at start (the file is
renamed away first, so none is lost or printed twice): a refresh is never silent, its
failure surfaces at the next start. `DASHBOARD_MCP_NPM_CLI` is the tests' seam for
npm's CLI (the child is a real process).

## No version literal, and whose call it is

No plugin file carries a version literal of the package (a test scans for one).

Every call to the plugin's own platform server names its conversation from the
session's start (`main`, or a sub-agent's agent id; a delivery report its `agent_id`;
`50arms/hooks/context/conversation.ts`, CP-298), with no version check (CP-299,
PLAN-151 comment 31877: a path for an older platform server lives at most 24 hours).

**Where the name travels (CP-341, DEC-6147):**

- The plugin's own call carries it as its `conversation` argument.
- The model's own call is never changed. In auto permission mode a hook's change to
  one call of a response voids auto mode's verdict for every other call of it, a Bash
  call included (EV-1601).
- Instead, just before the model's call goes out, the innermost `tool.call` hook
  (`onConversationStamp`) writes `{v: 1, conversation, conversation_model?,
  conversation_effort?, session_root?, title?}` to
  `~/.config/danxbot/tool-use/<tool use id>.json` and removes the file once the call
  has answered. `title` is set only on a call after which the plugin names the thread, a
  desktop session's connect or card pickup: the real title (`realTitleOf`), or null when
  none could be read. Its presence tells 50 Arms that the plugin names the thread, so the
  reply orders the model no rename (CP-390, DX-11073).
- `session_root` is the absolute folder the calling conversation works in as the call
  is made (`callFolder`, CP-361): `$.session.cwd()`, which inside a hook is the calling
  loop's own folder, a sub-agent's included. The server keeps the folder it started in,
  so its file tools (design restore and publish, plugin publish, docs search and read,
  git hooks install) act in the named one (DX-10787). A folder that cannot be read, or
  is no absolute path, is left out and toasted once; the server then uses the folder the
  relay's last wait named.
- The platform server reads that file by the `claudecode/toolUseId` Claude Code sends
  with every call (the same id the hook sees, EV-1603) and takes its values in place
  of the same-named arguments (DX-10631).
- `conversation_model` and `conversation_effort` say what the calling conversation runs on
  (CP-317, DEC-5977), beside the name on both kinds of call. 50 Arms records them on the
  gate round a reviewer signs, so a review that ran on another model than asked shows there.
  - A sub-agent's are its `lastRequest` in `$.agent.list()`: what its last model request
    really ran on, after a fallback or a cap. The list's own `effort` is only
    the one set for it, and is absent for a sub-agent that takes a default.
  - The main conversation's are those of its latest `turn.step`, noted as the request starts
    (`noteStep`, `mainRunsOn`): nothing else gives a hook its effort before a call goes out.
    This effort is the one the request asked for, so a limit that lowers it on the way out
    is not seen. A gate reviewer is a sub-agent, so its round is not affected.
  - A value that cannot be read is left out, never guessed: before a conversation's first
    request, right after a hot reload of the plugin, for a workflow's agent (the list has
    none), or on a model that takes no effort.
- A file that cannot be written leaves the call unnamed and is toasted once; the call
  still runs.
- Each session start prunes files older than an hour, left behind by a process that
  ended mid-call.
- Answering the call from the plugin at `tool.run` was rejected: any answer over about
  50,000 characters reaches the agent only as a pointer to a file (EV-1602).

**Whose call it is (CP-330, EV-1448):** the host names a plugin as `next.origin.plugin`
on its own `$` calls AND on every call made in the loop of a sub-agent it started
(`$.agent.spawn`: a card brief's builder or gate reviewer). Only the plugin's own call
carries its load's id, `next.origin.pluginId`.

- So `raisedByPlugin` (`hooks/relay/refusal.ts`), the one test every own-call check
  uses (whether a call is named beside it, the sub-agent connect refusal, the pane guard, the
  own-server permission, thread naming), reads a call with no load id inside a
  sub-agent's loop as that sub-agent's model's own call.
- With no load id on the main loop it is still the plugin's (a replaced load's call
  carries none either).
- A platform server from before 0.1.809 refuses the argument as an unknown key: the
  plugin's own call fails as `staleMcpLine` (`isStaleMcpRefusal`), which holds the
  session with the line naming the fix (`topic.update-in-place`).

## A plugin never serves an older relay (DX-5314, CP-301, BPRC-130)

Claude Code hot-loads every new plugin version into every live session (it writes the
session's pid into `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/.in_use/`
within the same second for each live session, with no `/reload-plugins`), but a
session's MCP relay keeps its version until its MCP server restarts (`/mcp`
reconnect, or a new session), so a live session can run a new plugin beside an older
relay.

The rule (the operator, PLAN-151 comment 31877; BPRC-130): **an older relay, platform
MCP server, dashboard or stored state is refused loudly with its update step, never
served on a degraded path.**

- A field the plugin requires and an older relay lacks is a refusal naming the fix
  (the restart, or the update in place while one is under way), never a default and never a
  feature quietly switched off.
- A key it sends and an older server refuses is the same refusal.
- The plugin keeps no path for an older relay and never waits for older relays to age
  out (the No legacy, fail loud behavior policy).
- Only the 50 Arms side may keep a path for older plugins, for at most 24 hours while
  people's plugins update themselves, after which an out-of-date plugin breaks loudly
  with its update step.
- When a running session cannot work with a change, set the release size (see the
  `topic.delivery-and-release`).
