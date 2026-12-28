import "../../50arms/tests/designated-test-container.mjs";
// CP-2, CP-192 (DX-8553): the runner behind `npm test`, against a stub `docker` on PATH and a stand-in test box. `build` succeeds (or exits STUB_BUILD_EXIT), `inspect` answers the box's container under the one name it has (STUB_BOX_NAME), its id and loopback port, and exits 1 as docker does for a
// name it was asked and does not find (every name when STUB_INSPECT_FAIL),
// `run` records its argv and stdin, prints what the container would (and its measure line) and either exits with STUB_EXIT or waits for a signal, and `rm` records the container it was asked to remove. Every docker call is logged.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MEASURE_MARK } from "../lib/test-box-measure.mjs";
import { SUITE } from "../lib/test-box-client.mjs";
import { fakeBox, theRun, until } from "./fake-test-box.mjs";

const RUNNER = fileURLToPath(new URL("../test-in-container.mjs", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** The container id of the box the stub's `docker inspect` answers. */
const BOX_ID = "1fd5f34ae971189d45259e6209d900c843b8651bec269560d9991f4abc9a563e";
const SHA = /^[0-9a-f]{40}$/;

/** Starts the runner with `args` and `env`; `box` is the stand-in box the stub's `docker inspect` points at (null: no box). */
function stubbedRunner(t, { box, args = ["scripts/tests/ustar.test.mjs"], env = {} }) {
  const dir = mkdtempSync(join(tmpdir(), "cp2-runner-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = (name) => join(dir, name);
  writeFileSync(
    join(bin, "docker"),
    `#!/bin/bash
echo "$1" >> ${log("calls")}
case "$1" in
  inspect) if [ -n "$STUB_INSPECT_FAIL" ]; then echo "[]"; echo "Error response from daemon: No such container" >&2; exit 1; fi
        case " $* " in *" $STUB_BOX_NAME "*) ;; *) echo "[]"; exit 1 ;; esac
        echo '[{"Id":"${BOX_ID}","Name":"/'"$STUB_BOX_NAME"'","State":{"Running":true},"NetworkSettings":{"Ports":{"7358/tcp":[{"HostIp":"127.0.0.1","HostPort":"'"$STUB_BOX_PORT"'"}]}}}]'
        [ "$#" -eq 4 ] || exit 1 ;;
  build) exit "\${STUB_BUILD_EXIT:-0}" ;;
  run) printf '%s\\n' "$@" > ${log("run.argv")}
       cat > ${log("run.stdin")}
       if [ -n "$STUB_HANG" ]; then touch ${log("started")}; exec sleep 60; fi
       echo "tests output"
       echo '${MEASURE_MARK}{"peakMemoryMib":123.5,"oomKills":0}'
       exit "\${STUB_EXIT:-0}" ;;
  rm) printf '%s\\n' "$@" >> ${log("rm.argv")} ;;
esac
`,
  );
  chmodSync(join(bin, "docker"), 0o755);
  const child = spawn(process.execPath, [RUNNER, ...args], {
    cwd: ROOT,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      STUB_BOX_NAME: "50arms-test-runner",
      STUB_BOX_PORT: box ? String(box.port) : "",
      DANXBOT_TEST_POOL_CLASS: "",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const done = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  const read = (name) => (existsSync(log(name)) ? readFileSync(log(name), "utf8").split("\n").filter(Boolean) : []);
  return { child, done, log, read, calls: () => read("calls"), stdout: () => stdout, stderr: () => stderr };
}

async function withBox(t, options) {
  const box = await fakeBox(options);
  t.after(() => box.close());
  return box;
}

const nameOf = (argv) => argv[argv.indexOf("--name") + 1];

test("the runner asks the box for the suite's fixed room, runs the container under the grant, and ends the run with its measure", async (t) => {
  const box = await withBox(t);
  const s = stubbedRunner(t, { box, env: { STUB_EXIT: "7" } });
  const { code } = await s.done;
  assert.equal(code, 7);
  const { state } = await theRun(box);
  assert.equal(state.first.protocol, 1);
  assert.equal(state.first.repo, "claude-plugins");
  assert.equal(state.first.suite, "plugin");
  assert.equal(state.first.class, "builder");
  assert.equal(state.first.memoryMib, SUITE.memoryMib, "the room is the suite's fixed one, not the box's grant");
  assert.match(state.first.commit, SHA);
  assert.match(state.first.tree, SHA);
  assert.equal(state.first.checkout, ROOT.replace(/\/$/, ""));
  const argv = s.read("run.argv");
  assert.equal(argv[0], "run");
  assert.equal(argv[1], "--rm");
  assert.equal(argv.at(-1), "scripts/tests/ustar.test.mjs");
  assert.equal(argv[argv.indexOf("--memory") + 1], "3000m", "the container is capped to the box's grant");
  assert.equal(argv[argv.indexOf("--cpuset-cpus") + 1], "0-3");
  assert.equal(argv[argv.indexOf("--hostname") + 1], nameOf(argv));
  assert.ok(argv.includes("TEST_BOX_HOST=1fd5f34ae971:7358"), "the container finds the box that granted the run by its id, which a rename of a replaced box leaves alone");
  assert.equal(state.container, nameOf(argv), "the box took the container's name before the container started");
  assert.deepEqual(state.end, { exitCode: 7, peakMemoryMib: 123.5, oomKills: 0 });
  assert.ok(statSync(s.log("run.stdin")).size > 0, "the archive arrived on stdin");
  assert.match(s.stdout(), /tests output/);
  assert.doesNotMatch(s.stdout(), /LANDING_CHECK_OUTCOME/, "a run that ran gives a verdict");
  assert.ok(!s.stdout().includes(MEASURE_MARK), "the measure line is not the tests' output");
  assert.match(s.stderr(), /queued behind 1 run \(about 12s\)/, "the box's wait line is printed");
  // the exit handler's best-effort removal, harmless after --rm
  assert.deepEqual(s.read("rm.argv").slice(0, 2), ["rm", "-f"]);
  assert.equal(s.read("rm.argv")[2], nameOf(argv));
});

for (const [name, network] of [["50arms-test-runner", "50arms-test-net"], ["danxbot-test-runner", "danxbot-test-net"]]) {
  test(`a box named ${name} admits the run, whose container joins ${network} and asks that same box for its hold`, async (t) => {
    const box = await withBox(t);
    const s = stubbedRunner(t, { box, env: { STUB_BOX_NAME: name } });
    assert.equal((await s.done).code, 0, s.stderr());
    const argv = s.read("run.argv");
    assert.equal(argv[argv.indexOf("--network") + 1], network);
    assert.ok(argv.includes("TEST_BOX_HOST=1fd5f34ae971:7358"));
    assert.deepEqual(s.calls().filter((call) => call === "inspect"), ["inspect"], "the box is looked up once, so a box that moves later changes nothing of this run");
  });
}

test("the delivery runner's class goes on the first line when the environment names it and no agent's shell", async (t) => {
  const box = await withBox(t);
  const s = stubbedRunner(t, { box, env: { DANXBOT_TEST_POOL_CLASS: "lander-battery", CLAUDE_CODE_SESSION_ID: "", DANX_AGENT_TOKEN: "" } });
  assert.equal((await s.done).code, 0);
  assert.equal((await theRun(box)).state.first.class, "lander-battery");
});

test("the batch check class from an agent's shell is refused before the box is asked and before any docker command", async (t) => {
  const box = await withBox(t);
  const s = stubbedRunner(t, { box, env: { DANXBOT_TEST_POOL_CLASS: "lander-battery", CLAUDE_CODE_SESSION_ID: "a-session" } });
  const { code } = await s.done;
  assert.equal(code, 79);
  assert.match(s.stderr(), /CLAUDE_CODE_SESSION_ID/);
  assert.match(s.stdout(), /^LANDING_CHECK_OUTCOME=no_verdict$/m);
  assert.match(s.stdout(), /^LANDING_CHECK_REASON=.*CLAUDE_CODE_SESSION_ID/m);
  assert.equal(box.runs.size, 0);
  assert.deepEqual(s.calls(), []);
});

test("while the box queues the run, no image is built and no container is started; a signal ends the connection", async (t) => {
  const box = await withBox(t, { behavior: "wait" });
  const s = stubbedRunner(t, { box });
  const { state } = await theRun(box);
  await until("the box's wait line", () => /queued behind 1 run/.test(s.stderr()));
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.deepEqual(s.calls(), ["inspect"], "nothing but the box's port was asked of docker");
  s.child.kill("SIGTERM");
  const { code } = await s.done;
  assert.equal(code, 143);
  await until("the box to see the connection leave", () => state.cancelled);
  assert.deepEqual(s.calls(), ["inspect"]);
});

test("a refused run exits non-zero with the box's reason and starts nothing", async (t) => {
  const box = await withBox(t, { behavior: "refuse" });
  const s = stubbedRunner(t, { box });
  const { code } = await s.done;
  assert.equal(code, 79);
  assert.match(s.stderr(), /box-stopping/);
  assert.match(s.stderr(), /takes no new run/);
  assert.deepEqual(s.calls(), ["inspect"]);
});

test("with no box running the run exits non-zero naming it and starts nothing", async (t) => {
  const s = stubbedRunner(t, { box: null, env: { STUB_INSPECT_FAIL: "1" } });
  const { code } = await s.done;
  assert.equal(code, 79);
  assert.match(s.stderr(), /no test box: the container 50arms-test-runner or danxbot-test-runner is not running/);
  assert.match(s.stderr(), /no container was started/);
  assert.deepEqual(s.calls(), ["inspect"]);
});

test("a box that answers 404 fails the run naming the status and starts nothing", async (t) => {
  const box = await withBox(t, { behavior: "not-found" });
  const s = stubbedRunner(t, { box });
  const { code } = await s.done;
  assert.equal(code, 79);
  assert.match(s.stderr(), /the test box answered 404/);
  assert.deepEqual(s.calls(), ["inspect"]);
});

test("a failed build ends the connection and starts no container", async (t) => {
  const box = await withBox(t);
  const s = stubbedRunner(t, { box, env: { STUB_BUILD_EXIT: "1" } });
  const { code } = await s.done;
  assert.equal(code, 79);
  assert.deepEqual(s.calls(), ["inspect", "build"]);
  const { state } = await theRun(box);
  assert.equal(state.container, null, "no container name was registered");
  await until("the box to see the connection leave", () => state.cancelled && !state.grantLive);
});

test("SIGTERM during the container removes it by name, ends the connection and exits 143", async (t) => {
  const box = await withBox(t);
  const s = stubbedRunner(t, { box, env: { STUB_HANG: "1" } });
  await until("the container to start", () => existsSync(s.log("started")), 30_000);
  s.child.kill("SIGTERM");
  const { code } = await s.done;
  assert.equal(code, 143);
  assert.deepEqual(s.read("rm.argv"), ["rm", "-f", nameOf(s.read("run.argv"))]);
  const { state } = await theRun(box);
  await until("the box to see the connection leave", () => state.cancelled && !state.grantLive);
});

test("a box that ends the grant under a running container stops the run: the container is removed and the exit is the no-verdict code", async (t) => {
  const box = await withBox(t);
  const s = stubbedRunner(t, { box, env: { STUB_HANG: "1" } });
  await until("the container to start", () => existsSync(s.log("started")), 30_000);
  const { id } = await theRun(box);
  box.endGrant(id);
  const { code } = await s.done;
  assert.equal(code, 79);
  assert.match(s.stderr(), /grant is gone/);
  assert.match(s.stdout(), /^LANDING_CHECK_OUTCOME=no_verdict$/m);
  assert.match(s.stdout(), /^LANDING_CHECK_REASON=.*grant is gone/m);
  assert.deepEqual(s.read("rm.argv"), ["rm", "-f", nameOf(s.read("run.argv"))]);
});
