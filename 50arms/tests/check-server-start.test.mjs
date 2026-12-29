import "./designated-test-container.mjs";
// CP-241: the start check of the update's step `server` (scripts/check-server-start.mjs): the plugin's start entry is run once, and the old server stays unless it starts, prints this
// session's plugin folder, lists its tools and announces a version that meets the minimum. The checked server is ended through its input and waited for.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { announcedVersionOf, checkServerStart, compareVersions, killTree, startEntryOf } from "../scripts/check-server-start.mjs";

const FAKE = fileURLToPath(new URL("./fixtures/fake-mcp-server.mjs", import.meta.url));

let dir;
let folder;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "start-check-"));
  folder = path.join(dir, "plugin");
  mkdirSync(path.join(folder, ".claude-plugin"), { recursive: true });
  writeFileSync(
    path.join(folder, ".claude-plugin", "plugin.json"),
    JSON.stringify({
      mcpServers: { platform: { command: "node", args: [FAKE], env: { CLAUDE_PLUGIN_ROOT: "fixed-text", DANXBOT_PLUGIN_DASHBOARD_URL: "${user_config.dashboard_url}" } } },
      userConfig: { dashboard_url: { default: "https://dashboard.example" } },
    }),
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const check = (env, options = {}) => checkServerStart({ folder, minimum: "0.1.700", base: { ...process.env, FAKE_FOLDER: folder, FAKE_VERSION: "0.1.710", ...env }, ...options });

describe("checkServerStart", () => {
  test("a server that starts in this session's folder and announces a version at or above the minimum passes, and is gone when the check ends", async () => {
    const outcome = await check({});
    assert.deepEqual(outcome, { ok: true, version: "0.1.710", folder });
  });

  test("a version below the minimum fails the check, naming both", async () => {
    const outcome = await check({ FAKE_VERSION: "0.1.699" });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /0\.1\.699 is below the minimum 0\.1\.700/);
    assert.equal(outcome.version, "0.1.699");
  });

  test("a start script that ran another plugin folder fails the check: the very launcher the session will run is what is checked", async () => {
    const outcome = await check({ FAKE_FOLDER: path.join(dir, "other-version") });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /not this session's/);
  });

  test("a tool list with no version marker fails the check", async () => {
    const outcome = await check({ FAKE_VERSION: "" });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /carries no version/);
  });

  test("a server that ends before it answers, or never answers, fails the check with what it printed", async () => {
    const ended = await check({ FAKE_MODE: "exit" });
    assert.equal(ended.ok, false);
    assert.match(ended.reason, /ended before it answered \(exit 3\)/);
    const silent = await check({ FAKE_MODE: "silent" }, { timeoutMs: 800, stopWaitMs: 800 });
    assert.equal(silent.ok, false);
    assert.match(silent.reason, /did not answer within 0.8 s/);
  });

  test("a server that does not stop when its input closes is ended hard and the check fails", async () => {
    const outcome = await check({ FAKE_MODE: "stubborn" }, { stopWaitMs: 500 });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /did not stop within 0.5 s and was ended hard/);
  });

  test("a manifest with no start entry, and a minimum that is no version, fail without starting anything", async () => {
    writeFileSync(path.join(folder, ".claude-plugin", "plugin.json"), JSON.stringify({}));
    assert.match((await check({})).reason, /names no mcpServers.platform start entry/);
    assert.match((await checkServerStart({ folder, minimum: "latest" })).reason, /no strict x.y.z/);
  });
});

describe("the pieces", () => {
  test("startEntryOf gives the entry the environment of a real start: the manifest's fixed root text, and the dashboard from the option, else the manifest's default", () => {
    const manifest = path.join(folder, ".claude-plugin", "plugin.json");
    const fallback = startEntryOf(manifest, { PATH: "p" });
    assert.equal(fallback.env.CLAUDE_PLUGIN_ROOT, "fixed-text");
    assert.equal(fallback.env.DANXBOT_PLUGIN_DASHBOARD_URL, "https://dashboard.example");
    assert.equal(startEntryOf(manifest, { CLAUDE_PLUGIN_OPTION_DASHBOARD_URL: "http://localhost:5555" }).env.DANXBOT_PLUGIN_DASHBOARD_URL, "http://localhost:5555");
  });

  test("startEntryOf fills the command's variable in as Claude Code does: its value when it is set, else the default", () => {
    const manifest = path.join(folder, ".claude-plugin", "plugin.json");
    writeFileSync(manifest, JSON.stringify({ mcpServers: { platform: { command: "${FIFTY_ARMS_NODE:-node}", args: [FAKE] } } }));
    assert.equal(startEntryOf(manifest, { PATH: "p" }).command, "node");
    assert.equal(startEntryOf(manifest, { PATH: "p", FIFTY_ARMS_NODE: "/opt/own/node" }).command, "/opt/own/node");
  });

  test("announcedVersionOf reads only a description that starts exactly `@50arms/platform-mcp <version>. `", () => {
    assert.equal(announcedVersionOf([{ name: "restart_notice", description: "@50arms/platform-mcp 0.1.5. Tells" }]), "0.1.5");
    assert.equal(announcedVersionOf([{ name: "restart_notice", description: "Version @50arms/platform-mcp 0.1.5. " }]), null);
    assert.equal(announcedVersionOf([{ name: "other", description: "@50arms/platform-mcp 0.1.5. " }]), null);
    assert.equal(announcedVersionOf(undefined), null);
  });

  test("compareVersions compares numbers, never text, and refuses what is no x.y.z", () => {
    assert.equal(compareVersions("0.1.10", "0.1.9"), 1);
    assert.equal(compareVersions("0.1.9", "0.1.9"), 0);
    assert.equal(compareVersions("0.2.0", "0.10.0"), -1);
    assert.throws(() => compareVersions("0.1", "0.1.0"), /strict x.y.z/);
  });
});

describe("ending the checked server", () => {
  test("the whole tree goes, not only the process that was spawned: taskkill /T /F on Windows, the process group's SIGKILL elsewhere, then the child itself", () => {
    const child = { pid: 123, killed: [], kill(signal) { this.killed.push(signal); } };
    const runs = [];
    killTree(child, { platform: "win32", run: (command, args, options) => runs.push({ command, args, options }) });
    assert.deepEqual(runs, [{ command: "taskkill", args: ["/pid", "123", "/T", "/F"], options: { windowsHide: true } }]);
    const signals = [];
    killTree(child, { platform: "linux", kill: (pid, signal) => signals.push([pid, signal]) });
    assert.deepEqual(signals, [[-123, "SIGKILL"]], "a negative pid is the group the child leads");
    assert.deepEqual(child.killed, ["SIGKILL", "SIGKILL"]);
  });

  test("a server that ignores its closed input is ended through the tree end", async () => {
    const ended = [];
    const outcome = await check({ FAKE_MODE: "stubborn" }, { stopWaitMs: 300, killTreeFn: (child) => { ended.push(child.pid); child.kill("SIGKILL"); } });
    assert.equal(outcome.ok, false);
    assert.equal(ended.length, 1);
  });
});

