---
id: topic.plugin-store
type: Topic
title: "The plugin's store file: a zeroed file is recovered, and a write waits for another session's lock"
summary: "How the plugin keeps its $.store file usable: the one recovery of an all-NUL file, how the tests model the host's message, and the wait for the lock every session shares on each write."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/store", "50arms/tests"]
why_it_matters: "Claude Code keeps the plugin's state in one JSON file shared by every session on the computer. A zeroed file rejects every store call and breaks every hook, and a write that gives up at the first held lock stops the relay. Recovering the one error and waiting for the lock keep every session working."
rules:
  - "Reach every $.store call through storeOp (storeIo in register.tsx), never a bare $.store.x."
  - "Recover only the malformed-file error, from the start of the host's own message. Any other store error, and a recovery that cannot keep the copy, is thrown to the caller."
  - "Never anchor the malformed-file match to the plugin test runner's shape (the <plugin>: $.store.<op>: prefix)."
  - "Write a key only when its value changed: every write rewrites the whole file under the lock all sessions share."
  - "Housekeeping writes (pruning old records, saving the policy bundle's copy) are detached, so they never stop or delay what they follow."
watch_out_for:
  - "The recovery match was once anchored to the test runner's prefix and passed its tests while never firing in a real session."
provenance:
  cards: [CP-297, DX-5577]
  plans: [PLAN-151]
---

Claude Code keeps `$.store`, the plugin's persistent key and value store, as one JSON
file per plugin (`~/.claude/plugins/store/50arms_50arms-<hash>.json`) and writes it by
temp file and rename. This page explains the two ways that file can stop a hook from
working and how the plugin handles each: a file that was zeroed (DX-5577), and a write
that meets another session's lock (CP-297).

## A zeroed store file is recovered, never left to break every hook (DX-5577)

A write cut off before its data reached disk has twice left that file all NUL bytes.
Measured on claude.exe 2.1.304: from then on EVERY `$.store` call (get, set, delete,
keys) rejects with `HooksError: <plugin>@<marketplace>: store file <path> is malformed
(JSON Parse error: ...)`, and the store API cannot repair it.

- Every `$.store` call in `50arms/hooks/register.tsx` is made in `storeIo` and reached
  through `storeOp` (never a bare `$.store.x`).
- `storeOp` runs `50arms/hooks/store/recover.ts`, which recovers that one error only:
  `$.fs.read` the file as bytes, keep it as base64 in `<name>.malformed-<ISO time,
  colons as dashes>.bak` beside it, write `{}`, show one toast naming the backup, then
  run the call once more. State the plugin lost is rebuilt as on a fresh install.
- Any other store error, and a recovery that cannot keep the copy, is thrown to the
  caller.
- The match is on the host's own message, `<plugin>@<marketplace>: store file <path>
  is malformed (...)`, from the start of the message
  (`50arms/hooks/store/malformed.ts`). Bytes that already hold a JSON object are
  another process's reset and are left alone.

### How the tests model the message

The plugin test runner prefixes every refusal a fake hands to the plugin with
`<plugin>: $.store.<op>: `, which the real program never does (the round-2 match
anchored to that prefix passed its tests and never fired in a real session). So
`50arms/tests/store-malformed.test.tsx` drives `recover.ts` through its `StoreIo` with
the host's message as measured, and the runner-level cases only pin that the wrapped
form and other errors are not recovered. Never anchor the match to the runner's shape.

## A store write waits for another session's lock (CP-297)

Every session on the computer shares the one `$.store` file, and Claude Code locks it
for each write: `set` and `delete` (also of a key that is not there) take the lock,
`get` and `keys` never do. Measured on claude.exe 2.1.345 (EV-1236): while another
process holds the lock the host tries for about 0.7 s, then rejects with
`<plugin>@<marketplace>: $.store.<op> failed: Lock file is already being held`; a lock
a dead process left is taken over once it is about 10 s old.

- `storeOp` waits: `runWhenFree` (`hooks/store/recover.ts`, the pure part
  `hooks/store/locked.ts`) tries again every `STORE_LOCK_PAUSE_MS` for up to
  `STORE_LOCK_WAIT_MS` (inside the relay's `RELAY_CALL_MS`), then throws the host's
  error to the caller, which tells it as any store error (the relay: `events stopped`
  with the cause).
- Housekeeping (pruning old records, saving the policy bundle's copy) is detached, so
  it never stops or delays what it follows; its failure is one toast.
- Write a key only when its value changed: every write rewrites the whole file (about
  2 MB) under the lock all sessions share.
- Tests: `50arms/tests/plan-relay-store-lock.test.tsx` (the kit's `relay.lockStore()`,
  `relay.failStoreDeletes(reason)`).
