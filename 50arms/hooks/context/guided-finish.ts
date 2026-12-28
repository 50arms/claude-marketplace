// While the session guides a person's screen, a finished sub-agent's result must not start a turn: on a voice call that turn is read out. So the plugin keeps the result in $.store and hands it over later, with the person's next
// message or when the guide has ended. This is the pure half: the stored record, its key and order, what one delivery takes, and the texts. Every `$` call is in register.tsx.

import { DELIVERY_MAX_CHARS, splitText } from '../bundle/bundle'
import type { FinishedAgent } from '../../types'

// the dashboard's read of whether the session guides now (it ends and releases nothing)
export const GUIDE_PATH = '/api/plan-sessions/me/held'
export const GUIDE_READ_TIMEOUT_MS = 3_000
// while a result is kept, 50 Arms is asked again this often, since not every end of a guide sends the session anything
export const GUIDE_POLL_MS = 5_000
// kept results wait this long through reads with no usable answer, then are handed over (a guided tab's time to come back after 50 Arms restarts)
export const GUIDE_UNANSWERED_MS = 120_000
// what one delivery takes of the kept results: the delivery bound less the room for its head and the breaks between results
export const HELD_DELIVERY_CHARS = DELIVERY_MAX_CHARS - 2_000

export type HeldFinish = { text: string; finished: FinishedAgent[]; at: number }
export type StoredFinish = HeldFinish & { key: string }
// a piece of one record that a delivery carries: `rest` is what is left of the record after it ('' when the piece ends it); the record's labels ride its first piece
export type HeldPart = StoredFinish & { rest: string }

export const HELD_PREFIX = 'held-finish:'
export const heldPrefix = (sessionId: string): string => `${HELD_PREFIX}${sessionId}:`
export const heldKey = (sessionId: string, at: number, agentId: string): string => `${heldPrefix(sessionId)}${at}-${agentId}`

// a stored value as a record; null for one that is none
export function storedFinishOf(key: string, value: unknown): StoredFinish | null {
  const record = value as Partial<HeldFinish> | null | undefined
  return typeof record?.text === 'string' && Array.isArray(record.finished) && typeof record.at === 'number' ? { key, text: record.text, finished: record.finished, at: record.at } : null
}

export const oldestFirst = (records: readonly StoredFinish[]): StoredFinish[] => [...records].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key))

const chars = (text: string): number => [...text].length

// The records cut into deliveries: whole records, oldest first, up to `limit` characters each. A record over the limit is cut into consecutive pieces over consecutive deliveries, never shortened.
// `firstLimit`: the room the first delivery has (a message that carries it holds other texts too); it is empty when not even the first record fits there.
export function deliveriesOf(records: readonly StoredFinish[], limit: number = HELD_DELIVERY_CHARS, firstLimit: number = limit): HeldPart[][] {
  const deliveries: HeldPart[][] = [[]]
  let room = firstLimit
  const next = (): void => {
    deliveries.push([])
    room = limit
  }
  for (const record of oldestFirst(records)) {
    const size = chars(record.text)
    if (size <= limit) {
      if (size > room) next()
      deliveries.at(-1)!.push({ ...record, rest: '' })
      room -= size
      continue
    }
    const pieces = splitText(record.text, limit)
    pieces.forEach((text, i) => {
      if (i > 0 || deliveries.at(-1)!.length > 0 || room < limit) next()
      deliveries.at(-1)!.push({ ...record, text, finished: i === 0 ? record.finished : [], rest: pieces.slice(i + 1).join('') })
      room -= chars(text)
    })
  }
  return deliveries
}

// the record a piece that was not taken leaves in the store: the piece with all that followed it
export const recordOfPart = ({ text, rest, finished, at }: HeldPart): HeldFinish => ({ text: `${text}${rest}`, finished, at })

export const HELD_HEAD = "While you guided a person's screen, the result of each sub-agent that ended was kept back so that it was not read out. What was kept follows in full, oldest first."

export const heldDeliveryText = (parts: readonly HeldPart[]): string => [HELD_HEAD, ...parts.map(p => p.text)].join('\n\n')

// the reason shown to the person for a notice that is kept (the engine shows a drop's text as the reason)
export const heldFinishReason = (taskId: string): string => `Kept back the result of sub-agent ${taskId} while the agent guides a screen: the agent gets it with your next message or when the guide ends.`

// the guide read's answer, or null when the body says nothing about a guide
export const guidesOf = (body: unknown): boolean | null => {
  const guides = (body as { guides?: unknown } | null | undefined)?.guides
  return typeof guides === 'boolean' ? guides : null
}
