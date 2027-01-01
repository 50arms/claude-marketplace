#!/usr/bin/env node
// CP-407: the shared worker core ships as one pinned copy (50arms/hooks/worker-core.ts), copied byte for byte from danxbot's
// packages/worker-core/src/index.ts. The stamp (scripts/worker-core-pin.json) holds the danxbot commit and the copy's SHA-256, kept
// here because a shipped file may not name the internal repo (check-general-audience). The check fails when the copy's hash differs
// from the stamp, and, given a danxbot checkout path, when that checkout's source differs from the stamp.
//
// USAGE node scripts/check-worker-core-pin.mjs [danxbot checkout path]   (the Makefile target `worker-core-pin` runs it with no path)

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CheckFailure, exitFor } from "./lib/batch-check.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_STAMP = path.join(REPO_ROOT, "scripts", "worker-core-pin.json");
const DEFAULT_COPY = path.join(REPO_ROOT, "50arms", "hooks", "worker-core.ts");
const SOURCE_IN_DANXBOT = path.join("packages", "worker-core", "src", "index.ts");
const SHA256_HEX = /^[0-9a-f]{64}$/;

const sha256Of = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** Reads the stamp; one missing the commit or the hash fails. */
export function readStamp(stampPath) {
  const stamp = JSON.parse(fs.readFileSync(stampPath, "utf8"));
  if (typeof stamp.danxbotCommit !== "string" || stamp.danxbotCommit === "") throw new CheckFailure(`${stampPath} has no danxbotCommit`);
  if (typeof stamp.sha256 !== "string" || !SHA256_HEX.test(stamp.sha256)) throw new CheckFailure(`${stampPath} has no sha256 (64 hex digits)`);
  return stamp;
}

/** Throws a CheckFailure naming the copy (or the source) that differs from the stamp. */
export function checkPin({ stampPath = DEFAULT_STAMP, copyPath = DEFAULT_COPY, danxbotPath = null } = {}) {
  const stamp = readStamp(stampPath);
  if (sha256Of(copyPath) !== stamp.sha256) throw new CheckFailure(`${copyPath} differs from the pinned core (stamp sha256 ${stamp.sha256}, danxbot ${stamp.danxbotCommit}): copy the pinned file byte for byte, or restamp`);
  if (danxbotPath === null) return;
  const source = path.join(danxbotPath, SOURCE_IN_DANXBOT);
  if (sha256Of(source) !== stamp.sha256) throw new CheckFailure(`${source} differs from the pinned core (stamp sha256 ${stamp.sha256}, danxbot ${stamp.danxbotCommit}): copy the new source and restamp`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    checkPin({ danxbotPath: process.argv[2] ?? null });
    console.log("Worker core pin check passed.");
  } catch (error) {
    process.exitCode = exitFor("worker-core-pin", error);
  }
}
