<!-- CP-338 work in progress: the rule blocks the section builders returned, assembled into CLAUDE.md before landing; this file is deleted then. -->

<!-- Slice A: CLAUDE.md lines 5-48 -->
## Agent texts come from the behavior bundle (CP-146)

- Never add a mantra, start, resume, compaction, sub-agent or briefing text to this repo: 50 Arms owns each one as a behavior policy, and a change to one is made in the app.
- Never take a bundle body from a tool result: fetch it with `reply_to_file` and check its SHA-256 against the reply file's hash.
- Never test with a bundle smaller than the one 50 Arms hosts.
- Never refuse, deny or delay a tool call because a bundle fetch failed: hold the context, tell it, and let every tool call run.
- Never let a text that cannot be delivered disappear: it holds its context and is owed again.
- Never write a `plugin.context` text to a file: split it into consecutive entries within the 99,000-character entry limit, and keep one delivery at or under 132,000 characters.
- Never submit a prompt from inside a hook that a running hook started: hand the text to `tellModelAwake`, which the courier submits.
- Never reword a Stop reason or a spawn refusal in this repo: change its policy.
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
