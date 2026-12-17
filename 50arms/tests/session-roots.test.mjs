import "./designated-test-container.mjs";
// CP-241: the housekeeping of the session root files (scripts/session-roots.mjs) the reload check (scripts/check-reload.mjs) and the ask for a reload (scripts/ask-reload.mjs).
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { removeRoots } from "../scripts/session-roots.mjs";
import { reloadCame } from "../scripts/check-reload.mjs";
import { askReload } from "../scripts/ask-reload.mjs";
import { layRepo } from "./fixtures/git-folders.mjs";

let dir;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "session-roots-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("removeRoots", () => {
  const lay = (name, text) => {
    mkdirSync(path.join(dir, "session-roots"), { recursive: true });
    writeFileSync(path.join(dir, "session-roots", name), text);
  };
  const there = (name) => existsSync(path.join(dir, "session-roots", name));

  test("a sweep removes the files whose writer is gone, and leaves a live writer's file and anything that is not a root file", () => {
    lay("live", JSON.stringify({ root: "/p", writer: 11 }));
    lay("dead", JSON.stringify({ root: "/p", writer: 22 }));
    lay("odd", "not a root file");
    assert.deepEqual(removeRoots(dir, (writer) => writer !== 11), ["dead"]);
    assert.deepEqual([there("live"), there("dead"), there("odd")], [true, false, true]);
  });

  test("a drop removes exactly the files its own engine wrote", () => {
    lay("mine-1", JSON.stringify({ root: "/p", writer: 33 }));
    lay("mine-2", JSON.stringify({ root: "/p", writer: 33 }));
    lay("other", JSON.stringify({ root: "/p", writer: 44 }));
    assert.deepEqual(removeRoots(dir, (writer) => writer === 33).sort(), ["mine-1", "mine-2"]);
    assert.equal(there("other"), true);
  });

  test("no session-roots folder is nothing to do", () => {
    assert.deepEqual(removeRoots(path.join(dir, "none"), () => true), []);
  });
});

describe("reloadCame", () => {
  const install = (installedVersion, scope = "user", projectPath) => installRows([{ scope, projectPath, version: installedVersion }]);
  const installRows = (rows) => {
    const root = path.join(dir, "plugins", "cache", "50arms", "50arms", "0.18.0");
    mkdirSync(path.join(root, ".claude-plugin"), { recursive: true });
    writeFileSync(path.join(root, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "0.18.0" }));
    writeFileSync(path.join(dir, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "50arms@50arms": rows } }));
    return root;
  };

  test("the installed version is the one the session runs: the reload has come", () => {
    assert.deepEqual(reloadCame(install("0.18.0"), "/work"), { ok: true, version: "0.18.0" });
  });

  test("a newer installed version is not loaded yet: not a failure, and named as pending", () => {
    const outcome = reloadCame(install("0.18.2"), "/work");
    assert.equal(outcome.ok, false);
    assert.equal(outcome.pending, "0.18.2");
    assert.match(outcome.reason, /runs plugin 0.18.0, but 0.18.2 is installed at user scope/);
  });

  test("only the scopes that cover the session's folder count, and an install in none of them is a reason no later check changes", () => {
    const outcome = reloadCame(install("0.18.2", "local", "/elsewhere"), "/work");
    assert.deepEqual([outcome.ok, outcome.final], [false, true], "no scope covers this folder");
    assert.equal(reloadCame(install("0.18.0", "local", "/work"), "/work").ok, true);
  });

  // CP-385: Claude Code loads the first row of the record that is the person's or belongs to the session's git repository (EV-1960)
  test("a worktree's own older row behind the person's is never loaded, so it holds nothing back", () => {
    const { main, worktree } = layRepo(dir);
    const root = installRows([{ scope: "user", version: "0.18.0" }, { scope: "project", projectPath: main, version: "0.18.0" }, { scope: "project", projectPath: worktree, version: "0.16.0" }]);
    assert.deepEqual(reloadCame(root, worktree), { ok: true, version: "0.18.0" });
  });

  test("a plugin installed for a project only covers a subfolder and a worktree of it", () => {
    const { main, worktree } = layRepo(dir);
    const root = install("0.18.2", "project", main);
    for (const folder of [path.join(main, "src"), worktree]) assert.equal(reloadCame(root, folder).pending, "0.18.2", folder);
  });

  test("the first row of the repository is the one loaded, also when it is a worktree's", () => {
    const { main, worktree } = layRepo(dir);
    const root = installRows([{ scope: "project", projectPath: worktree, version: "0.18.2" }, { scope: "project", projectPath: main, version: "0.18.0" }]);
    assert.equal(reloadCame(root, main).pending, "0.18.2");
  });

  test("a record that cannot be read now may be read later; one that lists no install of the plugin is a reason no later check changes", () => {
    const root = install("0.18.0");
    const record = path.join(dir, "plugins", "installed_plugins.json");
    writeFileSync(record, "{ cut off");
    assert.deepEqual([reloadCame(root, "/work").ok, reloadCame(root, "/work").final], [false, undefined]);
    writeFileSync(record, JSON.stringify({ version: 2, plugins: {} }));
    assert.deepEqual([reloadCame(root, "/work").ok, reloadCame(root, "/work").final], [false, true]);
  });

  test("a plugin folder named to Claude Code always passes: its version is its folder's", () => {
    const folder = path.join(dir, "preview");
    mkdirSync(path.join(folder, ".claude-plugin"), { recursive: true });
    writeFileSync(path.join(folder, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "0.20.1" }));
    assert.deepEqual(reloadCame(folder, "/work"), { ok: true, version: "0.20.1" });
  });
});

// CP-367: the desktop app reloads every open session's plugins when the record of installed plugins changes, and an install of a version already there changes nothing
describe("askReload", () => {
  const NOW = "2026-12-17T01:00:00.000Z";
  const pluginsDir = () => path.join(dir, "plugins");
  const registry = () => path.join(pluginsDir(), "installed_plugins.json");
  const root = () => path.join(pluginsDir(), "cache", "50arms", "50arms", "0.18.0");
  const entry = (version, over = {}) => ({ scope: "user", version, lastUpdated: "2026-12-16T00:00:00.000Z", ...over });
  const lay = (record) => {
    mkdirSync(pluginsDir(), { recursive: true });
    writeFileSync(registry(), typeof record === "string" ? record : JSON.stringify(record, null, 2));
  };

  test("the plugin's own entries get a new update time, and nothing else in the record changes", () => {
    const record = { version: 2, plugins: { "50arms@50arms": [entry("0.18.2"), entry("0.18.2", { scope: "local", projectPath: "/work" })], "other@50arms": [entry("1.0.0")] } };
    lay(record);
    assert.deepEqual(askReload(root(), NOW), { ok: true });
    const expected = structuredClone(record);
    for (const e of expected.plugins["50arms@50arms"]) e.lastUpdated = NOW;
    assert.deepEqual(JSON.parse(readFileSync(registry(), "utf8")), expected);
    assert.deepEqual(readdirSync(pluginsDir()), ["installed_plugins.json"], "no temporary file is left");
  });

  test("a record that lists no install of the plugin, or cannot be read as one, is left as it is, with the reason", () => {
    for (const [text, final] of [[JSON.stringify({ version: 2, plugins: { "other@50arms": [entry("1.0.0")] } }), true], ["{ cut off", undefined]]) {
      lay(text);
      const outcome = askReload(root(), NOW);
      assert.equal(outcome.ok, false);
      assert.match(outcome.reason, /installed_plugins\.json/);
      assert.equal(outcome.final, final, "only a later try of a record that could not be read can end otherwise");
      assert.equal(readFileSync(registry(), "utf8"), text);
    }
  });
});
