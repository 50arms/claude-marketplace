/**
 * DX-5648 - the ONE way this repo's tests run: Linux, inside a container started from Dockerfile.test. `npm test` and
 * the delivery runner's test check both come through here; a test file run anywhere else refuses before any test runs
 * (50arms/tests/designated-test-container.mjs).
 *
 *   npm test                                       the whole suite: the node suites, then `claude plugin test 50arms`
 *   npm test -- 50arms/tests/capture-screenshot.test.mjs      named files: .mjs files run under `node --test`, .tsx files under `claude plugin test`
 *
 * HOW THE SOURCE GETS IN. Nothing from this machine is mounted. The image holds the installed dependencies and the claude CLI; the
 * source is streamed in on stdin as a tar archive of a single `docker run --rm -i`, whose bootstrap unpacks it (CP-2). The copy is exactly the files git sees here
 * (tracked, plus untracked files that are not ignored, as they are on disk now), each tracked file with the mode the git index records.
 * A container-side write can never reach a host node_modules, and a host node_modules (Windows-native binaries) never goes in. The
 * container also gets a git repository whose HEAD is the copied tree: the delivery and publish suites clone it.
 *
 * HOW THE RUN IS ADMITTED (CP-192, DX-8553; DEC-3938 to DEC-3947). 50 Arms is one project spread over several repos on this machine, and the machine's one test box (`BOX_PLACES`) admits every test run of every one of
 * them, so none competes for the machine outside its queue. Before it builds the source archive or starts a container, this runner opens one connection to the box's entry for other repos' runs (scripts/lib/test-box-client.mjs),
 * naming this repo, its suite, its fixed memory room, the checkout's commit and tree, and the run's class, and waits for the grant, printing the box's wait lines. The container is then capped to the grant, pinned to the box's
 * core set, named on the box before it starts, and opens the box's hold before any test (scripts/test-container-hold.mjs). The connection stays open until the container has ended: the box takes the room back the moment it ends,
 * whoever ends it. When no box runs, the box refuses the run or takes its grant back, `npm test` exits RUN_NOT_MADE_EXIT (79) naming the cause and starts no container: there is no path that starts one without a grant.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { noVerdictLines } from "./lib/batch-check.mjs";
import { containerRunArgs } from "./lib/container-run-args.mjs";
import {
  BOX_DAEMON_PORT,
  BOX_PLACES,
  BoxError,
  awaitGrant,
  boxOfInspect,
  endRun,
  firstLineOf,
  openRun,
  registerContainer,
  runClassOf,
} from "./lib/test-box-client.mjs";
import { measureFilter } from "./lib/test-box-measure.mjs";
import { buildUstar } from "./lib/ustar.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The most `git ls-files` output the collector accepts: a checkout lists far fewer paths than this. */
const GIT_OUTPUT_MAX_BYTES = 256 * 1024 * 1024;
/** The `node` user of the official node image, which Dockerfile.test runs the suite as. */
const TEST_USER = { uid: 1000, gid: 1000 };
/** Git for Windows rewrites arguments that look like POSIX paths; every path handed to docker here is a container path. */
const DOCKER_ENV = { ...process.env, MSYS_NO_PATHCONV: "1", MSYS2_ARG_CONV_EXCL: "*" };

/**
 * CP-2: the container name, set the moment before `docker run` is spawned. `docker run --rm` has the daemon remove the container when it
 * stops, however this process ends. What it cannot cover is the window inside `docker run` itself, which creates the container, attaches,
 * then starts it: a CLI killed in that window leaves a `Created` container that --rm never removes. A graceful end (exit, die(), SIGINT,
 * SIGTERM) removes it here, best effort and harmless once --rm already has. A HARD kill (SIGKILL, a Windows process-tree kill) in that
 * window runs no code, so no runner can close it: the backstop is the dashboard repo's `make sweep-docker`, which removes a container that is not
 * running once it has been idle past its window (60 minutes by default), a `Created` one by its creation time.
 */
let containerName;
/** CP-192: the run's connection to the test box, open from the ask to the end of the run. Whatever ends this process ends it (the exit handler below), so the box takes the room back with the container. */
let connection;
process.on("exit", () => {
  if (containerName) spawnSync("docker", ["rm", "-f", containerName], { stdio: "ignore", env: DOCKER_ENV });
  connection?.destroy();
});

/**
 * CP-193: the exit code of a run that could not be made (no Docker, no box, a box that refuses or has no entry, an image, copy or container that could not be made): it
 * judged nothing, and it is the delivery runner's check-fault code (`BATTERY_FAULT_EXIT`), so a batch check that runs `npm test` passes it straight through as "no verdict".
 * A run that started and failed ends with its own status, never this one.
 */
export const RUN_NOT_MADE_EXIT = 79;
/** A bad invocation (a test path outside the repo): the caller's mistake, no fault of the machine. */
const USAGE_EXIT = 64;

const die = (message, code = RUN_NOT_MADE_EXIT) => {
  if (code === RUN_NOT_MADE_EXIT) process.stdout.write(noVerdictLines(`test-in-container: ${message}`)); // the delivery runner's no-verdict line, which survives make (CP-260)
  console.error(`test-in-container: ${message}`);
  process.exit(code);
};

function docker(dockerArgs, options = {}) {
  const r = spawnSync("docker", dockerArgs, { encoding: "utf8", env: DOCKER_ENV, ...options });
  if (r.error) die(`could not run docker (${r.error.message}). Tests run only inside the test container, which needs Docker.`);
  return r;
}

function git(gitArgs, env = process.env) {
  const r = spawnSync("git", gitArgs, { cwd: ROOT, encoding: "buffer", maxBuffer: GIT_OUTPUT_MAX_BYTES, env });
  if (r.error || r.status !== 0) die(`git ${gitArgs.join(" ")} failed: ${r.error?.message ?? r.stderr.toString()}`);
  return r.stdout.toString("utf8");
}

/** The files git sees in this checkout, as path -> mode: tracked modes from the index, untracked as plain files. */
function gitVisibleFiles() {
  const files = new Map();
  for (const entry of git(["ls-files", "-s", "-z"]).split("\0").filter(Boolean)) {
    const [meta, path] = entry.split("\t");
    const mode = meta.split(" ")[0];
    if (mode === "120000" || mode === "160000") die(`${path} is a ${mode === "120000" ? "symlink" : "submodule"}; the test copy carries regular files only`);
    files.set(path, mode === "100755" ? 0o755 : 0o644);
  }
  for (const path of git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean)) {
    if (!files.has(path)) files.set(path, 0o644);
  }
  return files;
}

function collectSource() {
  const entries = [];
  for (const [path, mode] of gitVisibleFiles()) {
    let stat;
    try {
      stat = statSync(join(ROOT, path));
    } catch (e) {
      if (e.code === "ENOENT") continue; // tracked but deleted in this working tree: the test copy is the tree as it is on disk
      throw e;
    }
    if (stat.isFile()) entries.push({ path, mode, content: readFileSync(join(ROOT, path)), mtime: stat.mtimeMs / 1000 });
  }
  return entries;
}

/**
 * Builds the test image (a no-op from cache when its inputs did not change) and returns its tag. The tag is a hash of everything the
 * image is built from, so two worktrees with different lockfiles or CLI pins never share, or overwrite, one tag between this build
 * and the `docker create`.
 */
function buildImage() {
  const claudeVersion = readFileSync(join(ROOT, ".claude-code-version"), "utf8").trim();
  const hash = createHash("sha256").update(`claude${claudeVersion}\0`);
  for (const file of ["Dockerfile.test", "package.json", "package-lock.json"]) hash.update(readFileSync(join(ROOT, file))).update("\0");
  const image = `claude-plugins-test:${hash.digest("hex").slice(0, 16)}`;
  console.error(`test-in-container: building the test image ${image} (cached when its inputs did not change)`);
  const r = docker(["build", "-q", "-f", "Dockerfile.test", "--build-arg", `CLAUDE_CODE_VERSION=${claudeVersion}`, "-t", image, "."], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (r.status !== 0) die("the test image failed to build (see the error above)");
  return image;
}

/**
 * The test files named on the command line, as repo-relative POSIX paths: backslashes become slashes and a leading `./` goes, so a path
 * pasted from Windows names the same file the container copy holds. An absolute path or one that climbs out of the repo names nothing there.
 */
function normalizeTestPaths(args) {
  return args.map((arg) => {
    const path = arg.replaceAll("\\", "/").replace(/^(\.\/)+/, "");
    if (path.startsWith("/") || /^[A-Za-z]:/.test(path) || path.split("/").includes("..")) die(`${arg} is not a path inside this repo; name test files relative to the repo root`, USAGE_EXIT);
    return path;
  });
}

/**
 * CP-192: what the box's ledger row names of this run. The commit is HEAD's; the tree is the tree of the files the container will hold (what `git add -A` stages: tracked files as they are on disk, untracked files that are not
 * ignored), which is HEAD's own when the checkout is clean. It is computed in a scratch index, so the checkout's own is never touched. The card is the one `card/<id>` names, else null.
 */
function runSubject() {
  const commit = git(["rev-parse", "HEAD"]).trim();
  const scratch = mkdtempSync(join(tmpdir(), "claude-plugins-test-tree-"));
  let tree;
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(scratch, "index") };
    git(["read-tree", "HEAD"], env);
    git(["add", "-A"], env);
    tree = git(["write-tree"], env).trim();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const card = /^card\/([A-Za-z]+-\d+)$/.exec(git(["rev-parse", "--abbrev-ref", "HEAD"]).trim())?.[1] ?? null;
  return { commit, tree, card, checkout: ROOT.replaceAll("\\", "/") };
}

/** The test box to ask, its port, its network and its address for the run's container read in one `docker inspect`, so all three name the same box. No box running, or none publishing the port, names its cause and ends the run: nothing is started without the box's grant (DEC-3947). */
function runningBox() {
  const names = BOX_PLACES.map(({ name }) => name);
  const r = docker(["inspect", "--type", "container", ...names]);
  // docker exits 1 when any one of the names is missing, and still prints the containers it found; a docker that cannot start (a context it does not know) prints nothing.
  const box = boxOfInspect(r.stdout.trim() || "[]");
  if (box === null || !box.running || box.port === null) {
    const why = box?.running ? `publishes no loopback port for ${BOX_DAEMON_PORT}` : `is not running (${box ? "it is stopped" : r.stderr.trim() || `docker inspect exited ${r.status}`})`;
    die(
      `no test box: the container ${box?.name ?? names.join(" or ")} ${why}. Every test run of this project is admitted by the machine's one test box, so no container was started. The box is made and repaired by the delivery runner and by any test run in the danxbot repo.`,
    );
  }
  return box;
}

/** What the box's `status` line says about the run's wait, for the person waiting. */
function waitWords(status) {
  const wait = status.wait?.unavailable ? ` (${status.wait.unavailable})` : status.wait?.seconds !== undefined ? ` (about ${status.wait.seconds}s)` : "";
  return `${status.s}${wait}`;
}

/** Asks the box for this run's room and waits for the grant, printing every line it says while the run waits. A refusal, or no box, ends the run before anything is built or started. */
async function admit() {
  let runClass;
  try {
    runClass = runClassOf(process.env);
  } catch (e) {
    if (e instanceof BoxError) die(e.message);
    throw e;
  }
  const box = runningBox();
  const runId = randomUUID();
  try {
    connection = await openRun({ host: "127.0.0.1", port: box.port, runId, first: firstLineOf({ runClass, ...runSubject() }) });
    console.error(`test-in-container: asking the test box for room (run ${runId}, class ${runClass})`);
    const grant = await awaitGrant(connection, (status) => console.error(`test-in-container: test box: ${waitWords(status)}`));
    console.error(`test-in-container: the test box granted ${grant.memoryMib} MiB after ${grant.queuedSeconds}s queued`);
    return { runId, grant, box };
  } catch (e) {
    if (e instanceof BoxError) die(e.message);
    throw e;
  }
}

/** The one `docker run` of the run, once the box has granted it room and taken the container's name; ends the process with the container's exit code after the box has the run's end line. */
function startContainer({ name, image, testFiles, grant, runId, box, archive }) {
  // CP-2: one `docker run --rm -i`; the archive goes in on stdin, so the only window left is inside `docker run` itself (see containerName above).
  containerName = name;
  const run = spawn("docker", containerRunArgs(name, image, testFiles, grant, runId, box), { env: DOCKER_ENV, stdio: ["pipe", "pipe", "inherit"] });
  stopRun = (signal) => run.kill(signal);
  // The container's last line is its own measure of the run (scripts/test-container-hold.mjs); everything else is the tests' output.
  const output = measureFilter((text) => process.stdout.write(text));
  run.stdout.setEncoding("utf8");
  run.stdout.on("data", (text) => output.write(text));
  run.on("error", (e) => die(`docker run failed: ${e.message}`));
  run.stdin.on("error", () => {}); // a container that exits early surfaces through its exit code below
  run.stdin.end(archive);
  run.on("close", async (status) => {
    output.end();
    ended = true;
    const exitCode = status ?? 1;
    const { peakMemoryMib = null, oomKills = null } = output.measure() ?? {};
    const outcome = await endRun(connection, { exitCode, peakMemoryMib, oomKills });
    // The test result stands whatever the box did with the run's row, but a row it could not take is said, never silent.
    if (outcome === null || outcome.t === "unrecorded") console.error(`test-in-container: the test box did not record this run${outcome?.why ? ` (${outcome.why})` : ""}; the test result above stands`);
    process.exit(exitCode);
  });
}

/** The run's `docker run`, to signal on SIGINT and SIGTERM once it exists. */
let stopRun = () => {};
/** True once the container has ended: the box's connection then ends with the run, which is no loss. */
let ended = false;

async function main() {
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
    process.on(signal, () => {
      stopRun(signal);
      process.exit(code); // the exit handler removes the container and ends the box's connection
    });
  }
  const testFiles = normalizeTestPaths(process.argv.slice(2));
  const { runId, grant, box } = await admit();
  // The box takes the room back when the connection ends, so a connection that ends before the container does stops the run, loudly.
  connection.closed.then(() => {
    if (ended) return;
    console.error("test-in-container: the test box ended this run's connection, so its grant is gone: stopping the container");
    stopRun("SIGTERM");
    process.stdout.write(noVerdictLines("the test box ended this run's connection, so its grant is gone"));
    process.exit(RUN_NOT_MADE_EXIT); // the exit handler removes the container
  });
  const image = buildImage();
  // The archive is built BEFORE the container exists, so a failure collecting it has no container to leak.
  const archive = buildUstar(collectSource(), TEST_USER);
  const name = `claude-plugins-test-${process.pid}-${Date.now()}`;
  // DEC-3944: the box knows the container's name before the container exists; its hold answers only that name.
  try {
    await registerContainer(connection, name);
  } catch (e) {
    if (e instanceof BoxError) die(e.message);
    throw e;
  }
  startContainer({ name, image, testFiles, grant, runId, box, archive });
}

main();
