import "../../50arms/tests/designated-test-container.mjs";
// CP-11: every container test run validates the plugins' hooks modules before its tests. Each case runs the real entry script and the real validator on a
// scratch repo that holds this repo's scripts and one small plugin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NAMED_TEST = "p/tests/named.test.mjs";

/** A scratch repo whose plugin `p` declares the state key `declared` and whose hooks module keeps its state under `usedKey`. */
function repoUsingKey(t, usedKey) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "entry-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  // Without this repo's own tests: a whole-suite run that wrongly got past the validator would start them all, this file included.
  const ownTests = path.join(REPO_ROOT, "scripts", "tests");
  fs.cpSync(path.join(REPO_ROOT, "scripts"), path.join(root, "scripts"), { recursive: true, filter: (from) => from !== ownTests });
  write(".claude-plugin/marketplace.json", JSON.stringify({ name: "m", plugins: [{ name: "p", source: "./p" }] }));
  write("p/.claude-plugin/plugin.json", JSON.stringify({ name: "p", version: "0.0.1", description: "A test plugin.", types: "./types/index.d.ts" }));
  write("p/types/index.d.ts", "export type Count = number\ndeclare module 'claude-code' {\n  interface PluginState {\n    p: { declared: Count }\n  }\n}\n");
  write("p/hooks/hooks.json", JSON.stringify({ modules: ["./register.tsx"] }));
  write(
    "p/hooks/register.tsx",
    `import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

const count = atom({ plugin: 'p', key: '${usedKey}' } as const, 0)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await update($, count, n => n + 1)
    await read($, count)
    return next(e)
  })
}
`,
  );
  write(NAMED_TEST, 'import { test } from "node:test";\ntest("the named test ran", () => {});\n');
  return root;
}

function runEntry(root, testFiles) {
  // NODE_TEST_CONTEXT would make the entry's own node --test report through this runner instead of printing its result.
  const { NODE_TEST_CONTEXT: _runner, ...env } = process.env;
  const r = spawnSync("bash", [path.join(root, "scripts", "test-container-entry.sh"), ...testFiles], { encoding: "utf8", env });
  return { status: r.status, output: `${r.stdout}\n${r.stderr}` };
}

for (const [run, testFiles] of [
  ["that names another test file", [NAMED_TEST]],
  ["of the whole suite", []],
]) {
  test(`a run ${run} fails with the validator's message on a hooks module that names an undeclared state key`, (t) => {
    const { status, output } = runEntry(repoUsingKey(t, "undeclared"), testFiles);
    assert.equal(status, 1, output);
    assert.match(output, /p\.undeclared is not declared/);
    assert.doesNotMatch(output, /the named test ran/);
  });
}

test("a run on a hooks module the validator accepts goes on to the named tests", (t) => {
  const { status, output } = runEntry(repoUsingKey(t, "declared"), [NAMED_TEST]);
  assert.equal(status, 0, output);
  assert.match(output, /ok 1 - the named test ran/);
});
