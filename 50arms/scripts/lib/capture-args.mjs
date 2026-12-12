// argument parsing for scripts/capture-screenshot.mjs, pure so a test needs no browser.

export const CAPTURE_DEFAULTS = {
  width: 1440,
  height: 900,
  dpr: 2,
  /** Below this viewport width the capture emulates a phone (mobile viewport semantics). */
  mobileBelowWidth: 768,
  /** Bound on the browser starting and each page loading. */
  loadTimeoutMs: 15_000,
  /** Bound on each readiness wait after load; the script exits non-zero past it. */
  readyTimeoutMs: 15_000,
};

/** Still on screen after --login or --login-cmd means the ticket was spent or refused. */
export const SIGN_IN_FORM_SELECTOR = 'input[type="password"]';

/** Present while any part of the page is still loading; the default readiness wait is for it to go. */
export const BUSY_SELECTOR = '[aria-busy="true"]';

const FLAG_VALUES = { login: "<url>", "login-cmd": "<command>", width: "<px>", height: "<px>", dpr: "<ratio>", click: "<css selector>", "wait-for": "<css selector>", "ready-timeout": "<milliseconds>" };
const FLAGS = Object.keys(FLAG_VALUES);
/** The flag given once per click, in order; any other flag given twice keeps its last value. */
const REPEATED_FLAG = "click";

export const CAPTURE_USAGE =
  "usage: node capture-screenshot.mjs <url> <out.png> " + FLAGS.map((f) => `[--${f} ${FLAG_VALUES[f]}]${f === REPEATED_FLAG ? "..." : ""}`).join(" ");

function positive(flag, raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`--${flag} must be a positive number, got "${raw}". ${CAPTURE_USAGE}`);
  }
  return n;
}

/** @returns {{url:string,out:string,login:string|null,loginCmd:string|null,clicks:string[],waitFor:string|null,width:number,height:number,dpr:number,isMobile:boolean,readyTimeoutMs:number}} */
export function parseCaptureArgs(argv) {
  const positionals = [];
  const flags = {};
  const clicks = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      positionals.push(a);
      continue;
    }
    const name = a.slice(2);
    if (!FLAGS.includes(name)) throw new Error(`unknown flag ${a}. ${CAPTURE_USAGE}`);
    const value = argv[++i];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${a} needs a value, got ${value === undefined ? "nothing" : `"${value}"`}. ${CAPTURE_USAGE}`);
    }
    if (name === REPEATED_FLAG) clicks.push(value);
    else flags[name] = value;
  }
  if (positionals.length !== 2) throw new Error(`need exactly <url> and <out.png>. ${CAPTURE_USAGE}`);
  const [url, out] = positionals;
  if (!out.toLowerCase().endsWith(".png")) {
    throw new Error(`out path must end in .png (attachments are PNG, not JPEG), got "${out}". ${CAPTURE_USAGE}`);
  }
  if (flags.login !== undefined && flags["login-cmd"] !== undefined) {
    throw new Error(`--login and --login-cmd are mutually exclusive. ${CAPTURE_USAGE}`);
  }
  if (clicks.length > 0 && flags["wait-for"] === undefined) {
    throw new Error(`--click needs --wait-for, naming what the clicks open: without it a click that opened nothing would be captured. ${CAPTURE_USAGE}`);
  }
  const width = flags.width === undefined ? CAPTURE_DEFAULTS.width : positive("width", flags.width);
  return {
    url,
    out,
    login: flags.login ?? null,
    loginCmd: flags["login-cmd"] ?? null,
    clicks,
    waitFor: flags["wait-for"] ?? null,
    width,
    height: flags.height === undefined ? CAPTURE_DEFAULTS.height : positive("height", flags.height),
    dpr: flags.dpr === undefined ? CAPTURE_DEFAULTS.dpr : positive("dpr", flags.dpr),
    readyTimeoutMs:
      flags["ready-timeout"] === undefined ? CAPTURE_DEFAULTS.readyTimeoutMs : positive("ready-timeout", flags["ready-timeout"]),
    isMobile: width < CAPTURE_DEFAULTS.mobileBelowWidth,
  };
}
