import "./designated-test-container.mjs";
// DX-4538: the generic full-resolution capture tool every session's agents use (the plugin ships it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { CAPTURE_DEFAULTS, parseCaptureArgs } from "../scripts/lib/capture-args.mjs";
import { MAX_ERROR_CHARS, MAX_PAGE_ERRORS, PageErrors, describeException, redactUrls } from "../scripts/lib/page-errors.mjs";
import { WAIT_FOR_NOTICE, attachStep } from "../scripts/lib/capture-notices.mjs";
import { runLoginCmd } from "../scripts/lib/login-cmd.mjs";
import { PROFILE_PREFIX, endBrowser, findBrowser, poll, requireNode, sleep } from "../scripts/lib/cdp-browser.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(here, "../scripts/capture-screenshot.mjs");
const { width, height, dpr, mobileBelowWidth } = CAPTURE_DEFAULTS;

test("defaults to the desktop capture", () => {
  assert.deepEqual(parseCaptureArgs(["http://x/", "a.png"]), {
    url: "http://x/", out: "a.png", login: null, loginCmd: null, clicks: [], waitFor: null, width, height, dpr, isMobile: false, readyTimeoutMs: CAPTURE_DEFAULTS.readyTimeoutMs,
  });
});

test("phone flags set the size and mobile emulation; the threshold is exclusive", () => {
  const phone = parseCaptureArgs(["u", "p.png", "--width", "390", "--height", "844", "--dpr", "3"]);
  assert.equal(phone.isMobile, true);
  assert.deepEqual([phone.width, phone.height, phone.dpr], [390, 844, 3]);
  assert.equal(parseCaptureArgs(["u", "p.png", "--width", String(mobileBelowWidth - 1)]).isMobile, true);
  assert.equal(parseCaptureArgs(["u", "p.png", "--width", String(mobileBelowWidth)]).isMobile, false);
});

test("flags are kept apart from the positionals wherever they appear", () => {
  for (const argv of [
    ["--login", "http://l/", "u", "o.png"],
    ["u", "--login", "http://l/", "o.png"],
    ["u", "o.png", "--login", "http://l/"],
  ]) {
    const r = parseCaptureArgs(argv);
    assert.deepEqual([r.url, r.out, r.login], ["u", "o.png", "http://l/"]);
  }
  assert.equal(parseCaptureArgs(["u", "o.png", "--wait-for", "#ready"]).waitFor, "#ready");
});

for (const [argv, message] of [
  [[], /need exactly/],
  [["u", "o.png", "extra"], /need exactly/],
  [["u", "o.jpg"], /must end in \.png/],
  [["u", "o.png", "--width", "abc"], /--width must be a positive number/],
  [["u", "o.png", "--dpr", "0"], /--dpr must be a positive number/],
  [["u", "o.png", "--login"], /--login needs a value/],
  [["u", "o.png", "--login", "--width", "390"], /--login needs a value, got "--width"/],
  [["u", "o.png", "--login", "http://l/", "--login-cmd", "x"], /--login and --login-cmd are mutually exclusive/],
  [["u", "o.png", "--login-cmd"], /--login-cmd needs a value/],
  [["u", "o.png", "--scale", "1"], /unknown flag --scale/],
  [["u", "o.png", "--click", "#menu"], /--click needs --wait-for/],
]) {
  test(`refuses ${JSON.stringify(argv)}`, () => assert.throws(() => parseCaptureArgs(argv), message));
}

const only = (...present) => (p) => present.includes(p);

test("findBrowser: CHROME_PATH wins, a missing one is refused, none installed fails loudly", () => {
  assert.equal(findBrowser({ env: { CHROME_PATH: "/x/chrome" }, exists: () => true }), "/x/chrome");
  assert.throws(() => findBrowser({ env: { CHROME_PATH: "/x/chrome" }, exists: () => false }), /does not exist/);
  assert.throws(() => findBrowser({ env: {}, exists: () => false, platform: "linux", home: "/h" }), /no Chrome or Edge found/);
});

test("findBrowser: Linux searches PATH, macOS also searches ~/Applications", () => {
  const env = { PATH: ["/a/bin", "/b/bin"].join(path.delimiter) };
  const chromium = path.join("/b/bin", "chromium");
  assert.equal(findBrowser({ env, platform: "linux", home: "/h", exists: only(chromium) }), chromium);
  const mine = path.join("/h", "Applications", "Google Chrome.app/Contents/MacOS/Google Chrome");
  assert.equal(findBrowser({ env: {}, platform: "darwin", home: "/h", exists: only(mine) }), mine);
});

test("findBrowser: Windows reads Program Files, and WSL says why a Windows browser is not used", () => {
  const edge = path.win32.join("C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe");
  assert.equal(
    findBrowser({ env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" }, platform: "win32", exists: only(edge) }),
    edge,
  );
  assert.throws(
    () => findBrowser({ env: { WSL_DISTRO_NAME: "Ubuntu", PATH: "" }, platform: "linux", home: "/h", exists: () => false }),
    /Windows browser cannot be driven: install Chromium in WSL/,
  );
});

test("requireNode refuses a Node older than 22 with a clear message", () => {
  assert.throws(() => requireNode("20.11.0"), /needs Node 22 or newer \(this is 20\.11\.0\)/);
  assert.doesNotThrow(() => requireNode("22.0.0"));
});

// CP-239, EV-793: a browser that misses the polite exit window is force-killed, and a real Chromium keeps writing into its profile
// until that kill lands, bringing back what a delete removed. The fake browser here does the same, with no real process.
test("a browser slow to exit is ended before its profile is deleted, so nothing it writes is left behind", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capture-test-"));
  const profile = path.join(dir, `${PROFILE_PREFIX}slow`);
  mkdirSync(profile);
  let exited = false;
  const writes = setInterval(() => {
    if (exited) return;
    mkdirSync(path.join(profile, "Default"), { recursive: true });
    writeFileSync(path.join(profile, "Default", "Network Persistent State"), "{}");
  }, 5);
  const child = { kill: (signal) => void (signal === "SIGKILL" && setTimeout(() => (exited = true), 50)) };
  try {
    await endBrowser({ child, exited: () => exited, profile, exitWaitMs: 100 });
    await poll("the fake browser to exit", 5000, () => exited);
    await sleep(20);
    assert.equal(existsSync(profile), false);
  } finally {
    clearInterval(writes);
    rmSync(dir, { recursive: true, force: true });
  }
});

// The browser-driving half needs a real Chromium-family browser; a machine without one cannot run it.
let browser = null;
try {
  browser = findBrowser();
} catch {
  /* skipped below */
}

function pngSize(file) {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

/** The [r, g, b] of one device pixel of an 8-bit, non-interlaced PNG, which is what the browser writes. */
function pngPixel(file, x, y) {
  const b = readFileSync(file);
  const channels = { 2: 3, 6: 4 }[b[25]];
  const stride = b.readUInt32BE(16) * channels;
  const data = [];
  for (let at = 8; at < b.length; at += 12 + b.readUInt32BE(at)) {
    if (b.toString("latin1", at + 4, at + 8) === "IDAT") data.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(data));
  let above = new Uint8Array(stride);
  for (let row = 0; ; row++) {
    const start = row * (stride + 1);
    const line = new Uint8Array(raw.subarray(start + 1, start + 1 + stride));
    for (let i = 0; i < stride; i++) {
      const left = i < channels ? 0 : line[i - channels];
      const corner = i < channels ? 0 : above[i - channels];
      const p = left + above[i] - corner;
      const [dl, da, dc] = [left, above[i], corner].map((v) => Math.abs(p - v));
      const paeth = dl <= da && dl <= dc ? left : da <= dc ? above[i] : corner;
      line[i] += [0, left, above[i], (left + above[i]) >> 1, paeth][raw[start]];
    }
    if (row === y) return [...line.subarray(x * channels, x * channels + 3)];
    above = line;
  }
}

const html = (res, body, status = 200) => void res.writeHead(status, { "content-type": "text/html" }).end(body);
const GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const SVG_IMAGE = "data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2720%27 height=%2720%27%3E%3Crect width=%2720%27 height=%2720%27/%3E%3C/svg%3E";
const PAGES = {
  "/": (res) => html(res, `<h1 id="ready">hello</h1>`),
  "/missing": (res) => html(res, "nope", 404),
  "/bare": (res) => html(res, "<p>x</p>"),
  // A 404 top frame must fail even though its iframe answered 200 ...
  "/top404-iframe200": (res) => html(res, `<iframe src="/"></iframe>`, 404),
  // ... and a 200 page must succeed though its iframe answered 404.
  "/top200-iframe404": (res) => html(res, `<h1 id="ready">ok</h1><iframe src="/missing"></iframe>`),
  "/signin": (res) => html(res, `<input type="password">`),
  "/login": (res) => html(res, "signed in"),
  "/busy": (res) => html(res, `<h1 id="ready">r</h1><div aria-busy="true"></div>`),
  // Script URLs and page URLs carry a secret in the query; neither may be printed.
  "/err.js": (res) => res.writeHead(200, { "content-type": "text/javascript" }).end(`throw new Error("bad " + location.href);`),
  "/err": (res) => html(res, `<div id="root"></div><script src="/err.js?token=SECRET"></script>`),
  "/throw-string": (res) => html(res, `<div id="root"></div><script>throw "plain string"</script>`),
  "/throw-many": (res) =>
    html(res, `<div id="root"></div><script>for (let i = 0; i < ${MAX_PAGE_ERRORS + 3}; i++) setTimeout(() => { throw new Error("e" + i) })</script>`),
  // The app never mounted: an empty mount root, and the same with a script that threw while loading.
  "/blank": (res) => html(res, `<div id="root"></div>`),
  "/throws": (res) => html(res, `<div id="root"></div><script>throw new Error("boom-during-load")</script>`),
  // A static splash stays visible although the app threw: text is on screen, so this captures (with a warning).
  "/splash-throws": (res) => html(res, `<p>Loading...</p><script>throw new Error("boom-after-splash")</script>`),
  "/svg-document": (res) =>
    res.writeHead(200, { "content-type": "image/svg+xml" }).end(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="60" height="60"/></svg>`),
  "/frameset": (res) => html(res, `<frameset><frame src="/"></frameset>`),
};
// A frame's document that loads empty and shows its content later, as a large design does: `background` is a script expression.
const PAINTED = [0, 128, 0];
const paintsLate = (background) => (res) =>
  html(res, `<script>setTimeout(() => { document.body.innerHTML = '<p>design</p>'; document.body.style.background = ${background}; }, 700)</script>`);
const framed = (attributes) => `<h1 id="ready" style="margin:0;height:50px">page</h1><iframe width="300" height="200" style="border:0;display:block" ${attributes}></iframe>`;
Object.assign(PAGES, {
  "/late": paintsLate("'rgb(0, 128, 0)'"),
  "/late-at-2x": paintsLate("devicePixelRatio === 2 ? 'rgb(0, 128, 0)' : 'rgb(200, 0, 0)'"),
  "/never-paints": (res) => html(res, `<div id="root"></div>`),
  "/nests-late": (res) => html(res, `<body style="margin:0"><iframe sandbox="allow-scripts" width="300" height="200" style="border:0" src="/late"></iframe>`),
  "/f/sandboxed": (res) => html(res, framed(`sandbox="allow-scripts" src="/late"`)),
  "/f/same-origin": (res) => html(res, framed(`src="/late"`)),
  "/f/nested": (res) => html(res, framed(`sandbox="allow-scripts" src="/nests-late"`)),
  "/f/scale": (res) => html(res, framed(`sandbox="allow-scripts" src="/late-at-2x"`)),
  "/f/never-paints": (res) => html(res, framed(`sandbox="allow-scripts" aria-label="Empty design" src="/never-paints"`)),
  "/f/never-paints-out-of-view": (res) =>
    html(res, `<h1 id="ready" style="margin:0;height:5000px">page</h1><iframe sandbox="allow-scripts" src="/never-paints"></iframe>`),
});
// A menu as component libraries build one: it opens on pointerdown, not on click, a moment later, and fades in. A row of it opens a submenu.
const OPENED = [0, 128, 0];
PAGES["/menu"] = (res) =>
  html(res, `<style>body{margin:0}button{display:block;width:200px;height:50px}.panel{width:200px;height:50px;background:rgb(0,128,0);animation:fade .5s}@keyframes fade{from{opacity:0}}</style>
    <button id="actions">Actions</button><div id="menu"></div><div id="submenu"></div><p id="unopened" hidden>never shown</p><script>
    actions.addEventListener("pointerdown", () => setTimeout(() => { menu.innerHTML = '<div class="panel"><button id="more">More</button></div>'; more.onclick = () => { submenu.innerHTML = '<div class="panel"></div>'; }; }, 200));
    </script>`);
// Pages whose content a person would see: each must capture.
const RENDERS = {
  "/r/text": `<p>hello</p>`,
  "/r/image": `<img width="20" height="20" src="${SVG_IMAGE}">`,
  "/r/canvas": `<canvas width="50" height="50"></canvas>`,
  "/r/svg": `<svg width="50" height="50"><rect width="40" height="40"/></svg>`,
  "/r/iframe": `<iframe width="100" height="50" srcdoc="<p>inner</p>"></iframe>`,
  "/r/video-poster": `<video width="100" height="60" poster="${GIF}"></video>`,
  "/r/background-image": `<div style="width:50px;height:50px;background-image:url(${GIF})"></div>`,
  "/r/shadow-root": `<div id="host"></div><script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<p>in the shadow</p>"</script>`,
  "/r/display-contents": `<div style="display:contents"><span style="display:contents">inside contents</span></div>`,
  "/r/control": `<button>go</button>`,
};
// Pages with nothing to see: each must fail the default readiness check.
const BLANKS = {
  "/b/whitespace": `<div id="root">   \n\t </div>`,
  "/b/hidden-only": `<p style="opacity:0">a</p><p style="display:none">b</p><p style="visibility:hidden">c</p>`,
  "/b/one-pixel-image": `<img width="1" height="1" src="${GIF}">`,
  "/b/zero-size-image": `<img width="0" height="0" src="${GIF}">`,
  "/b/empty-video": `<video width="100" height="60"></video>`,
  "/b/empty-iframe": `<iframe width="100" height="50" src="about:blank"></iframe>`,
  "/b/hidden-shadow-root": `<div id="host"></div><script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<p style='opacity:0'>x</p>"</script>`,
};
for (const [route, body] of Object.entries({ ...RENDERS, ...BLANKS })) PAGES[route] = (res) => html(res, body);

async function withServer(fn) {
  const server = http.createServer((req, res) => (PAGES[new URL(req.url, "http://x").pathname] ?? PAGES["/missing"])(res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = mkdtempSync(path.join(tmpdir(), "capture-test-"));
  const tmp = path.join(dir, "tmp");
  mkdirSync(tmp);
  // Async, never spawnSync: the page is served from this process's own event loop. TEMP/TMPDIR point at a
  // directory of this test's own, so "the profile is gone" is an exact assertion.
  const run = (argv, env = {}) =>
    new Promise((resolve) => {
      execFile(
        process.execPath,
        [SCRIPT, ...argv],
        { encoding: "utf8", timeout: 60_000, env: { ...process.env, TEMP: tmp, TMPDIR: tmp, ...env } },
        (err, stdout, stderr) => resolve({ status: err ? err.code : 0, killed: err?.killed ?? false, stdout, stderr }),
      );
    });
  try {
    await fn({ base, dir, tmp, run, leftovers: () => readdirSync(tmp).filter((n) => n.startsWith(PROFILE_PREFIX)) });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await new Promise((r) => server.close(r));
  }
}

// Readiness waits after load are bounded by --ready-timeout, so a failure-path test does not wait out the default.
const FAST = ["--ready-timeout", "1500"];

test("a capture is full device resolution, exits by itself, and leaves no profile behind", { skip: !browser }, () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    const out = path.join(dir, "ok.png");
    const ok = await run([`${base}/`, out, "--width", "600", "--height", "300", "--dpr", "2", "--wait-for", "#ready"]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.killed, false, "the process ended on its own, not by the harness's kill timeout");
    assert.ok(ok.stdout.includes(attachStep(out)), "prints the attach_file step");
    assert.ok(!ok.stderr.includes(WAIT_FOR_NOTICE), "no notice when --wait-for was given");
    assert.deepEqual(pngSize(out), [1200, 600]);
    assert.deepEqual(leftovers(), []);
  }));

test("a top-frame 404 fails even with a 200 iframe; a 200 page succeeds with a 404 iframe", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const bad = await run([`${base}/top404-iframe200`, path.join(dir, "a.png")]);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /answered 404/);
    const good = await run([`${base}/top200-iframe404`, path.join(dir, "b.png"), "--wait-for", "#ready"]);
    assert.equal(good.status, 0, good.stderr);
  }));

test("a page that never becomes ready, a still-busy page and a bad selector each fail loudly", { skip: !browser }, () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    const never = await run([`${base}/bare`, path.join(dir, "n.png"), "--wait-for", "#ready", ...FAST]);
    assert.equal(never.status, 1);
    assert.match(never.stderr, /timed out after 1500ms waiting for #ready to appear/);
    // --wait-for does not exempt the page from the busy wait.
    const busy = await run([`${base}/busy`, path.join(dir, "b.png"), "--wait-for", "#ready", ...FAST]);
    assert.equal(busy.status, 1);
    assert.match(busy.stderr, /waiting for no \[aria-busy="true"\] element/);
    const bad = await run([`${base}/`, path.join(dir, "s.png"), "--wait-for", "<<"]);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /page script failed: .*not a valid selector/);
    assert.deepEqual(leftovers(), []);
  }));

test("concurrent captures do not trip over each other's profiles", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const runs = await Promise.all([1, 2, 3, 4].map((n) => run([`${base}/r/text`, path.join(dir, `c${n}.png`)])));
    runs.forEach((r, n) => assert.equal(r.status, 0, `capture ${n + 1}: ${r.stderr}`));
  }));

test("pages with something to see capture by default", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    for (const route of [...Object.keys(RENDERS), "/svg-document", "/frameset"]) {
      const r = await run([`${base}${route}`, path.join(dir, "r.png"), ...FAST]);
      assert.equal(r.status, 0, `${route}: ${r.stderr}`);
    }
  }));

// JOB-CP-374: Chromium's network service outlives the browser's main process and writes into the profile meanwhile. This browser's leftover process does the same.
test("a process the browser leaves running for a moment leaves no profile behind", () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    const browserPath = path.join(dir, "browser");
    const wrote = path.join(dir, "wrote");
    writeFileSync(
      browserPath,
      `#!/bin/sh
for arg; do case "$arg" in --user-data-dir=*) profile="\${arg#*=}" ;; esac; done
(sleep 0.5; mkdir -p "$profile/Default"; echo {} > "$profile/Default/state"; touch "${wrote}") &
exit 1
`,
    );
    chmodSync(browserPath, 0o755);
    const r = await run([`${base}/`, path.join(dir, "p.png")], { CHROME_PATH: browserPath });
    assert.match(r.stderr, /exited 1 before it was ready/);
    await poll("the leftover process to write", 5000, () => existsSync(wrote));
    assert.deepEqual(leftovers(), []);
  }));

// CP-376: on Windows, Chrome leaves unfinished downloads in the folder TMP or TEMP names. This browser does the same.
test("what the browser leaves in its temporary folder is deleted with the profile", () =>
  withServer(async ({ base, dir, tmp, run }) => {
    const browserPath = path.join(dir, "browser");
    const wrote = path.join(dir, "wrote");
    writeFileSync(browserPath, `#!/bin/sh\necho x > "$TMP/a.tmp" && mkdir "$TEMP/chrome_url_fetcher" && touch "${wrote}"\nexit 1\n`);
    chmodSync(browserPath, 0o755);
    const r = await run([`${base}/`, path.join(dir, "p.png")], { CHROME_PATH: browserPath, TMP: tmp });
    assert.match(r.stderr, /exited 1 before it was ready/);
    assert.ok(existsSync(wrote), "the browser had a temporary folder to write to");
    assert.deepEqual(readdirSync(tmp), []);
  }));

test("pages with nothing to see fail by default, naming the missing content", { skip: !browser }, () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    for (const route of ["/blank", ...Object.keys(BLANKS)]) {
      const r = await run([`${base}${route}`, path.join(dir, "b.png"), ...FAST]);
      assert.equal(r.status, 1, route);
      assert.match(r.stderr, /timed out after 1500ms waiting for the page to render visible content/, route);
      assert.ok(!r.stderr.includes("uncaught page error"), `${route}: nothing threw, so none is claimed`);
    }
    assert.deepEqual(leftovers(), []);
  }));

// Inside the frame of every `framed` page at 2x: below its 50px heading, away from the frame's text. The width is a desktop one: below the phone
// threshold the browser lays the page out wider and scales it down.
const IN_FRAME = [400, 300];
const FRAMED_SIZE = ["--width", "800", "--height", "400", "--dpr", "2", "--wait-for", "#ready"];

// CP-289, EV-1130: the page is ready long before the document of a frame in it, which a browser may run in a process of its own.
test("a frame in view that paints after its page is ready is painted in the capture", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    for (const route of ["/f/sandboxed", "/f/same-origin", "/f/nested"]) {
      const out = path.join(dir, "f.png");
      const r = await run([`${base}${route}`, out, ...FRAMED_SIZE]);
      assert.equal(r.status, 0, `${route}: ${r.stderr}`);
      assert.deepEqual(pngPixel(out, ...IN_FRAME), PAINTED, route);
    }
  }));

test("a sandboxed frame is drawn at the scale the capture asked for", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const out = path.join(dir, "s.png");
    const r = await run([`${base}/f/scale`, out, ...FRAMED_SIZE]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(pngPixel(out, ...IN_FRAME), PAINTED);
  }));

test("a frame in view that never shows content fails the capture, naming the frame and the next step", { skip: !browser }, () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    const r = await run([`${base}/f/never-paints`, path.join(dir, "e.png"), ...FRAMED_SIZE, ...FAST]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /timed out after 1500ms waiting for .*"Empty design"/);
    assert.match(r.stderr, /^next: /m);
    assert.deepEqual(leftovers(), []);
  }));

test("a frame out of view does not hold the capture", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const r = await run([`${base}/f/never-paints-out-of-view`, path.join(dir, "o.png"), ...FRAMED_SIZE, ...FAST]);
    assert.equal(r.status, 0, r.stderr);
  }));

const DESKTOP = ["--width", "800", "--height", "400", "--dpr", "2"];

test("--click opens menus in order, and the capture shows what the last one opened, fully faded in", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const out = path.join(dir, "m.png");
    const r = await run([`${base}/menu`, out, ...DESKTOP, "--click", "#actions", "--click", "#more", "--wait-for", "#submenu .panel"]);
    assert.equal(r.status, 0, r.stderr);
    // The submenu lies below the 50px button and the 50px menu.
    assert.deepEqual(pngPixel(out, 200, 250), OPENED);
  }));

for (const [what, args, message] of [
  ["a --click element that is not on the page", ["--click", "#absent", "--wait-for", "#menu .panel"], /waiting for --click #absent to be on screen/],
  ["a click that does not bring the --wait-for element on screen", ["--click", "#actions", "--wait-for", "#unopened"], /waiting for #unopened to be on screen after the clicks/],
  ["a --wait-for element on screen before any click", ["--click", "#actions", "--wait-for", "#actions"], /--wait-for #actions is on screen before any click/],
]) {
  test(`${what} fails the capture with a next step`, { skip: !browser }, () =>
    withServer(async ({ base, dir, run }) => {
      const out = path.join(dir, "x.png");
      const r = await run([`${base}/menu`, out, ...DESKTOP, ...args, ...FAST]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, message);
      assert.match(r.stderr, /^next: /m);
      assert.equal(existsSync(out), false);
    }));
}

test("--wait-for replaces the visible-content wait: a blank page it is satisfied by captures", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const r = await run([`${base}/blank`, path.join(dir, "w.png"), "--wait-for", "#root", ...FAST]);
    assert.equal(r.status, 0, r.stderr);
  }));

test("a page that throws during load fails when blank, naming the error; a visible splash still captures with a warning", { skip: !browser }, () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    const throws = await run([`${base}/throws`, path.join(dir, "th.png"), ...FAST]);
    assert.equal(throws.status, 1);
    assert.match(throws.stderr, /render visible content/);
    assert.match(throws.stderr, /uncaught page error\(s\) during load:\nError: boom-during-load/);
    const splash = await run([`${base}/splash-throws`, path.join(dir, "sp.png"), ...FAST]);
    assert.equal(splash.status, 0, splash.stderr);
    assert.match(splash.stderr, /warning: uncaught page error\(s\) during load:\nError: boom-after-splash/);
    assert.deepEqual(leftovers(), []);
  }));

test("a thrown string is printed, the list is capped, and no query string or fragment is ever printed", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const str = await run([`${base}/throw-string`, path.join(dir, "s.png"), ...FAST]);
    assert.match(str.stderr, /Uncaught "plain string"/);
    const many = await run([`${base}/throw-many`, path.join(dir, "m.png"), ...FAST]);
    assert.ok(many.stderr.includes("(+3 more)"), many.stderr);
    // The secret is in the page URL, in the script's URL (so in the stack frame) and, via location.href, in the message.
    const err = await run([`${base}/err?token=SECRET#SECRET`, path.join(dir, "e.png"), ...FAST]);
    assert.equal(err.status, 1);
    assert.match(err.stderr, /bad http:\/\/127\.0\.0\.1:\d+\/err\n/);
    assert.ok(!(err.stdout + err.stderr).includes("SECRET"), err.stderr);
  }));

test("one error is capped in length", () => {
  const long = describeException({ text: "x".repeat(MAX_ERROR_CHARS * 3) });
  assert.equal(long.length, MAX_ERROR_CHARS + 3);
  assert.ok(long.endsWith("..."));
});

test("page errors: URLs lose query and fragment, thrown values are described, the list is capped", () => {
  assert.equal(redactUrls("at http://h:1/a.js?token=S:1:7 and (https://x/y#frag) ok"), "at http://h:1/a.js and (https://x/y) ok");
  assert.equal(describeException({ text: "Uncaught", exception: { type: "string", value: "boom" } }), 'Uncaught "boom"');
  assert.equal(describeException({ text: "Uncaught", exception: { type: "object", description: "Error: x\n at http://h/a?k=S:1:1" } }), "Error: x\n at http://h/a");
  assert.equal(describeException({ text: "Uncaught SyntaxError: bad" }), "Uncaught SyntaxError: bad");
  const errors = new PageErrors();
  for (let i = 0; i < MAX_PAGE_ERRORS + 2; i++) errors.record({ text: `e${i}` });
  errors.record({ text: "e0" });
  assert.equal(errors.size, MAX_PAGE_ERRORS + 2);
  assert.equal(errors.format().split("\n").length, MAX_PAGE_ERRORS + 1);
  assert.match(errors.format(), /\(\+2 more\)$/);
});

test("--login: the sign-in form is refused, and the login URL's secret is never printed", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const form = await run([`${base}/signin`, path.join(dir, "f.png"), "--login", `${base}/login?ticket=SECRET123`]);
    assert.equal(form.status, 1);
    assert.match(form.stderr, /shows the sign-in form/);
    assert.ok(!(form.stdout + form.stderr).includes("SECRET123"));
    const spent = await run([`${base}/`, path.join(dir, "g.png"), "--login", `${base}/missing?ticket=SECRET123`]);
    assert.equal(spent.status, 1);
    assert.match(spent.stderr, /the --login visit answered 404/);
    assert.ok(!(spent.stdout + spent.stderr).includes("SECRET123"));
  }));

test("a launch that fails reports the browser's stderr and removes the profile", () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    // node itself is the "browser": it rejects --headless=new and exits, with a message on stderr.
    const r = await run([`${base}/`, path.join(dir, "x.png")], { CHROME_PATH: process.execPath });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /exited \d+ before it was ready/);
    assert.match(r.stderr, /browser stderr \(tail\):\n.*bad option/);
    assert.deepEqual(leftovers(), []);
  }));

test("a browser that cannot be started at all fails fast, profile removed", { skip: process.platform === "win32" }, () =>
  withServer(async ({ base, dir, run, leftovers }) => {
    const notExecutable = path.join(dir, "not-a-browser");
    writeFileSync(notExecutable, "");
    chmodSync(notExecutable, 0o644);
    const r = await run([`${base}/`, path.join(dir, "x.png")], { CHROME_PATH: notExecutable });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /could not start/);
    assert.deepEqual(leftovers(), []);
  }));

// Windows has no SIGTERM delivery to a handler, so the signal path can only be exercised on POSIX.
test("SIGTERM kills the browser and removes the profile", { skip: process.platform === "win32" }, () =>
  withServer(async ({ base, dir, tmp, leftovers }) => {
    const fake = path.join(dir, "fake-browser");
    writeFileSync(fake, "#!/bin/sh\nexec sleep 60\n");
    chmodSync(fake, 0o755);
    const child = execFile(process.execPath, [SCRIPT, `${base}/`, path.join(dir, "s.png")], {
      env: { ...process.env, TEMP: tmp, TMPDIR: tmp, CHROME_PATH: fake },
    });
    const code = new Promise((resolve) => child.once("exit", (c) => resolve(c)));
    while (leftovers().length === 0) await new Promise((r) => setTimeout(r, 50));
    child.kill("SIGTERM");
    assert.equal(await code, 143);
    assert.deepEqual(leftovers(), []);
  }));

test("--login-cmd is kept apart from the positionals", () => {
  const r = parseCaptureArgs(["--login-cmd", "make dev-login", "u", "o.png"]);
  assert.deepEqual([r.url, r.out, r.login, r.loginCmd], ["u", "o.png", null, "make dev-login"]);
});

test("runLoginCmd takes the last stdout line as the url", () => {
  assert.equal(runLoginCmd("echo noise; echo 'https://app.localhost:1/in?t=s3cret'"), "https://app.localhost:1/in?t=s3cret");
});

test("runLoginCmd fails loudly with the command's stderr, never its stdout", () => {
  assert.throws(() => runLoginCmd("echo oops-not-a-url; echo why-it-failed >&2; exit 3"), (e) => {
    assert.match(e.message, /exited 3/);
    assert.match(e.message, /why-it-failed/);
    assert.doesNotMatch(e.message, /oops-not-a-url/);
    return true;
  });
  assert.throws(() => runLoginCmd("echo not-a-url"), /printed no http\(s\) URL/);
  assert.throws(() => runLoginCmd("true"), /printed no http\(s\) URL/);
});

test("runLoginCmd is bounded by a timeout", () => {
  assert.throws(() => runLoginCmd("sleep 5", { timeoutMs: 200 }), /did not finish within 200 ms/);
});

test("runLoginCmd runs the shell without a window", () => {
  let opts;
  runLoginCmd("c", { run: (_c, o) => ((opts = o), { status: 0, stdout: "http://x/", stderr: "" }) });
  assert.equal(opts.windowsHide, true);
  assert.equal(opts.shell, true);
});

test("the attach step names the absolute path, primary first, then replaces", () => {
  const step = attachStep("rel/a.png");
  assert.ok(step.includes(path.resolve("rel/a.png")));
  assert.match(step, /primary: true/);
  assert.match(step, /replaces: <attachment_id/);
});

test("a capture without --wait-for prints the notice", { skip: !browser }, () =>
  withServer(async ({ base, dir, run }) => {
    const r = await run([`${base}/`, path.join(dir, "n.png")]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stderr.includes(WAIT_FOR_NOTICE));
  }));
