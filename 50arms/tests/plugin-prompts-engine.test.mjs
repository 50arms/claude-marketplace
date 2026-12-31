import "./designated-test-container.mjs";
// CP-290, CP-379, CP-383: what the model has read at each of its calls once the plugin submitted a prompt, in the real engine: the `claude` CLI runs this plugin headless, a scripted model answers it and a stand-in serves the plugin's 50 Arms reads.
// The plugin test runner cannot show this: it has no queue, and tells a hook nothing of a prompt submitted with `wait: false`.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("..", import.meta.url));
const SERVER = fileURLToPath(new URL("./fixtures/stand-in-platform-server.mjs", import.meta.url));
const MANTRA = "THE MANTRA TEXT";
const UPDATE_ORDER = "THE ORDER TO COMPACT FOR THE UPDATE";
const TIMEOUT_MS = 120_000;

const until = async (what, isDone, limitMs = TIMEOUT_MS / 3) => {
  for (const startedAt = Date.now(); !isDone(); ) {
    if (Date.now() - startedAt > limitMs) throw new Error(`never happened: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const count = (text, part) => text.split(part).length - 1;

// one model answer, as the Messages API streams it: a Bash call or a text
function streamAnswer(res, { command, background, text }) {
  const block = command === undefined ? { type: "text", text: "" } : { type: "tool_use", id: `toolu_${randomUUID()}`, name: "Bash", input: {} };
  const input = { command, description: "a step", ...(background ? { run_in_background: true } : {}) };
  const delta = command === undefined ? { type: "text_delta", text } : { type: "input_json_delta", partial_json: JSON.stringify(input) };
  const events = [
    { type: "message_start", message: { id: `msg_${randomUUID()}`, type: "message", role: "assistant", model: "claude-haiku-5-5", content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: block },
    { type: "content_block_delta", index: 0, delta },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: command === undefined ? "end_turn" : "tool_use" }, usage: { output_tokens: 5 } },
    { type: "message_stop" },
  ];
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
}

let dir;
let close;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "engine-session-"));
  close = [];
});
afterEach(async () => {
  for (const step of close) await step();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

// A headless session of the engine with this plugin, holding a card. `answer(body)` scripts the model: the request's body in, what the model says out. `isBehind`: a desktop session whose versions are below the floor; its
// install is stood in for, and once `refuseStream` is called the event stream refuses its server. `hasRealWaits`: a wait for events lasts as long as the plugin asks.
async function startSession(answer, { isBehind = false, hasRealWaits = false } = {}) {
  const sessionId = randomUUID();
  const at = (...parts) => path.join(dir, ...parts);
  for (const folder of ["cwd", "config", "replies", "home/.config/danxbot/plan-sessions"]) mkdirSync(at(folder), { recursive: true });
  writeFileSync(at("home/.config/danxbot/plan-sessions", `${sessionId}.json`), "{}");
  cpSync(PLUGIN, at("plugin"), { recursive: true, filter: (from) => !from.startsWith(path.join(PLUGIN, "tests")) });
  if (isBehind) writeFileSync(at("plugin/scripts/update-for-restart.mjs"), `console.log(${JSON.stringify(JSON.stringify({ step: "update", ok: true, detail: "stood in", installed: { platform_mcp: "0.1.2", plugin: "skipped" } }))});\n`);
  const manifestPath = at("plugin/.claude-plugin/plugin.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.mcpServers = { platform: { command: process.execPath, args: [SERVER], env: { STAND_IN_DIR: at("replies"), STAND_IN_MANTRA: MANTRA, ...(hasRealWaits ? { STAND_IN_REAL_WAITS: "1" } : {}), ...(isBehind ? { STAND_IN_UPDATE_ORDER: UPDATE_ORDER } : {}) } } };
  writeFileSync(manifestPath, JSON.stringify(manifest));

  const model = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      if (!req.url.startsWith("/v1/messages") || req.url.includes("count_tokens")) return res.writeHead(200, { "content-type": "application/json" }).end('{"input_tokens":10}');
      streamAnswer(res, await answer(body));
    });
  });
  await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));
  close.push(() => new Promise((resolve) => (model.closeAllConnections(), model.close(resolve))));

  const { PATH } = process.env;
  const child = spawn("claude", ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--session-id", sessionId, "--model", "claude-haiku-5-5", "--plugin-dir", at("plugin"), "--dangerously-skip-permissions", "--debug-file", at("debug.log")], {
    cwd: at("cwd"),
    env: { PATH, HOME: at("home"), CLAUDE_CONFIG_DIR: at("config"), ANTHROPIC_BASE_URL: `http://127.0.0.1:${model.address().port}`, ANTHROPIC_API_KEY: "stand-in", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ...(isBehind ? { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" } : {}) },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const ended = new Promise((resolve) => child.on("exit", resolve));
  close.unshift(async () => (child.kill("SIGKILL"), await ended));
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  const turnsEnded = () => count(out, '"type":"result"');

  return {
    at,
    turnsEnded,
    refuseStream: () => writeFileSync(at("replies/stream-refused"), ""),
    say: (content) => child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`),
    // the engine's own record of its queue: the notice of a finished command waits in it
    isNoticeQueued: () =>
      readdirSync(at("config/projects"), { recursive: true })
        .filter((file) => file.endsWith(`${sessionId}.jsonl`))
        .some((file) => readFileSync(at("config/projects", file), "utf8").split("\n").some((line) => line.includes('"operation":"enqueue"') && line.includes("<task-notification>"))),
  };
}

// The session compacts, and every request the model gets from then on is returned. `hasNotice`: a background command ends during the compaction, so its notice is queued before the compaction is over.
async function requestsAfterCompaction({ hasNotice }) {
  const requests = [];
  let stage = "before";
  const firstAnswers = hasNotice ? [{ command: "until [ -f ../command-may-end ]; do sleep 0.1; done", background: true }, { text: "started" }] : [{ text: "started" }];
  const laterAnswers = [{ command: "echo one" }, { command: "echo two" }, { text: "done" }, { text: "done again" }, { text: "done again" }];
  const session = await startSession(async (body) => {
    if (stage === "before") return firstAnswers.shift() ?? { text: "started" };
    if (stage === "compacting") {
      stage = "after";
      if (hasNotice) {
        writeFileSync(session.at("command-may-end"), "");
        await until("the notice of the finished command is queued", session.isNoticeQueued);
      }
      return { text: "<summary>THE SUMMARY</summary>" };
    }
    requests.push(body);
    return laterAnswers.shift();
  });
  session.say("start");
  await until("the first turn ends", () => session.turnsEnded() === 1);
  stage = "compacting";
  session.say("/compact");
  // the first turn, the compaction and the turn after it
  await until("the turn after the compaction ends", () => session.turnsEnded() === 3);
  session.say("THE NEXT PROMPT");
  await until("the next prompt is answered", () => requests.some((r) => r.includes("THE NEXT PROMPT")));
  return requests;
}

describe("the resume prompt after a compaction, in the real engine", { timeout: TIMEOUT_MS }, () => {
  test("with a finished command's notice queued ahead of it, the model has the Mantra with its first tool call's result, once, and the prompt starts no turn of its own", async () => {
    const requests = await requestsAfterCompaction({ hasNotice: true });
    assert.ok(requests[0].includes("<task-notification>"), "the notice starts the turn");
    // the turn's calls after its first, then the next prompt's: a turn of the resume prompt's own would be one more
    assert.deepEqual(requests.slice(1).map((r) => count(r, MANTRA)), [1, 1, 1]);
  });

  test("with nothing queued it starts the next turn at once, with the Mantra", async () => {
    const requests = await requestsAfterCompaction({ hasNotice: false });
    assert.deepEqual(requests.map((r) => count(r, MANTRA)), [1, 1, 1, 1]);
  });
});

// CP-383: the event stream refuses the server of a session whose update waits, so the plugin orders the compaction itself
describe("the order to compact for a waiting update, in the real engine", { timeout: TIMEOUT_MS }, () => {
  // a turn of this many short commands is far longer than the order needs to come
  const TURN_CALLS = 40;

  test("a session in a running turn reads it inside that turn, once", async () => {
    const requests = [];
    let readInTurn = false;
    const session = await startSession(async (body) => {
      requests.push(body);
      session.refuseStream();
      readInTurn = body.includes(UPDATE_ORDER);
      return readInTurn || requests.length > TURN_CALLS ? { text: "done" } : { command: "sleep 0.5" };
    }, { isBehind: true });
    session.say("start");
    await until("the turn ends", () => session.turnsEnded() === 1);
    assert.ok(readInTurn, `no call of the turn had the order (${requests.length} calls)`);
    assert.equal(count(requests.at(-1), UPDATE_ORDER), 1);
  });

  test("an idle session is woken by it", async () => {
    const requests = [];
    const session = await startSession(async (body) => (requests.push(body), { text: "done" }), { isBehind: true });
    session.say("start");
    await until("the first turn ends", () => session.turnsEnded() === 1);
    session.refuseStream();
    await until("a turn starts with the order", () => requests.some((r) => r.includes(UPDATE_ORDER)));
  });
});

// CP-290: the engine starts no turn from its queue while a plugin's call to an MCP server is open, and the plugin always has one open: its wait for events
describe("a message that waits as a turn ends, in the real engine", { timeout: TIMEOUT_MS }, () => {
  // a wait for events lasts 20 s, and one has just started as the turn ends: far more than this on a busy machine too
  const ENTERS_WITHIN_MS = 5_000;

  test("starts the next turn at once, not when the plugin's wait for events is over", async () => {
    let turnEndedAt;
    let enteredAt;
    const session = await startSession(async (body) => {
      if (body.includes("THE WAITING MESSAGE")) enteredAt ??= Date.now();
      else if (body.includes("THE LONG TURN")) {
        const waits = () => (existsSync(session.at("replies/waits")) ? count(readFileSync(session.at("replies/waits"), "utf8"), "\n") : 0);
        const before = waits();
        session.say("THE WAITING MESSAGE");
        await until("a new wait for events starts", () => waits() > before);
        turnEndedAt = Date.now();
      }
      return { text: "done" };
    }, { hasRealWaits: true });
    session.say("start");
    await until("the first turn ends", () => session.turnsEnded() === 1);
    session.say("THE LONG TURN");
    await until("the waiting message is read", () => enteredAt !== undefined, (TIMEOUT_MS * 2) / 3);
    assert.ok(enteredAt - turnEndedAt < ENTERS_WITHIN_MS, `it entered ${enteredAt - turnEndedAt} ms after the turn's last answer`);
  });
});
