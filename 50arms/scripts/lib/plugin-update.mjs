// The install step of a session's update in place. Before an outdated session replaces its platform MCP server, the newest 50arms plugin and
// the newest `@50arms/platform-mcp` are installed, so the server's next start finds them installed and recorded (the launcher starts the
// recorded version). The session goes on working meanwhile, and a failed install leaves it on the versions it runs.
//
// PLATFORM MCP. `refreshInstall` (lib/dashboard-mcp-package.mjs): the registry's `latest`, installed with npm's cache revalidated
// (`--prefer-online`), then recorded. The same function the launcher's detached refresh runs.
//
// PLUGIN. Installed from a marketplace, the plugin's folder is `<claude dir>/plugins/cache/<marketplace>/<plugin>/<version>`: the
// marketplace copy is updated (`claude plugin marketplace update <marketplace>`), then the plugin in every scope it is installed in
// (`claude plugin update <plugin>@<marketplace> --scope <scope>`, run in the project folder for a project scope; a scope whose
// folder no longer exists is left out). The row this session loads (`loadedRow`) comes first and is what counts as installed; the other rows follow once the platform MCP is
// installed, so nothing that goes wrong with another project's row keeps this session from its update: such a row is named in the outcome. Run from any other folder (a plugin folder named to Claude Code, which hot-reloads it) there is nothing installed to update: the step is skipped and
// says so. The `claude` that runs is the one running this session: the program of process `CLAUDE_PID`. The engine puts `CLAUDE_PID` (its own
// pid) in every environment `$.process.hookEnv` answers, and `CLAUDE_CODE_EXECPATH` in none (measured on 2.1.335), so the path is
// asked of the operating system (`executableOfPid`), never guessed from an install folder.
//
// The outcome is one record, the first step of the update's progress: `{step: "update", ok, detail, installed, final?}`. It never throws:
// a failure is `ok: false` with its reason in `detail` (`final: true` when no later try can end otherwise), and the caller calls no update ready.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { oneLine, refreshInstall } from "./dashboard-mcp-package.mjs";

export const UPDATE_STEP = "update";
/** One `claude plugin ...` command may not wait longer than this. */
export const CLAUDE_CLI_TIMEOUT_MS = 120_000;
/** No other project's row is begun later than this after the first of them: the caller ends the whole script after ten minutes, and its outcome would be lost. */
export const OTHER_ROWS_WINDOW_MS = 120_000;

const POWERSHELL = "powershell.exe";

const SELF_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Where this plugin is installed from, read from its own folder: a marketplace install lives at
 * `<plugins dir>/cache/<marketplace>/<plugin>/<version>`; any other folder is a plugin folder. `root` defaults to CLAUDE_PLUGIN_ROOT.
 */
export function pluginInstallOf(root) {
  const parts = path.resolve(root).split(/[\\/]+/);
  const at = parts.lastIndexOf("cache");
  if (at < 1 || parts[at - 1] !== "plugins" || parts.length !== at + 4) return { kind: "plugin_folder", root };
  const [marketplace, plugin, version] = parts.slice(at + 1);
  const pluginsDir = path.resolve(root, ...Array(parts.length - at).fill(".."));
  return { kind: "marketplace", marketplace, plugin, version, pluginsDir, key: `${plugin}@${marketplace}` };
}

/** Claude Code's record of installed plugins, for a marketplace install. */
export const registryFile = (install) => path.join(install.pluginsDir, "installed_plugins.json");

/** The record lists no install of the plugin: unlike a record that cannot be read now, no later read changes that. */
export class NotInstalledError extends Error {}

/** The scopes the plugin is installed in, from the plugins dir's `installed_plugins.json`: `[{scope, projectPath?, version}]`. */
export function installedScopes(install) {
  const file = registryFile(install);
  let record;
  try {
    record = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`cannot read ${file} (${err.code ?? err.message}), so the installed plugin's scopes are unknown`);
  }
  const entries = record?.plugins?.[install.key];
  if (!Array.isArray(entries) || entries.length === 0) throw new NotInstalledError(`${file} lists no install of ${install.key}`);
  return entries.map((e) => ({ scope: e.scope, projectPath: e.projectPath, version: e.version }));
}

const same = (a, b) => path.resolve(a) === path.resolve(b);

/** `repositoryOf` the folder of a row, which can be another project's: one whose git files cannot be read counts as in none. */
function rowRepositoryOf(folder) {
  try {
    return repositoryOf(folder);
  } catch {
    return null;
  }
}

/**
 * The git repository a folder belongs to, as the real path of its shared git folder (a linked worktree's is its main checkout's), or null outside one (a worktree whose main checkout is gone is in none). Read from the files
 * git lays down, up from the folder, because a folder that no longer exists still belongs to the repository around it and no command starts in it.
 */
function repositoryOf(folder) {
  for (let dir = path.resolve(folder); ; dir = path.dirname(dir)) {
    const dotGit = path.join(dir, ".git");
    const stat = fs.statSync(dotGit, { throwIfNoEntry: false });
    if (stat?.isDirectory()) return fs.realpathSync.native(dotGit);
    if (stat?.isFile()) {
      const gitDir = path.resolve(dir, fs.readFileSync(dotGit, "utf8").replace(/^gitdir:/, "").trim());
      const common = path.join(gitDir, "commondir");
      // a submodule has no commondir: its git folder is its own
      const shared = fs.existsSync(common) ? path.resolve(gitDir, fs.readFileSync(common, "utf8").trim()) : gitDir;
      return fs.existsSync(shared) ? fs.realpathSync.native(shared) : null;
    }
    if (path.dirname(dir) === dir) return null;
  }
}

/**
 * The row Claude Code loads for a session of project folder `projectDir` (measured on 2.1.347, not documented): the first one, in the record's order, that is the person's or belongs to the same
 * git repository; outside a repository, only the very folder counts. Its update command picks the row it updates the same way within the scope it is given, so a later row of
 * a repository (a worktree's own) is neither updated nor loaded. Undefined when no row applies.
 */
export function loadedRow(rows, projectDir) {
  const repository = repositoryOf(projectDir);
  return rows.find((s) => s.projectPath === undefined || same(s.projectPath, projectDir) || (repository !== null && rowRepositoryOf(s.projectPath) === repository));
}

/** `loadedRow` of the record as it stands now. Throws when the record cannot be read or no row applies. */
export function loadedInstall(install, projectDir) {
  const row = loadedRow(installedScopes(install), projectDir);
  if (row === undefined) throw new NotInstalledError(`${install.key} is installed in no scope that covers ${projectDir}`);
  return row;
}

/** `<command> <args>`, output captured. Resolves the combined output on exit 0; rejects with one line otherwise (or on a timeout / a failed start). */
function runCommand(command, args, { spawnFn, env, cwd, timeoutMs }) {
  const label = `${path.basename(command, ".exe") === "claude" ? "claude" : command} ${args.join(" ")}`;
  return new Promise((resolve, reject) => {
    let output = "";
    let timedOut = false;
    const child = spawnFn(command, args, { env, cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`could not start ${label}: ${err.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error(`${label} took longer than ${timeoutMs / 1000}s`));
      if (code !== 0) {
        const last = output.split(/\r?\n/).filter((l) => l.trim()).at(-1) ?? "no output";
        return reject(new Error(`${label} exited ${code}: ${oneLine(last)}`));
      }
      resolve(output);
    });
  });
}

/**
 * The program that process `pid` runs, asked of the operating system: Windows `(Get-Process -Id <pid>).Path`, Linux the `/proc/<pid>/exe`
 * link, macOS `ps -o comm=`. Throws when it cannot be read.
 */
export async function executableOfPid(pid, { spawnFn = spawn, platform = process.platform, timeoutMs = CLAUDE_CLI_TIMEOUT_MS } = {}) {
  if (!Number.isInteger(pid) || pid < 1) throw new Error(`${pid} is not a process id`);
  if (platform === "linux") return fs.readlinkSync(`/proc/${pid}/exe`);
  const [command, args] = platform === "win32"
    ? [POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${pid}).Path`]]
    : ["ps", ["-p", String(pid), "-o", "comm="]];
  const found = (await runCommand(command, args, { spawnFn, timeoutMs })).trim();
  if (!found) throw new Error(`${command} named no program for process ${pid}`);
  return found;
}

/** The `claude` running this session: the program of the engine's own pid, `env.CLAUDE_PID`. Throws with the reason when it cannot be named. */
async function claudeOf(env, { spawnFn, exeOfPid, timeoutMs }) {
  const raw = env.CLAUDE_PID;
  if (!/^[1-9][0-9]*$/.test(raw ?? "")) throw new Error(`CLAUDE_PID is ${raw === undefined ? "unset" : `"${raw}"`}, so the claude that runs this session cannot be found`);
  const program = await exeOfPid(Number(raw), { spawnFn, timeoutMs });
  if (!/^claude(\.exe)?$/i.test(path.basename(program))) throw new Error(`process ${raw} runs ${program}, not a claude program`);
  return program;
}

/** Whether the folder of a scope is there: no command starts in a missing one, and a removed project (a git worktree) leaves its row in the record. */
const folderExists = (s) => s.projectPath === undefined || fs.existsSync(s.projectPath);

/** Updates the plugin in one row, from the row's own folder, or from the session's when that is gone. */
const updateRow = (install, row, { projectDir, env, spawnFn, claude, timeoutMs }) =>
  runCommand(claude, ["plugin", "update", install.key, "--scope", row.scope], { spawnFn, env, cwd: folderExists(row) ? row.projectPath : projectDir, timeoutMs });

/** Updates the marketplace copy, then the row this session loads: reached from the session's own folder also when its own folder is gone. Returns that row as it stood before, and the version it loads now. */
async function updateOwnRow(install, options) {
  const { projectDir, env, spawnFn, claude, timeoutMs } = options;
  await runCommand(claude, ["plugin", "marketplace", "update", install.marketplace], { spawnFn, env, timeoutMs });
  const own = loadedInstall(install, projectDir);
  await updateRow(install, own, options);
  return { own, version: loadedInstall(install, projectDir).version };
}

/**
 * Updates the plugin in every row but `own` (those other sessions load), and says what became of them, as phrases of the outcome's detail. Nothing here fails the step: a session that
 * loads one of these rows installs it for itself.
 */
async function updateOtherRows(install, own, options) {
  const missing = [];
  const failed = [];
  const skipped = [];
  const until = Date.now() + options.otherRowsWindowMs;
  for (const row of installedScopes(install).filter((r) => r.scope !== own.scope || r.projectPath !== own.projectPath)) {
    if (!folderExists(row)) missing.push(row.projectPath);
    else if (Date.now() >= until) skipped.push(nameOf(row));
    else await updateRow(install, row, options).catch((err) => failed.push(`${nameOf(row)} (${err.message})`));
  }
  const rows = installedScopes(install);
  const behind = rows.filter((s) => s.projectPath !== undefined && folderExists(s) && loadedRow(rows, s.projectPath).version !== s.version);
  return [
    ...(missing.length > 0 ? [`left out where the project folder no longer exists: ${missing.join(", ")}`] : []),
    ...(failed.length > 0 ? [`not updated for another project, whose own sessions try again: ${failed.join(", ")}`] : []),
    ...(skipped.length > 0 ? [`left to their own sessions, since the rows before them took too long: ${skipped.join(", ")}`] : []),
    ...(behind.length > 0 ? [`left behind by Claude Code's update command, and loaded by no session: ${behind.map((s) => `${s.projectPath} (${s.version})`).join(", ")}`] : []),
  ];
}

const nameOf = (row) => row.projectPath ?? `${row.scope} scope`;

/**
 * The update step. `ok: true` with what is installed (`installed.platform_mcp`, `installed.plugin`: the versions, or `skipped`), or
 * `ok: false` with the reason: then no update is ready to be applied. `projectDir` is the session's project folder. Seams: `spawnFn` (the `claude` commands and npm), `claude` (its path; else `env.CLAUDE_PID`'s program, `exeOfPid` the seam),
 * `root` (the plugin folder), plus `refreshInstall`'s own (`fetchFn`, `npm`, `installTimeoutMs`).
 */
export async function updateForRestart({ projectDir, env = process.env, spawnFn = spawn, claude, exeOfPid = executableOfPid, root = env.CLAUDE_PLUGIN_ROOT ?? SELF_ROOT, cliTimeoutMs = CLAUDE_CLI_TIMEOUT_MS, otherRowsWindowMs = OTHER_ROWS_WINDOW_MS, ...installOptions } = {}) {
  const installed = { platform_mcp: null, plugin: null };
  const fail = (what, err) => ({ step: UPDATE_STEP, ok: false, detail: oneLine(`${what} failed: ${err.message}`), installed, ...(err instanceof NotInstalledError ? { final: true } : {}) });
  const install = pluginInstallOf(root);
  const notes = [];
  let otherRows = async () => [];
  if (install.kind === "plugin_folder") {
    installed.plugin = "skipped";
    notes.push(`plugin run from the plugin folder ${install.root}: no marketplace install to update, skipped`);
  } else {
    try {
      claude ??= await claudeOf(env, { spawnFn, exeOfPid, timeoutMs: cliTimeoutMs });
      const options = { projectDir, env, spawnFn, claude, timeoutMs: cliTimeoutMs, otherRowsWindowMs };
      const { own, version } = await updateOwnRow(install, options);
      installed.plugin = version;
      notes.push(`plugin ${install.key} updated to ${version}`);
      otherRows = () => updateOtherRows(install, own, options);
    } catch (err) {
      return fail("updating the plugin", err);
    }
  }
  try {
    installed.platform_mcp = await refreshInstall({ env, spawnFn, ...installOptions });
  } catch (err) {
    return fail("installing the newest platform MCP", err);
  }
  // this session's update is installed by now: whatever the other projects' rows meet is named, and never fails it
  notes.push(...(await otherRows().catch((err) => [`the other projects' rows could not be updated: ${oneLine(err.message)}`])));
  return { step: UPDATE_STEP, ok: true, detail: `platform MCP ${installed.platform_mcp} installed and recorded; ${notes.join(", ")}`, installed };
}
