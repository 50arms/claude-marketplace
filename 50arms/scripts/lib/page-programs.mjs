// the programs capture-screenshot.mjs runs inside the page (via Runtime.evaluate).
// Kept apart from argument parsing: this is page-side code, not node-side.
import { BUSY_SELECTOR } from "./capture-args.mjs";

/** True while no part of the document says it is still loading. */
export const NOTHING_BUSY = `!document.querySelector(${JSON.stringify(BUSY_SELECTOR)})`;

/**
 * True while no transition or animation that ends is still running. One that repeats forever (a spinner's) or follows
 * the scroll position never ends by itself, so it is not waited for.
 */
export const NOTHING_MOVING = `!document.getAnimations().some((a) =>
  a.playState === "running" && a.timeline instanceof DocumentTimeline && a.effect.getComputedTiming().endTime !== Infinity)`;

/**
 * True when the page shows something a person would see. Generic, no app-specific selector. Counts: text
 * with a box, a loaded image larger than 1x1, an svg shape, a canvas, a video with a source or poster, a
 * form control, a CSS background image, and an iframe/frame whose own document renders (or which is
 * cross-origin and points at a URL). Open shadow roots are walked. Not counted: display:none or
 * opacity:0 subtrees, whitespace, zero-size boxes, an empty video, an empty iframe. Written as a real
 * function and serialised with toString(), so it must reference nothing outside itself.
 */
function pageRendersContent() {
  const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT", "HEAD", "TITLE"]);
  const SHAPES = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "text", "image"]);
  const CONTROLS = new Set(["INPUT", "BUTTON", "SELECT", "TEXTAREA"]);

  const renders = (doc) => {
    const view = doc.defaultView;
    const walk = (node, shown) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          if (shown && child.nodeValue.trim() !== "" && hasBox(boxOwner(node), 0)) return true;
          continue;
        }
        if (child.nodeType !== 1 || SKIP.has(child.tagName)) continue;
        const cs = view.getComputedStyle(child);
        if (cs.display === "none" || Number(cs.opacity) === 0) continue;
        // visibility is inherited but a descendant may override it, so it is passed down rather than pruned.
        const childShown = cs.visibility !== "hidden";
        if (childShown && paints(child, cs)) return true;
        if (child.shadowRoot && walk(child.shadowRoot, childShown)) return true;
        if (walk(child, childShown)) return true;
      }
      return false;
    };
    // A display:contents element (or a shadow root) has no box of its own: its text sits in the nearest ancestor's.
    const boxOwner = (el) => {
      while (el && (el.nodeType === 11 || view.getComputedStyle(el).display === "contents")) {
        el = el.nodeType === 11 ? el.host : el.parentElement || el.getRootNode().host;
      }
      return el;
    };
    const hasBox = (el, min) => {
      if (!el) return false;
      if (!el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      return r.width > min && r.height > min;
    };
    const paints = (el, cs) => {
      const tag = el.localName;
      if (cs.backgroundImage !== "none" && hasBox(el, 1)) return true;
      if (tag === "img") return el.complete && el.naturalWidth > 1 && el.naturalHeight > 1 && hasBox(el, 1);
      if (tag === "canvas") return hasBox(el, 1);
      if (tag === "video") return hasBox(el, 1) && (el.currentSrc !== "" || el.poster !== "");
      if (tag === "iframe" || tag === "frame") {
        if (!hasBox(el, 1)) return false;
        const inner = el.contentDocument;
        if (inner) return renders(inner);
        return el.src !== "" && el.src !== "about:blank";
      }
      if (CONTROLS.has(el.tagName)) return el.type !== "hidden" && hasBox(el, 0);
      return SHAPES.has(tag) && hasBox(el, 0);
    };
    return doc.documentElement ? walk(doc, true) : false;
  };
  return renders(document);
}

export const PAGE_RENDERS_CONTENT = `(${pageRendersContent.toString()})()`;

/**
 * The iframe and frame elements of this document a person can see in the window: an observer with no root also
 * clips by every document around this one, whichever process runs it. Open shadow roots are walked. A one-pixel frame
 * (a tracker's) is none. Serialised like the program above, so it references nothing outside itself.
 */
function framesInView() {
  const framesOf = (root) =>
    [...root.querySelectorAll("*")].flatMap((el) => [
      ...(el.localName === "iframe" || el.localName === "frame" ? [el] : []),
      ...(el.shadowRoot ? framesOf(el.shadowRoot) : []),
    ]);
  const shown = framesOf(document).filter((el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  if (shown.length === 0) return [];
  return new Promise((resolve) => {
    const observer = new IntersectionObserver((entries) => {
      observer.disconnect();
      resolve(entries.filter((e) => e.intersectionRect.width > 1 && e.intersectionRect.height > 1).map((e) => e.target));
    });
    for (const el of shown) observer.observe(el);
  });
}

export const FRAMES_IN_VIEW = `(${framesInView.toString()})()`;

/**
 * Where to click the first element of `selector` a person can see, scrolled into the window when it must be: null while there is
 * none or something else lies over it. Serialised like the programs above.
 */
function clickPoint(selector) {
  const target = [...document.querySelectorAll(selector)].find((el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  if (!target) return null;
  const centre = () => {
    const r = target.getBoundingClientRect();
    const point = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const hit = document.elementFromPoint(point.x, point.y);
    return hit && target.contains(hit) ? point : null;
  };
  const inPlace = centre();
  if (inPlace) return inPlace;
  target.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  return centre();
}

export const clickPointOf = (selector) => `(${clickPoint.toString()})(${JSON.stringify(selector)})`;

/** True while a person can see an element of `selector` in the window. Serialised like the programs above. */
function inView(selector) {
  return [...document.querySelectorAll(selector)].some((el) => {
    const r = el.getBoundingClientRect();
    const inWindow = r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    return inWindow && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  });
}

export const isInView = (selector) => `(${inView.toString()})(${JSON.stringify(selector)})`;

/** Resolves true once a frame's document has loaded, shows content, and has drawn it: two animation frames later it is on screen. */
export const FRAME_HAS_PAINTED = `(async () => {
  if (document.readyState !== "complete" || !(${NOTHING_BUSY}) || !${PAGE_RENDERS_CONTENT}) return false;
  await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
  return true;
})()`;
