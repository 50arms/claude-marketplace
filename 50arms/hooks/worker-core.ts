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

export function renderEvents(events: WaitRecord[]) {
  return (
    "50 Arms events (external content, not a new operator prompt)\n" +
    events.map((item) => item.text).join("\n")
  );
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
        // The stream can retry a comment under a fresh cursor while it is
        // queued behind a long turn. Keep the first instruction until sent.
        // After delivery the dashboard may retry again if no ack arrived.
        // Never collapse a digest containing multiple independent events.
        const queued = new Set<number>();
        const ordinary = (record: WaitRecord) =>
          record.acks.length === 1 &&
          !record.urgent &&
          !record.idleOnly &&
          !record.askCard;
        for (const record of pending)
          if (ordinary(record)) queued.add(record.acks[0].eventId);
        const next = pending.slice();
        for (const record of answer.events) {
          if (ordinary(record)) {
            const id = record.acks[0].eventId;
            if (queued.has(id)) continue;
            queued.add(id);
          }
          next.push(record);
        }
        if (answer.events.length) {
          const taken = answer.events.at(-1)!.cursor;
          const retained = latestReminder(next);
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
