#!/usr/bin/env node
// CP-193: the test check of the landing runner's batch (.danxbot/config/landing.json, marked as running tests). It selects the tests the batch
// affects from its base and head (DANX_BATTERY_BASE..DANX_BATTERY_HEAD) with the repo's own scope tool (lib/publish-scope.mjs: the same rules a
// publish uses), never the whole suite by default, and runs them through `npm test`, the repo's one test command, which asks the machine's test
// box for the run (CP-192, DX-8553). Nothing here starts a test any other way: not on the host, not in a second container.
// Exit 0 the tests passed or none is affected, 1 a test failed, 79 no verdict: the batch's range is unknown, or the test command refused to start the run
// (scripts/test-in-container.mjs exits 2 only when it refuses; a failing node test or plugin test exits 1).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { batchRange, changedFiles, CheckFault, FAULT_EXIT, run } from "./lib/landing-check.mjs";
import { publishScope, readRepo } from "./lib/publish-scope.mjs";

/** The exit code `scripts/test-in-container.mjs` ends with when it refuses to run (no box, a box that refuses, no container). */
const TEST_COMMAND_REFUSED_EXIT = 2;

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
  const status = run(root, "npm", ["test", "--silent", ...args], { shell: process.platform === "win32" });
  if (status === TEST_COMMAND_REFUSED_EXIT) throw new CheckFault("the test command refused to start the run (its output above says why)");
  return status;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (e) {
    if (!(e instanceof CheckFault)) throw e;
    console.error(`check-affected-tests: no verdict: ${e.message}`);
    process.exitCode = FAULT_EXIT;
  }
}
