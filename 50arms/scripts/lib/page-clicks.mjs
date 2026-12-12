// opens what a person opens with a click (a menu, a popover, a dialog) before the page is captured. The clicks are the
// browser's own mouse input, not a script's el.click(): a menu that opens on pointerdown never hears that one.
import { BUSY_SELECTOR } from "./capture-args.mjs";
import { poll } from "./cdp-browser.mjs";
import { NOTHING_BUSY, NOTHING_MOVING, clickPointOf, isInView } from "./page-programs.mjs";

/** Resolves with what `program` finds in the page once the page is at rest: nothing loading, nothing moving. */
async function foundAtRest(session, what, timeoutMs, program) {
  const find = () => session.evaluate(program);
  // An app that has not mounted yet is at rest too, so the element comes first; it may move or go until the rest, so it is read again.
  await poll(what, timeoutMs, find);
  await poll(`no ${BUSY_SELECTOR} element`, timeoutMs, () => session.evaluate(NOTHING_BUSY));
  await poll("the page's animations to end", timeoutMs, () => session.evaluate(NOTHING_MOVING));
  return poll(what, timeoutMs, find);
}

async function press(session, { x, y }) {
  const left = { x, y, button: "left", clickCount: 1 };
  await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await session.send("Input.dispatchMouseEvent", { type: "mousePressed", ...left });
  await session.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...left });
  return true;
}

/** Clicks each element in order, each once it is on screen with nothing over it. `opens` is what the last click brings on screen. */
export async function clickEach(session, selectors, opens, timeoutMs) {
  for (const [i, selector] of selectors.entries()) {
    const point = await foundAtRest(session, `--click ${selector} to be on screen with nothing covering it`, timeoutMs, clickPointOf(selector));
    if (i === 0 && (await session.evaluate(isInView(opens)))) {
      throw new Error(`--wait-for ${opens} is on screen before any click, so it cannot show that the clicks opened anything`);
    }
    // The browser answers a press only once the page has handled it: one that opens a browser dialog is never answered.
    await poll(`the page to handle the click on ${selector} (an alert or confirm it opens holds the page)`, timeoutMs, () => press(session, point));
  }
}

/** Resolves once what the clicks open is on screen and has finished opening. */
export async function waitForOpened(session, opens, timeoutMs) {
  await foundAtRest(session, `${opens} to be on screen after the clicks`, timeoutMs, isInView(opens));
}
