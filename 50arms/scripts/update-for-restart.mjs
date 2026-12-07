#!/usr/bin/env node
// Restart update step: runs the update step of an outdated session's restart (lib/plugin-update.mjs) and prints its outcome as ONE
// JSON line on stdout, the first step of the restart's progress. Exit 0 when the newest plugin and platform MCP are installed, 1 when the
// update failed: the restart must then fork nothing.
import { updateForRestart } from "./lib/plugin-update.mjs";

const outcome = await updateForRestart();
process.stdout.write(`${JSON.stringify(outcome)}\n`);
process.exit(outcome.ok ? 0 : 1);
