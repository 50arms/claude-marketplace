// The stand-in for the plugin's platform server in a test that runs the real engine (plugin-prompts-engine.test.mjs): a stdio MCP server that answers what a session holding one card reads at a compaction, and 404 to the rest.
// The replies it hands over as files go in STAND_IN_DIR; STAND_IN_MANTRA is the text a compaction tells.
// STAND_IN_UPDATE_ORDER, when set, makes the session one below the version floor and is the text that orders its compaction; its event stream is refused once the file `stream-refused` stands in STAND_IN_DIR.
// STAND_IN_REAL_WAITS, when set, makes a wait for events last its own `timeout_ms` and end at once when a newer one comes, as the real server's does; each one's length is added to the file `waits` in STAND_IN_DIR as it starts.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const DIR = process.env.STAND_IN_DIR;
const WAIT_MS = 200;
const UPDATE_ORDER = process.env.STAND_IN_UPDATE_ORDER;
const TOOLS = ["50arms_api", "session_connect", "plan_events_wait", "restart_notice"];

const computed = (key, text) => ({ key, mechanism: "plugin.context", frequency: "every", text, chars: [...text].length, rules: [] });
const mechanism = (key) => ({ mechanism: key, cap: null, over_cap_pointer: null });
const bindEvent = { event: "session.bind", matchers: [], hook_slots: [], mechanism_keys: ["plugin.context"], attachments: [], computed: [], reads: [] };
const updateEvent = { event: "session.update_ready", matchers: [], hook_slots: ["notice_label", "ready_path"], mechanism_keys: ["plugin.prompt"], attachments: [{ attachment_id: 1, mechanism: "plugin.prompt", frequency: "every", matcher: null, section_ids: ["order"] }], computed: [], reads: [] };
const orderSection = { label: "rule", kind: "rule", text: UPDATE_ORDER, chars: UPDATE_ORDER?.length, rules: [{ ref: "BPR-1", content_hash: "c".repeat(64) }], slots: [] };
const ROUTES = {
  "/api/plan-sessions/me": () => ({
    session: { session_id: process.env.CLAUDE_CODE_SESSION_ID, plan_id: null, plan_name: null, card_id: "AB-1", card_title: "A card", agent: { id: 1, name: "Wren" }, ready: null },
    sessionListenerAttached: { attached: true, state: "healthy", nextStep: null, starting: false, reason: null },
    ready_loop: null,
    dashboard_url: "http://127.0.0.1:1",
    ...(UPDATE_ORDER === undefined ? {} : { clientVersions: { outdated: true, mcp: { version: "0.1.1", required: "0.1.2" }, plugin: { version: "0.0.1", required: null } } }),
  }),
  "/api/issues/AB-1": () => ({ id: "AB-1", ac_total: 1, ac_done: 0 }),
  "/api/behavior-events/bundle": () => ({ version: "a".repeat(64), min_plugin_version: "0.0.1", floor_lines_plugin_version: "999.0.0", sections: UPDATE_ORDER === undefined ? {} : { order: orderSection }, mechanisms: [mechanism("plugin.context"), mechanism("plugin.prompt")], events: UPDATE_ORDER === undefined ? [bindEvent] : [bindEvent, updateEvent] }),
  "/api/session-restart-progress": () => ({}),
  "/api/plan-sessions/me/role": (query) => ({ computed: computed("role", "THE ROLE TEXT"), card_policies: [], moment_texts: query.moment === "compaction" ? [computed("mantra", process.env.STAND_IN_MANTRA)] : [] }),
};

function api({ path: route, query = {}, reply_to_file }) {
  const answer = ROUTES[route];
  if (answer === undefined) return { ok: false, status: 404, body: { error: "not served by the stand-in" } };
  const body = answer(query);
  if (reply_to_file !== true) return { ok: true, status: 200, body };
  const text = JSON.stringify(body);
  const sha256 = createHash("sha256").update(text).digest("hex");
  const file = path.join(DIR, `${sha256}.json`);
  writeFileSync(file, text);
  return { ok: true, status: 200, reply_file: { path: file, bytes: Buffer.byteLength(text), chars: text.length, sha256 } };
}

let endOlderWait = () => {};
function realWait(timeoutMs) {
  endOlderWait();
  appendFileSync(path.join(DIR, "waits"), `${timeoutMs}\n`);
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    endOlderWait = () => (clearTimeout(timer), resolve());
  });
}

async function waitForEvents({ timeout_ms: timeoutMs }) {
  if (existsSync(path.join(DIR, "stream-refused"))) return { stopped: { reason: "mcp_outdated", detail: "the event stream needs a newer server", fix: "restart this session" } };
  await (process.env.STAND_IN_REAL_WAITS === undefined ? new Promise((resolve) => setTimeout(resolve, WAIT_MS)) : realWait(timeoutMs));
  return { events: [] };
}

async function call({ name, arguments: args }) {
  if (name === "plan_events_wait") return waitForEvents(args);
  return name === "50arms_api" ? api(args) : { ok: false, status: 404, body: { error: "not served by the stand-in" } };
}

const ANSWERS = {
  initialize: ({ protocolVersion }) => ({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "1.0.0" } }),
  ping: () => ({}),
  "tools/list": () => ({ tools: TOOLS.map((name) => ({ name, description: name, inputSchema: { type: "object", additionalProperties: true } })) }),
  "tools/call": async (params) => ({ content: [{ type: "text", text: JSON.stringify(await call(params)) }] }),
};

createInterface({ input: process.stdin }).on("line", async (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const answer = ANSWERS[method];
  const reply = answer === undefined ? { error: { code: -32601, message: `no ${method}` } } : { result: await answer(params ?? {}) };
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...reply })}\n`);
});
