---
id: topic.sub-agent-rule
type: Topic
title: "The sub-agent rule: what a person's prompt carries, and the question to a main conversation that worked alone"
summary: "A request with several parts should be split between sub-agents. The plugin tells the rule with each prompt a person sent, and asks a main conversation once when it has made 15 tool calls for one request and started no sub-agent."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/context", "50arms/hooks", "50arms/tests"]
why_it_matters: "An agent that works through a request with several parts alone is slow. The rule reaches it only if the plugin tells it when the request arrives, and notices when it is not followed."
rules:
  - "The bundle's prompt.submit text is told only on a prompt a person sent, told by the prompt's origin, never by its text."
  - "The question is told at most once for each request, and never while usage pacing shows no free sub-agent slot."
  - "Only the main conversation's own tool calls count."
watch_out_for:
  - "An event the bundle does not list tells nothing: both texts exist only once 50 Arms' catalog carries their events."
provenance:
  cards: [CP-437]
---

A **sub-agent** is a helper an agent starts for part of its work. 50 Arms' rule
is that a request with several parts is split between sub-agents. The words are
50 Arms' behavior policies, told from the bundle (see `topic.behavior-bundle`);
the plugin decides only when to tell them.

## The request

A **request** is what one prompt a person sent asks for. A person's prompt is
one whose origin is `composer` or `bridge` (`fromPerson`). A task notice, an
event the plan relay submits and any other prompt begins no request.

## The rule, with each request

The `prompt.submit` event is told on a person's prompt only. Any other prompt
of a signed-in session still tells the line a held context is due
(`heldLineAtPrompt`).

## The question, when an agent works alone

The plugin counts the main conversation's own tool calls for the request (the
`soloRequest` state, `hooks/context/worked-alone.ts`). At the 15th, the bundle's
`session.worked_alone` text is told beside that call's result, with the slot
`tool_call_count`.

Not counted:

- a sub-agent's or an engine fork's call;
- a call a plugin raised itself (`raisedByPlugin`);
- an Agent call that was refused.

The request is not asked about when the main conversation started a sub-agent
for it: the `agent.spawn` hook marks the request when the engine accepts the
start.

While usage pacing shows no free sub-agent slot (the account is not on pace, or
running sub-agents and reserved places take the whole budget), nothing is told.
A later call looks again. An account with no cap, or one whose pacing is
unknown, is asked.

A session that is not signed in has no bundle, so it is told neither text.

## Testing

`50arms/tests/subagent-rule-prompt.test.tsx` and
`50arms/tests/subagent-solo-question.test.tsx`.
