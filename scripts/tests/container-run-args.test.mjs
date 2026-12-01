import "../../50arms/tests/designated-test-container.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { containerRunArgs } from "../lib/container-run-args.mjs";

// CP-192: the box's grant and the run it belongs to, which every container's arguments carry.
const GRANT = { memoryMib: 3000, queuedSeconds: 1, cpuset: "0-3" };
const RUN_ID = "0b6b0f0e-6f5e-4a53-9c5b-1d2e3f4a5b6c";
const argsOf = (name, testFiles, env) => containerRunArgs(name, "img", testFiles, GRANT, RUN_ID, env);

// CP-2: the daemon, not the runner's exit handler, removes the container.
test("docker run carries --rm directly after `run`, before the image", () => {
  const args = argsOf("n", ["a.test.mjs"]);
  assert.equal(args[0], "run");
  assert.equal(args[1], "--rm");
  assert.ok(args.indexOf("--rm") < args.indexOf("img"));
});

const labelsOf = (args) => args.flatMap((a, i) => (args[i - 1] === "--label" ? [a] : []));

// CP-3: the session label is carried only when a session id is set.
test("the session id becomes one more label, and an unset or empty one adds none", () => {
  const without = labelsOf(argsOf("n", [], {}));
  const withSession = labelsOf(argsOf("n", [], { CLAUDE_CODE_SESSION_ID: "abc-123" }));
  assert.equal(withSession.length, without.length + 1);
  assert.ok(withSession.at(-1).endsWith("abc-123"));
  assert.equal(labelsOf(argsOf("n", [], { CLAUDE_CODE_SESSION_ID: "" })).length, without.length);
});

test("every label sits before the image", () => {
  const args = argsOf("n", ["x"], { CLAUDE_CODE_SESSION_ID: "s" });
  assert.ok(args.lastIndexOf("--label") < args.indexOf("img"));
});

// The bootstrap in a temp dir: bad stdin must fail the unpack and never reach the hold script (CP-192), whose first step is the box's hold, and so never the entry script.
test("the bootstrap with a bad archive on stdin fails and never reaches the hold or the entry script", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cp2-bootstrap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "scripts"));
  const marker = join(dir, "entry-ran");
  writeFileSync(join(dir, "scripts", "test-container-entry.sh"), `#!/bin/bash\ntouch ${JSON.stringify(marker)}\n`);
  writeFileSync(join(dir, "scripts", "test-container-hold.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "");\n`);
  const args = argsOf("n", ["a.test.mjs"]);
  const r = spawnSync("bash", ["-c", ...args.slice(args.indexOf("-c") + 1)], { cwd: dir, input: "this is not a tar archive\n".repeat(100), encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.equal(existsSync(marker), false);
});

// CP-192 (DEC-3938, DEC-3944): the container runs only under the box's grant.
const valueAfter = (args, flag) => args[args.indexOf(flag) + 1];

test("the container is capped to the grant's memory with no more swap, and pinned to the box's core set", () => {
  const args = argsOf("n", []);
  assert.equal(valueAfter(args, "--memory"), "3000m");
  assert.equal(valueAfter(args, "--memory-swap"), "3000m");
  assert.equal(valueAfter(args, "--cpuset-cpus"), "0-3");
});

test("the container's hostname is its registered name, and it joins the box's network with the box's address and its run id", () => {
  const args = argsOf("claude-plugins-test-1-2", []);
  assert.equal(valueAfter(args, "--name"), "claude-plugins-test-1-2");
  assert.equal(valueAfter(args, "--hostname"), "claude-plugins-test-1-2");
  assert.equal(valueAfter(args, "--network"), "danxbot-test-net");
  const env = args.flatMap((a, i) => (args[i - 1] === "-e" ? [a] : []));
  assert.deepEqual(env, ["TEST_BOX_HOST=danxbot-test-runner:7358", `TEST_BOX_RUN_ID=${RUN_ID}`]);
});

test("every grant flag sits before the image, and the bootstrap's exec is the box's hold, which runs the entry script", () => {
  const args = argsOf("n", ["a.test.mjs"]);
  for (const flag of ["--memory", "--memory-swap", "--cpuset-cpus", "--hostname", "--network", "-e", "--init"]) assert.ok(args.indexOf(flag) < args.indexOf("img"), flag);
  assert.match(args[args.indexOf("-c") + 1], /exec node scripts\/test-container-hold\.mjs bash scripts\/test-container-entry\.sh "\$@"$/);
});
