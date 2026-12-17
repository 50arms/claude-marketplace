import "./designated-test-container.mjs";
// Test of scripts/lib/plugin-update.mjs: the update step of an outdated session's restart. A fake registry stands in for npm's
// registry, and one injected spawn for npm and for the `claude` CLI; nothing here touches the network or the real plugin install.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { installedBin, recordedVersionOrNull } from "../scripts/lib/dashboard-mcp-package.mjs";
import { executableOfPid, pluginInstallOf, updateForRestart } from "../scripts/lib/plugin-update.mjs";
import { REGISTRY_BASE_URL_ENV, startFakeRegistry } from "./fixtures/fake-registry.mjs";
import { layRepo } from "./fixtures/git-folders.mjs";

const CLAUDE = "/opt/claude";
const NPM = { command: "npm", args: [] };
const USER_ROW = { scope: "user", version: "0.17.9" };

let dir;
let dataDir;
let root;
let appDir;
let registry;
let env;
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "plugin-update-"));
  dataDir = path.join(dir, "data");
  root = path.join(dir, "home", "plugins", "cache", "50arms", "50arms", "0.17.1");
  mkdirSync(root, { recursive: true });
  appDir = path.join(dir, "app");
  mkdirSync(appDir);
  recordInstalls([USER_ROW, { scope: "project", projectPath: appDir, version: "0.17.9" }]);
  registry = await startFakeRegistry({ version: "0.1.648" });
  env = { ...process.env, CLAUDE_PLUGIN_DATA: dataDir, [REGISTRY_BASE_URL_ENV]: registry.url };
});
afterEach(async () => {
  await registry.stop();
  rmSync(dir, { recursive: true, force: true });
});

/** Writes Claude Code's record of installed plugins with these rows of the plugin. */
function recordInstalls(rows) {
  writeFileSync(path.join(dir, "home", "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "50arms@50arms": rows } }));
}

/** One spawn for both processes: `claude` commands are recorded (and fail when `failClaudeOn` matches their joined args, or when they run in `failClaudeIn`), npm lays down its package. */
function fakeSpawn({ failClaudeOn = null, failClaudeIn = null, staleCache = false } = {}) {
  const calls = [];
  const spawnFn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => {
      // a process cannot start in a folder that does not exist
      if (options.cwd !== undefined && !existsSync(options.cwd)) return child.emit("error", new Error(`spawn ${command} ENOENT`));
      if (command === CLAUDE) {
        if ((failClaudeOn && args.join(" ").includes(failClaudeOn)) || (failClaudeIn && options.cwd === failClaudeIn)) {
          child.stderr.emit("data", "Error: could not reach the marketplace\n");
          return child.emit("close", 1, null);
        }
        return child.emit("close", 0, null);
      }
      if (staleCache && !args.includes("--prefer-online")) {
        child.stderr.emit("data", `npm error code ETARGET\nnpm error notarget No matching version found for ${args.at(-1)}.\n`);
        return child.emit("close", 1, null);
      }
      const bin = path.join(args[args.indexOf("--prefix") + 1], "node_modules", "@50arms", "platform-mcp", "dist", "index.js");
      mkdirSync(path.dirname(bin), { recursive: true });
      writeFileSync(bin, "installed");
      child.emit("close", 0, null);
    });
    return child;
  };
  return { spawnFn, calls, claude: () => calls.filter((c) => c.command === CLAUDE) };
}

const run = (spawn, projectDir = appDir) => updateForRestart({ env, root, projectDir, claude: CLAUDE, spawnFn: spawn.spawnFn, npm: NPM });

describe("updateForRestart", () => {
  test("a marketplace install: the marketplace copy and the plugin in every scope are updated with the right arguments, then the newest platform MCP is installed and recorded", async () => {
    const spawn = fakeSpawn();
    const outcome = await run(spawn);
    assert.deepEqual(
      spawn.claude().map((c) => [c.args, c.options.cwd]),
      [
        [["plugin", "marketplace", "update", "50arms"], undefined],
        [["plugin", "update", "50arms@50arms", "--scope", "user"], undefined],
        [["plugin", "update", "50arms@50arms", "--scope", "project"], appDir],
      ],
    );
    assert.equal(outcome.ok, true);
    assert.equal(outcome.step, "update");
    assert.deepEqual(outcome.installed, { platform_mcp: "0.1.648", plugin: "0.17.9" });
    assert.match(outcome.detail, /platform MCP 0\.1\.648 installed and recorded; plugin 50arms@50arms updated to/);
    assert.equal(existsSync(installedBin(dataDir, "0.1.648")), true, "the fork's MCP start finds it installed");
    assert.equal(recordedVersionOrNull(env), "0.1.648", "and recorded");
  });

  test("a row of a project folder that no longer exists is left out: every other row is updated and the platform MCP is installed", async () => {
    const gone = { scope: "project", projectPath: path.join(dir, "removed-worktree"), version: "0.16.0" };
    recordInstalls([gone, USER_ROW, { scope: "project", projectPath: appDir, version: "0.17.9" }]);
    const spawn = fakeSpawn();
    const outcome = await run(spawn);
    assert.equal(outcome.ok, true, outcome.detail);
    assert.deepEqual(spawn.claude().slice(1).map((c) => [c.args.at(-1), c.options.cwd]), [["user", undefined], ["project", appDir]]);
    assert.deepEqual(outcome.installed, { platform_mcp: "0.1.648", plugin: "0.17.9" });
    assert.match(outcome.detail, /left out .*removed-worktree/);
  });

  // CP-385: in a repository with several rows the command updates the first one, whichever folder it runs in, and answers the others current (EV-1960)
  test("a row the command answered current but left on an old version is named as left behind, never reported as installed", async () => {
    const { main, worktree } = layRepo(dir);
    recordInstalls([USER_ROW, { scope: "project", projectPath: main, version: "0.17.9" }, { scope: "project", projectPath: worktree, version: "0.16.0" }]);
    const outcome = await run(fakeSpawn(), worktree);
    assert.equal(outcome.ok, true, outcome.detail);
    assert.equal(outcome.installed.plugin, "0.17.9");
    assert.ok(outcome.detail.includes(`left behind by Claude Code's update command, and loaded by no session: ${worktree} (0.16.0)`), outcome.detail);
  });

  test("a removed worktree's row that this session loads is updated from the session's own folder", async () => {
    const { main } = layRepo(dir);
    recordInstalls([{ scope: "project", projectPath: path.join(main, "removed-worktree"), version: "0.17.9" }]);
    const spawn = fakeSpawn();
    const outcome = await run(spawn, main);
    assert.equal(outcome.ok, true, outcome.detail);
    assert.deepEqual(spawn.claude().slice(1).map((c) => [c.args.at(-1), c.options.cwd]), [["project", main]]);
  });

  test("a record that lists no install of the plugin is a failure no later try changes; a failed command is not", async () => {
    recordInstalls([]);
    assert.equal((await run(fakeSpawn())).final, true);
    recordInstalls([USER_ROW]);
    assert.equal((await run(fakeSpawn({ failClaudeOn: "marketplace update" }))).final, undefined);
  });

  test("a plugin run from a plugin folder skips the plugin update, says so, and still installs the platform MCP", async () => {
    const folder = path.join(dir, "preview", "50arms");
    mkdirSync(folder, { recursive: true });
    const spawn = fakeSpawn();
    const outcome = await updateForRestart({ env, root: folder, projectDir: appDir, claude: CLAUDE, spawnFn: spawn.spawnFn, npm: NPM });
    assert.equal(spawn.claude().length, 0);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.installed.plugin, "skipped");
    assert.match(outcome.detail, /run from the plugin folder .*preview.*skipped/);
    assert.equal(recordedVersionOrNull(env), "0.1.648");
  });

  test("the platform MCP install bypasses npm's stale cached package index", async () => {
    const outcome = await run(fakeSpawn({ staleCache: true }));
    assert.equal(outcome.ok, true);
    assert.equal(recordedVersionOrNull(env), "0.1.648");
  });

  test("a failed marketplace update fails the step, naming the command and why, and installs and records nothing", async () => {
    const spawn = fakeSpawn({ failClaudeOn: "marketplace update" });
    const outcome = await run(spawn);
    assert.equal(outcome.ok, false);
    assert.match(outcome.detail, /^updating the plugin failed: claude plugin marketplace update 50arms exited 1: Error: could not reach the marketplace$/);
    assert.equal(spawn.calls.filter((c) => c.command !== CLAUDE).length, 0, "npm never ran");
    assert.equal(recordedVersionOrNull(env), null);
  });

  test("a failed update of the row this session loads fails the step, naming the command", async () => {
    const outcome = await run(fakeSpawn({ failClaudeOn: "--scope user" }));
    assert.equal(outcome.ok, false);
    assert.match(outcome.detail, /claude plugin update 50arms@50arms --scope user exited 1/);
  });

  // CP-389: the first row that failed ended the install of every session on the computer, at every try
  test("an update that fails for another project's row, the first in the record, is named and keeps neither the session's plugin nor the platform MCP from being installed", async () => {
    const other = path.join(dir, "other-project");
    mkdirSync(other);
    recordInstalls([{ scope: "project", projectPath: other, version: "0.16.0" }, { scope: "project", projectPath: appDir, version: "0.17.9" }]);
    const spawn = fakeSpawn({ failClaudeIn: other });
    const outcome = await run(spawn);
    assert.equal(outcome.ok, true, outcome.detail);
    assert.deepEqual(outcome.installed, { platform_mcp: "0.1.648", plugin: "0.17.9" });
    assert.equal(recordedVersionOrNull(env), "0.1.648");
    assert.ok(spawn.claude().some((c) => c.options.cwd === appDir), "the session's own row was updated");
    assert.ok(outcome.detail.includes(`not updated for another project, whose own sessions try again: ${other} (`), outcome.detail);
  });

  test("another project's rows take no more than their window: the rest are left to their own sessions", async () => {
    const spawn = fakeSpawn();
    const outcome = await updateForRestart({ env, root, projectDir: appDir, claude: CLAUDE, spawnFn: spawn.spawnFn, npm: NPM, otherRowsWindowMs: 0 });
    assert.equal(outcome.ok, true, outcome.detail);
    assert.ok(!spawn.claude().some((c) => c.options.cwd === appDir));
    assert.ok(outcome.detail.includes(`left to their own sessions, since the rows before them took too long: ${appDir}`), outcome.detail);
  });

  test("a failed platform MCP install fails the step with npm's reason, and records nothing", async () => {
    registry.setMode("status-500");
    const outcome = await run(fakeSpawn());
    assert.equal(outcome.ok, false);
    assert.match(outcome.detail, /^installing the newest platform MCP failed: could not read .*: HTTP 500$/);
    assert.equal(recordedVersionOrNull(env), null);
  });

  // CP-238: the environment `$.process.hookEnv` answers in a real session (measured on 2.1.335): CLAUDE_PID, no CLAUDE_CODE_EXECPATH.
  const hookEnv = (extra = {}) => {
    const { CLAUDE_CODE_EXECPATH: _gone, ...rest } = env;
    return { ...rest, CLAUDECODE: "1", CLAUDE_CODE_CHILD_SESSION: "1", CLAUDE_PID: "4242", ...extra };
  };

  test("a marketplace install given only the hook's environment finds claude through CLAUDE_PID and runs the update commands with it", async () => {
    const spawn = fakeSpawn();
    const asked = [];
    const exeOfPid = async (pid) => (asked.push(pid), CLAUDE);
    const outcome = await updateForRestart({ env: hookEnv(), root, projectDir: appDir, exeOfPid, spawnFn: spawn.spawnFn, npm: NPM });
    assert.deepEqual(asked, [4242]);
    assert.equal(outcome.ok, true);
    assert.equal(spawn.claude().length, 3);
  });

  test("with no CLAUDE_PID the step fails loudly naming it, and nothing is forked", async () => {
    const { CLAUDE_PID: _gone, ...noPid } = hookEnv();
    const spawn = fakeSpawn();
    const outcome = await updateForRestart({ env: noPid, root, projectDir: appDir, spawnFn: spawn.spawnFn, npm: NPM });
    assert.equal(outcome.ok, false);
    assert.match(outcome.detail, /updating the plugin failed: CLAUDE_PID is unset, so the claude that runs this session cannot be found/);
    assert.equal(spawn.calls.length, 0);
  });

  test("a pid whose program cannot be read, or is not claude, fails loudly with the reason and starts nothing", async () => {
    for (const [exeOfPid, expected] of [
      [async () => { throw new Error("no such process"); }, /no such process/],
      [async () => "/usr/bin/node", /process 4242 runs \/usr\/bin\/node, not a claude program/],
    ]) {
      const spawn = fakeSpawn();
      const outcome = await updateForRestart({ env: hookEnv(), root, projectDir: appDir, exeOfPid, spawnFn: spawn.spawnFn, npm: NPM });
      assert.equal(outcome.ok, false);
      assert.match(outcome.detail, expected);
      assert.equal(spawn.calls.length, 0);
    }
  });
});

describe("executableOfPid", () => {
  test("on Linux it is the program behind /proc/<pid>/exe", async (t) => {
    if (process.platform !== "linux") return t.skip("reads /proc");
    assert.equal(await executableOfPid(process.pid), process.execPath);
  });

  test("on Windows it asks PowerShell for the process's path", async () => {
    const calls = [];
    const spawnFn = (command, args) => {
      calls.push([command, args.at(-1)]);
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      setImmediate(() => (child.stdout.emit("data", "C:\\claude-code\\claude.exe\r\n"), child.emit("close", 0, null)));
      return child;
    };
    assert.equal(await executableOfPid(77, { platform: "win32", spawnFn }), "C:\\claude-code\\claude.exe");
    assert.deepEqual(calls, [["powershell.exe", "(Get-Process -Id 77).Path"]]);
  });

  test("a value that is not a process id is refused", async () => {
    await assert.rejects(executableOfPid(NaN), /is not a process id/);
  });
});

describe("pluginInstallOf", () => {
  test("a folder under plugins/cache/<marketplace>/<plugin>/<version> is a marketplace install", () => {
    const install = pluginInstallOf(root);
    assert.equal(install.kind, "marketplace");
    assert.equal(install.key, "50arms@50arms");
    assert.equal(install.version, "0.17.1");
    assert.equal(install.pluginsDir, path.join(dir, "home", "plugins"));
  });

  test("any other folder is a plugin folder", () => {
    assert.equal(pluginInstallOf("/repo/claude-plugins/.claude/worktrees/preview/50arms").kind, "plugin_folder");
  });
});
