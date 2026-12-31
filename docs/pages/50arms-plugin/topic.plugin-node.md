---
id: topic.plugin-node
type: Topic
title: "The Node the plugin runs on: the one a machine names in FIFTY_ARMS_NODE, else the environment's"
summary: "Which Node starts the 50arms plugin's platform server, the npm that installs it and every script a hook runs, how a machine names its own, and what a session is told when the named file is missing."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/context/node.ts", "50arms/hooks/register.tsx", "50arms/scripts", "50arms/scripts/lib", "50arms/.claude-plugin", "50arms/tests"]
why_it_matters: "An agent can work in a container made from a repo's own base image, which may hold an old Node or none. The plugin's server then has to run on another Node than the repo's, or the agent has no connection to 50 Arms, while the repo's own commands must keep the Node the repo chose."
rules:
  - "Start a script of the plugin from a hook only with the program nodeProgram($) answers, never with a bare node."
  - "Never put the named Node on PATH, for the session or for a child process."
  - "A named Node that is missing is a failure that names the variable and the path; never fall back to another Node."
watch_out_for:
  - "Claude Code's own error for a missing command is `ENOENT ... posix_spawn 'stdio'`, which names neither the variable nor the path; the hooks tell it instead."
  - "A variable set to an empty text counts as naming a missing file, because Claude Code uses the default of `${NAME:-default}` only for a variable that is not set."
provenance:
  cards: [CP-433, DX-5580]
---

**Node** is the program that runs JavaScript, and **npm** is the installer that comes with
it. The plugin needs both: its platform MCP server is a Node program that npm installs,
and its hooks start small Node scripts.

A machine that runs agents names the full path of its own Node in the environment variable
`FIFTY_ARMS_NODE`. Where the variable is not set, as on a person's own computer, everything
below runs on the `node` and `npm` of the environment.

## Who reads the variable

- **The start entry** (`mcpServers.platform.command` in `50arms/.claude-plugin/plugin.json`)
  is `${FIFTY_ARMS_NODE:-node}`. Claude Code fills it in before it starts the server. The
  launcher, the refresh child and the server follow on the same Node, because each is started
  with `process.execPath`.
- **npm** (`npmCommand` in `50arms/scripts/lib/dashboard-mcp-package.mjs`): with the variable
  set, the named Node runs its own npm at `../lib/node_modules/npm/bin/npm-cli.js` from its
  `bin` folder. On Windows it is always the npm beside `node.exe`.
- **The hooks** (`nodeProgram` in `register.tsx`): every script a hook starts, and the
  process `waitForHook` waits on.
- **The update's start check** (`startEntryOf` in `check-server-start.mjs`) fills in the
  entry's command the way Claude Code does.

`PATH` is left alone, so the agent's shell commands and the repo's own hooks and tool servers
get the repo's Node.

## When the file is missing

The server cannot start, no script of the plugin runs, and there is no fallback. At the
session's start `tellMissingNode` tells the person (a toast) and the agent (a row it reads on
its next turn) the same line, `missingNodeLine`, with the variable and the path. It is a line
of the plugin's floor, reported to 50 Arms as `node_missing`.

## Changing the entry this way restarts no open session

Claude Code compares a server's settings at a plugin reload after it has filled in the
variables. Where `FIFTY_ARMS_NODE` is not set, `${FIFTY_ARMS_NODE:-node}` compares equal to
`node`, so the running server stays (EV-3202, Claude Code 2.1.335 on Linux).
`topic.update-in-place` holds the rule on when the entry may change at all.
