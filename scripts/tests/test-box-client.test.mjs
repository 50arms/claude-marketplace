import "../../50arms/tests/designated-test-container.mjs";
// CP-192 (DX-8553): this repo's client of the test box's entry for other repos' runs, against a stand-in box that speaks the wire as danxbot's `topic.testing` writes it.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  AGENT_SHELL_ENV_NAMES,
  BATTERY_CLASS,
  BoxError,
  EXTERNAL_RUN_PROTOCOL_VERSION,
  SUITE,
  awaitGrant,
  boxOfInspect,
  endRun,
  externalHoldRoute,
  firstLineOf,
  openHold,
  openRun,
  registerContainer,
  runClassOf,
} from "../lib/test-box-client.mjs";
import { fakeBox, theRun, until } from "./fake-test-box.mjs";

const SUBJECT = { runClass: "builder", card: "CP-192", commit: "a".repeat(40), tree: "b".repeat(40), checkout: "C:/work/claude-plugins" };

async function withBox(t, options) {
  const box = await fakeBox(options);
  t.after(() => box.close());
  return box;
}

test("a run with no batch-check-class variable queues as a builder's", () => {
  assert.equal(runClassOf({}), "builder");
  assert.equal(runClassOf({ DANXBOT_TEST_POOL_CLASS: "builder" }), "builder");
  assert.equal(runClassOf({ CLAUDE_CODE_SESSION_ID: "s", DANX_AGENT_TOKEN: "t" }), "builder");
});

test("the delivery runner's class is taken from an environment that names no agent's shell", () => {
  assert.equal(runClassOf({ DANXBOT_TEST_POOL_CLASS: BATTERY_CLASS }), BATTERY_CLASS);
  assert.equal(runClassOf({ DANXBOT_TEST_POOL_CLASS: BATTERY_CLASS, CLAUDE_CODE_SESSION_ID: "", DANX_AGENT_TOKEN: "" }), BATTERY_CLASS);
});

for (const name of AGENT_SHELL_ENV_NAMES) {
  test(`the batch check class from an agent's shell (${name} set) is refused, naming the variable`, () => {
    assert.throws(() => runClassOf({ DANXBOT_TEST_POOL_CLASS: BATTERY_CLASS, [name]: "x" }), (error) => error instanceof BoxError && error.message.includes(name) && error.message.includes("refused"));
  });
}

test("the first line names this repo, its suite, its fixed room, the subject and the entry's own version", () => {
  assert.deepEqual(firstLineOf(SUBJECT), {
    protocol: EXTERNAL_RUN_PROTOCOL_VERSION,
    repo: "claude-plugins",
    suite: SUITE.suite,
    card: "CP-192",
    commit: SUBJECT.commit,
    tree: SUBJECT.tree,
    checkout: SUBJECT.checkout,
    memoryMib: SUITE.memoryMib,
    cores: SUITE.cores,
    class: "builder",
  });
  assert.equal(EXTERNAL_RUN_PROTOCOL_VERSION, 1);
});

const NEW_BOX = { name: "50arms-test-runner", network: "50arms-test-net", id: "2ae6045bf082" };
const OLD_BOX = { name: "danxbot-test-runner", network: "danxbot-test-net", id: "1fd5f34ae971" };
const PUBLISHED = { "7358/tcp": [{ HostIp: "127.0.0.1", HostPort: "49153" }] };
const inspected = ({ name, id }, { Running = true, Ports = PUBLISHED } = {}) => ({ Id: id.padEnd(64, "0"), Name: `/${name}`, State: { Running }, NetworkSettings: { Ports } });
const boxOf = (...containers) => boxOfInspect(JSON.stringify(containers));

for (const { name, network, id } of [NEW_BOX, OLD_BOX]) {
  test(`a box named ${name} is found with its loopback port, its network and its container id as the address its runs' containers find it at`, () => {
    assert.deepEqual(boxOf(inspected({ name, id })), { name, network, running: true, port: 49153, hostInContainer: `${id}:7358` });
  });
}

test("a box that publishes no loopback port has none", () => {
  assert.equal(boxOf(inspected(NEW_BOX, { Ports: { "7358/tcp": [{ HostIp: "0.0.0.0", HostPort: "49153" }] } })).port, null);
});

test("with a box under each name the new name's is taken, whatever order docker answers them in", () => {
  assert.equal(boxOf(inspected(OLD_BOX), inspected(NEW_BOX)).name, NEW_BOX.name);
  assert.equal(boxOf(inspected(NEW_BOX), inspected(OLD_BOX)).name, NEW_BOX.name);
});

test("a stopped box under the new name does not hide a running one under the old name", () => {
  const box = boxOf(inspected(NEW_BOX, { Running: false, Ports: {} }), inspected(OLD_BOX));
  assert.equal(box.name, OLD_BOX.name);
  assert.equal(box.network, OLD_BOX.network);
});

test("a box that is stopped is answered as not running", () => {
  assert.equal(boxOf(inspected(OLD_BOX, { Running: false, Ports: {} })).running, false);
});

test("no container of either name is no box", () => {
  assert.equal(boxOf(), null);
});

test("the hold's path carries the container's name, encoded", () => {
  assert.equal(externalHoldRoute("r", "a b"), "/external-runs/r/hold?container=a%20b");
});

test("a run is sent whole, hears the wait, and is granted the box's room and core set", async (t) => {
  const box = await withBox(t);
  const first = firstLineOf(SUBJECT);
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId: randomUUID(), first });
  const heard = [];
  const grant = await awaitGrant(connection, (status) => heard.push(status));
  assert.deepEqual(grant, { t: "granted", memoryMib: 3000, queuedSeconds: 1.5, cpuset: "0-3" });
  assert.equal(heard.length, 1);
  assert.equal(heard[0].s, "queued behind 1 run");
  assert.deepEqual((await theRun(box)).state.first, first);
  connection.destroy();
});

test("a refused run rejects with the box's reason and text", async (t) => {
  const box = await withBox(t, { behavior: "refuse" });
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId: randomUUID(), first: firstLineOf(SUBJECT) });
  await assert.rejects(
    awaitGrant(connection, () => {}),
    (error) => error instanceof BoxError && error.message.includes("box-stopping") && error.message.includes("takes no new run"),
  );
  connection.destroy();
});

test("a box that ends its answer before it grants rejects, saying no container was started", async (t) => {
  const box = await withBox(t, { behavior: "wait" });
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId: randomUUID(), first: firstLineOf(SUBJECT) });
  const granted = awaitGrant(connection, () => {});
  const { id } = await theRun(box);
  box.endGrant(id);
  await assert.rejects(granted, (error) => error instanceof BoxError && /before it granted/.test(error.message) && /no container was started/.test(error.message));
});

test("a box that answers 404 rejects naming the status and what it said, like any other refusal", async (t) => {
  const box = await withBox(t, { behavior: "not-found" });
  await assert.rejects(
    openRun({ host: "127.0.0.1", port: box.port, runId: randomUUID(), first: firstLineOf(SUBJECT) }),
    (error) => error instanceof BoxError && error.message === "the test box answered 404: no such route",
  );
});

test("no box listening rejects naming where it looked", async () => {
  const box = await fakeBox();
  const { port } = box;
  await box.close();
  await assert.rejects(
    openRun({ host: "127.0.0.1", port, runId: randomUUID(), first: firstLineOf(SUBJECT) }),
    (error) => error instanceof BoxError && error.message.includes(`127.0.0.1:${port}`),
  );
});

test("the container's name is registered, then the end line is recorded and the box's outcome returned", async (t) => {
  const box = await withBox(t);
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId: randomUUID(), first: firstLineOf(SUBJECT) });
  await awaitGrant(connection, () => {});
  await registerContainer(connection, "claude-plugins-test-1-2");
  const { state } = await theRun(box);
  assert.equal(state.container, "claude-plugins-test-1-2");
  const outcome = await endRun(connection, { exitCode: 0, peakMemoryMib: 1500, oomKills: 0 });
  assert.deepEqual(outcome, { t: "deferred" });
  assert.deepEqual(state.end, { exitCode: 0, peakMemoryMib: 1500, oomKills: 0 });
  connection.destroy();
});

test("a run whose connection is destroyed is a run the box saw leave, with its grant gone", async (t) => {
  const box = await withBox(t);
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId: randomUUID(), first: firstLineOf(SUBJECT) });
  await awaitGrant(connection, () => {});
  const { state } = await theRun(box);
  connection.destroy();
  await until("the box to see the connection leave", () => state.cancelled && !state.grantLive);
});

test("the hold opens only for the registered container, and closes when the grant ends", async (t) => {
  const box = await withBox(t);
  const runId = randomUUID();
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId, first: firstLineOf(SUBJECT) });
  await awaitGrant(connection, () => {});
  await assert.rejects(openHold({ host: "127.0.0.1", port: box.port, runId, container: "claude-plugins-test-1-2" }), (error) => error instanceof BoxError && error.message.includes("409") && error.message.includes("not the container"));
  await registerContainer(connection, "claude-plugins-test-1-2");
  await assert.rejects(openHold({ host: "127.0.0.1", port: box.port, runId, container: "someone-else" }), BoxError);
  const hold = await openHold({ host: "127.0.0.1", port: box.port, runId, container: "claude-plugins-test-1-2" });
  let closed = false;
  hold.closed.then(() => {
    closed = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(closed, false, "the hold stays open while the grant lives");
  box.endGrant(runId);
  await until("the hold to close", () => closed);
});

test("a hold the box ends in the same write as its held line still closes", async (t) => {
  const box = await withBox(t, { holdEndsWithHeld: true });
  const runId = randomUUID();
  const connection = await openRun({ host: "127.0.0.1", port: box.port, runId, first: firstLineOf(SUBJECT) });
  await awaitGrant(connection, () => {});
  await registerContainer(connection, "claude-plugins-test-1-2");
  const hold = await openHold({ host: "127.0.0.1", port: box.port, runId, container: "claude-plugins-test-1-2" });
  const outcome = await Promise.race([hold.closed.then(() => "closed"), new Promise((resolve) => setTimeout(() => resolve("still open"), 2000))]);
  assert.equal(outcome, "closed");
});

test("a hold for a run the box never saw is refused with its reason", async (t) => {
  const box = await withBox(t);
  await assert.rejects(openHold({ host: "127.0.0.1", port: box.port, runId: randomUUID(), container: "c" }), (error) => error instanceof BoxError && error.message.includes("409") && error.message.includes("never asked"));
});

test("a wait-status line still in flight behind the grant is skipped: the container's name is registered all the same", async () => {
  const lines = [{ t: "status", s: "holds 4608 MiB" }, { t: "registered" }];
  const sent = [];
  await registerContainer({ send: (m) => sent.push(m), next: async () => lines.shift() }, "claude-plugins-test-1-2");
  assert.deepEqual(sent, [{ container: "claude-plugins-test-1-2" }]);
  assert.equal(lines.length, 0);
});
