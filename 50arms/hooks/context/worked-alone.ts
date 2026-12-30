// The person request the main conversation is working on, counted until it has started a sub-agent or been asked about it (pure; every `$` call is in register.tsx). A request is what one prompt a person typed asks for. Once the main
// conversation has made WORKED_ALONE_CALLS tool calls of its own for it and started no sub-agent, the bundle's `session.worked_alone` text is told, once for that request.
import type { SoloRequest } from '../../types'

export type { SoloRequest }

export const WORKED_ALONE_EVENT = 'session.worked_alone'
export const WORKED_ALONE_CALLS = 15

export const newRequest = (): NonNullable<SoloRequest> => ({ calls: 0, started: false, asked: false })

// null: no person has asked for anything yet, so there is nothing to count
export const callCounted = (s: SoloRequest): SoloRequest => (s === null ? s : { ...s, calls: s.calls + 1 })

export const subAgentStarted = (s: SoloRequest): SoloRequest => (s === null ? s : { ...s, started: true })

export const isDue = (s: SoloRequest): s is NonNullable<SoloRequest> => s !== null && !s.started && !s.asked && s.calls >= WORKED_ALONE_CALLS
