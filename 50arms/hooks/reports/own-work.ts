// The background work a stopping sub-agent leaves running: the commands and sub-agents it started whose end it has not been told. That end wakes it for another turn, so a stop that leaves some is a wait, not a finish.
// Pure over the sub-agent's own transcript lines: register.tsx reads the file (`agent_transcript_path`), asks which moved-run output files exist, and records the answer (`ownWorkLeft`). Nothing here holds a stop back.
//
// Two kinds, both read from structure and never from the agent's wording:
//   - a background BASH run (`run_in_background: true`, or a foreground call the harness moved to the background after its timeout);
//   - a sub-agent the harness launched in the background.
// Each is closed by a completion notice the agent was asked for a message after, or by a TaskStop of its id. A read of its output, or a mention of its id, closes nothing: work that was looked at still runs.
// The plugin's own start of a sub-agent has no such notice: its end is known from the plugin's record (`endedAgents`). A sub-agent resumed with a message is not read here: the plugin's record says who waits for that run.

import { isInterimNotice } from '../context/task-notice'

// The harness's own launch messages (a Bash call that asked for `run_in_background` has the first; a call moved after its timeout has the second).
const LAUNCHED = /^\s*Command running in background with ID:\s*([^\s.,)]+)/
const MOVED = /Command did not complete within its (\d+)s timeout and was moved to the background \(ID:\s*([^)\s]+)\)\.\s+Output is being written to:\s*(.+?\.output)\.?(?:\s|$)/g
// The longest time limit a Bash call gets by default, whatever longer one it asks for.
const DEFAULT_MAX_TIMEOUT_MS = 600_000
// The type of the line the harness writes each time it asks the model for the agent's next message, before that message exists.
const MODEL_REQUEST = 'api-request'
// The harness's answer to an Agent call it runs in the background. A foreground one is answered with the sub-agent's report.
const AGENT_LAUNCHED = /^\s*Async agent launched successfully\b[\s\S]*?\bagentId:\s*([^\s.,)]+)/
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type Line = any
/** Paths of the task output files that exist on this host. */
export type OutputFiles = ReadonlySet<string>
type BashCall = { at: number; timeoutMs?: number }

/** True when `path` is a harness task output file `<...>/claude[-<uid>]/<...>/<session uuid>/tasks/<id>.output` for this run. */
function isHarnessTaskOutput(path: string, id: string): boolean {
  const parts = path.split(/[\\/]/)
  const [session, dir, file] = parts.slice(-3)
  return dir === 'tasks' && file === `${id}.output` && SESSION_UUID.test(session ?? '') && parts.slice(0, -3).some(part => /^claude(-\d+)?$/i.test(part))
}

/** A tool result's text; `between` goes between its blocks. */
export function resultText(content: unknown, between = ''): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((c: any) => (c && typeof c.text === 'string' ? c.text : '')).join(between)
}

function lineText(line: Line): string {
  const content = line.message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((b: any) => (b && b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('')
}

/** The notices in a line: a user line's text, or a queued_command attachment's prompt, split into `<task-notification>` bodies. */
function noticesIn(line: Line): string[] {
  let text = ''
  if (line.type === 'user') text = lineText(line)
  else if (line.type === 'attachment' && line.attachment?.type === 'queued_command') text = String(line.attachment.prompt ?? '')
  return text.split('<task-notification>').slice(1)
}

/** A line is the stopping agent's own work unless it is a root-session line or tagged for another sidechain. Untagged lines count. */
export function belongsToAgent(line: Line, agentId: string): boolean {
  if (line.isSidechain === false) return false
  if (typeof line.agentId === 'string' && line.agentId !== agentId) return false
  return true
}

/** The task output paths a moved-to-background message names in the agent's Bash results: the host is asked which of them exist. */
export function movedOutputPaths(lines: Line[]): string[] {
  const found = new Set<string>()
  for (const line of lines) {
    const content = line.type === 'user' ? line.message?.content : null
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block?.type !== 'tool_result') continue
      for (const m of resultText(block.content).matchAll(MOVED)) if (isHarnessTaskOutput(m[3], m[2])) found.add(m[3])
    }
  }
  return [...found]
}

/**
 * True when the call ran at least as long as the limit the message names, and as its own limit when it asked for one: the harness moves a call only then, while a command that prints a
 * quote of the message ends sooner. Both times are the transcript's own. A line with no readable time counts as outlasted, since a run taken for a quote would be told as a finish.
 */
function outlastedLimit(call: BashCall, resultAt: number, namedLimitMs: number): boolean {
  const ownLimitMs = Math.min(call.timeoutMs ?? 0, DEFAULT_MAX_TIMEOUT_MS)
  return !(resultAt - call.at < Math.max(namedLimitMs, ownLimitMs))
}

function parseLaunch(text: string, explicit: boolean, line: Line, call: BashCall, existing: OutputFiles): { id: string } | null {
  if (explicit) {
    const match = text.match(LAUNCHED)
    return match ? { id: match[1] } : null
  }
  const last = [...text.matchAll(MOVED)].at(-1)
  if (!last) return null
  const [, limitSeconds, id, path] = last
  if (!isHarnessTaskOutput(path, id)) return null
  // the harness vouches with the result line's own `toolUseResult.backgroundTaskId` (printed output cannot set it). A line with none (a desktop sub-agent's file) is vouched by the task
  // output file existing on this host, which a quote of another machine's message fails, and by the call having outlasted its limit, which a quote of an older run's message fails.
  // Never by the file's times: the file can be created seconds before the call's transcript time, and a command that prints nothing never writes to it again.
  const result = line.toolUseResult
  const vouched =
    result === undefined || result === null
      ? existing.has(path) && outlastedLimit(call, Date.parse(line.timestamp), Number(limitSeconds) * 1000)
      : typeof result === 'object' && result.backgroundTaskId === id
  return vouched ? { id } : null
}

/** The background work started in `lines` (the agent's turns so far, in order) that is still open, by the id of the tool call that started it. `endedAgents`: the sub-agents whose first run the plugin knows to be over. */
export function openWork(lines: Line[], agentId: string, existing: OutputFiles, endedAgents: ReadonlySet<string>): string[] {
  type Work = { id?: string; launched: boolean; stopped: boolean }
  const started = new Map<string, Work>()
  const bashCalls = new Map<string, BashCall>()
  const agentCalls = new Set<string>()
  const notices: { index: number; toolUseId?: string; taskId?: string }[] = []
  let lastModelTurnIndex = -1
  lines.forEach((line, index) => {
    for (const note of noticesIn(line)) {
      // a sub-agent that only waits for work of its own has not ended
      if (isInterimNotice(note)) continue
      notices.push({ index, toolUseId: note.match(/<tool-use-id>([^<]+)<\/tool-use-id>/)?.[1].trim(), taskId: note.match(/<task-id>([^<]+)<\/task-id>/)?.[1].trim() })
    }
    if (!belongsToAgent(line, agentId)) return
    if (line.type === MODEL_REQUEST || line.type === 'assistant') lastModelTurnIndex = index
    const content = line.message?.content
    if (!Array.isArray(content)) return
    for (const block of content) {
      if (!block) continue
      if (line.type === 'assistant' && block.type === 'tool_use' && block.name === 'Bash') {
        bashCalls.set(block.id, { at: Date.parse(line.timestamp), timeoutMs: block.input?.timeout })
        if (block.input?.run_in_background === true) started.set(block.id, { launched: false, stopped: false })
      } else if (line.type === 'assistant' && block.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task')) {
        agentCalls.add(block.id)
      } else if (line.type === 'user' && block.type === 'tool_result' && agentCalls.has(block.tool_use_id)) {
        // a line break between the blocks, so the id is never glued to the next block's text
        const id = resultText(block.content, '\n').match(AGENT_LAUNCHED)?.[1]
        if (id !== undefined) started.set(block.tool_use_id, { id, launched: true, stopped: false })
      } else if (line.type === 'user' && block.type === 'tool_result') {
        const call = bashCalls.get(block.tool_use_id)
        if (!call) continue
        let run = started.get(block.tool_use_id)
        const launch = parseLaunch(resultText(block.content), Boolean(run), line, call, existing)
        // a foreground call the harness moved to the background is a run too
        if (!run && launch) {
          run = { launched: false, stopped: false }
          started.set(block.tool_use_id, run)
        }
        // an explicit background call the app refused or failed to start (an error result with no launch message) started nothing: no notice can come and TaskStop has no id
        if (run && !run.launched && !launch && block.is_error === true) {
          started.delete(block.tool_use_id)
          continue
        }
        if (!run || run.launched) continue
        run.launched = true
        run.id = launch?.id
      } else if (line.type === 'assistant' && block.type === 'tool_use' && block.name === 'TaskStop') {
        const input = JSON.stringify(block.input ?? {})
        for (const work of started.values()) if (work.id && input.includes(work.id)) work.stopped = true
      }
    }
  })
  // a notice closes the work only when the model was asked for a message after it: with no later request or message, it landed as the turn ended and the model never saw it. The request
  // counts by itself because the stop can fire before the message that answers it is in the file; the message counts by itself because a transcript can hold no request lines.
  const noticed = (toolUseId: string, id: string | undefined) => notices.some(n => n.index < lastModelTurnIndex && (n.toolUseId === toolUseId || (id !== undefined && n.taskId === id)))
  return [...started].filter(([toolUseId, { id, stopped }]) => !stopped && !(id !== undefined && endedAgents.has(id)) && !noticed(toolUseId, id)).map(([toolUseId]) => toolUseId)
}

/** The transcript's parsed lines; a malformed one is skipped, never aborts the scan. */
export function parseTranscript(text: string): Line[] {
  const lines: Line[] = []
  for (const l of text.split(/\r?\n/)) {
    if (!l.trim()) continue
    try {
      lines.push(JSON.parse(l))
    } catch {
      // skip
    }
  }
  return lines
}
