// what the frames inside a page show. The browser may run a frame (a sandboxed one, another site's) in a process of its
// own: it then has its own protocol session, and the page around it can neither see into it nor say whether it has painted.
import { poll } from "./cdp-browser.mjs";
import { FRAMES_IN_VIEW, FRAME_HAS_PAINTED } from "./page-programs.mjs";

/** `flatten` carries the sessions of the frames over the page's own connection. */
const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true };
/** The tool's own script world in each frame, so the page's scripts cannot change what it reads. */
const WORLD_NAME = "50arms-capture";
/** What names a frame to a person, best first. */
const NAMING_ATTRIBUTES = ["aria-label", "title", "name", "id", "src"];
/** A frame's `src` can hold its whole document (a data: URL). */
const MAX_NAME_CHARS = 120;

function frameName(attributes) {
  const at = NAMING_ATTRIBUTES.map((name) => attributes.findIndex((a, i) => i % 2 === 0 && a === name)).find((i) => i >= 0 && attributes[i + 1]);
  return at === undefined ? "a frame with no name" : `the frame "${attributes[at + 1].slice(0, MAX_NAME_CHARS)}"`;
}

export class PageFrames {
  #session;
  #mainFrameId;
  /** The session of each frame that runs in a process of its own, by frame id. */
  #sessions = new Map();
  /** The frames in view the newest check has not seen painted yet: name by frame id. */
  #unpainted = new Map();

  constructor(session, mainFrameId) {
    this.#session = session;
    this.#mainFrameId = mainFrameId;
    session.on((method, p) => {
      if (method === "Target.attachedToTarget" && p.targetInfo.type === "iframe") this.#sessions.set(p.targetInfo.targetId, p.sessionId);
      if (method === "Target.detachedFromTarget") {
        for (const [frameId, sessionId] of this.#sessions) if (sessionId === p.sessionId) this.#sessions.delete(frameId);
      }
    });
  }

  /** Resolves once every frame in view has painted its content; throws naming the ones that have not after `timeoutMs`. */
  async waitForPaint(timeoutMs) {
    await poll(() => `${[...this.#unpainted.values()].join(", ") || "the frames in view"} to show content`, timeoutMs, async () => {
      const frames = await this.#framesInView(this.#mainFrameId, undefined);
      // Only now: a wait that ends while the page is still being asked names what the check before found.
      this.#unpainted = new Map();
      await this.#checkAll(frames, undefined);
      return this.#unpainted.size === 0;
    });
  }

  async #checkAll(frames, sessionId) {
    for (const { id, name } of frames) this.#unpainted.set(id, name);
    await Promise.all(frames.map((frame) => this.#check(frame, sessionId)));
  }

  async #check({ id, name }, parentSessionId) {
    const sessionId = this.#sessions.get(id) ?? parentSessionId;
    try {
      if (!(await this.#evaluate(FRAME_HAS_PAINTED, id, sessionId))) return;
      await this.#checkAll(await this.#framesInView(id, sessionId), sessionId);
      this.#unpainted.delete(id);
    } catch (e) {
      // A frame that is replaced or navigates while it is read answers with an error: the next check reads it again, and
      // the reason stands beside its name if it never answers.
      this.#unpainted.set(id, `${name} (${e.message})`);
    }
  }

  async #framesInView(frameId, sessionId) {
    // Frames attach to the session of the document that holds them, so each document is asked for its own.
    await this.#session.send("Target.setAutoAttach", AUTO_ATTACH, sessionId);
    const { objectId } = await this.#evaluate(FRAMES_IN_VIEW, frameId, sessionId, { returnByValue: false });
    const { result } = await this.#session.send("Runtime.getProperties", { objectId, ownProperties: true }, sessionId);
    const elements = result.filter((p) => p.value?.subtype === "node");
    return Promise.all(
      elements.map(async ({ value }) => {
        const { node } = await this.#session.send("DOM.describeNode", { objectId: value.objectId }, sessionId);
        return { id: node.frameId, name: frameName(node.attributes) };
      }),
    );
  }

  async #evaluate(expression, frameId, sessionId, options) {
    const { executionContextId } = await this.#session.send("Page.createIsolatedWorld", { frameId, worldName: WORLD_NAME }, sessionId);
    return this.#session.evaluate(expression, { contextId: executionContextId, awaitPromise: true, ...options }, sessionId);
  }
}
