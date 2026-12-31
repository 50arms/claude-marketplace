import "../../50arms/tests/designated-test-container.mjs";
// CP-192 (DX-8553): what a test container measures of itself for the run's end line, and the filter that takes the measure out of the container's output.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MEASURE_MARK, cgroupMeter, measureFilter, measureLine, oomKillsOf, parseKeyed, unreclaimableMib } from "../lib/test-box-measure.mjs";

const MIB = 1024 * 1024;
const stat = (parts) => Object.entries(parts).map(([key, mib]) => `${key} ${mib * MIB}`).join("\n");

test("unreclaimable memory is anon plus shmem plus kernel, never the page cache beside them", () => {
  assert.equal(unreclaimableMib(stat({ anon: 100, shmem: 20, kernel: 5, file: 900, slab: 3 })), 125);
});

test("a memory.stat without one of the three is not readable: null", () => {
  assert.equal(unreclaimableMib(stat({ anon: 100, shmem: 20 })), null);
  assert.equal(unreclaimableMib(""), null);
});

test("oom_kill is read from memory.events, and absent is null", () => {
  assert.equal(oomKillsOf("low 0\nhigh 0\nmax 4\noom 2\noom_kill 1\n"), 1);
  assert.equal(oomKillsOf("low 0\n"), null);
  assert.deepEqual([...parseKeyed("a 1\nb x\nc 3\n")], [["a", 1], ["c", 3]]);
});

function cgroupDir(t, files) {
  const dir = mkdtempSync(join(tmpdir(), "cp192-cgroup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

test("the meter keeps the highest sample, whatever the last one was, and reads the kills at the end", (t) => {
  const dir = cgroupDir(t, { "memory.stat": stat({ anon: 300, shmem: 0, kernel: 10 }), "memory.events": "oom_kill 0\n" });
  const meter = cgroupMeter(dir);
  meter.sample();
  writeFileSync(join(dir, "memory.stat"), stat({ anon: 50, shmem: 0, kernel: 10 }));
  meter.sample();
  writeFileSync(join(dir, "memory.events"), "oom_kill 2\n");
  assert.deepEqual(meter.result(), { peakMemoryMib: 310, oomKills: 2 });
});

test("a cgroup with no memory files measures nothing: both null, never a made-up figure", (t) => {
  const meter = cgroupMeter(cgroupDir(t, {}));
  meter.sample();
  assert.deepEqual(meter.result(), { peakMemoryMib: null, oomKills: null });
});

test("a cgroup file that cannot be read for another reason stops the run", () => {
  // a path beneath a regular file fails with ENOTDIR
  const meter = cgroupMeter(join(import.meta.dirname, "test-box-measure.test.mjs"));
  assert.throws(() => meter.sample(), { code: "ENOTDIR" });
});

function filtered(chunks) {
  const out = [];
  const filter = measureFilter((text) => out.push(text));
  for (const chunk of chunks) filter.write(chunk);
  filter.end();
  return { text: out.join(""), measure: filter.measure() };
}

test("the marked line is taken out of the output and its measure kept, whatever the chunks", () => {
  const line = measureLine({ peakMemoryMib: 12.5, oomKills: 0 });
  const whole = `ok 1\nok 2\n${line}`;
  for (const size of [1, 3, 7, whole.length]) {
    const chunks = [];
    for (let i = 0; i < whole.length; i += size) chunks.push(whole.slice(i, i + size));
    assert.deepEqual(filtered(chunks), { text: "ok 1\nok 2\n", measure: { peakMemoryMib: 12.5, oomKills: 0 } }, `chunks of ${size}`);
  }
});

test("output with no newline reaches the sink at once, not when the line ends", () => {
  const out = [];
  const filter = measureFilter((text) => out.push(text));
  filter.write("progress 10%");
  assert.deepEqual(out, ["progress 10%"]);
  filter.write(" 20%\n");
  assert.equal(out.join(""), "progress 10% 20%\n");
});

test("a partial line that could still become the marked line is held back until it is known", () => {
  const out = [];
  const filter = measureFilter((text) => out.push(text));
  filter.write(MEASURE_MARK.slice(0, 5));
  assert.deepEqual(out, []);
  filter.write("x is not it\n");
  assert.equal(out.join(""), `${MEASURE_MARK.slice(0, 5)}x is not it\n`);
});

test("text that spells the mark in the middle of a line is output, never a measure", () => {
  const { text, measure } = filtered([`abc${MEASURE_MARK}{"peakMemoryMib":1,"oomKills":0}\n`]);
  assert.equal(text, `abc${MEASURE_MARK}{"peakMemoryMib":1,"oomKills":0}\n`);
  assert.equal(measure, null);
});

test("an output with no measure line leaves the measure null, and an unterminated tail is still output", () => {
  assert.deepEqual(filtered(["a\nb"]), { text: "a\nb", measure: null });
});
