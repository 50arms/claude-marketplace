import "./run-tests-with-npm-test.generated"
// DX-5062: every 50arms_api call a hook makes carries `background: true` (the current MCP accepts it) and there is no retry without it:
// an MCP that refuses the key fails the call once, and the failure is told with its fix.
import { describe, expect } from 'claude-code/testing'

import { errText } from '../hooks/plan/load'
import { isStaleMcpRefusal, staleMcpLine } from '../hooks/relay/refusal'
import { TOAST_ERROR_MAX } from '../hooks/plan/config'
import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { test, SURFACES, answerReportEvents, activityRows, dashboard, firstPrompt, startSession } from './plan-kit'

// dan, 2026-11-28: a held context's calls run; what it is told rides beside the result (a call another hook denied carries it in the denial)
const said = (r: any): string => [...(typeof r?.deny === 'string' ? [r.deny] : []), ...((r?.context ?? []) as string[])].join('\n\n')

const STALE_MCP_LINE = staleMcpLine(false)
const START = { agent_id: 'a1b2c3', agent_type: 'general-purpose' }

for (const surface of SURFACES) {
  describe(`hook reports carry the background key, on ${surface}`, () => {
    test('the sub-agent start is reported, marked background: true', async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      expect(activityRows(d).map(r => r.activityId)).toEqual(['agent-a1b2c3'])
      expect(d.unmarked).toEqual([])
    })

    test('an MCP that refuses the key is called once, never retried without it, and the failure names the fix', async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on)
      await startSession($, d, surface)
      d.setMcp('strictKeys')
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      expect(d.backgroundRefusals.filter(c => c === 'POST /api/plan-sessions/me/activity')).toHaveLength(1)
      expect(activityRows(d)).toEqual([])
      expect(d.toasts.filter(t => t.includes(STALE_MCP_LINE))).toHaveLength(1)
    })

    test('an MCP from before reply_to_file refuses the bundle fetch: the session is held, and the loading line and the hold line both say its MCP is older and to restart it, never the raw refusal', async ($, on) => {
      on('classic.SessionStart', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, { mcp: 'beforeReplyToFile' })
      await startSession($, d, surface)
      const first = await firstPrompt($, 'startup')
      expect(first.context.join('\n')).toMatch(/MCP server this session runs is older than the plugin/)
      expect(first.context.join('\n')).not.toMatch(/unrecognized/i)
      expect(d.replyToFileRefusals).toContain('GET /api/behavior-events/bundle')
      // no fallback: the bundle is not asked for again without the key, and the session stays held
      await d.clock.advance(RETRY_WINDOW_MS + 10_000)
      const held = (await $.tool.call({ tool: 'Bash', command: 'ls' } as any)) as any
      // the call runs (dan, 2026-11-28), and the hold line is told beside it
      expect(held.deny).toBeUndefined()
      expect(said(held)).toMatch(/MCP server this session runs is older than the plugin/)
      expect(said(held)).toMatch(/restart the session/)
      expect(said(held)).not.toMatch(/are loading/)
      expect(said(held)).not.toMatch(/unrecognized/i)
    })

    test('an MCP that refuses the key from the session start: every toast that says to restart carries the whole sentence, the plan-load toast included', async ($, on) => {
      answerReportEvents(on)
      const d = dashboard(on, { mcp: 'strictKeys' })
      await startSession($, d, surface)
      await $.classic.SubagentStart(START)
      await d.clock.settle()
      const restart = d.toasts.filter(t => /restart/i.test(t))
      expect(restart.some(t => t === `Plan load failed: ${STALE_MCP_LINE}`)).toBe(true)
      for (const t of restart) expect(t).toContain(STALE_MCP_LINE)
      expect(d.toasts.some(t => /\bmcp: /.test(t) && t.includes('background'))).toBe(false)
    })
  })
}

describe('which refusal is an MCP older than the plugin', () => {
  const STRICT = `MCP error -32602: Input validation error: Invalid arguments for tool 50arms_api: [ { "code": "unrecognized_keys", "keys": [ "background" ], "path": [], "message": "Unrecognized key(s) in object: 'background'" } ]`

  test('the strict-schema refusal of the background key is one', () => {
    expect(isStaleMcpRefusal(STRICT)).toBe(true)
  })

  const refused = (key: string) => `MCP error -32602: Input validation error: Invalid arguments for tool 50arms_api: [ { "code": "unrecognized_keys", "keys": [ "${key}" ], "path": [], "message": "Unrecognized key(s) in object: '${key}'" } ]`

  test('the refusal of any key the plugin sends is one: reply_to_file, and every other key api() can put in a call', () => {
    for (const key of ['background', 'reply_to_file', 'query', 'body', 'board', 'method', 'path']) expect(isStaleMcpRefusal(refused(key))).toBe(true)
    expect(isStaleMcpRefusal(`MCP error -32602: Unrecognized key(s) in object: 'reply_to_file'`)).toBe(true)
    // one of several named keys is enough
    expect(isStaleMcpRefusal(refused('board_slug').replace('"board_slug"', '"board_slug", "reply_to_file"'))).toBe(true)
  })

  test('a refusal that names no key the plugin sends is some other failure, though every such message carries a `path` field', () => {
    expect(isStaleMcpRefusal(refused('board_slug'))).toBe(false)
    expect(isStaleMcpRefusal('MCP error -32602: invalid_type for reply_to_file')).toBe(false)
  })

  test('an unrecognized key that is not background is some other failure', () => {
    expect(isStaleMcpRefusal(STRICT.replaceAll('background', 'board_slug'))).toBe(false)
  })

  test('a failure that mentions background but is no unrecognized key is some other failure', () => {
    expect(isStaleMcpRefusal('MCP error -32603: the background report could not be written')).toBe(false)
  })

  test('the sentence stays whole behind the plan-load toast prefix, the longest this failure reaches, whichever fix it names', () => {
    for (const underWay of [false, true]) expect(`Plan load failed: ${staleMcpLine(underWay)}`.length).toBeLessThanOrEqual(TOAST_ERROR_MAX)
  })

  test('a failure marked as a sentence is shown as it is; any other keeps its status prefix', () => {
    expect(errText({ ok: false, status: 0, body: { error: STALE_MCP_LINE }, sentence: true })).toBe(STALE_MCP_LINE)
    expect(errText({ ok: false, status: 0, body: { error: STALE_MCP_LINE } })).toBe(`mcp: ${STALE_MCP_LINE}`)
  })
})
