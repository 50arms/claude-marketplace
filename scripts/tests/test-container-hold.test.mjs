import "../../50arms/tests/designated-test-container.mjs";
// CP-192 (DX-8553, DEC-3944): the container's first step. It opens the box's hold before any test, stops the tests when the box closes it, and ends with the container's own measure of the run.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { awaitGrant, firstLineOf, openRun, registerContainer } from "../lib/test-box-client.mjs";
import { MEASURE_MARK } from "../lib/test-box-measure.mjs";
import { fakeBox, until } from "./fake-test-box.mjs";

const HOLD = fileURLToPath(new URL("../test-container-hold.mjs", import.meta.url));
const SUBJECT = { runClass: "builder", card: null, commit: "a".repeat(40), tree: "b".repeat(40), checkout: "/work/claude-plugins" };

async function withBox(t) {
  const box = await fakeBox();
  t.after(() => box.close());
  return box;
}

/** An admitted run whose container is this process's host (the hold names `os.hostname()`), registered on the box. `register: false` leaves the name unregistered. */
async function admittedRun(t, box, { register = true } = {}) {
  const runId = randomUUID();
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId, first: firstLineOf(SUBJECT) });
  t.after(() => connection.destroy());
  await awaitGrant(connection, () => {});
  if (register) await registerContainer(connection, hostname());
  return { runId, connection };
}

function runHold(env, command) {
  const child = spawn(process.execPath, [HOLD, ...command], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const done = new Promise((resolve) => child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr })));
  return { child, done };
}

const envOf = (box, runId) => ({ TEST_BOX_HOST: `127.0.0.1:${box.port}`, TEST_BOX_RUN_ID: runId });
const touching = (file) => ["node", "-e", `require("node:fs").writeFileSync(${JSON.stringify(file)}, "")`];

test("the command runs under the hold, its output comes through, and the container's measure is the last line", async (t) => {
  const box = await withBox(t);
  const { runId } = await admittedRun(t, box);
  const { code, stdout } = await runHold(envOf(box, runId), ["node", "-e", 'console.log("tests ran")']).done;
  assert.equal(code, 0);
  const lines = stdout.trimEnd().split("\n");
  assert.equal(lines[0], "tests ran");
  assert.ok(lines.at(-1).startsWith(MEASURE_MARK), lines.at(-1));
  const measure = JSON.parse(lines.at(-1).slice(MEASURE_MARK.length));
  assert.deepEqual(Object.keys(measure).sort(), ["oomKills", "peakMemoryMib"]);
  assert.equal(box.runs.get(runId).holds.length, 1, "the hold was opened");
});

test("the command's own exit code is the container's", async (t) => {
  const box = await withBox(t);
  const { runId } = await admittedRun(t, box);
  const { code } = await runHold(envOf(box, runId), ["node", "-e", "process.exit(7)"]).done;
  assert.equal(code, 7);
});

test("a container the box did not register is refused before any test, naming the one test command", async (t) => {
  const box = await withBox(t);
  const { runId } = await admittedRun(t, box, { register: false });
  const dir = mkdtempSync(join(tmpdir(), "cp192-hold-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const marker = join(dir, "ran");
  const { code, stderr } = await runHold(envOf(box, runId), touching(marker)).done;
  assert.equal(code, 2);
  assert.match(stderr, /npm test \[-- <test files>\]/);
  assert.equal(existsSync(marker), false, "no test ran");
});

test("a container with no box address or run id is refused before any test", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cp192-hold-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const marker = join(dir, "ran");
  const { code, stderr } = await runHold({ TEST_BOX_HOST: "", TEST_BOX_RUN_ID: "" }, touching(marker)).done;
  assert.equal(code, 2);
  assert.match(stderr, /npm test \[-- <test files>\]/);
  assert.equal(existsSync(marker), false);
});

test("a box that cannot be reached refuses the container before any test", async (t) => {
  const box = await fakeBox();
  const env = envOf(box, randomUUID());
  await box.close();
  const dir = mkdtempSync(join(tmpdir(), "cp192-hold-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const marker = join(dir, "ran");
  const { code, stderr } = await runHold(env, touching(marker)).done;
  assert.equal(code, 2);
  assert.match(stderr, /no test box answers/);
  assert.equal(existsSync(marker), false);
});

test("when the box ends the grant the tests are stopped and the container exits 3", async (t) => {
  const box = await withBox(t);
  const { runId } = await admittedRun(t, box);
  const run = runHold(envOf(box, runId), ["sleep", "60"]);
  await until("the hold to open", () => box.runs.get(runId).holds.length === 1);
  const started = Date.now();
  box.endGrant(runId);
  const { code, stderr } = await run.done;
  assert.equal(code, 3);
  assert.match(stderr, /ended this run's grant/);
  assert.ok(Date.now() - started < 15_000, "the tests stopped at once, not when sleep ended");
});
