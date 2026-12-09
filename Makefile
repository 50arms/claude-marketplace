# The repo's landing commands (CP-194, DX-9304): each is a make target the repo's board registers and names as a step of its landing profile.
# The six checks run the scripts the landing runner runs against a batch (they read DANX_BATTERY_BASE and DANX_BATTERY_HEAD from the environment); `bump` runs
# before the merge and `deliver` after it. Recipes are plain `node` lines so they run the same under sh and under cmd.exe.

.PHONY: frontmatter-lint general-audience line-endings hooks-modules injection-budget tests bump deliver

frontmatter-lint:
	node scripts/check-frontmatter.mjs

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

## Delivers the landed commit to this machine: make deliver LANDED_BRANCH=main (run from a checkout of the landed commit; changes no repo history).
deliver:
	node scripts/deliver.mjs "$(LANDED_BRANCH)"
