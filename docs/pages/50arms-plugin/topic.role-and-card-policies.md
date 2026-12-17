---
id: topic.role-and-card-policies
type: Topic
title: "The role and the card's policy parts: how the plugin tells the main conversation its role and its card's behavior policies, once"
summary: "The role of a plan or card session and its card's Behavior Policies block are fetched from 50 Arms, never kept by the plugin. This page covers when each is told, the connect reply, and the role key."
schema_version: 3
part_of: area.50arms-plugin
audience: [developer, agent]
look_in: ["50arms/hooks/bundle", "50arms/hooks/plan", "50arms/hooks", "50arms/tests"]
why_it_matters: "The role tells a session what it holds and how to work it, and the card's policy parts tell it which behaviour rules are on its card. Told twice, they waste the context; told never, the agent works blind. The role key and the told marks decide which of the two happens."
rules:
  - "The role is never part of the bundle. It is fetched from the dashboard and told as its own entry, whole."
  - "The plugin keeps no copy of the role. It keeps only the marks that say which role key was told."
  - "The role and each card policy part are each a delivery of their own group. They are never joined into one entry on plugin.context."
  - "A connect reply counts the role as told only when the role is complete (a cut preview is not told). A connect reply counts the card policy parts as told only when every part is whole."
watch_out_for:
  - "After a compaction, a clear or a typed resume the role is told again. A role the next hook cannot fit beside its texts is told alone and the texts wait: a role is deferred once, never starved."
  - "The role key has one source. A hook that runs before the view's refresh lands, or after it failed, must never tell or fetch the role a second time."
provenance:
  cards: [CP-197, CP-199, CP-386, DX-8589, DX-8624, DEC-4042]
  plans: [PLAN-151]
---

The **role** is the text that tells a session what it holds: a plan, a card, or
neither, and how to work that. The **card policy parts** are the pieces of the
card's Behavior Policies block, the behaviour rules that are on the card the
session holds. Both come from 50 Arms. The plugin does not keep a copy of either.
Each is fetched at the moment it is needed and told to the main conversation.

The role is never part of the bundle (see `topic.behavior-bundle`). `roleEntries`
and `fetchRole` fetch it. The role is told in two situations:

- with a moment, when the moment read answers it (`tellMoment`, see
  `topic.conversation-moments`);
- when what the session holds changes (a plan or a card), when the bundle lists
  `session.bind`. Then `fetchRole` calls the same route with `reply_to_file` and
  no `moment`, and tells its `computed` entry as an entry of its own.

The role is told once per role the main conversation holds (a plan, a card, or
neither). It is told again once the conversation is replaced, which is a moment.

The moment's own role read is left to the next hook's own read when the session
moved to another plan or card while the read was in flight.

## How the role is fetched and how a failure counts

The role's key is claimed before the fetch. A failed fetch is an undelivered
text, so the context is held, and `session.bind` is kept to be told again at the
next tool call. The plugin keeps no copy of the role.

## The role is told whole

The role is told whole, as split entries (CP-197). A role over the mechanism's
cap arrives as consecutive entries (see the cap rules in `topic.behavior-bundle`).
It is never sent as a pointer to a file.

## A connect reply that carries the role

When the model's own `session_connect` reply carries the role whole, the role
counts as told (`noteConnect`, DEC-4042 on DX-8589). The reply's `role` is a
field of its envelope, beside `body`. It is read complete when it has the role
route's shape, and its text is as long as its own `chars` (`roleOfConnectReply`).
A cut preview or no role is not complete.

The role is then counted as told under the role key the session holds now. It
is reported as a `session.bind` delivery. So the plugin tells no role beside that
result or on its next hook, and it fetches none.

Only the model's own call counts. A call the plugin raises (its title re-connect,
or a Sign in) returns before the model sees its result, so it never counts.

A reply with no role changes nothing by itself. This is a re-connect, or a
`role_error` from a platform MCP older than the plugin. The plugin then tells the
role by its own rule.

When the reply carried the role, the hook's other entries wait for the next hook.
Whether one result and the plugin's entries may be carried together is not measured.

## After a compaction, a clear or a typed resume

After a compaction, a clear or a typed resume, the role is told again. `roleTold`
is cleared, and a role still kept is dropped.

The role is never told in one delivery with other texts when together they would
pass 132,000 characters. The other texts go in that hook's delivery, and the role
waits for the context's next hook (`fitDelivery`). It goes alone in its own
delivery, unless that hook's own texts still fit beside it.

A role the next hook cannot fit beside its texts is told alone, and the texts wait.
A role is deferred once, never starved.

## The role key has one source

The role key is decided in one place, `roleKeyNow`. It is what the last accepted
connect that changed the holding named. That connect may be the model's own or the
plugin's. The key comes from:

- `connectHeld`, written by `noteHeld` as each connect's answer comes back in
  `onSessionConnect`. `onSessionConnect` runs inside `onToolStamp`. The value is
  `none` for a leave. Otherwise it is the card or plan the answer says the session
  holds (`heldKeyOf`), not the target the call named: a connect to a plan sign-off
  Job card leaves the session on the plan and on no card. A re-connect to what
  the session already holds (such as the plugin's title re-connect) never touches
  it, and neither does a sign-in with no target.
- or, until the stored view has loaded, what the dashboard's session row said
  when the start was told on it (`sessionContext`, `SessionPlan.roleKey`). That
  row value is used until the first `ready` view load that began after the start
  lands (`applyLoaded`, one conditional update by the connect's token). The reset
  happens where `modelPlan` is reset.
- otherwise, the stored view's role key.

The claim and every later comparison read this key. So a hook that runs before
the view's refresh lands, or after it failed, never tells or fetches the role a
second time. `role` is read by `textOutcome` together with the rest of the envelope.

## The card's Behavior Policies block

The card's Behavior Policies block is told beside the role, as texts of its own
(DX-8624, CP-199). The role read answers `card_policies`, a list of computed parts.

- The list is empty for a plan session, and for a card with no block.
- No key at all means the dashboard does not serve it yet. The role is then told
  alone.

The role and each part are each a delivery of their own group (`Delivery.own`,
`decide`'s `own`, `entriesOf`). They are never joined into one entry on
`plugin.context`. So together they pass 132,000 characters only as several hooks'
deliveries. `fitDelivery` marks every one of them as a role entry. Each is told
whole and in order.

### Marks for the parts

The parts' told state is `partsTold`, kept beside `roleTold`. It is claimed on its
own, by one rule (`unclaimedRole`), that a moment (`momentTold`, as it is told) and
`session.bind` (`takeRole`, before it is read) both share. So each part is told by
one of them, once.

- A call that fails clears a mark only when that mark still names the key the call
  claimed. It never puts an earlier key back. So a mark never names a text that did
  not arrive.
- A connect to another plan or card, meanwhile, keeps its own claim (`unclaimed`).

A connect reply counts the parts as told only when every part is whole
(`roleOfConnectReply`'s `parts`: `whole`).

- With `card_policies_error` beside `role` (on the envelope's top level), or with a
  cut part, the role is counted as told. The next hook tells the parts alone. The
  role read is fetched, and only the parts are told.
- A reply whose `role` has no `card_policies` and no error counts the parts as told,
  since there are none to tell.
- `role_error` leaves `role` out, so the next hook tells both.

A replaced conversation clears both keys.

The resume prompt joins the pieces of one text with nothing, and the texts with a
line break (`groupsOf`).

## Testing

The moment read that carries the role is tested by the moment tests listed in
`topic.conversation-moments`.
