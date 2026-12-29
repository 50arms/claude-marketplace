// The helpers the behavior-bundle suites share. They are separate files because Claude Code kills a test file whose run passes ten minutes, with all its results.
import { dashboard, startSession, SURFACES } from './plan-kit'

export const MIN = 60_000
export const SUB = { agent_id: 'a1', agent_type: 'general-purpose' }
export const tool = async ($: any, agentId?: string) => (await $.tool.call({ tool: 'Bash', command: 'ls', ...(agentId === undefined ? {} : { agentId }) } as any)) as any
// dan, 2026-11-28: a held context's calls run; what it is told rides beside the result (a call another hook denied carries it in the denial)
export const holdsNow = (d: any) => Object.keys((d.stateWrites.filter((w: any) => w.key === 'behavior').at(-1)?.value as any)?.holds ?? {})
export const reports = (d: any) => d.world.deliveryReports.flatMap((r: any) => r.body.reports) as any[]

/** Starts a session on `surface` with the hooks these suites call answered, and gives its dashboard. */
export function starterOn(surface: (typeof SURFACES)[number]) {
  return async function started($: any, on: any, options: Parameters<typeof dashboard>[1] = {}) {
    on('classic.SessionStart', () => ({}) as any)
    on('classic.SubagentStart', () => ({}) as any)
    on('classic.SubagentStop', () => ({}) as any)
    on('classic.Stop', () => ({}) as any)
    on('tool.call', () => ({ result: {}, text: 'done' }) as any)
    const d = dashboard(on, options)
    await startSession($, d, surface)
    return d
  }
}
