// The end of a session's own platform MCP server, for the in-place update of a desktop session. Two rules, kept here and nowhere else:
//
// 1. PROOF. A server is the session's own only when walking its parent processes upward, however many steps (a shell prefix, a Windows node run through
//    cmd.exe, a version manager's shim may sit between the engine and node), reaches this session's engine (`CLAUDE_PID`). The walk stops at the first process
//    with no parent, or one whose parent cannot be read, and then ends nothing: a server that is not a descendant of this session's engine is never ended.
//    `proveOwnServer` is the one function that proves it (item 101829); the launcher and any wrapper above the server are NOT ended, they end by themselves with it.
// 2. END. The server is ended with SIGKILL on every system, never SIGTERM or SIGINT: a clean stop deletes the session's pointer file, and a cleared session
//    whose pointer is gone comes back signed out. A hard end loses no usage (the dashboard keeps how far each transcript was read).
//
// The pointer file (`<home>/.config/danxbot/session-hosts/<CLAUDE_CODE_HOST_SESSION_ID>.json`, `{schema_version: 1, sessionId, pid}`) names the server's pid.
import { execFile } from "node:child_process";
import fs from "node:fs";

/** How many parent steps the walk makes at most; a chain longer than any real one is a cycle or a reused pid, never a server. */
export const MAX_PARENT_STEPS = 32;
/** How long a server may take to be gone after SIGKILL. */
export const GONE_WAIT_MS = 10_000;
const GONE_POLL_MS = 100;
const READ_TIMEOUT_MS = 20_000;

const isPid = (value) => Number.isInteger(value) && value > 0;

/**
 * Whether `serverPid` descends from `enginePid`. `parentOf(pid)` answers the parent's pid, or `null` when the process has none or it cannot be read (it may
 * also throw: that is the same). `{ok: true, chain}` names the pids from the server up to the engine; `{ok: false, reason}` names where the walk stopped.
 */
export async function proveOwnServer({ serverPid, enginePid, parentOf, maxSteps = MAX_PARENT_STEPS }) {
  if (!isPid(serverPid)) return { ok: false, reason: `the server's pid ${JSON.stringify(serverPid)} is not a process id` };
  if (!isPid(enginePid)) return { ok: false, reason: `the session's engine pid ${JSON.stringify(enginePid)} is not a process id` };
  if (serverPid === enginePid) return { ok: false, reason: `the server's pid ${serverPid} is the engine's own` };
  const chain = [serverPid];
  let at = serverPid;
  for (let step = 0; step < maxSteps; step++) {
    let parent;
    try {
      parent = await parentOf(at);
    } catch (err) {
      return { ok: false, reason: `the parent of process ${at} could not be read (${err.message}); the chain so far is ${chain.join(" <- ")}` };
    }
    if (!isPid(parent)) return { ok: false, reason: `process ${at} has no readable parent; the chain so far is ${chain.join(" <- ")}, which does not reach the session's engine ${enginePid}` };
    chain.push(parent);
    if (parent === enginePid) return { ok: true, chain };
    if (chain.indexOf(parent) !== chain.length - 1) return { ok: false, reason: `the parents of process ${serverPid} loop (${chain.join(" <- ")}), never reaching the session's engine ${enginePid}` };
    at = parent;
  }
  return { ok: false, reason: `the parents of process ${serverPid} go more than ${maxSteps} steps up (${chain.join(" <- ")}) without reaching the session's engine ${enginePid}` };
}

/** `<command> <args>`, its standard output on exit 0; rejects otherwise. */
function output(command, args, { execFileFn, timeoutMs }) {
  return new Promise((resolve, reject) => {
    execFileFn(command, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });
}

/** The parent pid of `pid` asked of the operating system (Linux `/proc/<pid>/stat`, Windows CIM, macOS `ps`); `null` when the process or its parent is not readable. */
export async function parentPidOf(pid, { platform = process.platform, readFile = (file) => fs.readFileSync(file, "utf8"), execFileFn = execFile, timeoutMs = READ_TIMEOUT_MS } = {}) {
  if (!isPid(pid)) return null;
  try {
    if (platform === "linux") {
      // the fields after the program's name, which sits in parentheses and may hold spaces and parentheses itself: state, then the parent pid
      const stat = readFile(`/proc/${pid}/stat`);
      const after = stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\s+/);
      const parent = Number(after[1]);
      return isPid(parent) ? parent : null;
    }
    if (platform === "win32") {
      const text = await output("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').ParentProcessId`], { execFileFn, timeoutMs });
      const parent = Number(text.trim());
      return isPid(parent) ? parent : null;
    }
    const text = await output("ps", ["-o", "ppid=", "-p", String(pid)], { execFileFn, timeoutMs });
    const parent = Number(text.trim());
    return isPid(parent) ? parent : null;
  } catch {
    return null;
  }
}

/** The server pid in the session's pointer file; throws with the reason when the file is not a readable pointer. */
export function pointerPid(pointerPath, readFile = (file) => fs.readFileSync(file, "utf8")) {
  let record;
  try {
    record = JSON.parse(readFile(pointerPath));
  } catch (err) {
    throw new Error(`the session's pointer file ${pointerPath} cannot be read (${err.code ?? err.message})`);
  }
  if (!isPid(record?.pid)) throw new Error(`the session's pointer file ${pointerPath} holds no process id`);
  return record.pid;
}

/** Whether `pid` names a running process (`EPERM` means it exists and belongs to someone else). */
export function isRunning(pid, kill = process.kill) {
  try {
    kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

/**
 * Ends this session's own server. Reads the pointer file, proves the server is a descendant of `enginePid` right now, then ends it with SIGKILL and waits until
 * it is gone. `{ok: true, pid}` or `{ok: false, reason}`; nothing is ended when the reason is the proof's. Seams: `parentOf`, `kill`, `isRunningFn`, `sleep`, `readFile`.
 */
export async function endOwnServer({
  pointerPath,
  enginePid,
  parentOf = parentPidOf,
  kill = process.kill,
  isRunningFn = isRunning,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  readFile,
  goneWaitMs = GONE_WAIT_MS,
}) {
  let serverPid;
  try {
    serverPid = pointerPid(pointerPath, readFile);
  } catch (err) {
    return { ok: false, reason: err.message };
  }
  if (!isRunningFn(serverPid)) return { ok: false, reason: `the server named by the pointer file (process ${serverPid}) is not running, so it is not ended` };
  const proof = await proveOwnServer({ serverPid, enginePid, parentOf });
  if (!proof.ok) return { ok: false, reason: `the server (process ${serverPid}) is not proven to be this session's own, so none is ended: ${proof.reason}` };
  try {
    kill(serverPid, "SIGKILL");
  } catch (err) {
    if (err?.code !== "ESRCH") return { ok: false, reason: `ending the server (process ${serverPid}) failed: ${err.message}` };
  }
  for (let waited = 0; isRunningFn(serverPid); waited += GONE_POLL_MS) {
    if (waited >= goneWaitMs) return { ok: false, reason: `the server (process ${serverPid}) was still running ${goneWaitMs / 1000} s after it was ended` };
    await sleep(GONE_POLL_MS);
  }
  return { ok: true, pid: serverPid };
}
