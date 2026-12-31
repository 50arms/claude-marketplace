import "./run-tests-with-npm-test.generated"
// DX-4234 / CP-146: the model's time stamp, on each prompt and on no tool call (CP-52, DEC-793: PBLM-1915's stamp after every call told the model nothing new and every later model call re-read it). The text is pure
// (hooks/context/stamp.ts, exact here with an explicit UTC offset); the hooks are checked as the engine runs them, on both surfaces. The stamp is the plugin's own line, told first among a prompt's entries: no bundle text and no slot,
// so a session that cannot read the bundle (signed out) has it too.
import { describe, expect } from 'claude-code/testing'

import { stamp } from '../hooks/context/stamp'
import { test, SURFACES, TOLD, dashboard, startSession } from './plan-kit'

// 2026-09-28 07:12:03 UTC is 01:12:03 at -06:00
const T0 = Date.UTC(2026, 8, 28, 7, 12, 3)
const MINUS_SIX = -360

describe('stamp (the line)', () => {
  test('the first stamp carries the full date and +0', () => {
    expect(stamp(T0, MINUS_SIX, null)).toEqual({ line: '09/28/2026 01:12:03 -06:00 +0', state: { at: T0, day: '20260928' } })
  })

  test('the same day carries the time only, with the seconds since the last stamp', () => {
    const first = stamp(T0, MINUS_SIX, null)
    expect(stamp(T0 + 5_000, MINUS_SIX, first.state).line).toBe('01:12:08 -06:00 +5s')
  })

  test('the time since the last stamp reads in seconds, minutes and hours', () => {
    const first = stamp(T0, MINUS_SIX, null)
    const rows: [number, string][] = [
      [0, '+0s'],
      [59_000, '+59s'],
      [60_000, '+1m'],
      [187_000, '+3m 7s'],
      [3_599_000, '+59m 59s'],
      [3_600_000, '+1h 0m'],
      [3_605_000, '+1h 0m 5s'],
      [7_384_000, '+2h 3m 4s'],
    ]
    for (const [ms, since] of rows) expect(stamp(T0 + ms, MINUS_SIX, first.state).line.endsWith(` ${since}`)).toBe(true)
  })

  test('a new local day brings the date back', () => {
    const late = stamp(Date.UTC(2026, 8, 29, 5, 59, 50), MINUS_SIX, null)
    expect(late.line).toBe('09/28/2026 23:59:50 -06:00 +0')
    expect(stamp(Date.UTC(2026, 8, 29, 6, 0, 10), MINUS_SIX, late.state).line).toBe('09/29/2026 00:00:10 -06:00 +20s')
  })

  test('the offset is written with its sign and minutes', () => {
    expect(stamp(T0, 330, null).line).toBe('09/28/2026 12:42:03 +05:30 +0')
    expect(stamp(T0, 0, null).line).toBe('09/28/2026 07:12:03 +00:00 +0')
  })

  test('a clock that went back reads +0s, never a negative', () => {
    const first = stamp(T0, MINUS_SIX, null)
    expect(stamp(T0 - 9_000, MINUS_SIX, first.state).line.endsWith(' +0s')).toBe(true)
  })
})

const FULL = /^\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d [+-]\d\d:\d\d \+0$/
const TIME_ONLY = /^\d\d:\d\d:\d\d [+-]\d\d:\d\d \+(\d+s|\d+m( \d+s)?|\d+h \d+m( \d+s)?)$/

for (const surface of SURFACES) {
  describe(`the time stamp hooks on ${surface}`, () => {
    test('prompt.submit: the first prompt carries the stamp with its date, the next the time only', async ($, on) => {
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      const first = await $.prompt.submit({ text: 'hello' })
      expect(first.text).toBe('hello')
      expect(first.context).toHaveLength(1)
      expect(first.context![0]).toMatch(FULL)
      await d.clock.advance(7_000)
      const second = await $.prompt.submit({ text: 'again' })
      expect(second.context).toHaveLength(1)
      expect(second.context![0]).toMatch(TIME_ONLY)
      expect(second.context![0].endsWith(' +7s')).toBe(true)
    })

    test("a signed-out session's prompt carries the stamp too: it is the plugin's own line, and no bundle is read for it", async ($, on) => {
      const d = dashboard(on, { connected: false, signedOut: 'signed-out' })
      await startSession($, d, surface)
      const r = await $.prompt.submit({ text: 'hello' })
      expect(r.context).toHaveLength(1)
      expect(r.context![0]).toMatch(FULL)
      expect(d.contextReads).toEqual([])
    })

    test('tool.call: a finished call, an errored one and a denied one carry no stamp, however long the session has run', async ($, on) => {
      const d = dashboard(on, { connected: false })
      let answer: any = { result: { ok: true }, text: 'done' }
      on('tool.call', () => answer)
      await startSession($, d, surface)
      const r = await $.tool.call({ tool: 'Bash', command: 'echo hi' } as any)
      expect(r.text).toBe('done')
      expect(r.context).toHaveLength(0)
      await d.clock.advance(3_600_000)
      expect((await $.tool.call({ tool: 'Bash', command: 'echo hi' } as any)).context).toHaveLength(0)
      answer = { result: undefined, isError: true, text: 'boom' }
      const errored = await $.tool.call({ tool: 'Bash', command: 'false' } as any)
      expect(errored.isError).toBe(true)
      expect(errored.context).toHaveLength(0)
      answer = { deny: 'not allowed' }
      expect((await $.tool.call({ tool: 'Bash', command: 'rm' } as any)).context).toBeUndefined()
    })

    test('a sub-agent tool call carries no stamp either', async ($, on) => {
      const d = dashboard(on, { connected: false })
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      await startSession($, d, surface)
      expect((await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)).context).toHaveLength(0)
    })

    test('a tool call between two prompts does not move the clock: the delta counts from the previous prompt', async ($, on) => {
      const d = dashboard(on, { connected: false })
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      await startSession($, d, surface)
      await $.prompt.submit({ text: 'go' })
      await d.clock.advance(12_000)
      expect((await $.tool.call({ tool: 'Bash', command: 'ls' } as any)).context).toHaveLength(0)
      await d.clock.advance(3_000)
      const next = await $.prompt.submit({ text: 'more' })
      expect(next.context![0]).toMatch(TIME_ONLY)
      expect(next.context![0].endsWith(' +15s')).toBe(true)
    })

    test('a task notification is stamped like a typed prompt', async ($, on) => {
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      const r = await $.prompt.submit({ text: 'task finished' } as any)
      expect(r.context).toHaveLength(1)
    })
  })
}

// DX-4736: a fresh desktop session's real event order (DX-3900 comment 12522, transcripts of five v0.13.20 sessions): classic.SessionStart, then
// session.start (surface null on desktop, the app attaches after), then the first prompt, which the app runs the hook for twice at once. The
// start text is slow (dashboard reads), so the call WITHOUT it used to stamp first and take the date: the one the model read, the one holding
// the start, read `+0s` with no date.
const SESSION_START = { cwd: '/work', isInteractive: false } as const

for (const surface of SURFACES) {
  describe(`the first stamp of a fresh session on ${surface}`, () => {
    test('is on the prompt the model reads (the one holding the start text), with the full date and +0', async ($, on) => {
      const d = dashboard(on, { connected: true })
      on('classic.SessionStart', () => ({}) as any)
      await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: 's1', transcript_path: '/work/main.jsonl' })
      await $.session.start({ ...SESSION_START, surface: surface === 'desktop' ? null : surface } as any)
      await d.clock.settle()
      const [first, second] = await Promise.all([$.prompt.submit({ text: 'hello' }), $.prompt.submit({ text: 'hello' })])
      expect(first.context).toHaveLength(2)
      expect(first.context![0]).toMatch(FULL)
      expect(second.context).toHaveLength(1)
      expect(second.context![0]).toMatch(TIME_ONLY)
    })

    test('a tool result that carries the start has no stamp, and the next prompt is stamped with the date', async ($, on) => {
      const d = dashboard(on, { connected: true })
      on('classic.SessionStart', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: 's1', transcript_path: '/work/main.jsonl' })
      await $.session.start({ ...SESSION_START, surface: surface === 'desktop' ? null : surface } as any)
      await d.clock.settle()
      const [first, second] = await Promise.all([$.tool.call({ tool: 'Bash', command: 'a' } as any), $.tool.call({ tool: 'Bash', command: 'b' } as any)])
      expect(first.context).toEqual([TOLD('session_start')])
      expect(second.context).toHaveLength(0)
      const prompt = await $.prompt.submit({ text: 'hello' })
      expect(prompt.context).toHaveLength(1)
      expect(prompt.context![0]).toMatch(FULL)
    })
  })
}
