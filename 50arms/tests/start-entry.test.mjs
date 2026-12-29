import "./designated-test-container.mjs";
// CP-241: the fixed start entry of the platform server (plugin.json `mcpServers.platform`). It names no version folder, so no new plugin version restarts an open session's
// server; its one-line start script finds the plugin folder the session runs in the session's root file (`<CLAUDE_PLUGIN_DATA>/session-roots/<CLAUDE_CODE_SESSION_ID>`, written by
// the hooks module as `{root, writer}`), skips a file whose writer has ended, waits for it, and runs that folder's launcher in its own process.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startEntryOf } from "../scripts/check-server-start.mjs";

const MANIFEST_PATH = fileURLToPath(new URL("../.claude-plugin/plugin.json", import.meta.url));
const MANIFEST = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
const ENTRY = MANIFEST.mcpServers.platform;

let dir;
let data;
let root;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "start-entry-"));
  data = path.join(dir, "data");
  root = path.join(dir, "plugin-folder");
  mkdirSync(path.join(data, "session-roots"), { recursive: true });
  mkdirSync(path.join(root, "scripts"), { recursive: true });
  // a stand-in launcher: it says which folder and main script it was given, as the real launcher reads them
  writeFileSync(path.join(root, "scripts", "dashboard-mcp-server.mjs"), "console.log(JSON.stringify({ root: process.env.CLAUDE_PLUGIN_ROOT, main: process.argv[1], path: process.env.PATH }));\n");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (id, extraEnv = {}) =>
  new Promise((resolve) => {
    // the environment of a real start: the manifest's own env over Claude Code's (the fixed root text replaces the version folder), the session id and the data folder
    const env = { ...process.env, CLAUDE_PLUGIN_DATA: data, ...(id === undefined ? {} : { CLAUDE_CODE_SESSION_ID: id }), ...ENTRY.env, ...extraEnv };
    const child = spawn(startEntryOf(MANIFEST_PATH, env).command, ENTRY.args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => (stderr += c));
    child.on("exit", (code) => resolve({ code, stdout, stderr }));
  });

const writeRoot = (id, record) => writeFileSync(path.join(data, "session-roots", id), `${JSON.stringify(record)}\n`);

describe("the entry's text", () => {
  test("it names no version and no folder: the Node the machine names or `node`, an inline module script, and a fixed CLAUDE_PLUGIN_ROOT text", () => {
    assert.equal(ENTRY.command, "${FIFTY_ARMS_NODE:-node}");
    assert.deepEqual(ENTRY.args.slice(0, 2), ["--input-type=module", "--eval"]);
    assert.equal(ENTRY.args.length, 3);
    assert.equal(ENTRY.env.CLAUDE_PLUGIN_ROOT, "50arms-start-entry");
    assert.equal(ENTRY.env.DANXBOT_PLUGIN_DASHBOARD_URL, "${user_config.dashboard_url}");
  });

  test("the script is ONE line and holds nothing Claude Code or cmd.exe rewrites: no `${`, no line break, no double quote or command-line metacharacter", () => {
    const script = ENTRY.args[2];
    assert.equal(script.includes("${"), false, "Claude Code expands ${NAME} in args");
    assert.equal(/[\r\n]/.test(script), false, "cmd.exe ends a command at a line break");
    assert.equal(/["%^&|<>]/.test(script), false, "a node run through cmd.exe would meet these");
  });
});

describe("the start script", () => {
  test("it prints the session's folder on one stderr line, sets CLAUDE_PLUGIN_ROOT back to it and runs that folder's launcher as the main script", async () => {
    writeRoot("sess-1", { root, writer: process.pid });
    const out = await run("sess-1");
    assert.equal(out.code, 0, out.stderr);
    assert.equal(out.stderr.trim(), root);
    assert.deepEqual(JSON.parse(out.stdout), { root, main: path.join(root, "scripts", "dashboard-mcp-server.mjs"), path: process.env.PATH });
  });

  test("on a Node the machine names, the server starts with no `node` on PATH, and PATH stays as it was", async () => {
    const named = path.join(dir, "own-node");
    symlinkSync(process.execPath, named);
    writeRoot("sess-own", { root, writer: process.pid });
    const out = await run("sess-own", { FIFTY_ARMS_NODE: named, PATH: path.join(dir, "no-programs") });
    assert.equal(out.code, 0, out.stderr);
    assert.equal(JSON.parse(out.stdout).path, path.join(dir, "no-programs"));
  });

  test("a session id that is absent or is not a file name segment fails the start at once, naming it", async () => {
    for (const id of [undefined, "", "a b", "../x", "x/y"]) {
      const out = await run(id);
      assert.equal(out.code, 1);
      assert.match(out.stderr, /CLAUDE_CODE_SESSION_ID is /);
      assert.equal(out.stdout, "");
    }
  });

  test("a file whose writer has ended is skipped like an absent one: the start waits, and goes on when the live writer's file lands", async () => {
    // a writer that is surely gone: the pid of a process that has exited
    const gone = spawn(process.execPath, ["-e", ""]);
    await new Promise((resolve) => gone.on("exit", resolve));
    writeRoot("sess-2", { root: "/somewhere/old", writer: gone.pid });
    const started = Date.now();
    const pending = run("sess-2");
    await new Promise((resolve) => setTimeout(resolve, 600));
    writeRoot("sess-2", { root, writer: process.pid });
    const out = await pending;
    assert.equal(out.code, 0, out.stderr);
    assert.ok(Date.now() - started >= 500, "it waited for the live file");
    assert.equal(out.stderr.trim(), root, "never the dead writer's folder");
  });

  test("a half-written file is read again until it parses", async () => {
    writeFileSync(path.join(data, "session-roots", "sess-3"), '{"root": "');
    const pending = run("sess-3");
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeRoot("sess-3", { root, writer: process.pid });
    const out = await pending;
    assert.equal(out.code, 0, out.stderr);
  });
});
