---
name: ready-all
description: 'Start one top-level ready session per team agent the person may still hold, all in this repo folder, each signed in by its own launch grant and waiting on the repo''s ready list. Only a person''s own typed turn may start sessions, so this runs only when the person types /50arms:ready-all.'
---

# ready-all: start every ready session at once

The desktop app lets a session start other sessions only on a turn a person typed, so the person types this
once and this session starts them all. Each child works in this session's folder, signs in with a launch grant
(no token passes through you, no approval is asked) and is detached so it lives at the top level. Signing in puts a
session on the ready list of this folder's repo, so a child is on the list once it has signed in: ready-all is only
the way to start many sessions.

## Steps

1. Be signed in as a team agent (`session_connect` with no target, once, when you are not). A session that cannot
   sign in tells the person why and stops.
2. Read this session's permission mode (`get_session` with `self`, `permissionMode`). `auto` and `bypassPermissions`
   never prompt: go on. Any other mode (`default`, `plan`, `acceptEdits`) would stop every child on a prompt nobody
   answers: start none, name the mode, and tell the person to switch to `auto` or `bypassPermissions` and type
   ready-all again.
3. Read how many sessions the person may still start: `GET /api/session-launch-grants/availability` through
   `50arms_api`, `reservable_agents`. Zero: start none and say so. A refused read is the answer: report it, never
   work around it.
4. For each of those sessions, one at a time:
   1. `POST /api/session-launch-grants` with an empty body (no `card_id`, no `plan_id`): a ready grant. The answer's
      `grant.id` is that child's one-time id. A refused grant is reported with its reason and
      never retried another way.
   2. `start_session` with `initiation: "user_asked"`, `context: "fresh"`, `use_worktree: false`, no `cwd` (the
      same folder), `permission_mode` set to this session's own mode, no `model` or `effort` (it inherits), a
      `background` of at least 80 characters saying it is a ready session started by ready-all, and a `prompt` that
      says: call `session_connect` with `launch_grant` "<grant.id>" and no `target` as your first step; it signs this
      session in by that grant. Nothing else: the sign-in itself puts the session on the ready list. A refused start is
      reported with its reason, never retried or started another way (the grant frees its agent by itself).
   3. `detach_session` on the id `start_session` returned, so the child is a top-level session.
5. Report in one line how many sessions started, then name each refusal: grant refused, start refused, app cap.
