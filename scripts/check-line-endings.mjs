#!/usr/bin/env node
// CP-193: the line-ending check of the landing runner's batch (.danxbot/config/landing.json). Fails when a file of the batch (a file the
// range DANX_BATTERY_BASE..DANX_BATTERY_HEAD adds or changes) holds a CRLF line ending, naming each file. CP-135 turned 19 files into about
// 10,000 diff lines this way, and `50arms/** -text` (.gitattributes) means git never rewrites a plugin file's endings, so only a check refuses it.
// Exit 0 clean, 1 files with CRLF, 79 the check could not run (lib/landing-check.mjs).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { batchRange, changedFiles, CheckFault, FAULT_EXIT } from "./lib/landing-check.mjs";

/** A file with a NUL in its first 8000 bytes is binary (git's own rule): its bytes are no line endings. */
const BINARY_SNIFF_BYTES = 8000;

/** Whether `bytes` is a text file holding at least one CRLF line ending. */
export function hasCrlf(bytes) {
  if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return false;
  return bytes.includes(Buffer.from("\r\n"));
}

/** The files of `files` (repo-relative, read from `root`) that hold CRLF line endings. */
export function filesWithCrlf(root, files) {
  return files.filter((file) => hasCrlf(fs.readFileSync(path.join(root, file))));
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { base, head } = batchRange(process.env);
  const bad = filesWithCrlf(root, changedFiles(root, base, head));
  if (bad.length === 0) return 0;
  console.error(`${bad.length} file(s) of the batch have CRLF line endings (convert them to LF):`);
  for (const file of bad) console.error(`  ${file}`);
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (e) {
    if (!(e instanceof CheckFault)) throw e;
    console.error(`check-line-endings: no verdict: ${e.message}`);
    process.exitCode = FAULT_EXIT;
  }
}
