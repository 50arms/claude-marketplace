/**
 * CP-2: the `docker run` arguments for a test container. Two properties close every leak:
 *  - `--rm`: the Docker daemon removes the container when it stops, whatever happens to the runner (a killed Node process runs no
 *    exit handler).
 *  - `-i` with the source archive on stdin: the container is created and started in ONE call, and its bootstrap unpacks the archive
 *    into /app before the entry script runs. There is no created-but-not-started container (the window a separate `docker create`,
 *    `docker cp`, `docker start` leaves open), so nothing exists that `--rm` would not remove.
 */
import { BOX_HOST_ENV, BOX_NETWORK, BOX_RUN_ID_ENV } from "./test-box-client.mjs";

export const APP = "/app";

/**
 * CP-3: the dashboard repo's owner record (src/docker-ownership/labels.ts, DX-5841), the same labels the dashboard repo's own scripts/test-in-container.sh stamps.
 * Without them the dev machine's `make sweep-docker` flags a running test container as UNOWNED; with them it removes the container once
 * it has been stopped 60 minutes. `danxbot.session` is attribution only. The image is not labelled: a container inherits its image's
 * labels, so a session label there would misattribute later runs (the dashboard repo's runner leaves its image unlabelled for the same reason).
 */
export function ownerLabelArgs(env) {
  const labels = ["danxbot.kind=test-run", "danxbot.release=idle:60"];
  if (env.CLAUDE_CODE_SESSION_ID) labels.push(`danxbot.session=${env.CLAUDE_CODE_SESSION_ID}`);
  return labels.flatMap((label) => ["--label", label]);
}

/**
 * CP-192 (DX-8553; DEC-3938, DEC-3944): the container runs only under the test box's grant. It is capped to the room the box granted (`--memory` and `--memory-swap` the same figure) and pinned to the core set the box named, joins the
 * box's network and carries where the box that granted it is (`boxHost`, `boxOfInspect`) and which run it is, so its first step (`scripts/test-container-hold.mjs`) can open the run's hold. Its name is the one the run registered on the box before the container started, and
 * the same name is its hostname, which the hold names: a container started by hand under another name is refused by the box. `--init` reaps what the tests orphan and passes the stop signal to the supervisor.
 */
export function containerRunArgs(name, image, testFiles, grant, runId, boxHost, env = process.env) {
  return [
    "run", "--rm", "--init", "-i", "--name", name, "--hostname", name, "--network", BOX_NETWORK,
    "--memory", `${grant.memoryMib}m`, "--memory-swap", `${grant.memoryMib}m`, "--cpuset-cpus", grant.cpuset,
    "-e", `${BOX_HOST_ENV}=${boxHost}`, "-e", `${BOX_RUN_ID_ENV}=${runId}`,
    "--label", "claude-plugins.test-container=1", ...ownerLabelArgs(env), image,
    "bash", "-c", `tar -x -C ${APP} && exec node scripts/test-container-hold.mjs bash scripts/test-container-entry.sh "$@"`, "test-container-bootstrap", ...testFiles,
  ];
}
