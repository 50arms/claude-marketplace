# 50arms marketplace

Source repo and marketplace (`50arms`) of one Claude Code plugin, `50arms`: the worker agents, the ready-all skill, the
dashboard MCP server, and the hooks that tell a session the workflow texts and rules 50 Arms serves.

## Install

Needs `node` on the PATH Claude Code itself starts with, not just on the PATH of a shell you open later (on WSL, a login shell that has not loaded nvm has no `node`, and the server then fails to start with `ENOENT`).

In a Claude Code session:

```
/plugin marketplace add 50arms/claude-marketplace
/plugin install 50arms@50arms
```

Or from a shell:

```bash
claude plugin marketplace add 50arms/claude-marketplace
claude plugin install 50arms@50arms
```

After installing:

1. Restart Claude Code. The plugin’s `dashboard` server starts with the session; there is no `.mcp.json` to write.
2. Claude Code asks for the **Dashboard URL**. Leave it at its default, `https://app.50arms.ai`, unless you run your own dashboard. If you installed from a shell, it prints `1 userConfig option not yet set`: that is this option, and it works unset because the default applies. It is kept in your user settings and editable in `/config`.
3. Ask Claude to connect a plan (or call `session_connect`). The first call opens a sign-in approval; approve it on the dashboard and the session is signed in.

## The dashboard MCP server

The plugin ships the `platform` MCP server (`50arms/scripts/dashboard-mcp-server.mjs`, declared in `plugin.json` `mcpServers`). Claude Code names it `plugin:50arms:platform` and lists its tools as `mcp__plugin_50arms_platform__*`. No board is set: name it per call (the `board` argument) or let `session_connect` connect the session.

The launcher runs the `@50arms/platform-mcp` version recorded in the plugin's data directory, installing it with node the first time. While the server runs, it checks npm for a newer version and installs it in the background, so a new server release runs from your next session start with no plugin update.

To use another dashboard, set `DANXBOT_DASHBOARD_URL` (your shell, or the `env` block of a repo's committed `.claude/settings.json` for a per-repo or per-company default). It beats the `dashboard_url` option above. Claude Code reads plugin options from user and managed settings only, never from a project's, so the `env` block is the per-repo route.

This is the session's one dashboard server: a connected repo declares no dashboard server of its own, and a repo's own `.mcp.json` entry would run beside it as a second set of tools under another name (`mcp__platform__*`) that the plugin's band, hooks and listeners never use.

## Tests

`npm test` runs the whole suite inside a Linux Docker container (it needs Docker): the node suites, then the plugin's function-hook tests (`claude plugin test 50arms`). `npm test -- 50arms/tests/capture-screenshot.test.mjs 50arms/tests/plan-band.test.tsx` runs named files. A test file run any other way refuses and names this command. `scripts/publish.sh` runs the same command before it bumps. The machine's test box admits every run: `npm test` asks it for room first and starts no container without its grant, so it needs the box running (CLAUDE.md).

## Editing a plugin — MANDATORY version bump

**Every edit to `<plugin>/skills/**/SKILL.md`, `<plugin>/skills/**/*` resources, or any plugin asset MUST bump `<plugin>/.claude-plugin/plugin.json` `version` in the SAME commit.** autoUpdate keys its on-disk cache by version directory (`~/.claude/plugins/cache/50arms/<plugin>/<version>/`); if version stays static, every consumer (host sessions, container workers, dispatched agents) keeps reading the stale cached copy forever — the push went through, the live world did not move. Patch-bump (`0.3.0` → `0.3.1`) is the right size for skill text edits; minor for new skills; major for breaking schema changes. No exemption for "small" edits — small edits are exactly when this gets skipped. Commit message names the bump (`<plugin>: <change> (0.3.0 → 0.3.1)`).

## Design notes

- **No prose rules.** The plugin ships no `rules/` directory and no skill that holds a rule: how an agent works is written in 50 Arms behavior policies and agent profiles, and an agent reads it from there.
