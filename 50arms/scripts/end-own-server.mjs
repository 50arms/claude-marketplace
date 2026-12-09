#!/usr/bin/env node
// The update's step `server`, its end: ends this session's own platform MCP server (lib/own-server.mjs holds the proof and the hard end) and prints the
// outcome as ONE JSON line on stdout: `{ok: true, pid}` or `{ok: false, reason}`. Exit 0 when the server was ended, 1 when it was not.
//   node end-own-server.mjs <pointer file> <engine pid>
import { endOwnServer } from "./lib/own-server.mjs";

const [pointerPath, enginePidText] = process.argv.slice(2);
const outcome = !pointerPath || !/^[1-9][0-9]*$/.test(enginePidText ?? "")
  ? { ok: false, reason: `needs the pointer file and the engine's pid, got ${JSON.stringify(process.argv.slice(2))}` }
  : await endOwnServer({ pointerPath, enginePid: Number(enginePidText) });
process.stdout.write(`${JSON.stringify(outcome)}\n`);
process.exit(outcome.ok ? 0 : 1);
