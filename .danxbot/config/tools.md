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
- `package.json` exposes `npm test [-- <test files>]` (above).
- The root `Makefile` holds the repo's delivery commands: a target per batch check
  (`make frontmatter-lint|worker-core-pin|general-audience|line-endings|hooks-modules|injection-budget|tests`),
  `make bump RELEASE_SIZE=<patch|minor|major>` (raises the `version` of each plugin the batch
  changed; the delivery runner runs it before the merge and commits what it changed) and
  `make install-release MERGED_BRANCH=main` (brings this machine onto the merged commit; the runner
  runs it after the merge). A builder runs none of them to ship a change.
- `make live-check CARD=<CARD-ID>` runs a card's pushed plugin in every desktop session on
  the machine; `make live-check-end` puts `main` back (CLAUDE.md, "Live-checking a plugin change").
- `npm run deliver -- ID=<CARD-ID> TITLE='<commit title>' RETRO_FILE=<retro json>`
  — the only way a card reaches `main`: registers the pushed `card/<CARD-ID>` with the
  delivery runner, which runs the batch checks on the batch and moves
  `main` itself. Prints `STACKED <sha> delivering` on success. `npm run batch-fix-done` and
  `npm run add-worktree` are the install's other agent commands, from the same script.

## The load-bearing rule

The marketplace loader diffs each plugin's `version` field, not commit
shas. **Any edit to a plugin's `skills/`, `rules/`, or `agents/` files ships only with
a version bump**, which the delivery runner makes (`make bump`) when it merges the batch: a
builder never bumps by hand. See `.danxbot/config/workflow.md` for the full edit → deliver sequence.
