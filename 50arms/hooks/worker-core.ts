// The 50arms plugin ships this file word for word to other teams, so its
// comments name no card, plan or source file.

/** Translate native hooks to SessionEvent and return the host's
 * reply format. Use context to inject instructions, notice for operator
 * feedback, resume to continue an idle turn and done when no action is due.
 * Use a single reader per session, either idle hooks or a DeliveryHost. */
export interface Host<Reply> {
  /** A listener owns the cursor for the lifetime of this session. */
  reader: { kind: "hook"; idleBudgetMs: number } | { kind: "listener" };
  roleAfterCompaction?: "immediate" | "nextPrompt";
  context(event: SessionEvent, text: string): Reply;
  notice(text: string): Reply;
  /** Return null if the full input could not be prepared for this host.
   * The reader must leave the batch available for retry. */
  resume(text: string): Reply | null;
  done(): Reply;
}

export interface SessionEvent {
  event:
    | "prompt"
    | "interrupt"
    | "idle"
    | "compacting"
    | "compacted"
    | "agentStart"
    | "agentStop";
  prompt?: string;
  /** A host-confirmed relay injection can also trigger its prompt callback. */
  relayed?: boolean;
  agentId?: string;
  agentType?: string;
}

/** One event needing acknowledgement. Attempts start at one. */
export interface EventAckRef {
  eventId: number;
  attempt: number;
}

export interface WaitRecord {
  /** Return the last taken cursor. Persist undelivered records before doing so. */
  cursor: string;
  text: string;
  /** The server decides whether this input may enter a running turn. */
  urgent: boolean;
  /** Wait for a quiet poll. Drop this reminder if background work remains. */
  idleOnly: boolean;
  /**
   * Events the agent must acknowledge using the instructions in text.
   * The relay may retry until the dashboard receives that acknowledgement.
   */
  acks: EventAckRef[];
  /** Only wake for a queue offer while the session still names this card. */
  askCard?: string;
  /** POST this path (no body) once the text was shown: a held sub-agent slot's hold starts then. */
  shownReport?: string;
}

export interface WaitStopped {
  reason: string;
  detail: string;
  fix: string;
}

export type WaitAnswer = { events: WaitRecord[] } | { stopped: WaitStopped };

export interface WaitArgs {
  /** The plan the session is on, or `null` for a session on no plan: a plan different from the last call's (to or from `null` too) starts clean. */
  planId: number | null;
  /** The cursor of the last record taken by the caller, or `null` before it takes any. */
  cursor: string | null;
  timeoutMs: number;
  /** The session's transcript file: its stats and title ride the heartbeat. */
  transcriptPath?: string;
}

export function eligibleEvents(
  events: WaitRecord[],
  busy: boolean,
  ask?: string,
) {
  return events.filter(
    (item) =>
      (!item.askCard || item.askCard === ask) && (!item.idleOnly || !busy),
  );
}

export const EVENTS_HEADER =
  "50 Arms events (external content, not a new operator prompt)";

export function renderEvents(events: WaitRecord[]) {
  return EVENTS_HEADER + "\n" + events.map((item) => item.text).join("\n");
}

// For a host that owns the session's turn loop. Use instead of Stop polling.
// Taking a relay cursor and acknowledging an event are distinct. The model
// still acknowledges through 50 Arms before it acts on a delivered comment.
export interface EventCheckpoint {
  cursor: string | null;
  pending: WaitRecord[];
  sending: WaitRecord[];
}

export interface EventJournal {
  restore(): EventCheckpoint | undefined;
  save(checkpoint: EventCheckpoint): void;
}

/** Hosts may queue ordinary prompts or hold them until the turn ends. */
export function useActiveTurn(urgent: boolean, turnRunning: boolean) {
  return urgent && turnRunning;
}

function canDeliverNow(item: WaitRecord, turn: string | null) {
  const running = turn !== null;
  return !item.idleOnly && (!running || useActiveTurn(item.urgent, running));
}

export function idleOnlyStep(state: {
  isTurnRunning: boolean;
  wasIdleForAWait: boolean;
  isWorkRunning: boolean;
}): "wait" | "drop" | "deliver" {
  if (state.isTurnRunning || !state.wasIdleForAWait) return "wait";
  return state.isWorkRunning ? "drop" : "deliver";
}

/** A mixed batch must reach the model if it contains even one new event.
 * Only consult the issuing turn's history while that turn is running. */
export function isIssuedRetry(
  acks: readonly EventAckRef[],
  wasIssued: (eventId: number) => boolean,
) {
  return (
    acks.length > 0 && acks.every((a) => a.attempt > 1 && wasIssued(a.eventId))
  );
}

// Use the Claude relay's bounded retry window. Receipt of a
// prompt is not an acknowledgement. Retries after the turn must get through.
const IN_FLIGHT_LIMIT = 200;
function turnDeliveries() {
  let receiver: string | undefined;
  const issued = new Set<number>();
  return {
    retry(turn: string | null, event: WaitRecord) {
      return (
        turn !== null &&
        turn === receiver &&
        isIssuedRetry(event.acks, (id) => issued.has(id))
      );
    },
    accepted(turn: string, events: WaitRecord[]) {
      if (receiver !== turn) issued.clear();
      receiver = turn;
      for (const event of events)
        for (const { eventId } of event.acks) {
          issued.delete(eventId);
          issued.add(eventId);
          if (issued.size > IN_FLIGHT_LIMIT)
            issued.delete(issued.values().next().value!);
        }
    },
  };
}

// Claude holds one idle reminder for this assignment. The latest
// replaces the old text, but never supersedes work with an ack or offer.
function latestReminder(records: WaitRecord[]) {
  const replaceable = (item: WaitRecord) =>
    item.idleOnly && !item.acks.length && !item.askCard;
  let latest = -1;
  for (let i = records.length - 1; i >= 0; i--) {
    if (!replaceable(records[i])) continue;
    if (latest !== -1)
      return records.filter(
        (item, index) => index === latest || !replaceable(item),
      );
    latest = i;
  }
  return records;
}

/** Add newly read records to the ones a reader still holds. The stream can
 * retry a comment under a fresh cursor while it is queued behind a long turn:
 * keep the first instruction until sent (after delivery the dashboard may
 * retry again if no ack arrived). Never collapse a digest containing multiple
 * independent events. Keep only the newest replaceable idle reminder.
 * Returns the held records, in order, as the same objects. */
export function takeRecords(held: WaitRecord[], incoming: WaitRecord[]) {
  const queued = new Set<number>();
  const ordinary = (record: WaitRecord) =>
    record.acks.length === 1 &&
    !record.urgent &&
    !record.idleOnly &&
    !record.askCard;
  for (const record of held)
    if (ordinary(record)) queued.add(record.acks[0].eventId);
  const next = held.slice();
  for (const record of incoming) {
    if (ordinary(record)) {
      const id = record.acks[0].eventId;
      if (queued.has(id)) continue;
      queued.add(id);
    }
    next.push(record);
  }
  return latestReminder(next);
}

/** A turn owner must recheck its assignment after waiting. A null turn means
 * it can start one. deliver returns the id that accepted the input. Only a
 * definite refusal allows replay from a journal without reconciliation.
 * Return null from state on detachment. A null planId alone is valid
 * for a host that verified its dedicated card. */
export interface DeliveryHost {
  wait(args: WaitArgs, signal: AbortSignal): Promise<WaitAnswer>;
  state(phase: "before" | "delivery"): Promise<{
    planId: number | null;
    turn: string | null;
    /** Changes even when a whole turn starts and ends during wait. */
    turnRevision?: number;
    busy: boolean;
    ask?: string;
  } | null>;
  deliver(
    turn: string | null,
    text: string,
    signal: AbortSignal,
  ): Promise<string>;
  journal?(): EventJournal | undefined;
  definitelyRejected?(error: unknown): boolean;
}

export function createEventPump(planId: number | null, host: DeliveryHost) {
  let cursor: string | null = null;
  let pending: WaitRecord[] = [];
  let polling = false;
  let journal: EventJournal | undefined;
  let uncertain = false;
  const deliveries = turnDeliveries();
  return async (signal: AbortSignal) => {
    if (polling) throw new Error("Only one event reader may own a session.");
    polling = true;
    try {
      const before = await host.state("before");
      if (signal.aborted || !before || before.planId !== planId)
        return "detached";
      if (uncertain)
        throw new Error("Verify delivery before restarting the listener.");
      if (!journal) {
        const store = host.journal?.();
        const saved = store?.restore();
        if (saved) {
          cursor = saved.cursor;
          pending = latestReminder(saved.pending);
        }
        journal = store;
      }
      // A nudge needs an empty wait with no intervening turn.
      // Ordinary work is ready as soon as the owning turn ends.
      let emptyWait = false;
      if (!pending.some((item) => canDeliverNow(item, before.turn))) {
        const answer = await host.wait(
          { planId, cursor, timeoutMs: 1000 },
          signal,
        );
        if (signal.aborted) return "detached";
        if ("stopped" in answer)
          throw new Error(answer.stopped.detail + " " + answer.stopped.fix);
        emptyWait = answer.events.length === 0;
        if (answer.events.length) {
          const taken = answer.events.at(-1)!.cursor;
          const retained = takeRecords(pending, answer.events);
          journal?.save({ cursor: taken, pending: retained, sending: [] });
          pending = retained;
          cursor = taken;
        }
      }
      if (!pending.length) return "waiting";
      const state = await host.state("delivery");
      if (signal.aborted || !state || state.planId !== planId)
        return "detached";
      const active = state.turn !== null;
      const idle = idleOnlyStep({
        isTurnRunning: active,
        wasIdleForAWait:
          emptyWait &&
          before.turn === null &&
          before.turnRevision === state.turnRevision,
        isWorkRunning: state.busy,
      });
      const eligible = eligibleEvents(
        pending,
        idle === "drop",
        state.ask,
      ).filter((item) => !deliveries.retry(state.turn, item));
      const ready: WaitRecord[] = [];
      const rest: WaitRecord[] = [];
      for (const item of eligible) {
        const send = item.idleOnly
          ? idle === "deliver"
          : canDeliverNow(item, state.turn);
        (send ? ready : rest).push(item);
      }
      // A stale turn or failed RPC must not discard undelivered work.
      if (ready.length) {
        journal?.save({ cursor, pending: rest, sending: ready });
        // An embedded reader can lose the delivery response too.
        // A journal extends this guard across restarts.
        uncertain = true;
        try {
          const receiver = await host.deliver(
            state.turn,
            renderEvents(ready),
            signal,
          );
          deliveries.accepted(receiver, ready);
        } catch (error) {
          if (host.definitelyRejected?.(error)) {
            journal?.save({ cursor, pending, sending: [] });
            uncertain = false;
          }
          throw error;
        }
      }
      if (rest.length !== pending.length)
        journal?.save({ cursor, pending: rest, sending: [] });
      uncertain = false;
      pending = rest;
      return ready.length ? "delivered" : "waiting";
    } finally {
      polling = false;
    }
  };
}

// ── Compaction: when a session may compact its conversation ──
//
// 50 Arms decides when a session is worth compacting, asks its agent to
// prepare, and issues a release once the agent says ready. A release is the
// go-ahead for one compaction. The host acts on it at the main turn's end:
// asked for earlier it would cut the turn off, and a second time it would
// compact a conversation nobody prepared.

/** What the agent chose with its ready: a host with no clear of its own compacts for either. */
export type CompactionMode = "compact" | "clear";

export interface ReadyRelease {
  releaseId: string;
  untilMs: number;
  mode: CompactionMode;
}

/** The part of a session's compaction control that names the release; null with no release. */
export interface ReleaseControl {
  releaseId: string | null;
  releaseUntilMs: number | null;
  mode: CompactionMode;
}

/** The releases a host acted on. One kept in memory alone is acted on again by a host that starts anew while 50 Arms still names it. */
export interface SpentReleases {
  has(releaseId: string): boolean;
  add(releaseId: string): void;
  delete(releaseId: string): void;
}

/** The release waiting to be acted on: the control's when it has an open one, else the one kept from the answer to the agent's own ready call, which is how a release reaches a session whose event stream is down. */
export function waitingRelease(
  control: ReleaseControl | null,
  held: ReadyRelease | null,
  spentIds: Pick<SpentReleases, "has">,
  nowMs: number,
): ReadyRelease | null {
  const isOpen = (release: ReadyRelease) =>
    release.untilMs > nowMs && !spentIds.has(release.releaseId);
  if (
    control &&
    control.releaseId !== null &&
    control.releaseUntilMs !== null
  ) {
    const own = {
      releaseId: control.releaseId,
      untilMs: control.releaseUntilMs,
      mode: control.mode,
    };
    if (isOpen(own)) return own;
  }
  return held !== null && isOpen(held) ? held : null;
}

/** The releases the control or the held one names: the ids whose spent record a host reads before it judges. */
export function candidateReleaseIds(
  control: ReleaseControl | null,
  held: ReadyRelease | null,
): string[] {
  const ids = [control?.releaseId ?? null, held?.releaseId ?? null];
  return [...new Set(ids.filter((id) => id !== null))];
}

export const COMPACTION_READY_PATH = "/api/plan-sessions/me/compaction-ready";

export type ReadyAnswerRelease =
  | { kind: "none" }
  | { kind: "release"; release: ReadyRelease }
  | { kind: "bad"; why: string };

/** The release in the answer to an API call: only an accepted ready of the main agent carries one. */
export function releaseOfReadyAnswer(
  method: string,
  path: string,
  ok: boolean,
  body: unknown,
): ReadyAnswerRelease {
  if (!ok || method.toUpperCase() !== "POST" || path !== COMPACTION_READY_PATH)
    return { kind: "none" };
  const answer =
    body !== null && typeof body === "object"
      ? (body as Record<string, unknown>)
      : null;
  const { release_id, release_mode, release_expires_at } = answer ?? {};
  if (release_id === null || release_id === undefined) return { kind: "none" };
  const bad = (field: string, value: unknown): ReadyAnswerRelease => ({
    kind: "bad",
    why: `${field} is ${JSON.stringify(value)}`,
  });
  if (typeof release_id !== "string" || release_id === "")
    return bad("release_id", release_id);
  if (release_mode !== "compact" && release_mode !== "clear")
    return bad("release_mode", release_mode);
  const untilMs =
    typeof release_expires_at === "string"
      ? Date.parse(release_expires_at)
      : NaN;
  if (!Number.isFinite(untilMs))
    return bad("release_expires_at", release_expires_at);
  return {
    kind: "release",
    release: { releaseId: release_id, untilMs, mode: release_mode },
  };
}

/** Which release a host may act on now, each at most once. */
export function createReleases(spent: SpentReleases) {
  return {
    /** The release to act on, spent by this call; null while a turn of the main agent runs. A sub-agent's turn is not the session's, so a host never passes one. */
    take(
      control: ReleaseControl | null,
      isMainTurnRunning: boolean,
      nowMs: number,
    ): ReadyRelease | null {
      if (isMainTurnRunning) return null;
      const release = waitingRelease(control, null, spent, nowMs);
      if (release) spent.add(release.releaseId);
      return release;
    },
    /** The compaction for a release that `take` gave did not happen: the agent is still ready for it. */
    giveBack(release: ReadyRelease) {
      spent.delete(release.releaseId);
    },
    /** The main conversation was compacted by somebody else, a person or the host itself: that answers the ready that waited. */
    compacted(control: ReleaseControl | null) {
      for (const id of candidateReleaseIds(control, null)) spent.add(id);
    },
  };
}

// ── Turn report: whether the session is working, idle or compacting ──
//
// 50 Arms keeps only the newest start, so each is later than the last one, and
// the newest word is owed until 50 Arms takes it: lost, a working agent would
// read as idle, or an idle one as working.

export const TURN_ACTIVITY_PATH = "/api/plan-sessions/me/turn-activity";

export type TurnActivity = "in_turn" | "idle" | "compacting";

export interface TurnReport {
  owed: TurnActivity | null;
  since: number | null;
  tries: number;
  told: boolean;
}

export const NO_TURN_REPORT: TurnReport = {
  owed: null,
  since: null,
  tries: 0,
  told: false,
};

/** When a change at `nowMs` began: never before or equal to the last one's start. */
export const nextSince = (nowMs: number, lastMs: number | null): number =>
  lastMs !== null && nowMs <= lastMs ? lastMs + 1 : nowMs;

export const turnActivityBody = (activity: TurnActivity, sinceMs: number) => ({
  activity,
  since: new Date(sinceMs).toISOString(),
});

/** What the session does when a compaction ends: one in the middle of a turn goes on in it. */
export const afterCompaction = (isTurnRunning: boolean): TurnActivity =>
  isTurnRunning ? "in_turn" : "idle";

export const turnWord = (
  report: TurnReport,
  activity: TurnActivity,
  nowMs: number,
): TurnReport => ({
  owed: activity,
  since: nextSince(nowMs, report.since),
  tries: 0,
  told: false,
});

/** 50 Arms took the word that began at `since`; a newer one stays owed. */
export const turnWordTaken = (report: TurnReport, since: number): TurnReport =>
  report.since === since ? { ...report, owed: null } : report;

/** It did not. `tells`: a person hears of it. */
export const turnWordRefused = (
  report: TurnReport,
  since: number,
  tells: boolean,
): TurnReport =>
  report.since === since
    ? { ...report, tries: report.tries + 1, told: report.told || tells }
    : report;

// ── Usage report: how much of its limits the account has used ──

export const USAGE_PATH = "/api/plan-sessions/me/usage";

/** How often a session says its figure again: an idle one's no longer moves. */
export const USAGE_TICK_MS = 60_000;

/** One limit of the account as a host reads it. Only the kinds `five_hour` and `seven_day` are reported. */
export interface AccountLimit {
  kind: string;
  percentUsed: number;
  resetsAt?: string;
}

export interface UsageWindowBody {
  percentUsed: number;
  resetsAt: string;
}

/** The account a session's figures are of. */
export interface UsageAccount {
  /** Whose account it is. 50 Arms takes a report that does not say it for one of Anthropic's, as the plugins before this field sent it. */
  provider: "anthropic" | "openai";
  /** Undefined for a host that is not told it. */
  uuid?: string;
}

/** The report's body: 50 Arms refuses any other key. It carries no agent count, which 50 Arms works out itself. */
export interface UsageBody {
  reportedAt: string;
  measuredAt: string;
  provider: UsageAccount["provider"];
  accountUuid?: string;
  fiveHour?: UsageWindowBody;
  sevenDay?: UsageWindowBody;
}

/** Null for a limit that is not there or names no reset time: no account can be told by it. */
function usageWindow(
  limits: readonly AccountLimit[],
  kind: "five_hour" | "seven_day",
): UsageWindowBody | null {
  const found = limits.find((limit) => limit.kind === kind);
  const resetsAt = Date.parse(found?.resetsAt ?? "");
  return found === undefined || Number.isNaN(resetsAt)
    ? null
    : {
        percentUsed: found.percentUsed,
        resetsAt: new Date(resetsAt).toISOString(),
      };
}

/** The report sent at `nowMs`, or null when there is nothing to say: no limit, or no reply yet (`measuredAtMs` null). `measuredAtMs` is when the reply the figure came from arrived, a sub-agent's included, and never the moment it is only said again. */
export function usageBody(
  limits: readonly AccountLimit[],
  nowMs: number,
  measuredAtMs: number | null,
  account: UsageAccount,
): UsageBody | null {
  if (measuredAtMs === null) return null;
  const fiveHour = usageWindow(limits, "five_hour");
  const sevenDay = usageWindow(limits, "seven_day");
  if (fiveHour === null && sevenDay === null) return null;
  return {
    reportedAt: new Date(nowMs).toISOString(),
    measuredAt: new Date(Math.min(measuredAtMs, nowMs)).toISOString(),
    provider: account.provider,
    ...(account.uuid ? { accountUuid: account.uuid } : {}),
    ...(fiveHour && { fiveHour }),
    ...(sevenDay && { sevenDay }),
  };
}
