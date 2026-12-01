# Claude Plugins Workflow

A dispatched agent on this board has a worktree that **is** the
claude-plugins repo — full edit / commit / push rights. This file is the
agent's complete guide to shipping a plugin change. It does NOT depend on
the operator's `~/.claude/CLAUDE.md` (dispatched workers never load that).

## The ship flow — edit → bump → land

For every code dispatch, in order:

1. **Edit** the plugin source: `<plugin>/skills/<skill>/SKILL.md`,
   `<plugin>/rules/*.md`, `<plugin>/agents/*.md`, etc.

2. **Bump the version** of every plugin you edited:

   ```bash
   ./scripts/publish.sh patch <plugin>      # e.g. ./scripts/publish.sh patch danxbot
   ```

   `publish.sh` rewrites `<plugin>/.claude-plugin/plugin.json`'s `version`
   field (mechanical semver — `patch` | `minor` | `major`) and commits the
   bump together with your source edits. **Inside an agent worktree it does
   NOT push** (it detects `DANX_AGENT_WORKTREE` and skips the push): a card
   reaches `main` only through the land step below.

3. **Land** — push `card/<CARD-ID>`, then register it:

   ```bash
   npm run land -- ID=<CARD-ID> TITLE='<commit title>' RETRO_FILE=<retro json> [BULLETS='a|b'] [SUMMARY='<line>']
   ```

   `npm run land` is the only way a card reaches `main`: never merge a card
   branch into `main`, never push `main` by hand. It registers the card with the
   landing runner, which batches it, checks the batch on the checks declared in
   `.danxbot/config/landing.json` and moves `main` itself. `STACKED <sha> landing`
   on stdout is the proof it registered; the landed sha is on the card once the
   runner has pushed. A refusal names its next step.

## CRITICAL: version-bump-or-it's-a-no-op

The marketplace loader compares the `version` field in
`.claude-plugin/plugin.json`, NOT commit shas. A push that does not bump the
version ships **NOTHING** — every consumer keeps its cached version. The
edit looks shipped on GitHub but reaches no one.

**Mechanical pre-complete check:** did `./scripts/publish.sh
<bump> <plugin>` run for every plugin you edited, and did `npm run land`
register the card? If either is missing, the change is unshipped —
period. No "I'll bump later", no "the consumer will pick it up anyway".

## Why publish.sh skips its push in a worktree, and why `npm run land` follows

`publish.sh`'s own push is `git push origin HEAD:main`: it ships the branch as-is,
with no queue and no check of the batch, so a dispatched agent's bump commit would land
on `main` outside the landing process. That is why `publish.sh` skips its push inside a
worktree (`DANX_AGENT_WORKTREE`) and `npm run land` does the real ship, through the
runner. Run both, in order.

## Tests / no build

This repo ships markdown and a plugin hooks module. There is no lint or build to
run. Its tests (DX-5648) run through `npm test` only, in a Linux Docker container;
`scripts/publish.sh` runs the same command before it bumps.
