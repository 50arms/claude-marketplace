/**
 * CP-192 (DX-8553): what a test container measures of itself for the run's end line, and how the measure travels to the runner on the host. The container is started `--rm` (CP-2), so it is gone before the host could read its cgroup; the
 * container's own supervisor (`scripts/test-container-hold.mjs`) reads it while it runs and prints one marked line as its last output, which the host runner takes out of the stream and sends the box.
 */
import { readFileSync } from "node:fs";

const MIB = 1024 * 1024;
/** The container's own cgroup, which a private cgroup namespace shows as the root. */
export const CGROUP_DIR = "/sys/fs/cgroup";
/** The prefix of the supervisor's last line: `<MEASURE_MARK><json {peakMemoryMib, oomKills}>`. */
export const MEASURE_MARK = "@@test-box-measure@@ ";

/** The `key value` lines of a cgroup file as a map of numbers. */
export function parseKeyed(text) {
  const out = new Map();
  for (const line of text.split("\n")) {
    const [key, value] = line.trim().split(/\s+/);
    if (key && value !== undefined && /^\d+$/.test(value)) out.set(key, Number(value));
  }
  return out;
}

/**
 * The memory the kernel cannot reclaim from a cgroup, in MiB: `anon + shmem + kernel` of its `memory.stat`, never `memory.peak`, which counts page cache the kernel drops under pressure. Null when the file lacks any of the three (the box accepts
 * a run that could not read it).
 */
export function unreclaimableMib(memoryStat) {
  const stat = parseKeyed(memoryStat);
  const parts = ["anon", "shmem", "kernel"].map((key) => stat.get(key));
  if (parts.some((part) => part === undefined)) return null;
  return parts.reduce((sum, part) => sum + part, 0) / MIB;
}

/** The processes the kernel killed in a cgroup for memory: `oom_kill` of its `memory.events`, or null when the file has none. */
export function oomKillsOf(memoryEvents) {
  return parseKeyed(memoryEvents).get("oom_kill") ?? null;
}

/** Samples the container's cgroup: `sample()` reads its unreclaimable memory now and keeps the highest; `result()` answers `{peakMemoryMib, oomKills}`, each null when it could not be read. */
export function cgroupMeter(dir = CGROUP_DIR) {
  let peak = null;
  const read = (file) => {
    try {
      return readFileSync(`${dir}/${file}`, "utf8");
    } catch (error) {
      // a cgroup without this file is the answer "not readable", which the end line carries as null; any other failure to read it must stop the run
      if (error.code === "ENOENT") return null;
      throw error;
    }
  };
  return {
    sample() {
      const stat = read("memory.stat");
      const now = stat === null ? null : unreclaimableMib(stat);
      if (now !== null && (peak === null || now > peak)) peak = now;
    },
    result() {
      const events = read("memory.events");
      return { peakMemoryMib: peak === null ? null : Math.round(peak * 100) / 100, oomKills: events === null ? null : oomKillsOf(events) };
    },
  };
}

/** The supervisor's marked last line for a measure. */
export function measureLine(measure) {
  return `${MEASURE_MARK}${JSON.stringify(measure)}\n`;
}

/**
 * The host's filter over the container's output: `write(text)` forwards everything to `sink` except a marked measure line, which it keeps for `measure()` (null when none came). A trailing part of a line is held back only while it could
 * still become the marked line, so output with no newline reaches the sink at once.
 */
export function measureFilter(sink) {
  let pending = "";
  let found = null;
  // true once part of the current line went to the sink: the rest of that line is output whatever it spells
  let midLine = false;
  const couldBeMark = (text) => MEASURE_MARK.startsWith(text.slice(0, MEASURE_MARK.length)) || text.startsWith(MEASURE_MARK);
  const takeLine = (line) => {
    if (!midLine && line.startsWith(MEASURE_MARK)) {
      found = JSON.parse(line.slice(MEASURE_MARK.length));
      return "";
    }
    midLine = false;
    return `${line}\n`;
  };
  return {
    write(text) {
      pending += text;
      let out = "";
      let at;
      while ((at = pending.indexOf("\n")) !== -1) {
        out += takeLine(pending.slice(0, at));
        pending = pending.slice(at + 1);
      }
      if (pending !== "" && (midLine || !couldBeMark(pending))) {
        out += pending;
        pending = "";
        midLine = true;
      }
      if (out !== "") sink(out);
    },
    /** The container's output ended: what is held back is output after all. */
    end() {
      if (pending !== "") sink(pending);
      pending = "";
    },
    measure: () => found,
  };
}
