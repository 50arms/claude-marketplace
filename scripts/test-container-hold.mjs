/**
 * CP-192 (DX-8553, DEC-3944) - the first thing that runs INSIDE the test container scripts/test-in-container.mjs starts, as its bootstrap's `exec`, after the source was copied in. Never run it anywhere else.
 *
 *   node scripts/test-container-hold.mjs <command> [<args>...]
 *
 * It opens this run's hold on the machine's test box before any test (named by the run id and the container's own hostname, which the runner sets to the name it registered): the box answers it only while the run's grant is live and that name is
 * the container it registered. When the box refuses it, no test runs and the exit code is 2, naming `npm test [-- <test files>]`: a container started by hand from the test image is refused this way. While the command runs the hold stays open,
 * and when the box closes it (the runner finished, died, or the box stopped) the command is stopped and the exit code is 3. Otherwise it exits with the command's own code. Its last output line is the container's own measure of the run
 * (`measureLine`), which the runner takes out of the stream and sends the box.
 */
import { spawn } from "node:child_process";
import { constants, hostname } from "node:os";
import { BOX_HOST_ENV, BOX_RUN_ID_ENV, BoxError, TEST_COMMAND, openHold } from "./lib/test-box-client.mjs";
import { cgroupMeter, measureLine } from "./lib/test-box-measure.mjs";

/** How often the container's memory is sampled for its peak. */
const SAMPLE_MS = 250;
const REFUSED = 2;
const GRANT_ENDED = 3;

const refuse = (message) => {
  console.error(`test-container-hold: ${message}\nThis container runs tests only for a run the test box admitted: start them with \`${TEST_COMMAND}\` from a checkout of this repo.`);
  process.exit(REFUSED);
};

const command = process.argv.slice(2);
if (command.length === 0) refuse("no command to run");
const boxHost = process.env[BOX_HOST_ENV] ?? "";
const runId = process.env[BOX_RUN_ID_ENV] ?? "";
const [host, port] = boxHost.split(":");
if (host === "" || !/^\d+$/.test(port ?? "") || runId === "") refuse(`${BOX_HOST_ENV} and ${BOX_RUN_ID_ENV} name no test box run (this container was not started by the runner)`);

let hold;
try {
  hold = await openHold({ host, port: Number(port), runId, container: hostname() });
} catch (error) {
  if (!(error instanceof BoxError)) throw error;
  refuse(error.message);
}

const meter = cgroupMeter();
const sampler = setInterval(() => meter.sample(), SAMPLE_MS);
// A process group of its own, so stopping the tests stops every process they started.
const child = spawn(command[0], command.slice(1), { stdio: "inherit", detached: true });
const stopTests = (signal) => {
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
};

let grantEnded = false;
let testsEnded = false;
hold.closed.then(() => {
  if (testsEnded) return;
  grantEnded = true;
  console.error("test-container-hold: the test box ended this run's grant: stopping the tests");
  stopTests("SIGKILL");
});
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => stopTests(signal));

child.on("error", (error) => {
  console.error(`test-container-hold: could not start ${command[0]}: ${error.message}`);
  process.exit(REFUSED);
});
child.on("exit", (code, signal) => {
  testsEnded = true;
  clearInterval(sampler);
  meter.sample();
  hold.destroy();
  process.stdout.write(measureLine(meter.result()), () => {
    if (grantEnded) process.exit(GRANT_ENDED);
    process.exit(code ?? 128 + (constants.signals[signal] ?? 1));
  });
});
