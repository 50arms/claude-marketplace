# claude-plugins Agent Tool Recipe

This repo is the `50arms` Claude Code plugin marketplace
(`github:50arms/claude-marketplace`). It ships **markdown only** — skills,
rules, and agent definitions consumed via a marketplace loader. There is no
application code, no database, and no build/test/lint toolchain.

## Database reach

**None.** No compose file, no `DANX_DB_*` credentials, no persistence layer.
Do not look for one.

## Schema discovery

**N/A** — no models, no migrations. The repo's "schema" is its directory
layout instead:

```
<plugin>/                       # one dir per plugin: danxbot
  .claude-plugin/plugin.json    # name + version (the auto-update trigger)
  skills/<skill>/SKILL.md       # skill bodies
  rules/*.md                    # always-on rule files
  agents/*.md                   # subagent definitions
.claude-plugin/marketplace.json # declares every plugin dir (source of truth)
```

## Dev-up command

**None.** `.danxbot/config/config.yml` has `dev: ""` — there is no dev
server or long-running process for this repo.

## Repo-native tooling

- `commands.test` is `npm test` (`lint` / `type_check` are empty). It builds a Linux
  Docker test image, copies the checkout in, and runs the node suites
  (`node --test`) then each plugin's function-hook tests (`claude plugin test`) in
  that container (DX-5648). Never run a test file any other way (it refuses).
- `package.json` exposes `npm test [-- <test files>]` (above) and the publish wrappers:
  - `npm run publish:patch|minor|major` → `./scripts/publish.sh <bump>`
- `./scripts/publish.sh <patch|minor|major> [plugin ...]` — bumps the
  `version` field in each edited plugin's `.claude-plugin/plugin.json`,
  commits the bump. Inside an agent worktree it detects
  `DANX_AGENT_WORKTREE` and **skips its push** (`npm run land` puts the card on `main`).
- `npm run land -- ID=<CARD-ID> TITLE='<commit title>' RETRO_FILE=<retro json>`
  — the only way a card reaches `main`: registers the pushed `card/<CARD-ID>` with the
  landing runner, which checks the batch (`.danxbot/config/landing.json`) and moves
  `main` itself. Prints `STACKED <sha> landing` on success. `npm run lock-done` and
  `npm run add-worktree` are the install's other agent commands, from the same script.

## The load-bearing rule

The marketplace loader diffs each plugin's `version` field, not commit
shas. **Any edit to a plugin's `skills/`, `rules/`, or `agents/` files must
be followed by a version bump via `publish.sh` for that plugin**, or the
change ships to zero consumers even though it's on GitHub. See
`.danxbot/config/workflow.md` for the full edit → bump → land sequence.
