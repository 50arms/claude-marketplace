---
id: area.50arms-plugin
type: Area
title: "The 50arms plugin"
summary: "How the 50arms plugin connects a Claude Code session to 50 Arms: its one hooks module, what it tells the agent and when, its band, relay, reports, ready loop, compaction and restart."
schema_version: 3
part_of: system.claude-plugins
icon: layers
color: iris
look_in: ["50arms/hooks", "50arms/scripts", "50arms/tests", "scripts"]
audience: [developer, agent]
why_it_matters: "The plugin runs inside every session that installs it, beside a platform MCP server whose version it does not control. Knowing what each part does, and which part owns which text, is what lets a change land without breaking sessions already running."
---

The 50arms plugin is a Claude Code plugin with one native hooks module
(`50arms/hooks/register.tsx` plus its pure parts), a set of skills and agents,
and a launcher for 50 Arms' platform MCP server. The hooks module is one
module, loaded whole or not at all; every hook it has is a function hook of
that module.

What the plugin tells an agent comes from 50 Arms: a bundle of behavior
policy texts rendered per session, plus a role read at each moment of the
main conversation. The plugin keeps only the text that keeps itself working
(its floor) and the few texts the policy catalog has no event for.

## What lives here

- **The behavior bundle and the moments** — how the plugin fetches, caches,
  evaluates and delivers 50 Arms' texts, the hold when they cannot arrive,
  the delivery size limits, the role and card policies.
- **What the plugin still tells on its own** — finished sub-agents, the
  disk notice, the rebase notice, the interim sub-agent notice.
- **The sub-agent rule** — when a request is told to be split between
  sub-agents, and the question to an agent that works alone.
- **The team agent, the band and sign-in** — the band, its buttons, the
  agent gate, machine registration, toasts and the title lock.
- **Card worktrees and sub-agent starts** — how a card session stands in its
  worktree and how a sub-agent starts as its own agent type.
- **The ready-agent loop** — the list of ready sessions, the clear handshake
  and the repo a ready session works.
- **Reports, the relay and the hooks module** — the reports to the
  dashboard, the open permission prompt report, the plan event relay, the
  plan-tab keepalive and the plugin's own permission check.
- **Compaction** — the per-agent compaction handshake.
- **Updates, the store and the platform MCP** — restarting onto a new
  version, the store file, how the platform MCP's version is chosen, and which Node
  the plugin's programs run on.
- **Testing, delivery and release** — the one test container, the batch
  checks and how a release reaches this machine.
