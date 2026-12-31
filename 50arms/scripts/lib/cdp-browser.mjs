// a dependency-free Chrome DevTools Protocol client over the machine's own Chrome or Edge.
// The plugin ships no node_modules, so Playwright is not resolvable from it; Node 22's built-in
// WebSocket plus an installed Chromium-family browser is all a capture needs.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

/** Interval of every wait in this tool: the one `poll` loop. */
export const POLL_MS = 100;
/** How long the last probe of a wait, which may start at its deadline, has to answer. */
const LAST_PROBE_MS = 1000;
export const PROFILE_PREFIX = "50arms-capture-";
/** The browser's own temporary folder, inside its profile so that it is deleted with it. */
const BROWSER_TEMP = "temp";
/** Windows holds a profile's files briefly after the browser exits (Crashpad); rmSync retries EBUSY/EPERM/ENOTEMPTY with this. */
const RM_RETRY = { maxRetries: 10, retryDelay: 200 };
const STDERR_TAIL_CHARS = 2000;
const EXIT_WAIT_MS = 5000;
const MIN_NODE_MAJOR = 22;
/** Shell convention: 128 + the signal number. */
const EXIT_SIGINT = 130;
const EXIT_SIGTERM = 143;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The single wait loop: resolves with the first truthy probe, throws once `timeoutMs` has passed, also when a probe never
 * answers (a page or frame whose script never ends). `what` may be a function, asked only for that message.
 */
export async function poll(what, timeoutMs, probe) {
  const deadline = Date.now() + timeoutMs;
  const timedOut = () => new Error(`timed out after ${timeoutMs}ms waiting for ${typeof what === "function" ? what() : what}`);
  const answered = async () => {
    for (;;) {
      const v = await probe();
      if (v) return v;
      if (Date.now() > deadline) throw timedOut();
      await sleep(POLL_MS);
    }
  };
  let timer;
  const neverAnswered = new Promise((_, reject) => {
    timer = setTimeout(() => reject(timedOut()), timeoutMs + LAST_PROBE_MS);
  });
  try {
    return await Promise.race([answered(), neverAnswered]);
  } finally {
    clearTimeout(timer);
  }
}

/** Node's global WebSocket arrived in 22; older Nodes would fail mid-run with a confusing ReferenceError. */
export function requireNode(version = process.versions.node) {
  if (Number(version.split(".")[0]) < MIN_NODE_MAJOR) {
    throw new Error(`capture-screenshot needs Node ${MIN_NODE_MAJOR} or newer (this is ${version}): its WebSocket is built in`);
  }
}

const WIN_APPS = ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"];
const MAC_APPS = ["Google Chrome.app/Contents/MacOS/Google Chrome", "Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "Chromium.app/Contents/MacOS/Chromium"];
const LINUX_NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable"];

function candidates({ env, platform, home }) {
  if (platform === "win32") {
    return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]
      .filter(Boolean)
      .flatMap((root) => WIN_APPS.map((app) => path.win32.join(root, app)));
  }
  if (platform === "darwin") {
    return ["/Applications", path.join(home, "Applications")].flatMap((root) => MAC_APPS.map((app) => path.join(root, app)));
  }
  const dirs = [...(env.PATH ?? "").split(path.delimiter).filter(Boolean), "/opt/google/chrome", "/snap/bin"];
  return dirs.flatMap((dir) => LINUX_NAMES.map((name) => path.join(dir, name)));
}

/**
 * CHROME_PATH wins; otherwise the first installed Chrome/Edge for this platform. Throws when there is none.
 * From WSL a Windows browser under /mnt/c is deliberately not used: it would need a Windows-side profile
 * directory and a DevTools port WSL cannot reliably reach, so WSL needs a browser installed inside it.
 */
export function findBrowser({ env = process.env, exists = existsSync, platform = process.platform, home = homedir() } = {}) {
  if (env.CHROME_PATH) {
    if (!exists(env.CHROME_PATH)) throw new Error(`CHROME_PATH points at ${env.CHROME_PATH}, which does not exist`);
    return env.CHROME_PATH;
  }
  const found = candidates({ env, platform, home }).find((p) => exists(p));
  if (found) return found;
  const wsl = env.WSL_DISTRO_NAME ? " (inside WSL a Windows browser cannot be driven: install Chromium in WSL)" : "";
  throw new Error(`no Chrome or Edge found: install one or set CHROME_PATH to a Chromium-family executable${wsl}`);
}

class Session {
  #ws;
  #next = 1;
  #pending = new Map();
  #listeners = new Set();

  constructor(ws) {
    this.#ws = ws;
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.#pending.get(msg.id);
        if (!p) return console.warn(`capture-screenshot: ignoring a reply to unknown request ${msg.id}`);
        this.#pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result);
      } else {
        // A request in flight on a session that ended is never answered.
        if (msg.method === "Target.detachedFromTarget") this.#rejectPending("the frame went away", (p) => p.sessionId === msg.params.sessionId);
        for (const l of this.#listeners) l(msg.method, msg.params);
      }
    });
    ws.addEventListener("close", () => this.#rejectPending("the browser closed the connection", () => true));
  }

  #rejectPending(reason, isEnded) {
    for (const [id, p] of this.#pending) {
      if (!isEnded(p)) continue;
      this.#pending.delete(id);
      p.reject(new Error(reason));
    }
  }

  /** `sessionId` names the attached frame the request is for; without one it is for the page. */
  send(method, params = {}, sessionId = undefined) {
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { method, sessionId, resolve, reject });
      this.#ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  /** Runs a page program and returns its value (its remote object with `returnByValue: false`). */
  async evaluate(expression, options = {}, sessionId = undefined) {
    const params = { expression, returnByValue: true, ...options };
    const r = await this.send("Runtime.evaluate", params, sessionId);
    if (r.exceptionDetails) {
      throw new Error(`page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    }
    return params.returnByValue ? r.result.value : r.result;
  }

  /** Subscribes to protocol events; returns the unsubscribe function. */
  on(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  close() {
    this.#ws.close();
  }
}

/**
 * Stops the browser (`exited()` says whether every process of it has ended), then deletes its profile. A browser still running
 * keeps writing into its profile and brings back what a delete removed, so the delete waits for the exit, a forced one too.
 */
export async function endBrowser({ child, exited, profile, exitWaitMs = EXIT_WAIT_MS }) {
  // A profile that will not delete must not mask a capture already written (or the real launch error).
  try {
    if (child && !exited()) await stopBrowser(child, exited, exitWaitMs);
    if (profile) rmSync(profile, { recursive: true, force: true, ...RM_RETRY });
  } catch (e) {
    console.warn(`capture-screenshot: could not remove ${profile}: ${e.message}`);
  }
}

/** Asks the browser to exit; one that is still running after `exitWaitMs` is killed, and waited for again. */
async function stopBrowser(child, exited, exitWaitMs) {
  child.kill();
  const exitedPolitely = await poll("the browser to exit", exitWaitMs, exited).then(() => true, () => false);
  if (exitedPolitely) return;
  child.kill("SIGKILL");
  await poll("the browser to exit after SIGKILL", exitWaitMs, exited);
}

/**
 * The browser's environment. On Windows Chrome writes its unfinished component downloads into the temporary folder and leaves
 * them there when it is stopped, so it gets one of its own. TMPDIR stays as it is: Chrome puts a socket there on macOS and
 * Linux, and a longer folder can take that socket's path over the system's length limit.
 */
function browserEnv(profile) {
  const temp = path.join(profile, BROWSER_TEMP);
  mkdirSync(temp);
  return { ...process.env, TEMP: temp, TMP: temp };
}

/**
 * Launches a headless browser on a throwaway profile, drawing at `dpr`; returns a page session and a close().
 * Whatever fails, and on SIGINT/SIGTERM, the browser is killed and the profile removed.
 */
export async function launchPage(executable, timeoutMs, dpr) {
  let profile = null;
  let child = null;
  let session = null;
  let exited = false;
  // The processes the browser started (its network service above all) write into the profile for a moment after the browser itself has exited.
  let allExited = false;
  let stderrTail = "";

  const close = async () => {
    process.off("SIGINT", onSigint);
    process.off("SIGTERM", onSigterm);
    session?.close();
    await endBrowser({ child, exited: () => allExited, profile });
  };
  // The kill itself makes an in-flight wait fail; the signal's exit code outranks that error (see the script's catch).
  const onSignal = (code) => () => {
    process.exitCode = code;
    void close().finally(() => process.exit(code));
  };
  const onSigint = onSignal(EXIT_SIGINT);
  const onSigterm = onSignal(EXIT_SIGTERM);
  // Windows delivers no SIGTERM to a handler (and SIGINT only from a console), so there this path is best effort.
  process.once("SIGINT", onSigint);
  process.once("SIGTERM", onSigterm);

  try {
    profile = mkdtempSync(path.join(tmpdir(), PROFILE_PREFIX));
    child = spawn(
      executable,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu",
        // Edge on Windows otherwise starts itself again and exits at once, leaving a browser nothing here can stop; Chrome ignores it.
        "--edge-skip-compat-layer-relaunch",
        "--hide-scrollbars",
        // The page's own scale can be set later, but a frame in a process of its own refuses that and takes the browser's.
        `--force-device-scale-factor=${dpr}`,
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, env: browserEnv(profile) },
    );
    let spawnError = null;
    child.stderr.on("data", (d) => (stderrTail = (stderrTail + d).slice(-STDERR_TAIL_CHARS)));
    child.once("exit", () => (exited = true));
    // Each of those processes holds the browser's stderr, so it closes once the last one has ended.
    child.once("close", () => (allExited = true));
    // A spawn failure (ENOENT, EACCES) emits `error` and never `exit`.
    child.once("error", (e) => {
      exited = true;
      allExited = true;
      spawnError = e;
    });
    const port = await poll("the browser's DevTools port", timeoutMs, () => {
      if (spawnError) throw new Error(`could not start ${executable}: ${spawnError.message}`);
      if (exited) throw new Error(`${executable} exited ${child.exitCode} before it was ready`);
      const file = path.join(profile, "DevToolsActivePort");
      try {
        return readFileSync(file, "utf8").split("\n")[0] || null;
      } catch (e) {
        // Absent until the browser writes it; on Windows another process can hold it briefly (EBUSY with two concurrent captures).
        if (e.code === "ENOENT" || e.code === "EBUSY" || e.code === "EPERM") return null;
        throw e;
      }
    });
    const wsUrl = await poll("a page target", timeoutMs, async () => {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      return targets.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    });
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", () => reject(new Error("could not open the DevTools socket")), { once: true });
    });
    session = new Session(ws);
    return { session, close };
  } catch (e) {
    await close();
    throw stderrTail.trim() ? new Error(`${e.message}\nbrowser stderr (tail):\n${stderrTail.trim()}`) : e;
  }
}
