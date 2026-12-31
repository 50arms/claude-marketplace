// The ONE module that owns `@50arms/platform-mcp` for this plugin: which version runs and installing it.
// Its callers: the plugin's MCP server launcher (dashboard-mcp-server.mjs), which starts the server
// from the recorded version and refreshes the record.
// This file carries NO version literal.
//
// WHICH VERSION. The npm registry's version for the session's dist-tag (`latest`, or the tag the session folder names in
// `env.DANXBOT_MCP_DIST_TAG`, e.g. `canary`), recorded per tag: `latest` in `${CLAUDE_PLUGIN_DATA}/dashboard-mcp/current`, any other tag in
// `current-<tag>` beside it, so refreshing one tag's sessions never changes the version another tag's sessions start. The per-version
// install directories are shared by every tag.
// (temp file + rename, so a reader never sees a partial one). The launcher starts the server at once from the recorded version
// (`startVersion`: the recorded one, or, with none recorded, the registry's answer, installed and recorded), and beside it runs the
// refresh from the registry (`refreshInstall`) in a detached child it never waits for: a start that waited on a network install could
// overrun Claude Code's 30 s server start limit. The refresh records what it installed, outliving the launcher, so a 50 Arms publish
// reaches the session start after the one that found it, with no plugin release.
//
// WHY EXACT, NOT `latest` AT RUN TIME: `npx -y` never re-checks the registry once a version is cached, so an
// unpinned spec would keep serving whatever this machine cached first. The plugin runs an exact version; it reads which
// one instead of having it typed in.
//
// WHERE. `${CLAUDE_PLUGIN_DATA}/dashboard-mcp/<version>/node_modules/@50arms/platform-mcp/dist/` (the package's built entry point)
// one directory per version, run with plain `node`, never through a cold `npx -y` (measured 2026-10-01: npx paid ~1.6 s
// warm and ~4 s cold before the package started; the installed copy ran end to end in 0.6 s).
//
// HOW IT INSTALLS (node, no bash, no shell). npm installs into its own staging directory and only a complete,
// verified install is renamed into place, so no reader ever sees a half-written one. `renameSync` refuses a destination
// that already holds an install, so the loser of two sessions installing at once discards its copy and uses the winner's.
// The install is bounded (INSTALL_TIMEOUT_MS). How npm is started without a shell: `npmCommand`.
//
// The install passes `--prefer-online`. npm otherwise answers a package's index from its own disk cache, and a cache
// taken before a publish has no entry for the new version, so an install made seconds after the publish failed ETARGET
// ("No matching version found") for a version the registry had just served as `latest` (observed 2026-12-05).
// `--prefer-online` revalidates the cached index with the registry first.
//
// A record that exists but is unreadable or not a strict x.y.z is a loud failure naming the file, never read as "no
// record".
//
// The registry base URL is the public default; `DASHBOARD_MCP_REGISTRY_BASE_URL` overrides it and exists only as the
// tests' seam (like `DASHBOARD_MCP_REGISTRY_TIMEOUT_MS`).

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const DASHBOARD_MCP_PACKAGE_NAME = "@50arms/platform-mcp";

/** The dist-tag npm itself calls the default; a session whose folder names none runs it. */
export const DEFAULT_DIST_TAG = "latest";
/** The env key a session folder's settings name its dist-tag in (the same settings files that name `DANXBOT_DASHBOARD_URL`). */
export const DIST_TAG_ENV = "DANXBOT_MCP_DIST_TAG";
const DIST_TAG_NAME = /^[A-Za-z][A-Za-z0-9._-]*$/;
/** Whether `tag` is a valid npm dist-tag name: a plain word, never a version (npm refuses a tag that parses as semver). */
export function isDistTagName(tag) {
  return typeof tag === "string" && DIST_TAG_NAME.test(tag) && !/^v?\d+\.\d+\.\d+/.test(tag);
}

export const DEFAULT_REGISTRY_BASE_URL = "https://registry.npmjs.org";
export const REGISTRY_BASE_URL_ENV = "DASHBOARD_MCP_REGISTRY_BASE_URL";
export const REGISTRY_TIMEOUT_ENV = "DASHBOARD_MCP_REGISTRY_TIMEOUT_MS";
/** Tests only: a JS file this node runs in place of npm (the detached refresh is a real process, so no spawn seam reaches it). */
export const NPM_CLI_ENV = "DASHBOARD_MCP_NPM_CLI";
/** The variable in which a machine names the Node the plugin runs on (hooks/context/node.ts): the start entry runs this launcher on it, so `process.execPath` is that Node. */
export const NAMED_NODE_ENV = "FIFTY_ARMS_NODE";
/** Bounds the one registry request. */
export const REGISTRY_TIMEOUT_MS = 5_000;
/** an unreachable registry cannot wedge an install for longer than this. */
export const INSTALL_TIMEOUT_MS = 60_000;
/** A staging directory or an unused version directory older than this is removed (a younger stage is a concurrent install's). */
export const STALE_INSTALL_MS = 60 * 60 * 1000;
const STAGE_PREFIX = ".stage-";

/** Windows refuses a rename for a moment while another process (a reader, a virus scanner) has the file open: retry it. */
export const RENAME_RETRY_ATTEMPTS = 8;
export const RENAME_RETRY_BASE_MS = 25;
export const RENAME_RETRYABLE_CODES = ["EPERM", "EBUSY", "EACCES"];
/**
 * each process that runs an installed version (the server launcher, and, since the refresh became a separate process, the detached refresh child) leaves a lease file named by its
 * pid in `<version>/.leases/` while it runs, so a refresh in ANOTHER session never prunes a version a live session still runs.
 */
const LEASES_DIR = ".leases";

/**
 * the detached refresh child has no stderr of its own to a reader (a pipe it inherited would stay open after the launcher exits, and the MCP
 * transport may wait for it), so its failure line is appended here, and the NEXT launcher prints what was written since it last read (`drainRefreshLog`).
 */
export const REFRESH_LOG = "refresh.log";
export function refreshLogFile(env = process.env) {
  return path.join(installRoot(dataDirOf(env)), REFRESH_LOG);
}
/** Appends `text` (a whole line, newline included) to the refresh log. */
export function appendRefreshLog(text, env = process.env) {
  const file = refreshLogFile(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, text);
}
/**
 * The lines written to the refresh log since the last read, or "" for none. The file is renamed away first (atomic), so a line the child appends meanwhile
 * lands in a fresh file and is read next time, never lost; the renamed copy is read and removed. A copy left by a launcher that died between the rename
 * and the removal (`refresh.log.<pid>.read`, its pid gone) is read and removed here too, its lines first, so a crashed read leaves neither a file nor a lost line.
 */
export function drainRefreshLog(env = process.env, alive = isAlive) {
  const file = refreshLogFile(env);
  const dir = path.dirname(file);
  let text = "";
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  for (const name of names.sort()) {
    const m = name.match(/^refresh\.log\.(\d+)\.read$/);
    if (!m || (Number(m[1]) !== process.pid && alive(Number(m[1])))) continue; // a file named by OUR pid is a dead launcher's, the pid reused (this read has not made one yet)
    const orphan = path.join(dir, name);
    try {
      text += fs.readFileSync(orphan, "utf8");
      fs.rmSync(orphan, { force: true });
    } catch (err) {
      if (err.code !== "ENOENT") throw err; // another launcher took it first
    }
  }
  const taken = `${file}.${process.pid}.read`;
  try {
    fs.renameSync(file, taken);
  } catch (err) {
    if (err.code === "ENOENT") return text;
    throw err;
  }
  try {
    return text + fs.readFileSync(taken, "utf8");
  } finally {
    fs.rmSync(taken, { force: true });
  }
}

const STRICT_VERSION = /^\d+\.\d+\.\d+$/;
/** How much of a damaged record's content its error quotes. */
const DAMAGED_RECORD_EXCERPT_CHARS = 40;

/** Any message as one line: every failure here is reported in exactly one. */
export const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();

/** `<registry>/<name>/<tag>`, the name's slash encoded the way the registry's own tooling writes it. */
export function registryUrl(env = process.env, tag = DEFAULT_DIST_TAG) {
  const base = (env[REGISTRY_BASE_URL_ENV] || DEFAULT_REGISTRY_BASE_URL).replace(/\/+$/, "");
  return `${base}/${DASHBOARD_MCP_PACKAGE_NAME.replace("/", "%2F")}/${tag}`;
}

const specOf = (version) => `${DASHBOARD_MCP_PACKAGE_NAME}@${version}`;

/**
 * The registry's current version under dist-tag `tag` (`options.tag`, default `latest`), a strict `x.y.z`. Throws an Error naming the URL and the
 * reason on a network error, a timeout, a non-200 or a body that is not one.
 */
export async function resolveTagVersion({ env = process.env, fetchFn = fetch, timeoutMs, tag = DEFAULT_DIST_TAG } = {}) {
  const url = registryUrl(env, tag);
  const bound = timeoutMs ?? (Number(env[REGISTRY_TIMEOUT_ENV]) > 0 ? Number(env[REGISTRY_TIMEOUT_ENV]) : REGISTRY_TIMEOUT_MS);
  const fail = (reason) => new Error(`could not read ${url}: ${reason}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), bound);
  let response;
  let text;
  try {
    response = await fetchFn(url, { signal: controller.signal, headers: { accept: "application/json" } });
    if (response.status === 200) text = await response.text();
  } catch (err) {
    throw fail(controller.signal.aborted ? `no answer within ${bound}ms` : `network error (${err.cause?.code ?? err.message})`);
  } finally {
    clearTimeout(timer);
  }
  if (response.status !== 200) throw fail(`HTTP ${response.status}`);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw fail("the answer is not valid JSON");
  }
  const version = body?.version;
  if (typeof version !== "string" || !STRICT_VERSION.test(version)) {
    throw fail(`the answer is not a strict x.y.z version (${JSON.stringify(version ?? null)})`);
  }
  return version;
}

export function dataDirOf(env) {
  if (!env.CLAUDE_PLUGIN_DATA) throw new Error("CLAUDE_PLUGIN_DATA is not set: this only runs as part of the 50 Arms plugin");
  return env.CLAUDE_PLUGIN_DATA;
}

/** `${CLAUDE_PLUGIN_DATA}/dashboard-mcp`: the record, the per-version install directories and the staging directories. */
const installRoot = (dataDir) => path.join(dataDir, "dashboard-mcp");

/** `${CLAUDE_PLUGIN_DATA}/dashboard-mcp/current` (`latest`) or `current-<tag>` — beside the per-version install directories. */
export function recordFile(env = process.env, tag = DEFAULT_DIST_TAG) {
  return path.join(installRoot(dataDirOf(env)), tag === DEFAULT_DIST_TAG ? "current" : `current-${tag}`);
}

const BIN_REL = ["node_modules", ...DASHBOARD_MCP_PACKAGE_NAME.split("/"), "dist", "index.js"];
const versionDir = (dataDir, version) => path.join(installRoot(dataDir), version);

/** A version's installed entry point under the plugin data directory: the one layout `installVersion` lays down. */
export function installedBin(dataDir, version) {
  return path.join(versionDir(dataDir, version), ...BIN_REL);
}

/**
 * The recorded version; `null` ONLY when no record exists. A record that cannot be read or holds
 * something that is not a strict x.y.z throws, naming the file and the fix. No network.
 */
export function recordedVersionOrNull(env = process.env, tag = DEFAULT_DIST_TAG) {
  const file = recordFile(env, tag);
  const fix = `delete ${file} so the next start records a fresh version`;
  let text;
  try {
    text = fs.readFileSync(file, "utf8").trim();
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new Error(`the recorded ${DASHBOARD_MCP_PACKAGE_NAME} version in ${file} cannot be read (${err.code ?? err.message}); ${fix}`);
  }
  if (!STRICT_VERSION.test(text)) {
    throw new Error(
      `the recorded ${DASHBOARD_MCP_PACKAGE_NAME} version in ${file} is damaged (${JSON.stringify(text.slice(0, DAMAGED_RECORD_EXCERPT_CHARS))} is not x.y.z); ${fix}`,
    );
  }
  return text;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * `renameSync`, retried while Windows briefly refuses it (RENAME_RETRYABLE_CODES), waiting RENAME_RETRY_BASE_MS longer after
 * each refusal, at most RENAME_RETRY_ATTEMPTS tries. `settled()` is asked after each refusal: true means the rename no longer
 * needs to happen (a concurrent installer's copy is already in place), and the answer is false. True when renamed. Any
 * other error, or the last refusal, is thrown. `sleep` is the tests' seam.
 */
export function renameRetrying(from, to, fsApi = fs, settled = () => false, sleep = sleepSync) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      fsApi.renameSync(from, to);
      return true;
    } catch (err) {
      if (settled()) return false;
      if (attempt >= RENAME_RETRY_ATTEMPTS || !RENAME_RETRYABLE_CODES.includes(err.code)) throw err;
      sleep(RENAME_RETRY_BASE_MS * attempt);
    }
  }
}

/**
 * Temp file + rename: a reader sees the old record or the new one, never a partial. Concurrent
 * writers each use their own temp name. `fsApi` is the filesystem (a test seam for asserting the
 * mechanism).
 */
export function writeRecordedVersion(version, env = process.env, fsApi = fs, tag = DEFAULT_DIST_TAG) {
  const file = recordFile(env, tag);
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  const fail = (err) => new Error(`could not record version ${version} in ${file} (${err.code ?? err.message}); make ${path.dirname(file)} writable`);
  try {
    fsApi.mkdirSync(path.dirname(file), { recursive: true });
  } catch (err) {
    // before the temp file's cleanup, which on Linux throws ENOTDIR (hiding this reason) when the directory is a file.
    throw fail(err);
  }
  try {
    fsApi.writeFileSync(tmp, `${version}\n`);
    renameRetrying(tmp, file, fsApi);
  } catch (err) {
    throw fail(err);
  } finally {
    fsApi.rmSync(tmp, { force: true });
  }
}

/** The line a failed refresh prints: the reason and the version the session keeps running. */
export function keptLine(reason, version) {
  return `could not refresh the ${DASHBOARD_MCP_PACKAGE_NAME} version (${reason}); this session keeps running ${version}`;
}

/** The line when there is nothing to fall back to. */
export function noVersionLine(reason) {
  return `no ${DASHBOARD_MCP_PACKAGE_NAME} version is recorded and one could not be obtained (${reason}), so nothing that runs it can start`;
}

/**
 * How npm is started, with NO shell. Since Node 18.20.2 / 20.12.2 spawning a `.cmd` without `shell: true`
 * throws EINVAL, and a bare `npm` is not found at all (Windows' npm is `npm.cmd`; no PATHEXT lookup without a shell), so
 * on Windows the node running this runs npm's own CLI script, which every Windows node install (the official installer,
 * nvm-windows, a zip) keeps beside `node.exe` at `node_modules/npm/bin/`. Elsewhere `npm` on PATH is an
 * executable (a link to that same CLI script, or a distribution's script) that the OS starts directly, except on a Node the
 * machine named (`NAMED_NODE_ENV`): PATH then holds the repo's npm or none, so the named Node runs its own npm's CLI script, which
 * every Node install keeps at `../lib/node_modules/npm/bin/` from its `bin` folder.
 * Throws, naming the path, when a node that must have its own npm has none.
 */
export function npmCommand(platform = process.platform, execPath = process.execPath, exists = fs.existsSync, env = process.env) {
  // the tests' seam: the detached refresh is a real process, so a test names the npm it runs
  if (env[NPM_CLI_ENV]) return { command: execPath, args: [env[NPM_CLI_ENV]] };
  const isWindows = platform === "win32";
  if (!isWindows && env[NAMED_NODE_ENV] === undefined) return { command: "npm", args: [] };
  const cliInNpm = ["node_modules", "npm", "bin", "npm-cli.js"];
  const cli = isWindows ? path.win32.join(path.win32.dirname(execPath), ...cliInNpm) : path.posix.join(path.posix.dirname(execPath), "..", "lib", ...cliInNpm);
  if (!exists(cli)) throw new Error(`npm_not_found: the node running this (${execPath}) has no npm beside it at ${cli}`);
  return { command: execPath, args: [cli] };
}

/**
 * `npm <args>`, its output captured (never inherited: the launcher's stdout is the MCP stream). Resolves
 * `{code, signal, output}`; rejects with one line when npm cannot be started, outlives `timeoutMs` or is aborted (`abort`:
 * the refresh was stopped). A stopped npm is killed, and the rejection waits for it to close, so the caller's removal of
 * the stage finds no file npm still holds open.
 */
function runNpm(npm, args, { env, spawnFn, timeoutMs, label, abort }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stoppedBy = null;
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      abort?.removeEventListener("abort", onAbort);
      fn(value);
    };
    const child = spawnFn(npm.command, [...npm.args, ...args], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const stop = (reason) => {
      stoppedBy ??= reason;
      child.kill();
    };
    const timer = setTimeout(() => stop(`timeout: ${label} took longer than ${timeoutMs / 1000}s`), timeoutMs);
    const onAbort = () => stop(`aborted: ${label} was stopped`);
    if (abort?.aborted) onAbort();
    else abort?.addEventListener("abort", onAbort);
    child.on("error", (err) => settle(reject, new Error(`npm_not_started: could not start npm (${npm.command}) for ${label}: ${err.message}`)));
    child.on("close", (code, signal) => (stoppedBy === null ? settle(resolve, { code, signal, output }) : settle(reject, new Error(stoppedBy))));
  });
}

/**
 * Installs `version` into its own directory under the plugin data dir (when it is not installed already) and returns its
 * entry point. Throws ONE line naming why on a timeout, an npm failure, an install that left no entry point, or a rename
 * that failed for any reason but a concurrent install having won, or when `abort` fires (npm is killed, the stage removed).
 * Seams: `spawnFn` (npm's process), `npm` (from `npmCommand`), `installTimeoutMs`.
 */
export async function installVersion(version, { env = process.env, spawnFn = spawn, npm, installTimeoutMs = INSTALL_TIMEOUT_MS, abort } = {}) {
  const dataDir = dataDirOf(env);
  const bin = installedBin(dataDir, version);
  if (fs.existsSync(bin)) return bin;
  const spec = specOf(version);
  const root = installRoot(dataDir);
  fs.mkdirSync(root, { recursive: true });
  const stage = fs.mkdtempSync(path.join(root, STAGE_PREFIX));
  try {
    const result = await runNpm(
      npm ?? npmCommand(process.platform, process.execPath, fs.existsSync, env),
      ["install", "--prefix", stage, "--prefer-online", "--no-audit", "--no-fund", "--no-save", "--loglevel=error", spec],
      { env, spawnFn, timeoutMs: installTimeoutMs, label: `installing ${spec}`, abort },
    );
    if (result.code !== 0) {
      const last = result.output.split(/\r?\n/).filter((line) => line.trim()).at(-1) ?? "no output";
      throw new Error(`install_failed: npm install ${spec} exited ${result.code ?? result.signal}: ${oneLine(last)}`);
    }
    if (!fs.existsSync(path.join(stage, ...BIN_REL))) {
      throw new Error(`install_incomplete: npm install ${spec} succeeded but left no ${BIN_REL.join("/")}`);
    }
    try {
      // the rename refuses a destination that already holds an install (where `mv` would nest the stage inside
      // it), so the loser of a concurrent install keeps the winner's; ours is removed below.
      renameRetrying(stage, versionDir(dataDir, version), fs, () => fs.existsSync(bin));
    } catch (err) {
      throw new Error(`install_incomplete: could not move the verified install of ${spec} into place (${err.code ?? err.message})`);
    }
    return bin;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/** Whether a process is still there (signal 0 checks without signalling); one that exists but may not be signalled is there. */
export function isAlive(pid, kill = process.kill) {
  try {
    kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

/**
 * marks `version` as run by process `pid` until the returned release is called (its caller calls it at exit). A
 * process that dies without releasing leaves a lease whose pid is gone, which `pruneInstalls` reads as released.
 */
export function leaseVersion(version, { env = process.env, pid = process.pid } = {}) {
  const dir = path.join(versionDir(dataDirOf(env), version), LEASES_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, String(pid));
  fs.writeFileSync(file, "");
  return () => fs.rmSync(file, { force: true });
}

const PID_NAME = /^\d+$/;

/**
 * Whether a live process holds a lease on the version directory `dir`. A lease whose process is gone (one that crashed before
 * releasing it) is deleted as it is read, so dead leases never pile up.
 */
function isLeased(dir, alive) {
  const leases = path.join(dir, LEASES_DIR);
  let names;
  try {
    names = fs.readdirSync(leases);
  } catch (err) {
    if (err.code === "ENOENT") return false;
    throw err;
  }
  let held = false;
  for (const name of names.filter((n) => PID_NAME.test(n))) {
    if (alive(Number(name))) held = true;
    else fs.rmSync(path.join(leases, name), { force: true });
  }
  return held;
}

/**
 * Removes, under the plugin data dir, every staging directory and every version directory not named in `keep` that is
 * older than STALE_INSTALL_MS at `now` and that no live process leases (another session's server or live
 * reader may still run it, and its directory's age says nothing about that). A younger stage is a concurrent install's. Every
 * version directory's leases are read, kept and young ones included, so a lease left by a crashed process is deleted wherever it
 * is. An entry another session removed first is skipped (two sessions may prune at once). The record and anything not
 * shaped like a version or a stage are never touched. Seam: `alive` (pid liveness).
 */
export function pruneInstalls(keep, { env = process.env, now = Date.now(), alive = isAlive } = {}) {
  const root = installRoot(dataDirOf(env));
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const isStage = entry.name.startsWith(STAGE_PREFIX);
    const isVersion = STRICT_VERSION.test(entry.name);
    if (!isStage && !isVersion) continue;
    const dir = path.join(root, entry.name);
    // the leases are read (and the dead ones deleted) before anything decides whether the directory stays
    if (isVersion && (isLeased(dir, alive) || keep.includes(entry.name))) continue;
    let mtimeMs;
    try {
      ({ mtimeMs } = fs.statSync(dir));
    } catch (err) {
      if (err.code === "ENOENT") continue;
      throw err;
    }
    if (now - mtimeMs > STALE_INSTALL_MS) fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The version the launcher starts the server from, installed: the recorded one, with no registry request; with none
 * recorded, the registry's version for the tag, installed and then recorded. Returns `{version, bin}`. Throws one line when nothing
 * can start (no record and no registry answer, or a failed install).
 */
export async function startVersion(options = {}) {
  const env = options.env ?? process.env;
  const tag = options.tag ?? DEFAULT_DIST_TAG;
  const recorded = recordedVersionOrNull(env, tag);
  if (recorded !== null) return { version: recorded, bin: await installVersion(recorded, options) };
  let version;
  try {
    version = await resolveTagVersion(options);
  } catch (err) {
    throw new Error(noVersionLine(oneLine(err.message)));
  }
  const bin = await installVersion(version, options);
  writeRecordedVersion(version, env, fs, tag);
  return { version, bin };
}

/**
 * The refresh the detached refresh child runs (it outlives the launcher): the registry's version for the session's dist-tag is installed, THEN
 * recorded (the record only ever names an installed version, so the next start never pays a cold install). Returns
 * the version recorded. The running server is never touched: a new version is adopted at the next session start. Throws (the
 * child appends one line to refresh.log, which the next launcher prints, and keeps the recorded version). `options.abort` stops an install in flight (installVersion). Pruning old installs is the
 * caller's separate step (pruneInstalls), so a prune failure is never reported as a failed refresh.
 */
export async function refreshInstall(options = {}) {
  const env = options.env ?? process.env;
  const resolved = await resolveTagVersion(options);
  await installVersion(resolved, options);
  writeRecordedVersion(resolved, env, fs, options.tag ?? DEFAULT_DIST_TAG);
  return resolved;
}
