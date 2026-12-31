// Pure: nothing here reads a clock, a file or a session. The wording the model is told for a finished sub-agent is the 50 Arms registry's (`sub_agent_stop`);
// this file only works out WHICH agent finished and names it.

import type { FinishedAgent } from '../../types'
import { PAUSE_PATH } from '../reports/pause'

export type { FinishedAgent }

const DESCRIPTION_MAX = 80

/**
 * What the plugin keeps of a sub-agent at the moment it is spawned (the `agent.spawn` hook answers its id there): its description, whether it runs
 * in the background, and whether the main loop spawned it (`direct`) rather than another sub-agent.
 */
export type SpawnedAgent = {
  description: string
  background: boolean
  direct: boolean
  /** The agent that spawned it (`null` for the main loop): the engine's final notice of a background parent says it had no live background child left. */
  parent: string | null
  /**
   * A SendMessage to it that it has not taken yet. The engine hands a message to a running agent with its next tool result, which the agent's next model request carries, and resumes an agent that ends first with
   * it, so an end signal while one waits is no end: the run goes on, and its real end comes after.
   */
  messageWaiting: boolean
  /** Its current run's end was handled (its context and brief ended, its finish named): another end signal of the same run (a report and a task notice, or a notice sent again) ends nothing more. */
  runEnded: boolean
  /** The plugin started it itself: the engine gives its first run no task, so that run's report is its end, unless `ownWorkLeft`. A resume of it has a task (`false`). */
  isOwnStart: boolean
  /** Its last stop left background work of its own running (a command or a sub-agent), whose end wakes it: the report that follows that stop is no end. */
  ownWorkLeft: boolean
  /** The call that began its current run (its start, or the message that resumed it): the task notice of the run's first stop names it. */
  callId: string
  /** Set while its current run is a resume. `earlierCalls` began the runs before it; `hasStopped`: this run has ended a turn. */
  resumed?: { earlierCalls: string[]; hasStopped: boolean }
}
export type SpawnedAgents = Record<string, SpawnedAgent>

type Spawn = Pick<SpawnedAgent, 'description' | 'background' | 'direct' | 'parent' | 'isOwnStart' | 'callId'>

/** The record of a run that begins now; `previous` is the agent's record of the run before it, when `isResume`. */
export function spawnRecord(spawn: Spawn, isResume: boolean, previous: SpawnedAgent | undefined): SpawnedAgent {
  const record = { ...spawn, messageWaiting: false, runEnded: false, ownWorkLeft: false }
  if (!isResume) return record
  const earlierCalls = previous === undefined ? [] : [...(previous.resumed?.earlierCalls ?? []), previous.callId]
  return { ...record, resumed: { earlierCalls, hasStopped: false } }
}

// the newest spawns kept: a finished agent may be resumed any time, but never more than this many are remembered
export const SPAWNED_KEPT = 200

/**
 * The record after a spawn: the agent is the newest, and a respawn (a resume) of an id replaces its entry. `evicted` names the agents the newest
 * `SPAWNED_KEPT` pushed out: their entries are gone, so nothing else can ever end their context.
 */
export function spawnedAfter(cur: SpawnedAgents, id: string, agent: SpawnedAgent): { agents: SpawnedAgents; evicted: string[] } {
  const { [id]: _replaced, ...rest } = cur
  const next = { ...rest, [id]: agent }
  const ids = Object.keys(next)
  if (ids.length <= SPAWNED_KEPT) return { agents: next, evicted: [] }
  const cut = ids.length - SPAWNED_KEPT
  return { agents: Object.fromEntries(ids.slice(cut).map(k => [k, next[k] as SpawnedAgent])), evicted: ids.slice(0, cut) }
}

/** A SendMessage to the agent: it waits for the agent's next model request or its resume. */
export const messageQueued = (agent: SpawnedAgent): SpawnedAgent => ({ ...agent, messageWaiting: true })

/** The agent's model request that started after the message was sent carries it: the run goes on with it, and the run's next end is its end. An agent with none waiting is answered as it is. */
export const messageTaken = (agent: SpawnedAgent): SpawnedAgent => (agent.messageWaiting ? { ...agent, messageWaiting: false } : agent)

/** The agent started a run (its first, one its own background work woke it for, or a resume, which takes any message that waited): the run has not ended, and what it leaves running is known at its next stop. */
export const runStarted = (agent: SpawnedAgent): SpawnedAgent => ({ ...agent, messageWaiting: false, runEnded: false, ownWorkLeft: false })

/** The agent ended a turn of its run, leaving work of its own running or not. */
export const turnStopped = (agent: SpawnedAgent, ownWorkLeft: boolean): SpawnedAgent => ({ ...agent, ownWorkLeft, ...(agent.resumed === undefined ? {} : { resumed: { ...agent.resumed, hasStopped: true } }) })

/**
 * Whether a task notice tells a stop of a run before the agent's current one: a busy session takes a notice late, and the agent may have been resumed meanwhile. A run's first notice names the call that began the
 * run and only its later ones name none, so one naming none that comes before the resumed run ended a turn is an earlier run's.
 */
export const isEarlierRunsNotice = ({ resumed }: SpawnedAgent, toolUseId: string | undefined): boolean =>
  resumed !== undefined && (toolUseId === undefined ? !resumed.hasStopped : resumed.earlierCalls.includes(toolUseId))

/** Whether the run the agent's first caller started is known to be over: a start of the plugin's own that ended, or any agent resumed since (the resumed run is the one of whoever resumed it). */
export const firstRunOver = (agent: SpawnedAgent): boolean => agent.resumed !== undefined || (agent.isOwnStart && agent.runEnded)

/** Whether the agent's report tells the end of its run, for want of a task notice the plugin sees: a start of the plugin's own, or a run another sub-agent resumed. */
export const endsByReport = (agent: SpawnedAgent): boolean => !agent.direct && (agent.isOwnStart || agent.resumed !== undefined)

/**
 * Whether a report is no end of the agent's run: a background one that stopped with work of its own running, which wakes it. A foreground one's report answers its call, and a run that failed or was stopped is over,
 * whatever it left running.
 */
export const reportWaits = (agent: SpawnedAgent | undefined, status: string): boolean => agent?.background === true && agent.ownWorkLeft && status === 'completed'

/** Whether an end signal ends the agent's run now: not while a message waits for it (the engine resumes it with that message), and once per run. */
export const endsRun = (agent: SpawnedAgent): boolean => !agent.messageWaiting && !agent.runEnded

/** Whether nothing but a waiting message keeps the agent's run open: work of its own that still runs wakes it, message or not. */
export const heldOnlyByMessage = (agent: SpawnedAgent | undefined): boolean => agent !== undefined && agent.messageWaiting && !agent.ownWorkLeft

/** Whether the agent ended its turn only to wait for background work of its own: it reads as ended in the engine's list, yet its run goes on. */
export const waitsForOwnWork = (agent: SpawnedAgent | undefined): boolean => agent !== undefined && outlivesTurn(agent) && agent.ownWorkLeft

const ENDED_STATUSES = ['completed', 'failed', 'killed']

/** Whether the engine's own list (`$.agent.list()`) shows the agent alive: one it does not name, or names with an end, is not. */
export function listedAlive(listed: readonly { id: string; status: string }[], id: string): boolean {
  const found = listed.find(a => a.id === id)
  return found !== undefined && !ENDED_STATUSES.includes(found.status)
}

/**
 * The agents under `id` that ended with it, for a background `id` whose final task notice arrived: the engine sends that notice only when the agent
 * has no live background child, so the notice is the engine's own signal for them. Their children that are not mid-turn (`running`), then theirs; one
 * mid-turn stays, with everything under it. A foreground parent's stop says nothing of its children, so it never calls this.
 */
export function endedWithParent(agents: SpawnedAgents, id: string, running: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>([id])
  const queue = [id]
  while (queue.length > 0) {
    const parent = queue.shift() as string
    for (const [child, agent] of Object.entries(agents)) {
      if (agent.parent !== parent || seen.has(child)) continue
      seen.add(child)
      if (running.includes(child)) continue
      out.push(child)
      queue.push(child)
    }
  }
  return out
}

/**
 * What tells the main session that one of its own sub-agents finished. A background agent is announced by the engine's own final task notice
 * (`notice`): the engine sends one each time the agent stops with no live background children it knows of, so it is an interim pause only
 * while the agent waits for a start of the plugin's own, for which the engine keeps no task (`waitsForOwnStart`), and the stop hook (which fires at every turn's end, interim or not) must say nothing for it. A foreground agent has no
 * task notice (its result is the Agent call's answer), so its stop tells (`stop`). A nested agent's result goes to its parent, and an agent this
 * session never saw spawn cannot be placed: nobody (`null`).
 */
export function announcedBy(agent: SpawnedAgent | undefined): 'notice' | 'stop' | null {
  if (agent === undefined || !agent.direct) return null
  return agent.background ? 'notice' : 'stop'
}

/**
 * Whether a sub-agent that ends a turn with an answer is still running: a background one the plugin is told the end of (a final task notice, or the report of a start of its own or of a run another sub-agent resumed), until that end came. Every other one ends with its turn: a foreground one, another agent's background one, one this session never saw spawn.
 */
export function outlivesTurn(agent: SpawnedAgent | undefined): boolean {
  return agent !== undefined && agent.background && (agent.direct || endsByReport(agent)) && !agent.runEnded
}

/**
 * A finished sub-agent named by its description and id, and by the cards its brief named. `unread`: why 50 Arms could not say which of the
 * brief's refs are cards; `cards` is then every ref that could be one, and the label says so.
 */
export function finishedAgentLabel(id: string, agent: SpawnedAgent, cards: readonly string[], unread: string | null = null): string {
  const words = agent.description.replace(/\s+/g, ' ').trim()
  const label = words === '' ? id : `"${words.length > DESCRIPTION_MAX ? `${words.slice(0, DESCRIPTION_MAX)}…` : words}" (${id})`
  return cards.length === 0 ? label : `${label} (its brief named ${cards.join(', ')}${unread === null ? '' : `; 50 Arms could not say which of them are cards: ${unread}`})`
}

/** A call that writes a plan or a card (the session's own, through 50arms_api). */
export function isRecordWrite(method: unknown, path: unknown): boolean {
  return isWrite(method) && typeof path === 'string' && /^\/api\/(issues|plans)(\/|$)/.test(path)
}

const HELD_WRITE_COMMIT = /^\/api\/write-requests\/[^/]+\/commit$/

/**
 * A call of the session's own after which the band and the title's marks re-read the plan at once: a card or plan write, its own pause or resume,
 * or the commit of a write the dashboard held for sign-offs. A held write is written only by its commit, which names no route of its own, so the
 * commit re-reads whatever write it carried.
 */
export function changesPlanView(method: unknown, path: unknown): boolean {
  return isRecordWrite(method, path) || (isWrite(method) && (path === PAUSE_PATH || (typeof path === 'string' && HELD_WRITE_COMMIT.test(path))))
}

function isWrite(method: unknown): boolean {
  return typeof method === 'string' && method.toUpperCase() !== 'GET'
}
