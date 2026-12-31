#!/usr/bin/env node
//
// check-injection-budget.mjs — DX-3053.
//
// Publish-time gate: refuses a publish whose measured injection totals
// exceed an agreed ceiling. Reuses scripts/measure-injection.mjs to get the
// real numbers (R-16 / PLN-11 — extend an existing tool, never build a
// second one that re-implements hook execution).
//
// CEILINGS (AC 32513 — one named constant, carrying the deciding card id)
// -------------------------------------------------------------------------
// DX-3347 is the decision that set today's injection shape: one mantra file
// at SessionStart (startup/resume/compact only), every standing per-turn
// reminder deleted. Its own measurement (card comment 6999, reproduced here
// via scripts/measure-injection.mjs at origin/main commit ae177d0) recorded:
//   - per-turn (UserPromptSubmit, unconditional): 23B — the wall-clock line,
//     the one thing DX-3347 explicitly kept (since DX-4234 the 50 Arms module's
//     time stamp on prompt.submit, measured by running its pure `stamp`).
//   - session-start (SessionStart, fires at startup): 26,373B. Not gated any more (DX-4235): a plugin's hooks are one
//     native module with no command hooks, and what a module says at a session start is the dashboard's (registry and
//     server) text, delivered for a plan-connected session only, with no offline bytes to count.
// Only prompts are stamped (CP-52): a tool call carries no time stamp, so the
// gate polices the prompt stamp alone.
//
// Ceilings give MODEST headroom over the measured DX-3347 numbers: enough
// to absorb ordinary content growth (a skill body gaining a paragraph, the
// clock format picking up a few characters), nowhere near enough to let a
// standing per-turn mandate sneak back in unnoticed (the pre-DX-3347 shape
// measured 3,715B/turn — DX-3278 comment 6976).
//   PER_TURN_CEILING_BYTES = 200        — ~8.7x the measured 23B prompt
//                                         stamp; ~18x under the pre-DX-3347
//                                         3,715B/turn total.
export const CEILING_DECISION_CARD = "DX-3347";
export const PER_TURN_CEILING_BYTES = 200;

// CP-338: the repo's root CLAUDE.md is loaded whole into every session and
// every sub-agent opened in this repo, on every turn. It holds only must and
// must-not rules naming their docs pages (docs/pages); explanation lives on the
// pages. The ceiling is the top of the placement standard's budget for a repo's
// instruction file (about 24 to 30 kB); the file had grown to 176 kB.
export const CLAUDE_MD_CEILING_DECISION_CARD = "CP-338";
export const CLAUDE_MD_CEILING_BYTES = 30_000;

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MEASURE_SCRIPT = path.join(REPO_ROOT, "scripts", "measure-injection.mjs");

// Pure evaluator, exported so a test can feed a synthetic (deliberately
// over-budget) totals fixture and prove the check FAILS (AC 32514) without
// needing to build a real oversized hook script.
export function evaluateBudget(
  totals,
  ceilings = { perTurn: PER_TURN_CEILING_BYTES, claudeMd: CLAUDE_MD_CEILING_BYTES }
) {
  const perTurn = totals.perTurnUnconditional;
  const claudeMd = totals.claudeMdBytes;
  if (!Number.isInteger(perTurn) || !Number.isInteger(claudeMd)) {
    throw new Error(
      `injection totals must carry integer perTurnUnconditional and claudeMdBytes, got ${JSON.stringify(totals)}`
    );
  }
  const failures = [];
  if (perTurn > ceilings.perTurn) {
    failures.push(
      `per-turn (the prompt stamp, ${perTurn}B) exceeds the ${ceilings.perTurn}B ceiling set by ${CEILING_DECISION_CARD}`
    );
  }
  if (claudeMd > ceilings.claudeMd) {
    failures.push(
      `CLAUDE.md (${claudeMd}B, loaded into every session and sub-agent) exceeds the ${ceilings.claudeMd}B ceiling set by ${CLAUDE_MD_CEILING_DECISION_CARD}: move explanation to its docs page in docs/pages and keep only the rule`
    );
  }
  return { ok: failures.length === 0, perTurn, claudeMd, failures };
}

function measureRealTotals() {
  const out = execFileSync("node", [MEASURE_SCRIPT, "--json"], {
    cwd: REPO_ROOT,
    maxBuffer: 10 * 1024 * 1024,
  });
  const totals = JSON.parse(out.toString("utf8")).totals;
  return { ...totals, claudeMdBytes: fs.statSync(path.join(REPO_ROOT, "CLAUDE.md")).size };
}

function main() {
  const args = process.argv.slice(2);
  const totalsJsonIdx = args.indexOf("--totals-json");

  // TEST-ONLY escape hatch (AC 32514): a fixture path in place of a real
  // measurement, so the ceiling-fail path is provable without an actual
  // over-budget hook script. Production callers never pass this.
  const totals =
    totalsJsonIdx !== -1
      ? JSON.parse(fs.readFileSync(args[totalsJsonIdx + 1], "utf8"))
      : measureRealTotals();

  const result = evaluateBudget(totals);
  if (result.ok) {
    console.log(
      `Injection budget OK — per-turn ${result.perTurn}B (ceiling ${PER_TURN_CEILING_BYTES}B), CLAUDE.md ${result.claudeMd}B (ceiling ${CLAUDE_MD_CEILING_BYTES}B).`
    );
    process.exit(0);
  }
  console.error("Injection budget check FAILED:");
  for (const f of result.failures) console.error(`  - ${f}`);
  process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
