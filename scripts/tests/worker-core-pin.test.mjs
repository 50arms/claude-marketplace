import "../../50arms/tests/designated-test-container.mjs";
// CP-407: the check that the pinned shared worker core copy is the stamped one, and that a danxbot checkout's source is too.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkPin } from "../check-worker-core-pin.mjs";
import { CheckFailure } from "../lib/batch-check.mjs";

const SOURCE = "export const core = 1;\n";
const hashOf = text => crypto.createHash("sha256").update(text).digest("hex");
const scratchDirs = [];
after(() => scratchDirs.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));

/** A scratch tree: the copy, the stamp and a danxbot checkout holding the source, each written as given. */
function fixture({ copy = SOURCE, source = SOURCE, stamp = { danxbotCommit: "abc123", sha256: hashOf(SOURCE) } } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "worker-core-pin-"));
  scratchDirs.push(dir);
  const copyPath = path.join(dir, "worker-core.ts");
  const stampPath = path.join(dir, "pin.json");
  const danxbotPath = path.join(dir, "danxbot");
  fs.mkdirSync(path.join(danxbotPath, "packages", "worker-core", "src"), { recursive: true });
  fs.writeFileSync(copyPath, copy);
  fs.writeFileSync(stampPath, JSON.stringify(stamp));
  fs.writeFileSync(path.join(danxbotPath, "packages", "worker-core", "src", "index.ts"), source);
  return { copyPath, stampPath, danxbotPath };
}

test("a copy whose hash equals the stamp passes", () => {
  const { copyPath, stampPath } = fixture();
  checkPin({ copyPath, stampPath });
});

test("a copy with one byte changed fails, naming the copy", () => {
  const { copyPath, stampPath } = fixture({ copy: "export const core = 2;\n" });
  assert.throws(() => checkPin({ copyPath, stampPath }), error => error instanceof CheckFailure && error.message.includes(copyPath));
});

test("a danxbot checkout whose source equals the stamped one passes", () => {
  const { copyPath, stampPath, danxbotPath } = fixture();
  checkPin({ copyPath, stampPath, danxbotPath });
});

test("a danxbot checkout whose source differs fails, naming the source", () => {
  const { copyPath, stampPath, danxbotPath } = fixture({ source: "export const core = 3;\n" });
  assert.throws(() => checkPin({ copyPath, stampPath, danxbotPath }), error => error instanceof CheckFailure && error.message.includes(path.join("packages", "worker-core", "src", "index.ts")));
});

test("a stamp missing the commit or the hash fails", () => {
  for (const stamp of [{ sha256: hashOf(SOURCE) }, { danxbotCommit: "abc123" }]) {
    const { copyPath, stampPath } = fixture({ stamp });
    assert.throws(() => checkPin({ copyPath, stampPath }), CheckFailure);
  }
});
