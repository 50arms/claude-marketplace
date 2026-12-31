---
id: topic.running-tests
type: Topic
title: "Tests run in one place: a Linux Docker container started by npm test, admitted by the machine's test box"
summary: "How this repo's tests run: npm test builds the test image, asks the machine's test box for a grant, runs the .mjs suites and the plugin tests in one capped container, and refuses every other way of running a test."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["scripts", "scripts/lib", "scripts/tests", "50arms/tests"]
why_it_matters: "A test run on the Windows checkout, a bare WSL shell or CI is not a test result, and a run that skips the machine's test box competes with every other repo's runs for the machine. One container, one command and one queue keep the results comparable and the machine usable."
rules:
  - "npm test is the only way to run this repo's tests."
  - "Never run a test file, node --test or claude plugin test on the Windows checkout, a bare WSL shell or CI, and never the same suite in two environments."
  - "Run only the tests a change affects: npm test -- <its test files and their direct dependents>. The whole suite is only for a broad change across many parts of the hooks module."
  - "Every .mjs test file starts with import \"./designated-test-container.mjs\" (from scripts/tests: ../../50arms/tests/designated-test-container.mjs)."
  - "When no test box runs or the box refuses the run, npm test exits non-zero naming the cause: add no fallback and no retry by another route."
  - "A skill, agent or other prose edit needs no test files: its checks are the frontmatter lint, the general-audience scan and the injection budget, which the batch checks run."
watch_out_for:
  - "A host .tsx run fails with a cannot import error for ./run-tests-with-npm-test.generated: that name is a pointer that exists only inside the container, so the fix is npm test -- <file>."
provenance:
  cards: [CP-3, CP-11, CP-192, DX-5645, DX-5648, DX-8553]
  plans: [PLAN-151]
---

This repo's tests run in exactly one place: a Linux Docker container that `npm test`
starts (DX-5648, operator 2026-10-21). The container is the only environment whose
result counts. This page explains how the command builds and runs the container, how
the machine's **test box** (the one daemon that admits every test run of every repo
on this machine) admits it, and which ways of running a test are refused.

## The one command

`npm test` is the only way to run this repo's tests.

- `scripts/test-in-container.mjs` builds `Dockerfile.test` (node, git, chromium, the
  `claude` CLI at the version `.claude-code-version` pins, the dependencies).
- It streams the checkout into a container from that image as a tar archive. Nothing
  is mounted, so a container-side write never reaches a host `node_modules`.
- It runs `scripts/test-container-entry.sh` in the container: the hooks module check
  below, then `node --test` over the `.mjs` suites, then `claude plugin test` for each
  plugin that ships a hooks module.
- The container carries the dashboard repo's owner labels (`danxbot.kind=test-run`,
  `danxbot.release=idle:60`, and `danxbot.session` when `CLAUDE_CODE_SESSION_ID` is
  set; CP-3), so the dev machine's `make sweep-docker` releases it rather than
  flagging it unowned.
- `npm test -- <files>` runs named files: `.mjs` files under `node --test`, `.tsx`
  files under `claude plugin test`. That command has no file filter, so the entry
  deletes the other `.test.tsx` files from the container's copy.
- Every run, whole or with named files, first runs `scripts/check-hooks-modules.mjs`,
  the delivery batch's own check: `claude plugin validate` for each plugin that ships
  a hooks module (CP-11). A module it refuses, such as one that names a `$.state` key
  its types contract does not declare, ends the run with the validator's message
  before any test, because the tests themselves can all pass on such a module.

## The machine's test box admits every run (CP-192, DX-8553, DEC-3938 to DEC-3947)

50 Arms is one project over several repos on this machine, and its one test box (the
danxbot repo's `50arms-test-runner` daemon) admits every test run of every repo, so
none competes for the machine outside its queue (dan, DEC-3916).

Before it builds the source archive or starts a container, `npm test` (every mode,
and as the delivery runner's test check runs it) opens one connection to the box's
entry for other repos' runs. The client is `scripts/lib/test-box-client.mjs`, this
repo's own client of the wire written on the danxbot docs page `topic.testing`, with
no shared package. The connection names:

- repo `claude-plugins` and suite `plugin`;
- the suite's fixed memory room (`SUITE.memoryMib`, set from a measured whole-suite
  peak, never learned by the box);
- the checkout's commit and tree;
- the card the branch `card/<id>` names;
- the class: `batch-check-battery` when `DANXBOT_TEST_POOL_CLASS` names it (the delivery
  runner's check), `builder` when it names that or none. Any other name is refused
  (CP-430). An agent's shell (`CLAUDE_CODE_SESSION_ID` or
  `DANX_AGENT_TOKEN`) that asks the batch check class is refused before it asks.

It prints the box's wait lines and builds and starts nothing until the box answers
`granted`.

The container is then capped to the grant (`--memory` and `--memory-swap`), pinned to
the box's core set, named on the box before it starts (the name is also its hostname)
and joined to the box's network (`50arms-test-net`). It finds the box by the box's
container id, never by its name: a box that is replaced while a run builds its image is
renamed and keeps the runs it granted until they end, and its name goes to the new box,
which answers 409 for a run it never granted. The port the run asks on and that id come
from one `docker inspect`, so both name the same box. The container's first step,
`scripts/test-container-hold.mjs`, opens the box's hold for that run and name before
any test and stops the tests (exit 3) when the box closes it. A container started by
hand from the test image is refused by the hold (exit 2) and runs no test.

The run's connection stays open until the container has ended and its peak memory
(`anon + shmem + kernel`) and kernel memory kills went on the end line (the container
prints them as its last line, which the runner takes out of the stream). Ctrl-C,
SIGTERM, a failed build and any exit end the connection and remove the container.

When no box runs or the box refuses the run (any status, 404 included), `npm test`
exits non-zero naming the cause and starts no container; there is no fallback and no
retry by another route (DEC-3947).

## What to run

- Run only the tests a change affects: `npm test -- <its test files and their direct
  dependents>`.
- A skill, agent or other prose edit needs no test files at all: its checks are the
  frontmatter lint, the general-audience scan and the injection budget, which the
  batch checks run.
- The whole suite (`npm test` with no files) is only for a broad change across many
  parts of the hooks module.

## A test file over ten minutes is killed

Claude Code's plugin test runner kills a `.tsx` file whose run passes 600,000 ms. All its
results are lost, and the log says `(fail) the file did not load` and `it did not finish`.
That can be a loop with no `await`, or only a file with too many tests: the same file took
323 to 511 s in green batch checks and passed 600 s on a busier machine (DLVR-BTCH-947).
Compare the file's time in earlier runs first, then split a slow file by subject.

## What is refused

- Never run a test file, `node --test` or `claude plugin test` on the Windows
  checkout, a bare WSL shell or CI, and never run the same suite in two
  environments. A result from anywhere else is not a test result.
- Every `.mjs` test file starts with `import "./designated-test-container.mjs"` (from
  `scripts/tests`: `../../50arms/tests/designated-test-container.mjs`). That module
  throws, naming `npm test`, unless the process is on Linux and
  `/etc/claude-plugins/test-environment` exists and is owned by root. The image
  writes that marker as root and the tests run as the non-root `node` user, so no
  test process can admit itself.
  `scripts/tests/designated-test-container.test.mjs` fails the suite when a `.mjs`
  test file lacks the import.
- The plugin test runner (`.tsx` files) gives a test no process, no filesystem and no
  import outside the plugin's folder, so a `.tsx` test cannot refuse itself on a
  host. Only the container command (and the delivery runner's test check, which calls
  it) runs them; do not call `claude plugin test` yourself. A host `.tsx` run fails
  with a "cannot import" error for `./run-tests-with-npm-test.generated`: that module
  name is the pointer, it exists only inside the container that `npm test` starts, so
  the fix is `npm test -- <file>`.

## The archive writer

`scripts/lib/ustar.mjs` is copied from `@danxbot/ui`'s `scripts/lib/ustar.mjs`
(DX-5645): the same archive writer, because both repos are tested from Windows
PowerShell, git-bash and WSL, whose `tar` binaries disagree.
