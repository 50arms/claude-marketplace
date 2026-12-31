import "./designated-test-container.mjs";
// CP-241: the end of a session's own platform MCP server (scripts/lib/own-server.mjs). The proof walks the server's parents up to this session's engine, however many
// steps; it stops at a process with no or an unreadable parent and then ends nothing; the end is SIGKILL and waits until the process is gone.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { endOwnServer, parentPidOf, pointerPid, proveOwnServer } from "../scripts/lib/own-server.mjs";

// a process table: pid -> parent pid (undefined or null: no parent; a function throws)
const table = (parents) => async (pid) => {
  const parent = parents[pid];
  if (typeof parent === "function") return parent();
  return parent ?? null;
};
const ENGINE = 100;

describe("proveOwnServer", () => {
  test("the server's parent is the launcher and the launcher's parent is the engine", async () => {
    const proof = await proveOwnServer({ serverPid: 300, enginePid: ENGINE, parentOf: table({ 300: 200, 200: ENGINE }) });
    assert.deepEqual(proof, { ok: true, chain: [300, 200, ENGINE] });
  });

  test("any number of processes between the engine and node (a shell prefix, cmd.exe, a version manager's shim) still proves it", async () => {
    const proof = await proveOwnServer({ serverPid: 500, enginePid: ENGINE, parentOf: table({ 500: 400, 400: 300, 300: 200, 200: ENGINE }) });
    assert.equal(proof.ok, true);
    assert.deepEqual(proof.chain, [500, 400, 300, 200, ENGINE]);
  });

  test("a walk that reaches a process with no parent ends nothing, and says where it stopped", async () => {
    const proof = await proveOwnServer({ serverPid: 300, enginePid: ENGINE, parentOf: table({ 300: 200, 200: null }) });
    assert.equal(proof.ok, false);
    assert.match(proof.reason, /process 200 has no readable parent/);
    assert.match(proof.reason, /300 <- 200/);
  });

  test("a parent that cannot be read (the read throws) ends nothing", async () => {
    const proof = await proveOwnServer({
      serverPid: 300,
      enginePid: ENGINE,
      parentOf: table({ 300: 200, 200: () => { throw new Error("access denied"); } }),
    });
    assert.equal(proof.ok, false);
    assert.match(proof.reason, /parent of process 200 could not be read \(access denied\)/);
  });

  test("a server that is a descendant of ANOTHER session's engine is never proven", async () => {
    const proof = await proveOwnServer({ serverPid: 300, enginePid: ENGINE, parentOf: table({ 300: 200, 200: 999, 999: 1 }) });
    assert.equal(proof.ok, false);
    assert.match(proof.reason, /does not reach the session's engine 100/);
  });

  test("a loop of parents, or a chain longer than any real one, is refused", async () => {
    const loop = await proveOwnServer({ serverPid: 300, enginePid: ENGINE, parentOf: table({ 300: 200, 200: 300 }) });
    assert.equal(loop.ok, false);
    assert.match(loop.reason, /loop/);
    const deep = await proveOwnServer({ serverPid: 1000, enginePid: ENGINE, maxSteps: 3, parentOf: async (pid) => pid - 1 });
    assert.equal(deep.ok, false);
    assert.match(deep.reason, /more than 3 steps/);
  });

  test("the engine's own pid, and pids that are no process ids, are refused", async () => {
    assert.equal((await proveOwnServer({ serverPid: ENGINE, enginePid: ENGINE, parentOf: table({}) })).ok, false);
    assert.equal((await proveOwnServer({ serverPid: 0, enginePid: ENGINE, parentOf: table({}) })).ok, false);
    assert.equal((await proveOwnServer({ serverPid: 300, enginePid: "100", parentOf: table({}) })).ok, false);
  });
});

describe("endOwnServer", () => {
  const pointer = (pid) => () => JSON.stringify({ schema_version: 1, sessionId: "s", pid });
  // a process table that says which pids run, and records the signals sent
  const world = (running, parents) => {
    const signals = [];
    return {
      signals,
      options: {
        pointerPath: "/home/u/.config/danxbot/session-hosts/local_1.json",
        enginePid: ENGINE,
        parentOf: table(parents),
        kill: (pid, signal) => {
          signals.push([pid, signal]);
          running.delete(pid);
        },
        isRunningFn: (pid) => running.has(pid),
        sleep: async () => {},
      },
    };
  };

  test("a proven server is ended with SIGKILL, and only the server: not its launcher", async () => {
    const w = world(new Set([300, 200]), { 300: 200, 200: ENGINE });
    const outcome = await endOwnServer({ ...w.options, readFile: pointer(300) });
    assert.deepEqual(outcome, { ok: true, pid: 300 });
    assert.deepEqual(w.signals, [[300, "SIGKILL"]], "never SIGTERM or SIGINT, which would delete the pointer file; never the launcher");
  });

  test("a server that is not proven is not ended: nothing is signalled", async () => {
    const w = world(new Set([300]), { 300: 777, 777: 1 });
    const outcome = await endOwnServer({ ...w.options, readFile: pointer(300) });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /not proven to be this session's own, so none is ended/);
    assert.deepEqual(w.signals, []);
  });

  test("a pointer file that cannot be read, or names a server that is not running, ends nothing", async () => {
    const w = world(new Set(), { 300: ENGINE });
    const unreadable = await endOwnServer({ ...w.options, readFile: () => { throw Object.assign(new Error("gone"), { code: "ENOENT" }); } });
    assert.equal(unreadable.ok, false);
    assert.match(unreadable.reason, /pointer file .* cannot be read \(ENOENT\)/);
    const notRunning = await endOwnServer({ ...w.options, readFile: pointer(300) });
    assert.equal(notRunning.ok, false);
    assert.match(notRunning.reason, /is not running/);
    assert.deepEqual(w.signals, []);
  });

  test("a server still running after the end fails the step, naming how long it waited", async () => {
    const running = new Set([300]);
    const w = world(running, { 300: ENGINE });
    const outcome = await endOwnServer({ ...w.options, kill: () => {}, readFile: pointer(300), goneWaitMs: 300 });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /still running 0.3 s after it was ended/);
  });

  test("pointerPid reads the server's pid from the pointer file and refuses any other shape", () => {
    assert.equal(pointerPid("p", pointer(42)), 42);
    assert.throws(() => pointerPid("p", () => JSON.stringify({ pid: "42" })), /holds no process id/);
    assert.throws(() => pointerPid("p", () => "not json"), /cannot be read/);
  });
});

describe("parentPidOf", () => {
  test("Linux: the parent is the second field after the program's name, which may hold spaces and parentheses", async () => {
    const readFile = () => "4321 (node (the) server) S 987 4321 4321 0 -1 4194560";
    assert.equal(await parentPidOf(4321, { platform: "linux", readFile }), 987);
  });

  test("Windows asks PowerShell for the CIM process's parent, hidden; macOS asks ps", async () => {
    const calls = [];
    const execFileFn = (command, args, options, done) => {
      calls.push({ command, args, options });
      done(null, "555\r\n");
    };
    assert.equal(await parentPidOf(77, { platform: "win32", execFileFn }), 555);
    assert.equal(calls[0].command, "powershell.exe");
    assert.match(calls[0].args.join(" "), /Win32_Process -Filter 'ProcessId=77'/);
    assert.equal(calls[0].options.windowsHide, true);
    assert.equal(await parentPidOf(77, { platform: "darwin", execFileFn }), 555);
    assert.deepEqual(calls[1].args, ["-o", "ppid=", "-p", "77"]);
  });

  test("a process that is gone or cannot be read has no parent; a value that is no pid has none either", async () => {
    assert.equal(await parentPidOf(77, { platform: "linux", readFile: () => { throw new Error("ENOENT"); } }), null);
    assert.equal(await parentPidOf(77, { platform: "win32", execFileFn: (c, a, o, done) => done(null, "\r\n") }), null);
    assert.equal(await parentPidOf(0, { platform: "linux" }), null);
  });
});
