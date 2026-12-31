# Claude Plugins Workflow

A dispatched agent on this board has a worktree that **is** the
claude-plugins repo — full edit / commit / push rights. This file is the
agent's complete guide to shipping a plugin change. It does NOT depend on
the operator's `~/.claude/CLAUDE.md` (dispatched workers never load that).

## The ship flow — edit → deliver

For every code dispatch, in order:

1. **Edit** the plugin source: `<plugin>/skills/<skill>/SKILL.md`,
   `<plugin>/rules/*.md`, `<plugin>/agents/*.md`, etc. **Do not bump the version.**

2. **Set the card's release size** above the smallest (`minor` or `major`) when sessions
   already running cannot work with the change, for example when the plugin starts sending a
   platform-tool option an older running server lacks. Such a release waits for the
   operator's answer before it merges. The default (`patch`) merges and is delivered with no ask.

3. **Deliver** — push `card/<CARD-ID>`, then register it:

   ```bash
   npm run deliver -- ID=<CARD-ID> TITLE='<commit title>' RETRO_FILE=<retro json> [BULLETS='a|b'] [SUMMARY='<line>']
   ```

   `npm run deliver` is the only way a card reaches `main`: never merge a card
   branch into `main`, never push `main` by hand. It registers the card with the
   delivery runner, which batches it, runs the checks that the steps of the
   board's delivery profile name, raises the version of each plugin the batch changed
   (`make bump`), moves `main` itself and then installs the merged release on this machine
   (`make install-release`). `STACKED <sha> delivering` on stdout is the proof it registered; the
   merged sha is on the card once the runner has pushed. A refusal names its next step.

## CRITICAL: a version change is what ships

The marketplace loader compares the `version` field in
`.claude-plugin/plugin.json`, NOT commit shas. A merged change whose plugin's version
did not change ships **NOTHING**: every consumer keeps its cached version. The delivery
runner's `make bump` makes the change, so a change to a plugin's directory always merges
with its raise; never run the bump or the release install by hand to ship.

## Tests / no build

This repo ships markdown and a plugin hooks module. There is no lint or build to
run. Its tests (DX-5648) run through `npm test` only, in a Linux Docker container;
the delivery runner's test check runs the same command.
