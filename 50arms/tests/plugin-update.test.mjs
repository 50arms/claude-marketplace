import "./designated-test-container.mjs";
// CP-225 (PLAN-169) - scripts/lib/plugin-update.mjs: the update step of an outdated session's restart. A fake registry stands in for npm's
// registry, and one injected spawn for npm and for the `claude` CLI; nothing here touches the network or the real plugin install.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { installedBin, recordedVersionOrNull } from "../scripts/lib/dashboard-mcp-package.mjs";
import { pluginInstallOf, updateForRestart } from "../scripts/lib/plugin-update.mjs";
import { REGISTRY_BASE_URL_ENV, startFakeRegistry } from "./fixtures/fake-registry.mjs";

const CLAUDE = "/opt/claude";
const NPM = { command: "npm", args: [] };

let dir;
let dataDir;
let root;
let registry;
let env;
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "plugin-update-"));
  dataDir = path.join(dir, "data");
  root = path.join(dir, "home", "plugins", "cache", "50arms", "50arms", "0.17.1");
  mkdirSync(root, { recursive: true });
  writeFileSync(
    path.join(dir, "home", "plugins", "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "50arms@50arms": [
          { scope: "user", version: "0.17.9" },
          { scope: "project", projectPath: "/work/app", version: "0.17.9" },
        ],
      },
    }),
  );
  registry = await startFakeRegistry({ version: "0.1.648" });
  env = { ...process.env, CLAUDE_PLUGIN_DATA: dataDir, [REGISTRY_BASE_URL_ENV]: registry.url };
});
afterEach(async () => {
  await registry.stop();
  rmSync(dir, { recursive: true, force: true });
});

/** One spawn for both processes: `claude` commands are recorded (and fail when `failClaudeOn` matches their joined args), npm lays down its package. */
function fakeSpawn({ failClaudeOn = null, staleCache = false } = {}) {
  const calls = [];
  const spawnFn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => {
      if (command === CLAUDE) {
        if (failClaudeOn && args.join(" ").includes(failClaudeOn)) {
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

const run = (spawn) => updateForRestart({ env, root, claude: CLAUDE, spawnFn: spawn.spawnFn, npm: NPM });

describe("updateForRestart", () => {
  test("a marketplace install: the marketplace copy and the plugin in every scope are updated with the right arguments, then the newest platform MCP is installed and recorded", async () => {
    const spawn = fakeSpawn();
    const outcome = await run(spawn);
    assert.deepEqual(
      spawn.claude().map((c) => [c.args, c.options.cwd]),
      [
        [["plugin", "marketplace", "update", "50arms"], undefined],
        [["plugin", "update", "50arms@50arms", "--scope", "user"], undefined],
        [["plugin", "update", "50arms@50arms", "--scope", "project"], "/work/app"],
      ],
    );
    assert.equal(outcome.ok, true);
    assert.equal(outcome.step, "update");
    assert.deepEqual(outcome.installed, { platform_mcp: "0.1.648", plugin: "0.17.9, 0.17.9" });
    assert.match(outcome.detail, /platform MCP 0\.1\.648 installed and recorded; plugin 50arms@50arms updated to/);
    assert.equal(existsSync(installedBin(dataDir, "0.1.648")), true, "the fork's MCP start finds it installed");
    assert.equal(recordedVersionOrNull(env), "0.1.648", "and recorded");
  });

  test("a plugin run from a plugin folder skips the plugin update, says so, and still installs the platform MCP", async () => {
    const folder = path.join(dir, "preview", "50arms");
    mkdirSync(folder, { recursive: true });
    const spawn = fakeSpawn();
    const outcome = await updateForRestart({ env, root: folder, claude: CLAUDE, spawnFn: spawn.spawnFn, npm: NPM });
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

  test("a failed plugin update in one scope fails the step", async () => {
    const outcome = await run(fakeSpawn({ failClaudeOn: "--scope project" }));
    assert.equal(outcome.ok, false);
    assert.match(outcome.detail, /claude plugin update 50arms@50arms --scope project exited 1/);
  });

  test("a failed platform MCP install fails the step with npm's reason, and records nothing", async () => {
    registry.setMode("status-500");
    const outcome = await run(fakeSpawn());
    assert.equal(outcome.ok, false);
    assert.match(outcome.detail, /^installing the newest platform MCP failed: could not read .*: HTTP 500$/);
    assert.equal(recordedVersionOrNull(env), null);
  });

  test("a marketplace install with no CLAUDE_CODE_EXECPATH fails loudly", async () => {
    const outcome = await updateForRestart({ env, root, claude: undefined, spawnFn: fakeSpawn().spawnFn, npm: NPM });
    assert.equal(outcome.ok, false);
    assert.match(outcome.detail, /CLAUDE_CODE_EXECPATH is unset/);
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
