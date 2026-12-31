#!/usr/bin/env bash
# 50arms-command.sh - DX-8558 (DEC-3932, DEC-3936): the thin script a repo that is not 50 Arms commits (copied verbatim, e.g. as scripts/50arms-command.sh) to reach the 50 Arms install's agent commands
# from one of its own checkouts or worktrees: deliver, deliver-docs (DX-11145), batch-fix-done (DX-10086; lock-done before it, now refused naming it), submit-test-set and remove-test-set (DX-10594), add-worktree, rebuild-card-branch and start-delivery-runner, with the same KEY=VALUE words as the 50 Arms checkout's `make` targets.
# DX-9401 (PLAN-171 RULE-7): the landing verbs land, land-docs and start-landing-runner run nothing and are refused naming their delivery verbs.
#
#   bash scripts/50arms-command.sh deliver ID=CP-12 TITLE='fix: what changed' RETRO_FILE=.junk/retro.json [BULLETS='a|b'] [SUMMARY='<line>']
#   bash scripts/50arms-command.sh deliver-docs ID=CP-12
#   bash scripts/50arms-command.sh batch-fix-done CARD=<fix job card id> ITEMS=<item id,item id,...>
#   bash scripts/50arms-command.sh submit-test-set ID=<card> ROLE=<builder|fixer|gate_reviewer> TESTS='<test> <test> ...' REASON='<why these tests>' CONFIDENCE=<1-5> | EMPTY=1 in place of TESTS
#   bash scripts/50arms-command.sh remove-test-set ID=<card> SET=<test set id>
#   bash scripts/50arms-command.sh add-worktree ID=<id> | add-worktree BRANCH=<branch> AT=<commit>
#   bash scripts/50arms-command.sh rebuild-card-branch ID=<card> [CONTINUE=1]
#   bash scripts/50arms-command.sh start-delivery-runner CARD=<runner-start job card id>
#
# The repo's row names this script as its worktree command (the repo's page in Settings > Boards & Repos), as `bash scripts/50arms-command.sh add-worktree BRANCH={branch} AT={commit}` and, for the card form,
# `bash scripts/50arms-command.sh add-worktree ID={card}`.
#
# It finds the code in the machine's record (`~/.danxbot/install-location.json`, written by the delivery runner's start step and by `make record-install-location` in the 50 Arms checkout): the runner's code folder,
# pinned to origin/main, never the operator's main working tree. It runs that code with the working folder left where it stands: the command reads the repo from there (its origin, its branches, its delivery queue).
# It reads no file of this repo. Every node process it starts loads the hidden-process preload of that code (CLAUDE.md "No command ever opens a window").
set -euo pipefail

record="$HOME/.danxbot/install-location.json"
record_command="make record-install-location"

stop() {
  echo "50arms-command: $1" >&2
  echo "NEXT install-location-missing: Nothing was run because this machine has no usable record of the 50 Arms install; run \`$record_command\` in the 50 Arms checkout, then run this command again." >&2
  exit 1
}

[[ -f "$record" ]] || stop "the 50 Arms install location record $record does not exist"
# NODE_OPTIONS is emptied for these two reads: an inherited preload of a removed checkout would make a bare node fail before the command ran.
install_root="$(NODE_OPTIONS= node -e '
  const root = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).install_root;
  if (typeof root !== "string" || root === "") process.exit(1);
  process.stdout.write(root);
' "$record")" || stop "the 50 Arms install location record $record is not JSON holding an install_root"
[[ -f "$install_root/src/cli/repo-command.ts" ]] || stop "the 50 Arms install location record $record names $install_root, which holds no 50 Arms install (no src/cli/repo-command.ts)"

NODE_OPTIONS="$(NODE_OPTIONS= node --input-type=module -e '
  import { pathToFileURL } from "node:url";
  const { withOwnHiddenProcessPreload } = await import(pathToFileURL(process.argv[1] + "/src/util/hidden-process-node-options.mjs").href);
  process.stdout.write(withOwnHiddenProcessPreload(process.argv[2], process.argv[1]));
' "$install_root" "${NODE_OPTIONS:-}")" || stop "the hidden-process preload of $install_root could not be named"
export NODE_OPTIONS

exec "$install_root/node_modules/.bin/tsx" "$install_root/src/cli/repo-command.ts" "$@"
