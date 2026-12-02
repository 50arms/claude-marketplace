// CP-192: a stand-in for the machine's test box, speaking the wire of its entry for other repos' runs as danxbot's `topic.testing` writes it (DX-8553): `POST /external-runs/:runId` (a run's connection) and
// `GET /external-runs/:runId/hold?container=<name>` (a container's hold). Not a test file: the tests of the runner, the client and the container's hold drive their code against it.
import http from "node:http";

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Starts a fake box on a loopback port. `behavior` is what it does with a run: `grant` (a status line, then the grant), `wait` (a status line, never a grant), `refuse` (a refusal at once) or `old` (404: a box from before the entry). `holdEndsWithHeld` makes a hold's answer end in the same write as its `held` line, as a grant that ended just before the hold opened does.
 * Answers `{port, runs, endGrant(runId), close()}`; `runs` is by run id: `{first, container, grantLive, end, cancelled, holds, response}` as the run has gone so far.
 */
export async function fakeBox({ behavior = "grant", holdEndsWithHeld = false, grant = { memoryMib: 3000, queuedSeconds: 1.5, cpuset: "0-3" } } = {}) {
  const runs = new Map();
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://box");
    const hold = /^\/external-runs\/([^/]+)\/hold$/.exec(url.pathname);
    const run = /^\/external-runs\/([^/]+)$/.exec(url.pathname);
    if (behavior === "old" || (!hold && !run)) {
      res.writeHead(404).end("no such route");
      return;
    }
    if (hold && req.method === "GET") return answerHold(hold[1], url.searchParams.get("container"), res);
    if (run && req.method === "POST") return answerRun(run[1], req, res);
    res.writeHead(405).end("method not allowed");
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  const line = (res, value) => res.write(`${JSON.stringify(value)}\n`);

  function answerHold(runId, container, res) {
    const state = runs.get(runId);
    const reason = !state ? "holds no grant here: it never asked" : !state.grantLive ? "has no live grant" : state.container !== container ? "that is not the container the run registered" : null;
    if (reason !== null) {
      res.writeHead(409).end(`test box: external run ${runId} ${reason}`);
      return;
    }
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    if (holdEndsWithHeld) {
      res.end(`${JSON.stringify({ t: "held" })}
`);
      return;
    }
    line(res, { t: "held" });
    state.holds.push(res);
  }

  function answerRun(runId, req, res) {
    if (!RUN_ID.test(runId)) {
      res.writeHead(400).end("not an external run id");
      return;
    }
    const state = { first: null, container: null, grantLive: false, end: null, cancelled: false, holds: [], response: res };
    runs.set(runId, state);
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.flushHeaders();
    let pending = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      pending += chunk;
      let at;
      while ((at = pending.indexOf("\n")) !== -1) {
        const text = pending.slice(0, at);
        pending = pending.slice(at + 1);
        if (text.trim() !== "") onLine(JSON.parse(text));
      }
    });
    req.on("close", () => {
      if (state.end === null) state.cancelled = true;
      state.grantLive = false;
      for (const held of state.holds) held.end();
    });
    function onLine(value) {
      if (state.first === null) {
        state.first = value;
        line(res, { t: "status", s: "queued behind 1 run", wait: { seconds: 12 } });
        if (behavior === "refuse") {
          line(res, { t: "refused", s: "the test box is stopping and takes no new run", reason: "box-stopping" });
          res.end();
        } else if (behavior === "grant") {
          state.grantLive = true;
          line(res, { t: "granted", ...grant });
        }
      } else if (value.container !== undefined) {
        state.container = value.container;
        line(res, { t: "registered" });
      } else if (value.end !== undefined) {
        state.end = value.end;
        state.grantLive = false;
        line(res, { t: "recorded", outcome: { t: "deferred" } });
        res.end();
      }
    }
  }

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    runs,
    /** The box takes the run's grant back: its connection and every hold on it end. */
    endGrant(runId) {
      const state = runs.get(runId);
      state.grantLive = false;
      state.response.end();
      for (const held of state.holds) held.end();
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** The one run a fake box saw, once it has seen one (polls up to `ms`). */
export async function theRun(box, ms = 10_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const [entry] = box.runs.entries();
    if (entry && entry[1].first !== null) return { id: entry[0], state: entry[1] };
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("the fake box saw no run");
}

/** Waits until `ready()` holds (polls up to `ms`), else throws naming `what`. */
export async function until(what, ready, ms = 10_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
}
