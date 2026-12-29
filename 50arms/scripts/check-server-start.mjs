#!/usr/bin/env node
// The update's step `server`, its first part: the new version is started ONCE as a check, before the session's old server is ended. It runs the start entry
// itself (`mcpServers.platform` of the plugin's manifest: its command, args and env, as Claude Code runs them), so the start script reads the session's own root
// file and runs the very launcher Claude Code will run. That covers the start script, the launcher and the server in one check.
//
// It passes only when (1) the folder the start script prints (its one stderr line) is the plugin folder this session runs, (2) the server answers `initialize` and
// `tools/list`, and (3) the version in that list (the description of `restart_notice` starts with `@50arms/platform-mcp <version>. `) meets the minimum.
// The server is ended through its input (a clean stop) and waited for until its process is gone: a server that still ran could take the session's pointer
// file under the wrong id. One that does not stop in time is ended hard and the check fails.
//
//   node check-server-start.mjs <plugin folder> <minimum platform MCP version>
// Prints ONE JSON line: `{ok: true, version, folder}` or `{ok: false, reason}`, with the `version` it found when that is below the minimum. Exit 0 when it passed.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The whole check's limit: the start script's wait (15 s), the launcher's start (an install of the recorded version when it is not installed yet), the two requests and the stop. */
export const CHECK_TIMEOUT_MS = 75_000;
/** How long the server may take to end after its input is closed. */
export const STOP_WAIT_MS = 10_000;
const NOTICE_TOOL = "restart_notice";
const VERSION_MARK = /^@50arms\/platform-mcp (\d+\.\d+\.\d+)\. /;

const strict = (v) => /^\d+\.\d+\.\d+$/.test(v ?? "");
const numbers = (v) => v.split(".").map(Number);
/** -1, 0 or 1; a value that is no strict x.y.z throws, so it is never read as older or newer. */
export function compareVersions(a, b) {
  if (!strict(a) || !strict(b)) throw new Error(`"${a}" and "${b}" must both be strict x.y.z versions`);
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** The version the tool list announces (the description of `restart_notice`), or null. */
export function announcedVersionOf(tools) {
  const tool = Array.isArray(tools) ? tools.find((t) => t?.name === NOTICE_TOOL) : undefined;
  const m = typeof tool?.description === "string" ? VERSION_MARK.exec(tool.description) : null;
  return m === null ? null : m[1];
}

/**
 * Ends the checked server with everything it started: the start script's process imports the launcher in its own process, and the launcher runs the server as ITS child, so a signal to
 * the process we spawned alone would leave the server running (and re-claiming the session's pointer file). Windows: `taskkill /T /F` on the tree. Elsewhere the process was started
 * as its own process group leader, and the whole group gets SIGKILL.
 */
export function killTree(child, { platform = process.platform, run = spawnSync, kill = process.kill } = {}) {
  if (!child.pid) return;
  try {
    if (platform === "win32") run("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else kill(-child.pid, "SIGKILL");
  } catch {
    // the group or tree is already gone, or the call failed: the process itself is ended below
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // already gone
  }
}

/** A manifest text with its `${NAME:-default}` filled in from `env`, as Claude Code fills it in: the default stands only for a variable that is not set. */
const filledIn = (text, env) => text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-([^}]*)\}/g, (_all, name, fallback) => env[name] ?? fallback);

/** The start entry of the manifest, with its environment as Claude Code builds it: `base`, then the manifest's own `env` over it. */
export function startEntryOf(manifestPath, base) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const entry = manifest?.mcpServers?.platform;
  if (typeof entry?.command !== "string" || !Array.isArray(entry.args)) throw new Error(`${manifestPath} names no mcpServers.platform start entry`);
  // the plugin's option as the person set it, else the manifest's default: the check only needs a dashboard the server can name, it makes no call to it
  const dashboard = base.DANXBOT_PLUGIN_DASHBOARD_URL ?? base.CLAUDE_PLUGIN_OPTION_DASHBOARD_URL ?? manifest?.userConfig?.dashboard_url?.default;
  const env = { ...base, ...(dashboard === undefined ? {} : { DANXBOT_PLUGIN_DASHBOARD_URL: dashboard }) };
  for (const [key, value] of Object.entries(entry.env ?? {})) if (typeof value === "string" && !value.includes("${")) env[key] = value;
  return { command: filledIn(entry.command, base), args: entry.args, env };
}

/** Runs the check. Seams: `spawnFn`, `timeoutMs`, `stopWaitMs`, `base` (the environment). Never throws: `{ok: false, reason}`. */
export async function checkServerStart({ folder, minimum, base = process.env, spawnFn = spawn, killTreeFn = killTree, timeoutMs = CHECK_TIMEOUT_MS, stopWaitMs = STOP_WAIT_MS }) {
  let entry;
  try {
    if (!strict(minimum)) throw new Error(`the minimum version ${JSON.stringify(minimum)} is no strict x.y.z`);
    entry = startEntryOf(path.join(folder, ".claude-plugin", "plugin.json"), base);
  } catch (err) {
    return { ok: false, reason: err.message };
  }
  return new Promise((resolve) => {
    let settled = false;
    let stderr = "";
    let stdout = "";
    let printedFolder = null;
    const child = spawnFn(entry.command, entry.args, { env: entry.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" });
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      if (child.exitCode !== null || child.signalCode !== null) return resolve(outcome);
      // the clean stop: its input closes, and the server ends by itself; waited for until its process is gone
      let endedHard = false;
      const hard = setTimeout(() => {
        endedHard = true;
        killTreeFn(child);
      }, stopWaitMs);
      child.once("exit", () => {
        clearTimeout(hard);
        resolve(endedHard && outcome.ok ? { ok: false, reason: `the checked server did not stop within ${stopWaitMs / 1000} s and was ended hard` } : outcome);
      });
      try {
        child.stdin.end();
      } catch {
        killTreeFn(child);
      }
    };
    const limit = setTimeout(() => finish({ ok: false, reason: `the new version did not answer within ${timeoutMs / 1000} s${stderr ? `: ${stderr.trim().split(/\r?\n/).at(-1)}` : ""}` }), timeoutMs);
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    child.on("error", (err) => finish({ ok: false, reason: `the start entry could not start: ${err.message}` }));
    child.on("exit", (code, signal) => finish({ ok: false, reason: `the new version ended before it answered (${signal ?? `exit ${code}`})${stderr ? `: ${stderr.trim().split(/\r?\n/).at(-1)}` : ""}` }));
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      printedFolder ??= stderr.split(/\r?\n/).find((line) => line.trim() !== "")?.trim() ?? null;
    });
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      let at;
      while ((at = stdout.indexOf("\n")) >= 0) {
        const line = stdout.slice(0, at).trim();
        stdout = stdout.slice(at + 1);
        if (line === "") continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message?.id === 1) {
          if (message.error) return finish({ ok: false, reason: `the new version refused initialize: ${JSON.stringify(message.error).slice(0, 200)}` });
          send({ method: "notifications/initialized" });
          send({ id: 2, method: "tools/list", params: {} });
        } else if (message?.id === 2) {
          if (message.error) return finish({ ok: false, reason: `the new version refused tools/list: ${JSON.stringify(message.error).slice(0, 200)}` });
          const version = announcedVersionOf(message.result?.tools);
          if (printedFolder === null || path.resolve(printedFolder) !== path.resolve(folder)) {
            return finish({ ok: false, reason: `the start script ran the plugin folder ${printedFolder ?? "(it printed none)"}, not this session's ${folder}` });
          }
          if (version === null) return finish({ ok: false, reason: `the new version's tool list carries no version in the description of ${NOTICE_TOOL}` });
          if (compareVersions(version, minimum) < 0) return finish({ ok: false, reason: `the new version ${version} is below the minimum ${minimum}`, version });
          finish({ ok: true, version, folder: printedFolder });
        }
      }
    });
    send({ id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "50arms-start-check", version: "1" } } });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [folder, minimum] = process.argv.slice(2);
  const outcome = folder && minimum ? await checkServerStart({ folder, minimum }) : { ok: false, reason: "needs the plugin folder and the minimum version" };
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  process.exit(outcome.ok ? 0 : 1);
}
