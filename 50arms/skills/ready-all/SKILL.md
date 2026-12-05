---
name: ready-all
description: 'Read the queued work of the person''s team by repo, then start top-level ready sessions only for repos that have queued work, each in its repo''s own checkout folder on this machine, each signed in by its own launch grant and waiting on that repo''s ready list. Only a person''s own typed turn may start sessions, so this runs only when the person types /50arms:ready-all.'
---

# ready-all: start ready sessions where queued work waits

The desktop app lets a session start other sessions only on a turn a person typed, so the person types this
once and this session starts them. Work is queued per repo and goes only to a ready session open in that repo's
own folder, so ready-all first reads where work waits and starts sessions only there (PLAN-116 GOAL-10, PBLM-6296).
Each child works in a repo's checkout folder, signs in with a launch grant (no token passes through you, no approval
is asked) and is detached so it lives at the top level. Signing in puts a session on the ready list of its folder's
repo, so a child is on the list once it has signed in: ready-all is only the way to start them.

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
4. Read where work waits: `GET /api/dispatch-queue/queued-work` through `50arms_api`. It answers
   `{repos: [{repo, queued}]}`: one row per repo that has queued work this person may take (owned work counts only
   when a machine is linked to both the person and the owner, so a person with no linked machine sees none), a repo
   with no such work left out, and work on a board with no repo left out (any ready agent takes it). No rows: start
   none and say there is no queued work. A refused read is the answer: report it, never work around it.
5. Plan the sessions, no more than `reservable_agents` in all and no more for a repo than its `queued`. Hand them out
   one per repo at a time, the repo with the most `queued` first, until the availability or every repo's `queued`
   is used up. This session already waits on the repo of its own folder (when it holds no card or plan), so it counts
   as one of that repo's sessions: start that repo one fewer.
6. Find each planned repo's folder: `GET /api/repos/<repo>` with `fields` `{"github_remote":true}` gives its `url`
   and `github_remote`. A folder is that repo's checkout when its `git remote get-url origin` names the same GitHub
   owner and repo (an ssh host alias such as `git@github.com-<account>:owner/repo.git` counts). Look in this
   session's folder and its siblings (the other folders in its parent folder), then in the folders of the person's
   other sessions (`list_sessions`). Use the main checkout, never a worktree under `.claude/worktrees`. A repo with
   queued work and no checkout found is named in the report and gets no session, never one started in another folder.
7. For each planned session, one at a time:
   1. `POST /api/session-launch-grants` with an empty body (no `card_id`, no `plan_id`): a ready grant. The answer's
      `grant.id` is that child's one-time id. A refused grant is reported with its reason and
      never retried another way.
   2. `start_session` with `initiation: "user_asked"`, `context: "fresh"`, `use_worktree: false`, `cwd` the repo's
      checkout folder from step 6 (omit it for a session in this session's own folder), `permission_mode` set to
      this session's own mode, no `model` or `effort` (it inherits), a `background` of at least 80 characters saying
      it is a ready session for that repo started by ready-all, and a `prompt` that says: call `session_connect` with
      `launch_grant` "<grant.id>" and no `target` as your first step; it signs this session in by that grant.
      Nothing else: the sign-in itself puts the session on the ready list. A refused start is reported with its
      reason, never retried or started another way (the grant frees its agent by itself).
   3. `detach_session` on the id `start_session` returned, so the child is a top-level session.
8. Report in one line how many sessions started and for which repos (a count each), then name each repo left without
   one (no checkout found on this machine) and each refusal: grant refused, start refused, app cap. A repo with no
   queued work is never named as a refusal: it is simply left out.
