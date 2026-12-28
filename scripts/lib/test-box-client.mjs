/**
 * CP-192 (DX-8553; DEC-3938, DEC-3941 to DEC-3947): this repo's client of the machine's one test box (a daemon of the danxbot repo, `BOX_PLACES`), which admits every test run of every repo of the project so none competes for the
 * machine outside its queue (dan, DEC-3916). This repo keeps its own test image and starts its own container per run (DEC-3938); what it takes from the box is admission and a size. The wire is written on danxbot's docs page `topic.testing`
 * ("Another repo's test run asks the box through its own entry"); this file is its client, no shared package (DEC-3946), so a difference between it and the box is caught by the exact version check on the first run.
 *
 * One run is one connection, `POST /external-runs/:runId`, kept open for the run's whole life: the grant lasts as long as it does. The container's side, `GET /external-runs/:runId/hold`, is `openHold`, which `scripts/test-container-hold.mjs` runs
 * before any test. Plain JavaScript on node's own modules only: the host side runs under bare node on Windows, the container side under the image's node.
 */
import http from "node:http";

/** The version of the box's entry for other repos' runs (`EXTERNAL_RUN_PROTOCOL_VERSION` in danxbot's `src/test-slot/protocol.mjs`): checked exactly by the box, never moved with its other versions (DEC-3945). */
export const EXTERNAL_RUN_PROTOCOL_VERSION = 1;
/**
 * CP-429: the names the box's container can have, each with the network that box and its runs' containers share (`BOX_NAME` and `TEST_NETWORK` of danxbot's `src/test-slot`), the preferred first. The box moves from the second pair to the
 * first while runs go on (DX-12293); CP-430 removes the second once it has moved.
 */
export const BOX_PLACES = Object.freeze([
  Object.freeze({ name: "50arms-test-runner", network: "50arms-test-net" }),
  Object.freeze({ name: "danxbot-test-runner", network: "danxbot-test-net" }),
]);
/** The port the box's daemon answers on inside its container (`DAEMON_PORT` of danxbot's `src/test-slot`). */
export const BOX_DAEMON_PORT = 7358;
/** The two variables the runner gives its container: where the box is and which run's hold to open. */
export const BOX_HOST_ENV = "TEST_BOX_HOST";
export const BOX_RUN_ID_ENV = "TEST_BOX_RUN_ID";
/** The one command this repo's tests run through, named by every refusal. */
export const TEST_COMMAND = "npm test [-- <test files>]";

/** The class of the delivery runner's check (`BATTERY_POOL_CLASS`), the first in the box's queue, which the delivery runner names in `POOL_CLASS_ENV` and an agent's shell never asks (DEC-3906, DEC-4350). */
export const BATTERY_CLASS = "lander-battery";
export const BUILDER_CLASS = "builder";
export const POOL_CLASS_ENV = "DANXBOT_TEST_POOL_CLASS";
/** The variables that name an agent's shell: a session's and a dispatched agent's (`AGENT_SHELL_ENV_NAMES` of danxbot's `src/test-pool/agent-shell.mjs`). */
export const AGENT_SHELL_ENV_NAMES = Object.freeze(["CLAUDE_CODE_SESSION_ID", "DANX_AGENT_TOKEN"]);

/**
 * This repo's one suite as the box knows it (DEC-3942): its connected name, its name, the fixed memory room every run of it asks, and the cores it records. The room is never learned and never run again by the box, so it is set from a measured
 * whole-suite run's peak and changed only from another one. 5632 is JOB-CP-388's: on 2026-12-17 passing whole-suite runs peaked between 4116 and 4487 MiB under a 4608 grant, and one needed more than the 4608: the kernel killed two
 * test processes, and their files ended "without a report". It is that 4608 plus about 22 percent, since a run that was cut off shows no true peak.
 */
export const SUITE = Object.freeze({ repo: "claude-plugins", suite: "plugin", memoryMib: 5632, cores: 4 });

/** An error whose message is the whole account for the person running `npm test`: no box, a refusal, a connection that ended. */
export class BoxError extends Error {}

/**
 * The class this run queues in: `lander-battery` when the environment names it (the delivery runner's check), else `builder`. A run whose environment names an agent's shell and the batch check class is refused before it asks, as the box's own
 * client refuses it (DEC-3906): such a run would jump every builder's place in the one queue.
 */
export function runClassOf(env) {
  if ((env[POOL_CLASS_ENV] ?? "") !== BATTERY_CLASS) return BUILDER_CLASS;
  const named = AGENT_SHELL_ENV_NAMES.filter((name) => (env[name] ?? "") !== "");
  if (named.length > 0)
    throw new BoxError(
      `refused: this shell is an agent's (${named.join(" and ")} ${named.length === 1 ? "is" : "are"} set) and ${POOL_CLASS_ENV} asks the batch check's class (${BATTERY_CLASS}), which only the delivery runner queues in: an agent that asked it would jump every builder's place in the test box's queue. A builder's run names no class.`,
    );
  return BATTERY_CLASS;
}

/** The first line of a run's connection (`checkExternalRunLine` on the box). `card` is a card id or null. */
export function firstLineOf({ runClass, card, commit, tree, checkout }) {
  return {
    protocol: EXTERNAL_RUN_PROTOCOL_VERSION,
    repo: SUITE.repo,
    suite: SUITE.suite,
    card,
    commit,
    tree,
    checkout,
    memoryMib: SUITE.memoryMib,
    cores: SUITE.cores,
    class: runClass,
  };
}

/** The path of a run's connection (`POST`); the id is a lower-case UUID. */
export function externalRunRoute(runId) {
  return `/external-runs/${runId}`;
}

/** The path of the hold a registered container opens (`GET`). */
export function externalHoldRoute(runId, container) {
  return `${externalRunRoute(runId)}/hold?container=${encodeURIComponent(container)}`;
}

/** The length of the id docker gives every container as a name on its networks. */
const DOCKER_SHORT_ID_LENGTH = 12;

/**
 * The box as one `docker inspect` of every name in `BOX_PLACES` answered it, or null when no container has one of them: the first that runs, in that order, else the first there is. `port` is the loopback port it publishes its daemon on
 * (null when it runs without one), `network` the network a run's container joins to reach it, and `hostInContainer` where that container finds this same box there. That address is the box's
 * container id, never its name: a box being replaced is renamed and keeps the runs it granted until they end, while its name goes to the new box, which answers 409 for a run it never granted.
 */
export function boxOfInspect(dockerInspectOutput) {
  const containers = JSON.parse(dockerInspectOutput);
  const found = BOX_PLACES.flatMap((place) => containers.filter(({ Name }) => Name === `/${place.name}`).map((container) => ({ ...place, container })));
  const box = found.find(({ container }) => container.State.Running) ?? found[0];
  if (box === undefined) return null;
  const { name, network, container } = box;
  const published = (container.NetworkSettings.Ports?.[`${BOX_DAEMON_PORT}/tcp`] ?? []).find((binding) => binding.HostIp === "127.0.0.1");
  return {
    name,
    network,
    running: container.State.Running,
    port: published === undefined ? null : Number(published.HostPort),
    hostInContainer: `${container.Id.slice(0, DOCKER_SHORT_ID_LENGTH)}:${BOX_DAEMON_PORT}`,
  };
}

/** What the box answered a request that is no run's connection: the cause named for the person running the tests. */
function refusalOfStatus(status, body) {
  const said = body.trim().slice(0, 400);
  return `the test box answered ${status}${said === "" ? "" : `: ${said}`}`;
}

/** The lines of a response as they arrive: `onLine(parsed)` for each, `onEnd()` once when the response ends, errors included. A line that is no JSON arrives as `{t: "malformed", line}`. */
function readLines(res, onLine, onEnd) {
  res.setEncoding("utf8");
  let pending = "";
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    onEnd();
  };
  res.on("data", (chunk) => {
    pending += chunk;
    let at;
    while ((at = pending.indexOf("\n")) !== -1) {
      const line = pending.slice(0, at);
      pending = pending.slice(at + 1);
      if (line.trim() === "") continue;
      try {
        onLine(JSON.parse(line));
      } catch {
        onLine({ t: "malformed", line });
      }
    }
  });
  res.on("end", end);
  res.on("close", end);
  res.on("error", end);
}

/**
 * One request to the box over its published port (or its name on the network): the request, and the response once the box answers it. A POST is a connection kept open, and the box answers it only once it has read its first line, so `first` is
 * written with the request. Rejects with a `BoxError` naming the cause when no box answers.
 */
function request({ host, port, method, path, first }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path, headers: method === "POST" ? { "content-type": "application/x-ndjson" } : {} });
    req.on("socket", (socket) => socket.setKeepAlive(true, 30_000));
    req.on("response", (res) => resolve({ req, res }));
    // after the response the stream's own end carries a connection that breaks (`readLines`); a rejection then settles nothing
    req.on("error", (error) => reject(new BoxError(`no test box answers at ${host}:${port} (${error.code ?? error.message}): ${error.message}`)));
    if (method === "POST") req.write(`${JSON.stringify(first)}\n`);
    else req.end();
  });
}

async function bodyOf(res) {
  res.setEncoding("utf8");
  let body = "";
  for await (const chunk of res) body += chunk;
  return body;
}

/** One run's open connection: the box's lines in order (`next`), what to send it, and `closed`, which settles when the box's answer ends. */
export class RunConnection {
  #req;
  #queue = [];
  #waiter = null;
  #ended = false;

  constructor(req, res) {
    this.#req = req;
    this.closed = new Promise((resolve) => {
      readLines(
        res,
        (line) => {
          if (this.#waiter) {
            const waiter = this.#waiter;
            this.#waiter = null;
            waiter(line);
          } else this.#queue.push(line);
        },
        () => {
          this.#ended = true;
          if (this.#waiter) this.#waiter(null);
          this.#waiter = null;
          resolve();
        },
      );
    });
  }

  /** The next line the box sent, or null once its answer ended with none left. */
  next() {
    if (this.#queue.length > 0) return Promise.resolve(this.#queue.shift());
    if (this.#ended) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.#waiter = resolve;
    });
  }

  send(line) {
    this.#req.write(`${JSON.stringify(line)}\n`);
  }

  /** Ends the connection at once, whatever the box has not said: the grant goes back the moment it ends. */
  destroy() {
    this.#req.destroy();
  }
}

/** Opens the run's connection with its first line. Rejects with a `BoxError` when no box answers or the box's answer is no stream (a card container's daemon: 409; a bad line: 400). */
export async function openRun({ host, port, runId, first }) {
  const { req, res } = await request({ host, port, method: "POST", path: externalRunRoute(runId), first });
  if (res.statusCode !== 200) {
    const body = await bodyOf(res);
    req.destroy();
    throw new BoxError(refusalOfStatus(res.statusCode, body));
  }
  return new RunConnection(req, res);
}

/**
 * Reads the run's lines until the grant. `onStatus(line)` hears each `status` line while the run waits. Resolves with the `granted` line (`{memoryMib, queuedSeconds, cpuset}`); rejects with a `BoxError`
 * naming why when the box refuses the run, ends its connection first, or says anything else.
 */
export async function awaitGrant(connection, onStatus) {
  for (;;) {
    const line = await connection.next();
    if (line === null) throw new BoxError("the test box ended its connection before it granted the run; no container was started");
    if (line.t === "status") onStatus(line);
    else if (line.t === "granted") return line;
    else if (line.t === "refused") throw new BoxError(`the test box refused the run${line.reason ? ` (${line.reason})` : ""}: ${line.s}`);
    else throw new BoxError(`the test box sent a line this client does not know: ${JSON.stringify(line).slice(0, 300)}`);
  }
}

/** Tells the box the container's name and waits for it to take it; the container starts only after this resolves. */
export async function registerContainer(connection, container) {
  connection.send({ container });
  // A wait-status line the box sent right behind the grant can still be in flight: it is not the answer, so it is skipped.
  let line = await connection.next();
  while (line?.t === "status") line = await connection.next();
  if (line?.t === "registered") return;
  if (line?.t === "refused") throw new BoxError(`the test box refused the container ${container}${line.reason ? ` (${line.reason})` : ""}: ${line.s}`);
  throw new BoxError(line === null ? "the test box ended its connection before it took the container's name" : `the test box answered the container's name with ${JSON.stringify(line).slice(0, 300)}`);
}

/**
 * Sends the run's end line and waits for the box to record it. Resolves with the outcome the box named (`deferred` or `unrecorded`), or null when it ended its connection with none; the test result stands either way, so the caller reports
 * an outcome that is not recorded and never changes its exit code for it.
 */
export async function endRun(connection, end) {
  connection.send({ end });
  for (;;) {
    const line = await connection.next();
    if (line === null) return null;
    if (line.t === "recorded") return line.outcome ?? null;
  }
}

/** A hold: the box's answer to a container's `GET .../hold`, held open for the run. `closed` settles when the box ends it (its grant ended). */
export class Hold {
  constructor(req, closed) {
    this.req = req;
    this.closed = closed;
  }

  destroy() {
    this.req.destroy();
  }
}

/**
 * The hold a run's container opens before any test (DEC-3944): answered `held` only while the run's grant is live and `container` is the name it registered. Resolves with the open `Hold`; rejects with a `BoxError` naming the box's reason when
 * the box answers anything else or no box answers. The response is read from its first byte by one reader, so a grant the box ends right behind its `held` line still settles `closed` (a second reader attached after the first line would miss an end that arrived with it).
 */
export async function openHold({ host, port, runId, container }) {
  const { req, res } = await request({ host, port, method: "GET", path: externalHoldRoute(runId, container) });
  if (res.statusCode !== 200) {
    const body = await bodyOf(res);
    req.destroy();
    throw new BoxError(refusalOfStatus(res.statusCode, body));
  }
  let firstSeen;
  const first = new Promise((resolve) => {
    firstSeen = resolve;
  });
  const closed = new Promise((resolve) =>
    readLines(
      res,
      (line) => firstSeen(line),
      () => {
        firstSeen(null);
        resolve();
      },
    ),
  );
  const line = await first;
  if (line?.t !== "held") {
    req.destroy();
    const said = line === null ? "" : (line.t === "malformed" ? line.line : JSON.stringify(line)).trim().slice(0, 300);
    throw new BoxError(`the test box did not hold the run: ${said || "it ended the answer with no line"}`);
  }
  return new Hold(req, closed);
}
