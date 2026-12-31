# The repo's delivery commands (CP-194, DX-9304), each a make target the repo's board registers and names as a step of its delivery profile, and the two commands of a plugin card's live check (CP-277).
# The checks run the scripts the delivery runner runs against a batch (they read DANX_BATTERY_BASE and DANX_BATTERY_HEAD from the environment); `bump` runs
# before the merge and `install-release` after it. Recipes are plain `node` lines so they run the same under sh and under cmd.exe.

.PHONY: frontmatter-lint worker-core-pin general-audience line-endings hooks-modules injection-budget tests bump install-release deliver live-check live-check-end

frontmatter-lint:
	node scripts/check-frontmatter.mjs

## Fails when the pinned worker core copy differs from its stamp (CP-407).
worker-core-pin:
	node scripts/check-worker-core-pin.mjs

general-audience:
	node scripts/check-general-audience.mjs

line-endings:
	node scripts/check-line-endings.mjs

hooks-modules:
	node scripts/check-hooks-modules.mjs

injection-budget:
	node scripts/check-injection-budget.mjs

tests:
	node scripts/check-affected-tests.mjs

## Raises the version of each plugin the batch changed: make bump RELEASE_SIZE=<patch|minor|major> (a clean tree; commits nothing).
bump:
	node scripts/bump.mjs "$(RELEASE_SIZE)"

## Installs the merged release on this machine: make install-release MERGED_BRANCH=main (run from a checkout of the merged commit; changes no repo history).
install-release:
	node scripts/install-release.mjs "$(MERGED_BRANCH)"

# CP-397 / CP-446: a batch copies the delivery profile's steps when it opens, so one opened before the profile names install-release still runs this name. CP-446 removes it.
deliver: install-release

## Points the live plugin folder (the worktree that has main) at a card's pushed branch, so every desktop session on this machine runs it: make live-check CARD=<id>.
live-check:
	node scripts/live-check.mjs start "$(CARD)"

## Ends the live check: the live plugin folder is back on main, at origin's main.
live-check-end:
	node scripts/live-check.mjs end
