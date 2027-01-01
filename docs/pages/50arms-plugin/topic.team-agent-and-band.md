---
id: topic.team-agent-and-band
type: Topic
title: "The session's team agent and the plan band: what the band shows, Disconnect and Revoke, the one connect tool, the title lock, toasts, start-up and the machine's registration"
summary: "How a 50 Arms session signs in as a team agent and what the band draws for it, the two band buttons, the agent gate, the title lock, when a toast is allowed, the start-up record, machine registration and connecting this computer."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks", "50arms/hooks/plan", "50arms/hooks/relay", "50arms/tests"]
why_it_matters: "The band, its two buttons and the sign-in paths are what a person sees and presses to join, leave or end a session's access. A change that mixes Disconnect with Revoke, adds a toast for something the band already shows, or lets a timer ask for access strands sessions or surprises people."
rules:
  - "Disconnect only leaves the plan or card (session_connect with disconnect: true). Revoke only calls POST /api/plan-sessions/me/person-disconnect. Neither does the other's job."
  - "session_connect is the one connect tool. The plugin keeps no second tool and no alias for the plan tool or the card tool."
  - "session.end releases the team agent only when the process really ends, never on a /clear or a /resume."
  - "Every writer of the desktop app's session title runs under underTitleLock."
  - "A toast is kept only for an event with no other visual indicator. A new toast names the event it is for and why nothing else shows it."
  - "A step that is only not up yet is never a toast. Every start-up step reports to the one startupControl record."
  - "The only session_connect a timer may make is the registration watch's, with registration_only: true."
  - "The one-time code of /50arms connect, the secret behind it, the start command and Docker's error text are never shown, prompted, toasted, stored outside $.state or reported."
watch_out_for:
  - "Which session id the MCP sends on a /clear's end is UNVERIFIED live."
  - "The plugin names no MCP version. The registry's latest decides which MCP a session runs, so release this plugin right after latest moves to the first MCP that has session_connect."
  - "Neither band button has a tooltip: ButtonProps in the host types has no such prop."
provenance:
  cards: [CP-83, CP-88, CP-89, CP-94, CP-100, CP-187, CP-333, DX-5554, DX-6894, DX-6917, DX-7026, DX-4321]
  plans: [PLAN-151]
---

Every Claude Code session on a machine that uses 50 Arms can sign in to the
50 Arms dashboard as a **team agent**: a named worker of the team (for example
`Tendai`) that holds a plan or a card. The 50arms plugin draws a **band**, one
row above the prompt, that says who the session is and what it holds, and it
keeps the sign-in, the holding and the title of the session true. This page
explains the band, its two buttons, the agent gate, how the agent is released,
the one connect tool, the title lock, the rules for toasts, the start-up record,
the machine's registration and `/50arms connect`. The code is `50arms/hooks/register.tsx` (every
`$` call) and `50arms/hooks/plan/*` (pure drawing, shaping and constants).

## What the band shows (DX-5554)

The band names the team agent the session signs in as and what it holds. It reads
the `GET /api/plan-sessions/me` answer's `session` row: `agent` (`{id, name}` or
null), and `card_id` / `card_title`. A row that has neither shape fails the load
(`hooks/plan/agent.ts`).

- On a plan: `Tendai · PLAN-23 · name`.
- Holding a stand-alone card: `Tendai · DX-77 · title`. Its Open link goes to the
  card's `/board/<id>` page and the footer reads `50 Arms · DX-77`.
- On neither: `50 Arms · Tendai: not connected to a plan or card`.

The avatar is neither read nor drawn: the terminal's `Image` takes bytes the module
cannot fetch, and the desktop has no image element for a URL.

A session holding a card draws that card's checklist progress as the plan donut. It
reads `GET /api/issues/<id>` with `fields {checklists: true}`; the donut is the items
with status `passing` over all items, and none is drawn for a card without items.

The band holds sign-in, the plan and Disconnect (operator, 2026-10-22). Two things
join it only while a person has a step: events held until a message is sent, and
connecting this computer (below), which leaves once it is done.

## Two band buttons, two jobs

- **Disconnect** shows while the session holds a plan or a card and only leaves it
  (`session_connect` with `disconnect: true`). The session stays signed in with its
  team agent, the band offers no Sign in, and the model is told it holds nothing and
  joins again only when the person asks (`disconnectNote`).
- **Revoke** shows whenever the session holds an agent, a plan or a card and only calls
  `POST /api/plan-sessions/me/person-disconnect`. That route frees the agent and revokes
  the key, and the next Sign in waits for a person. Revoke makes no leave call.
- Neither runs while the other does, and both end the ready loop first.
- Neither button has a tooltip: `ButtonProps` in the host types has no such prop.

## The agent gate

The agent gate lives in the dashboard repo's `packages/platform-mcp/src/agent-gate.ts`.
After `session_connect` answered `agent_needed` or `agent_limit_reached`, the MCP
answers every other dashboard call with that block as an error result. The plan load
reads it as a ready view with `agentBlock` set (label `50 Arms: waiting for a team
agent`), never Disconnected, so the relay keeps running on no plan: the dashboard's
wake once a person created the agent arrives through it.

## Release at session end

`session.end` calls `DELETE /api/plan-sessions/me/agent` through `api()` only when the
process really ends (`prompt_input_exit`, `logout`, `other`). A `/clear` or a `/resume`
keeps the agent, since the MCP carries on with the same session id. So the agent is free
for the team at once instead of after the dashboard's 30-minute dead-session window.

- The call is bounded by `AGENT_RELEASE_DEADLINE_MS` (3 s). A failure is one toast.
- A signed-out or revoked session, or one the agent gate holds, asks nothing.
- Which session id the MCP sends on a `/clear`'s end is UNVERIFIED live.
- Tests: `50arms/tests/agent-release.test.tsx`, `50arms/tests/plan-agent-band.test.tsx`.

## One connect tool (CP-83, DX-6917)

The MCP's `session_connect` is the one connect tool. The plan tool and the card tool it
replaced are gone, with no alias.

- Its `target` is `PLAN-n` (a plan) or a card's id (a card on no plan). With none it only
  signs in and takes the team agent.
- `hooks/plan/target.ts` reads a target the way the dashboard does: a `PLAN-` prefix is
  a plan, any other text is a card.
- `onSessionConnect` (`register.tsx`) runs the plan path for a plan target or none (it
  closes owed reports before a leave or move, starts the relay and sets `modelPlan`),
  the card path for a card target (the activity report and a view refresh), and the
  sign-in watch for every target.
- The band's Disconnect is the same tool with `disconnect: true` and the held plan's or
  card's `target` (`leaveCall`). The old `DELETE /api/plan-sessions/me/card` is gone.

### A person's Revoke ends the session's sign-in; a Disconnect does not (CP-89, DX-7026)

- Revoke calls `POST /api/plan-sessions/me/person-disconnect` (`PERSON_DISCONNECT_PATH`;
  it answers `{released, revoked: true}`) and nothing else, and aborts any sign-in watch
  (`abortSignInWatch`), so the band never sits on `Signing in…`.
- The load then reads the revoked key (`key-revoked`: `access revoked by <owner>`, Sign
  in offered). The plugin makes no connect call of its own, `revokeNote` tells the model
  not to connect, and only the band's Sign in (`person_sign_in`, DX-6894) restarts the
  session.
- A Disconnect is the leave call alone: the session stays signed in with its agent and
  `disconnectNote` tells the model to join nothing until asked (see the two band buttons
  above).
- `DELETE /me/agent` stays the exit-time release.
- Tests: `50arms/tests/plan-disconnect-signin.test.tsx`, `plan-disconnect-hold.test.tsx`.

### No MCP version

The plugin names no MCP version (DX-4321): the registry's `latest` decides which MCP a
session runs, so this plugin must be released right after `latest` moves to the first MCP
that has `session_connect`.

## The title lock covers this session's own writes and is bounded (CP-94)

Every writer of the desktop app's session title (the state-mark sync, the ready title, the
naming path and the model's own `set_session_title`) runs under `underTitleLock` in
`register.tsx`, one at a time.

- A step that has not finished within `TITLE_LOCK_MS` (30 s, `$.clock`) gives the lock up
  and goes on (its own caller still awaits it), so a rename held for a person's approval,
  or a call that never answers, cannot stall the session's other title writes.
- `renameScope` (`hooks/relay/refusal.ts`) says which rename takes the lock: only the
  model's rename of `self` or of this session's own desktop id
  (`CLAUDE_CODE_HOST_SESSION_ID`) is remembered and locked. A rename of another session,
  and the plugin's own call, pass straight through.

### The naming path

The naming path sets 50 Arms' exact title with the connected mark on its first write. The
connect answer that named it proves the session holds its work and agent; the sync that
follows moves the mark to what the view says. It then connects again with that title.

- That second connect is read as a connect: a failure, an answer whose reply file cannot
  be read, or one with no `missedEvents.events` list is told to the model as failed (it
  connects again itself).
- The `missedEvents` the server hands that connect (it marks them received, and the model
  never sees this answer) are passed on in the note.
- Its owed comments are not read: the owed-comments reminder brings them to the model.
- **A rename that failed is told to the model (CP-390):** the exact title, to rename the
  thread to it and to connect again with it. Nothing else tells it: 50 Arms sends no rename
  order for a thread the plugin names (DX-11073). It knows from the file written beside the
  call (`topic.platform-mcp-version`, "Where the name travels").
- **A pickup that connects the session** is named the same way, after a connect the plugin
  makes itself with the thread's real title. When that connect fails, the model is told to
  take the title the pickup's answer gave.

## A toast is only for what nothing else on screen shows (CP-100, DEC-724)

- A sign-in request's or a permission request's Approve link and confirm code show in the
  band and never as a toast. The model is told the band shows them (`signInShownNote`,
  `permissionShownNote`). A person pressing Sign in while a request already waits does
  nothing: the band already draws it.
- A permission request belongs to the conversation that opened it (CP-333, DEC-6016). A
  `/clear` carries the open requests: each stays on the band and is claimed until it is
  decided, but its decision is told only to the conversation that opened it. Asking for the
  same request again in the new conversation makes it that conversation's own.
- A toast is kept only for an event with no other visual indicator (a failure, a refusal,
  a denied sign-in, the ready loop's reports). An outcome the band, the thread or the
  engine's own UI already shows (signed in, Disconnected, Revoked, signed out, access
  revoked, a request renewed, compaction starting) is no toast. A new toast names the
  event it is for and why nothing else shows it.

### Start-up (CP-187, DEC-3801)

A step that is only not up yet (the plugin's MCP tools, the desktop app's record of the
session, the first dashboard answer) is never a toast.

- Every step (MCP tools, session, dashboard, sign-in) has ONE record, `startupControl` in
  `hooks/plan/startup.ts`, which a load, a call (`whenUp`, deadline
  `STARTUP_DEADLINE_MS`) and a sign-in all report to. A call that meets a step not up
  waits for it, and the band names the step (`waiting for MCP tools…`).
- A toast that reports a not-ready-yet fault (a control file or session file whose
  session id the dashboard has not answered, a text the bundle could not be read for)
  waits for the record to settle (`settled`, `untilSettled`) before it tells.
- A step still down at the deadline is a real failure: the band turns red with a second
  line naming the fix, and ONE toast says the same words (`STARTUP_FAILURE_LINE`). That
  toast is kept beside the red band because the person may not be looking at the band when
  it fails.
- An identical failure toast shows once until its task succeeds (`detach`), and the title
  sync waits for the desktop session once instead of toasting per caller.
- An event-relay fault raised in the first `EVENTS_TOAST_GRACE_MS` of a session is held and
  told after it if it is still true. The relay-fault toast itself stays (operator,
  2026-10-22).
- A listener whose reading (`sessionListenerAttached`) is `unattached` with `starting: true`
  (a boolean the dashboard always sends, true only inside its start-up grace; a reading without it
  fails the plan load) is waiting for its first heartbeat inside the dashboard's
  start-up grace, which the dashboard calls normal: it is no events warning and no toast
  (`listenerStarting`, `hooks/plan/words.ts`). While the reading says starting, the plan is
  loaded again every `LISTENER_STARTING_RECHECK_MS` (`holdListenerRecheck`, one waiting at a
  time), so a listener that never comes up is told once, with the dashboard's next step, when
  the grace ends and `starting` turns false. Nothing else reloads an idle session's plan.

## The machine's registration (CP-88)

A machine must be registered with 50 Arms before a session on it can sign in.

- A signed-out load starts the registration watch (`watchRegistration`, `register.tsx`):
  `session_connect` with `registration_only: true`. It is the one `session_connect` a
  timer may make, and it makes no access request. It repeats under the sign-in watch's
  rules until the answer is `machine_registered`.
- While the answer is `machine_registration_required` or `_pending`, the band shows the
  link and claim code (`machineRegistration` atom, `plan/registration.ts`) and offers no
  Sign in.
- The model's own `session_connect` meeting the state gets `registrationShownNote` (do not
  open the link). It is woken, once per telling and per session, when the person accepts
  (`noted` is taken out of the session's own atom as it is cleared, with no `$.store`
  key). A ready session's sign-in stays waiting for the accept and asks again by itself.
- A press of Sign in meeting the state (`signInStep` kind `registration`) shows the link
  and starts the same watch.
- It needs a platform MCP that accepts `registration_only` (0.1.449 or later).
- Tests: `50arms/tests/plan-machine-registration.test.tsx`.

## Connecting this computer (`/50arms connect`)

The **client** is a program run in Docker that connects a computer to 50 Arms, so agents
can run on it without a window. A person in Claude Code connects the computer they are on
by typing `/50arms connect`. The plugin does every step itself, so the agent takes no part
and the one-time code never enters the conversation. The pure part is
`50arms/hooks/plan/computer.ts`; every call is in `register.tsx`.

1. A session that may not ask (signed out, or with no team agent) is told why in the
   command's reply and nothing is asked. A press of the band's button has no reply, so the
   band says the next step in a few whole words.
2. `docker version` runs first, on the PATH and then where Docker installs itself (a Docker
   installed while Claude Code is open is not on the running process's PATH).
3. The plugin makes a secret and posts it with the computer's machine secret (read, never
   written, from `<home>/.config/danxbot/machine-secrets/`), name, system, Docker version and
   the session's ready repo (null when 50 Arms holds none, as for a session connected
   straight to a card or plan) to `POST /api/computer-requests`. A team without the `workers`
   feature is refused: the words about it are given only when the refusal names a `feature`.
4. The band shows a link and a code. The person confirms in 50 Arms.
5. The plugin claims the request every `poll_ms`. Once confirmed, the answer holds the
   `docker run` command with the code in it, which the plugin runs once with no shell,
   streamed (the first download of the image can pass ten minutes), and drops. A failed start
   is reported as `start_failed` only. A report 50 Arms does not take is told in a toast,
   because the request and its code then stay good there. The client is started only while
   the request still waits for it, so a `confirmed` answer that arrives late starts nothing.

A waiting request ends on a refusal or an answer in no known shape (a passing failure is
asked again), the claim and the repeated ask of a connected computer alike: the band says
a few words and a toast carries 50 Arms' whole reason.

The part is one more piece of the plan's line, drawn only while this happens. The plan's
side and the connection then wrap inside a box of their own, a long name cut first, and the
controls stand beside it so the close mark keeps the top right corner:

| State | Words | Also shown |
| --- | --- | --- |
| Asking | Asking 50 Arms | |
| Waiting for the person | Connect computer | `Confirm in 50 Arms` link, the code |
| Starting | Starting the client | |
| Connected | Computer connected (or Already connected) | `Sign in on the machine`, or `Open machine` once somebody signed in; it leaves a minute after that, or after an hour when nobody signs in |
| Docker | No Docker here, Docker is not running, Docker refused this user | `Get Docker` (first only), `Try again` |
| Over | Request ended (`Ask again`), Not connected (denied), Client did not start (`Try again`) | |

- A problem stays until the person tries again or closes the band. Closing the band ends
  the part; a request still waiting goes on being claimed unseen, because only its claims
  tell that the person confirmed, and the client is still started.
- One request is open at a time: the command typed again shows it. It also gives a request
  whose timer is gone its timer back, and asks anew for one still marked as asking with no
  ask running (a `/clear` can lose an answer).
- The request is an atom (`computerConnect`), so a `/clear` and a reload of the plugin go on
  with it; a start a reload cut off is made again, and a container name already in use
  means it was started. The old copy reports no failed start: a reload stops the program and
  every later call of that copy is refused (EV-3270).
- Tests: `50arms/tests/computer-connect.test.tsx`, `computer-band.test.tsx`.
