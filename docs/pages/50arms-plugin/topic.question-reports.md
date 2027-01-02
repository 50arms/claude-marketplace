---
id: topic.question-reports
type: Topic
title: "The report of a question the agent asks in its session"
summary: "How the plugin notices a question the main agent asks its person inside the session, what it sends 50 Arms, and how it hands the agent the message 50 Arms answers with."
schema_version: 3
part_of: topic.dashboard-reports
audience: [developer, agent]
look_in: ["50arms/hooks/reports", "50arms/hooks", "50arms/tests"]
why_it_matters: "A question left inside an agent's session is seen by nobody. Only the plugin sees it, and a missed or false report leaves work waiting or stores a false error."
rules:
  - "Only the main agent's questions are reported, and nothing of the conversation leaves the computer but the question and the problem refs the answer names."
  - "Never send a null time for a time the plugin lost: null means the person never wrote in the session."
  - "Never drop the message 50 Arms answers with, however late: 50 Arms counts it as sent once it has answered."
provenance:
  cards: [CP-450, CP-459, DX-13504]
  plans: [PLAN-116]
---

A question an agent asks inside its own session, rather than as a problem on its card,
is seen by nobody. So the plugin tells 50 Arms with
`POST /api/plan-sessions/me/question-asked`, and 50 Arms answers with the message for the
agent, or none. The pure part is `50arms/hooks/reports/question-asked.ts`; the calls are in
`register.tsx`.

## What is a question

- **Text**: the last paragraph of a main turn's final answer asks the person something, by a
  sentence that ends in a question mark or by saying the work waits for their go-ahead,
  answer, decision or approval. A question mark inside a quotation, code or a quoted name, in
  a heading the agent answers itself, or in words for another agent asks nobody.
  Nor does a sentence saying that nothing waits for the person, also when it names where:
  "Nothing on PLAN-204 waits on you now."
- **Dialog**: every call of `AskUserQuestion` by the main agent.

A sub-agent's turn or call, a stopped turn and a failed turn are not reported.

## What is sent

- `question`: the whole last paragraph, or the dialog's questions, at most 1,000 code
  points, with every `PBLM-<n>` ref the final answer names, each whole.
- `asked_through`: `text` or `dialog`.
- `person_typed_seconds_ago`: since the person last wrote, `null` only when they never did.
- `answers_person`: a message of the person started the turn or came in while it ran.

The person's words are a prompt of origin `composer` or `bridge`, or words spoken on a
voice call that another session passes on in a `ReadNotifications` result: the unindented
`cited` tags of `author="user"` that an unindented line names as from a voice call. A
hook receives the same result object the transcript stores.

The time is held in `$.state.personPresence`, across a reload and a `/clear`, and in
`$.store` for the session's next process: under the desktop app's id of the session, or in a
terminal under the conversation's own id, written again after a `/clear`. A plugin that holds none reads the
transcript (`user` rows and queued messages of origin kind `human`, and voice words), in
ranges. When it cannot be read nothing is sent, the person is told once, and a dialog opens.
A `/clear` looks up a time not held yet, for at most 3 s, before the old conversation's transcript goes; one it
cannot find is kept as `lost`, so a later question is not reported rather than sent as never written.
A lookup still running after the 3 s goes on, and what it finds replaces `lost`; a question asked before then waits for it.
A `/resume` looks the time up in the resumed conversation's own history.

## The answer

The plugin goes by `text` alone, whatever `asked_in_wrong_place` says.

- After a text question the report is not waited for, and the message is submitted as the
  agent's next prompt.
- A dialog waits at most 5 s. With a message in time, the call is refused with it; else the
  dialog opens, and a later message follows as a prompt.
- A signed-out session, `session_key_required` and an unconnected server are quiet. Any other
  refusal is one toast.

Tests: `50arms/tests/question-asked.test.tsx`.
