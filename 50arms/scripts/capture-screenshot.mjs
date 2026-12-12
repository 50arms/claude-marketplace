#!/usr/bin/env node
// full-resolution PNG evidence for a card, from any repo. A browser-pane screenshot is a
// downscaled 800px-wide JPEG (region zoom is unsupported), so it is for your own viewing only;
// attach THIS capture instead. Drives the machine's own Chrome/Edge over the DevTools Protocol with
// no dependencies (the plugin ships no node_modules). Fails loudly (non-zero) rather than capturing
// a page that is not the one asked for.
//
// usage  node "${CLAUDE_PLUGIN_ROOT}/scripts/capture-screenshot.mjs" <url> <out.png>
//          [--login <single-use sign-in url> | --login-cmd <command whose last stdout line is that url>] [--wait-for <css selector>]
//          [--click <css selector>]...   (a menu, popover or dialog: each click in order, then --wait-for names what they open)
//          [--width 1440] [--height 900] [--dpr 2]      (phone: --width 390 --height 844 --dpr 3)
import { writeFileSync } from "node:fs";
import { BUSY_SELECTOR, CAPTURE_DEFAULTS, SIGN_IN_FORM_SELECTOR, parseCaptureArgs } from "./lib/capture-args.mjs";
import { WAIT_FOR_NOTICE, attachStep, failureStep } from "./lib/capture-notices.mjs";
import { runLoginCmd } from "./lib/login-cmd.mjs";
import { PageErrors, redactUrls } from "./lib/page-errors.mjs";
import { clickEach, waitForOpened } from "./lib/page-clicks.mjs";
import { PageFrames } from "./lib/page-frames.mjs";
import { NOTHING_BUSY, PAGE_RENDERS_CONTENT } from "./lib/page-programs.mjs";
import { findBrowser, launchPage, poll, requireNode } from "./lib/cdp-browser.mjs";

/** Bound on asking the frames of a page that did not finish loading whether one of them holds it. */
const HELD_BY_FRAME_MS = 1000;

/**
 * Navigates and resolves once the main frame's load event fired. `what` names the visit in every error:
 * a sign-in URL carries a secret, so no URL is ever put in a message for it.
 */
async function visit({ session, mainFrameId, frames }, url, what, timeoutMs) {
  let status = null;
  let loaded = false;
  const stop = session.on((method, p) => {
    // Only the top frame's Document answers for the page (an iframe's status says nothing about it);
    // the last one before load is the page itself, redirects precede it.
    if (method === "Network.responseReceived" && p.type === "Document" && p.frameId === mainFrameId) {
      status = p.response.status;
    }
    if (method === "Page.loadEventFired") loaded = true;
  });
  try {
    const nav = await session.send("Page.navigate", { url });
    if (nav.errorText) throw new Error(`${what} failed: ${nav.errorText}`);
    await poll(`${what} to finish loading`, timeoutMs, () => loaded).catch(async (e) => {
      // A page does not finish loading while a frame in it is still waited for: name that frame.
      const frame = await frames.waitForPaint(HELD_BY_FRAME_MS).then(() => "", (unpainted) => `; ${unpainted.message}`);
      throw new Error(e.message + frame);
    });
  } finally {
    stop();
  }
  if (status === null || status < 200 || status >= 300) {
    throw new Error(`${what} answered ${status ?? "no response"}`);
  }
}

const present = (selector) => `!!document.querySelector(${JSON.stringify(selector)})`;

/** The app's own selector first, then nothing on screen may still be loading. */
async function waitUntilReady(session, waitFor, timeoutMs) {
  if (waitFor) await poll(`${waitFor} to appear`, timeoutMs, () => session.evaluate(present(waitFor)));
  await poll(`no ${BUSY_SELECTOR} element`, timeoutMs, () => session.evaluate(NOTHING_BUSY));
  // Without --wait-for (the escape hatch for unusual pages): an app that threw while loading never mounts and
  // shows no busy element, so a blank page must not count as ready.
  if (!waitFor) await poll("the page to render visible content", timeoutMs, () => session.evaluate(PAGE_RENDERS_CONTENT));
}

async function main() {
  requireNode();
  const parsed = parseCaptureArgs(process.argv.slice(2));
  // --login-cmd runs before the browser starts, so a failing command costs no browser.
  const args = parsed.loginCmd ? { ...parsed, login: runLoginCmd(parsed.loginCmd) } : parsed;
  const loadTimeout = CAPTURE_DEFAULTS.loadTimeoutMs;
  const { session, close } = await launchPage(findBrowser(), loadTimeout, args.dpr);
  // uncaught page errors, kept to name the cause when the page never renders or never becomes ready.
  const pageErrors = new PageErrors();
  let stage = "setup";
  session.on((method, p) => {
    if (method === "Runtime.exceptionThrown") pageErrors.record(p.exceptionDetails);
  });
  try {
    await session.send("Page.enable");
    await session.send("Network.enable");
    await session.send("Runtime.enable");
    const { frameTree } = await session.send("Page.getFrameTree");
    const mainFrameId = frameTree.frame.id;
    const frames = new PageFrames(session, mainFrameId);
    const page = { session, mainFrameId, frames };
    await session.send("Emulation.setDeviceMetricsOverride", {
      width: args.width,
      height: args.height,
      deviceScaleFactor: args.dpr,
      mobile: args.isMobile,
    });
    // The single-use sign-in URL signs this throwaway profile in before the real page loads.
    stage = "login";
    if (args.login) await visit(page, args.login, "the --login visit", loadTimeout);
    stage = "page";
    await visit(page, args.url, `GET ${args.url}`, loadTimeout);
    // A spent --login ticket leaves the sign-in form up: say so now, before the readiness wait times out.
    if (args.login && (await session.evaluate(present(SIGN_IN_FORM_SELECTOR)))) {
      stage = "sign-in-form";
      throw new Error("the page shows the sign-in form: the sign-in ticket did not sign this capture in");
    }
    // Apps that hold an open stream never go network-idle: wait on readiness signals instead, bounded.
    const ready = args.readyTimeoutMs;
    if (args.clicks.length > 0) {
      stage = "click";
      await clickEach(session, args.clicks, args.waitFor, ready);
      stage = "opened";
      await waitForOpened(session, args.waitFor, ready);
    } else {
      stage = "ready";
      await waitUntilReady(session, args.waitFor, ready);
    }
    // The page cannot say whether a frame in it has painted, --wait-for or not: each one in view is asked itself.
    stage = "frames";
    await frames.waitForPaint(ready);
    stage = "capture";
    const shot = await session.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(args.out, Buffer.from(shot.data, "base64"));
    console.log(`${args.out} (${args.width}x${args.height} @${args.dpr}x)`);
    console.log(attachStep(args.out));
    if (!args.waitFor) console.warn(WAIT_FOR_NOTICE);
    // The capture stands (text may be on screen); the cause of a half-broken page is still worth naming.
    if (pageErrors.size > 0) console.warn(`warning: uncaught page error(s) during load:
${pageErrors.format()}`);
  } catch (e) {
    const causes = pageErrors.size === 0 ? "" : `\nuncaught page error(s) during load:\n${pageErrors.format()}`;
    throw new Error(`${e.message}${causes}\n${failureStep(stage, { hasLogin: Boolean(args.login), waitFor: args.waitFor })}`);
  } finally {
    await close();
  }
}

main().catch((e) => {
  // No URL reaches the output with a query or fragment: a page URL or a stack frame can carry a credential.
  console.error(redactUrls(e instanceof Error ? e.message : e));
  process.exit(process.exitCode || 1);
});
