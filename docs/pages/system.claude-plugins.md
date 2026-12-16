---
id: system.claude-plugins
type: System
title: "claude-plugins: the 50arms marketplace"
summary: "The source of the 50arms Claude Code marketplace: the 50arms plugin that connects sessions to 50 Arms, the 50arms-theme plugin, and how a change is tested, landed and delivered."
schema_version: 3
audience: [developer, agent]
icon: layers
look_in: ["50arms", "50arms-theme", "scripts"]
why_it_matters: "Every Claude Code session on a machine that installs the marketplace runs these plugins, so a change here reaches every session at once. The repo's CLAUDE.md holds only the rules for working here; how each part works is explained on these pages, read on demand instead of paid on every turn."
---

This repository is the source of truth for the `50arms` marketplace
(`50arms/claude-marketplace`, installed as `50arms@50arms`). A marketplace is
a git repository that Claude Code reads to find plugins; each plugin is a
directory with a `.claude-plugin/plugin.json` manifest. Claude Code installs a
plugin from this repository's clone and loads it into every session of every
project that enables it, and 50 Arms' container workers receive it through 50
Arms' catalog.

The repository holds two plugins. The **50arms plugin** (`50arms/`) is what
connects a Claude Code session to 50 Arms: its hooks module tells the agent
the texts 50 Arms renders for each moment of a session, draws the plan band,
relays the plan's events into the session, keeps the dashboard told what the
session is doing, runs the compaction handshake, keeps a ready session on the
team's list of agents waiting for work, and restarts a desktop session onto a
new version. Its skills and agents ship to every team that installs it. The
**50arms-theme plugin** (`50arms-theme/`) is a theme.

The pages under the 50arms plugin area explain each of those parts. The
repo's `CLAUDE.md` carries only the must and must-not rules for working in
the repository, each naming the page here that explains it. Read a page with
`docs_search` and `docs_read` using `source: {kind: "local"}` from a checkout
of this repository.
