#!/usr/bin/env node
// CP-193: the test check of the landing runner's batch (`make tests`, the tests step of the board's landing profile). It selects the tests the batch
// affects from its base and head (DANX_BATTERY_BASE..DANX_BATTERY_HEAD) with the repo's own scope tool (lib/publish-scope.mjs: the same rules a
// publish uses), never the whole suite by default, and runs them through `npm test`, the repo's one test command, which asks the machine's test
// box for the run (CP-192, DX-8553). Nothing here starts a test any other way: not on the host, not in a second container.
// Exit 0 the tests passed or none is affected; the test command's own status otherwise: a run that started and failed keeps its status, and a run that could
// not be made (no box, no Docker) exits 79 itself (scripts/test-in-container.mjs, RUN_NOT_MADE_EXIT), which this check passes straight through. 79 also when
// the batch's range is unknown.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { batchRange, changedFiles, run, exitFor } from "./lib/landing-check.mjs";
import { publishScope, readRepo } from "./lib/publish-scope.mjs";

/** The `npm test` arguments for a scope: none for the whole suite, else `-- <files>`. `null`: no test is affected. */
export function testArgsFor(scope) {
  if (scope.kind === "none") return null;
  return scope.kind === "all" ? [] : ["--", ...scope.files];
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { base, head } = batchRange(process.env);
  const scope = publishScope(changedFiles(root, base, head), readRepo(root));
  console.log(`${scope.kind}: ${scope.reason}`);
  const args = testArgsFor(scope);
  if (args === null) return 0;
  return run(root, "npm", ["test", "--silent", ...args], { shell: process.platform === "win32" });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (e) {
    process.exitCode = exitFor("check-affected-tests", e);
  }
}
