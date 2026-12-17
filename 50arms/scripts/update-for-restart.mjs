#!/usr/bin/env node
// The update's first step: installs the newest plugin and platform MCP for an outdated session (lib/plugin-update.mjs) and prints its outcome as ONE JSON
// line on stdout. Exit 0 when they are installed, 1 when the install failed (`final: true` when no later try can end otherwise).
// The install follows the project folder's own release tag (`DANXBOT_MCP_DIST_TAG` of its settings, as the launcher reads it), so a canary folder gets the canary release, never `latest`.
//   node update-for-restart.mjs [project folder]
import { distTagChoice } from "./dashboard-mcp-server.mjs";
import { updateForRestart } from "./lib/plugin-update.mjs";

let outcome;
try {
  const projectDir = process.argv[2] || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  outcome = await updateForRestart({ projectDir, tag: distTagChoice(process.env, projectDir).tag });
} catch (err) {
  outcome = { step: "update", ok: false, detail: `the release tag of the project folder could not be read: ${err.message}`, installed: { platform_mcp: null, plugin: null } };
}
process.stdout.write(`${JSON.stringify(outcome)}
`);
process.exit(outcome.ok ? 0 : 1);
