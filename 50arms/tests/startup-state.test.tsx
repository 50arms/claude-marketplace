import "./run-tests-with-npm-test.generated"
// CP-187 (DEC-3801): the one start-up state model. A step not up yet (the plugin's MCP tools, the desktop app's record of the session, the first dashboard answer) is waited
// for and shown on the band, never toasted; one still down at the deadline turns the band red with the fix and ONE toast says the same words.
import { describe, expect } from 'claude-code/testing'

import { EMPTY } from '../hooks/plan/config'
import { EVENTS_TOAST_GRACE_MS, STARTUP_DEADLINE_MS, STARTUP_FAILURE_LINE, STARTUP_IDLE, STARTUP_POLL_MS, StartupFailure, afterLoad, notReadyStep, shownStatus, startupBegun, startupControl, startupOpen, startupSettled } from '../hooks/plan/startup'
import type { StartupIo, StartupState } from '../hooks/plan/startup'
import { bandLabel, signInOffered } from '../hooks/plan/words'
import { test, answerReportEvents, dashboard, startSession } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const text = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
const SESSION_STATE = 'get_session: Session state unavailable; cannot verify tool permissions.'
const NOT_CONNECTED = 'x: $.mcp.call: no connected MCP tool "session_connect" on a server named "plugin:50arms:platform"'
const TITLE_TOASTS = (d: any) => d.toasts.filter((t: string) => t.startsWith('The session title mark'))
const view = (phase: string, extra: object = {}) => ({ ...EMPTY, phase, ...extra }) as any

// the controller on a clock a sleep moves, over a record it holds itself
function fakeStartup(from: StartupState = STARTUP_IDLE) {
  let state = from
  let now = 0
  const toasts: string[] = []
  const io: StartupIo = {
    read: async () => state,
    update: async change => void (state = change(state)),
    toast: text => void toasts.push(text),
    sleep: async ms => void (now += ms),
    now: async () => now,
  }
  return { ctl: startupControl(io), state: () => state, toasts, at: () => now }
}

describe('which words mean a step is not up yet', () => {
  test('the desktop app refusing a session it holds no state for, and the engine without the plugin server, are not-ready; any other failure is real', () => {
    expect(notReadyStep(SESSION_STATE)).toBe('session')
    expect(notReadyStep(NOT_CONNECTED)).toBe('mcp')
    expect(notReadyStep('set_session_title: a 500')).toBeNull()
  })

  test('the start-up window is open for STARTUP_DEADLINE_MS from the start and closed when no start was seen', () => {
    expect(startupOpen(STARTUP_DEADLINE_MS - 1, 0)).toBe(true)
    expect(startupOpen(STARTUP_DEADLINE_MS, 0)).toBe(false)
    expect(startupOpen(0, null)).toBe(false)
  })
})

describe('whenUp', () => {
  test('waits while the step is not up, then answers and marks the step up', async () => {
    const s = fakeStartup(startupBegun(0))
    let tries = 0
    const got = await s.ctl.whenUp('session', async () => {
      if (++tries < 3) throw new Error(SESSION_STATE)
      return 'ok'
    })
    expect(got).toBe('ok')
    expect(s.at()).toBe(2 * STARTUP_POLL_MS)
    expect(s.state().waiting).toEqual(['dashboard'])
    expect(s.toasts).toEqual([])
  })

  test('fails only at its deadline, as a StartupFailure carrying the band words, and tells ONE toast however many calls fail', async () => {
    const s = fakeStartup(startupBegun(0))
    const down = async () => {
      throw new Error(SESSION_STATE)
    }
    const err: any = await s.ctl.whenUp('session', down).catch(e => e)
    expect(err).toBeInstanceOf(StartupFailure)
    expect(err.message).toBe(STARTUP_FAILURE_LINE.session)
    expect(s.at()).toBe(STARTUP_DEADLINE_MS)
    await s.ctl.whenUp('session', down, 0).catch(() => undefined)
    expect(s.toasts).toEqual([STARTUP_FAILURE_LINE.session])
    expect(s.state().failed).toEqual(['session'])
  })

  test('a failure that is not the waited step is thrown at once, and the step is no longer waited on', async () => {
    const s = fakeStartup(startupBegun(0))
    let tries = 0
    const err: any = await s.ctl
      .whenUp('session', async () => {
        if (++tries === 1) throw new Error(SESSION_STATE)
        throw new Error('set_session_title: a 500')
      })
      .catch(e => e)
    expect(err.message).toBe('set_session_title: a 500')
    expect(s.state().waiting).toEqual(['dashboard'])
    expect(s.toasts).toEqual([])
  })

  test('a call outside the window is made once and leaves the record alone; inside it waits to the window end', async () => {
    const out = fakeStartup(STARTUP_IDLE)
    const err: any = await out.ctl.whenUpInWindow('mcp', async () => Promise.reject(new Error(NOT_CONNECTED))).catch(e => e)
    expect(err.message).toBe(NOT_CONNECTED)
    expect(out.state()).toEqual(STARTUP_IDLE)
    const inside = fakeStartup(startupBegun(0))
    const failure: any = await inside.ctl.whenUpInWindow('mcp', async () => Promise.reject(new Error(NOT_CONNECTED))).catch(e => e)
    expect(failure).toBeInstanceOf(StartupFailure)
    expect(inside.at()).toBe(STARTUP_DEADLINE_MS)
  })
})

describe('a step failed at its deadline', () => {
  test('is cleared by the first call that works after the window, and a failure after the window leaves the record alone', async () => {
    const s = fakeStartup(startupBegun(0))
    await s.ctl.whenUpInWindow('session', async () => Promise.reject(new Error(SESSION_STATE))).catch(() => undefined)
    expect(s.state().failed).toEqual(['session'])
    expect(s.at()).toBeGreaterThanOrEqual(STARTUP_DEADLINE_MS)
    await s.ctl.whenUpInWindow('session', async () => Promise.reject(new Error(SESSION_STATE))).catch(() => undefined)
    expect(s.state().failed).toEqual(['session'])
    expect(s.toasts).toEqual([STARTUP_FAILURE_LINE.session])
    const again: any = await s.ctl.whenUpInWindow('session', async () => Promise.reject(new Error(SESSION_STATE)), true).catch(e => e)
    expect(again).toBeInstanceOf(StartupFailure)
    // a person's press keeps its own refusal, so its failure toast stays
    const pressed: any = await s.ctl.whenUpInWindow('session', async () => Promise.reject(new Error(SESSION_STATE))).catch(e => e)
    expect(pressed).not.toBeInstanceOf(StartupFailure)
    const real: any = await s.ctl.whenUpInWindow('session', async () => Promise.reject(new Error('set_session_title: a 500'))).catch(e => e)
    expect(real).not.toBeInstanceOf(StartupFailure)
    expect(await s.ctl.whenUpInWindow('session', async () => 'ok')).toBe('ok')
    expect(s.state().failed).toEqual([])
  })
})

describe('what a load says about the steps', () => {
  test('the MCP tools not connected are waited for inside the window and failed once past it, by the same record the calls use', async () => {
    const s = fakeStartup(startupBegun(0))
    await s.ctl.afterLoad('unreachable')
    expect(s.state().waiting).toEqual(['mcp', 'dashboard'])
    expect(s.toasts).toEqual([])
    await s.ctl.whenUp('mcp', async () => Promise.reject(new Error(NOT_CONNECTED)), 0).catch(() => undefined)
    await s.ctl.afterLoad('unreachable')
    await s.ctl.afterLoad('unreachable')
    expect(s.toasts).toEqual([STARTUP_FAILURE_LINE.mcp])
  })

  test('an answer proves the MCP tools and the dashboard up, and a server lost after that is the runtime, never the start-up', () => {
    const up = afterLoad(startupBegun(0), 'ready', 10)
    expect(up).toMatchObject({ waiting: [], failed: [], over: true })
    expect(afterLoad(up, 'unreachable', STARTUP_DEADLINE_MS + 1)).toBe(up)
  })

  test('past the window a server not connected fails the step only while something waits on it', () => {
    const quiet = afterLoad(startupBegun(0), 'unreachable', STARTUP_DEADLINE_MS)
    expect(quiet.failed).toEqual([])
    expect(afterLoad(afterLoad(startupBegun(0), 'unreachable', 1), 'unreachable', STARTUP_DEADLINE_MS).failed).toEqual(['mcp'])
  })

  test('a step that comes up clears its failure, so the band is not left red once the server is back', () => {
    const failed = afterLoad(afterLoad(startupBegun(0), 'unreachable', 1), 'unreachable', STARTUP_DEADLINE_MS)
    expect(failed.failed).toEqual(['mcp'])
    expect(afterLoad(failed, 'signed-out', STARTUP_DEADLINE_MS + 1).failed).toEqual([])
  })
})

describe('what the band says', () => {
  test('a waiting step names itself only on a view with no state of its own; a failed one is shown whatever the view says', () => {
    const waiting = startupBegun(0)
    expect(shownStatus(view('loading'), waiting)).toEqual({ step: 'dashboard', state: 'waiting' })
    expect(shownStatus(view('signed-out'), waiting)).toBeNull()
    const failed = afterLoad(afterLoad(waiting, 'unreachable', 1), 'unreachable', STARTUP_DEADLINE_MS)
    expect(shownStatus(view('signed-out'), failed)).toEqual({ step: 'mcp', state: 'failed' })
  })

  test('the words: waiting names the step, a failed step names the step that did not come up, the MCP tools read Disconnected, and nothing signs in while they are not up', () => {
    expect(bandLabel(view('ready'), undefined, { step: 'session', state: 'waiting' })).toBe('50 Arms: waiting for the session…')
    expect(bandLabel(view('ready'), undefined, { step: 'session', state: 'failed' })).toBe('50 Arms: the session did not come up')
    expect(bandLabel(view('load-failed', { error: 'x' }), undefined, { step: 'dashboard', state: 'failed' })).toBe('50 Arms: the dashboard did not come up')
    expect(bandLabel(view('unreachable'), undefined, { step: 'mcp', state: 'failed' })).toBe('50 Arms: Disconnected')
    expect(signInOffered(view('unreachable'), { step: 'mcp', state: 'waiting' })).toBe(false)
    expect(signInOffered(view('unreachable'), { step: 'mcp', state: 'failed' })).toBe(true)
  })

  test('the sign-in is a step too, waited for with no deadline and never holding what waits for the start-up to settle', () => {
    const signingIn = { ...startupBegun(0), waiting: ['sign-in' as const] }
    expect(startupSettled(signingIn, 1)).toBe(true)
    expect(shownStatus(view('ready'), signingIn)).toEqual({ step: 'sign-in', state: 'waiting' })
    expect(bandLabel(view('ready'), undefined, { step: 'sign-in', state: 'waiting' })).toBe('50 Arms: waiting for sign-in…')
  })

  test('a step that reports a not-ready fault waits for the start-up to settle, and the relay toast has its grace period', async () => {
    const s = fakeStartup(startupBegun(0))
    expect(await s.ctl.settled()).toBe(false)
    expect(await s.ctl.graceLeft()).toBe(EVENTS_TOAST_GRACE_MS)
    await s.ctl.afterLoad('ready')
    expect(await s.ctl.settled()).toBe(true)
  })
})

describe('a session start on the desktop while the app holds no state for it', () => {
  test('the title sync waits: no toast, the band names the session, and the title is marked once the app answers', async ($, on) => {
    const d = dashboard(on)
    d.setAppReady(false)
    await startSession($, d, 'desktop')
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    await d.clock.advance(5 * STARTUP_POLL_MS)
    expect(TITLE_TOASTS(d)).toEqual([])
    expect(await text(band)).toContain('50 Arms: waiting for the session…')
    d.setAppReady(true)
    await d.clock.advance(STARTUP_POLL_MS)
    expect(await text(band)).not.toContain('waiting for the session')
    expect(d.world.appSession.set.length).toBeGreaterThan(0)
    expect(TITLE_TOASTS(d)).toEqual([])
  })

  test('a session the app never reports turns the band red with the fix and tells it in ONE toast with the same words', async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    d.setAppReady(false)
    await startSession($, d, 'desktop')
    await d.clock.advance(STARTUP_DEADLINE_MS + STARTUP_POLL_MS)
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    expect(await text(band)).toContain('50 Arms: the session did not come up')
    expect(await text(band)).toContain(STARTUP_FAILURE_LINE.session)
    expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.session)).toHaveLength(1)
    expect(TITLE_TOASTS(d)).toEqual([])
    // the next load and prompt ask for the title sync again, past the window: the same failure is not told a second time
    const refusedBefore = d.world.appSession.refused
    await $.command.run({ command: '50arms-plan' })
    await $.classic.SubagentStart({ agent_id: 'late', agent_type: 'Explore' })
    await d.clock.settle()
    // the sync did ask the app again and was refused: the refusal is what is not told
    expect(d.world.appSession.refused).toBeGreaterThan(refusedBefore)
    expect(TITLE_TOASTS(d)).toEqual([])
    expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.session)).toHaveLength(1)
  })
})

describe('a Sign in press on an MCP step that failed at its deadline', () => {
  test('still tells its own failure, as a press always did', async ($, on) => {
    const d = dashboard(on, { mcp: 'down' })
    await startSession($, d, 'desktop')
    await d.clock.advance(STARTUP_DEADLINE_MS + STARTUP_POLL_MS)
    expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.mcp)).toHaveLength(1)
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    expect(d.toasts.filter(t => t.startsWith('Sign in failed'))).toHaveLength(1)
    expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.mcp)).toHaveLength(1)
  })
})

describe('an identical failure toasts once until its task succeeds', () => {
  test('a title write the app refuses for a real reason toasts once however many syncs ask, and again after a success', async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    d.world.appSession.failSet = 'the app said no'
    for (let i = 0; i < 3; i++) {
      // the app holds the title unmarked, so every sync has a write to make
      d.world.appSession.title = 'Tendai: PLAN-23 Agent mode'
      await $.classic.SubagentStart({ agent_id: `a${i}`, agent_type: 'Explore' })
      await $.classic.SubagentStop({ agent_id: `a${i}`, agent_type: 'Explore' })
      await d.clock.settle()
    }
    expect(d.toasts.filter(t => t.includes('the app said no'))).toHaveLength(1)
    d.world.appSession.failSet = undefined
    d.world.appSession.title = 'Tendai: PLAN-23 Agent mode'
    await $.classic.SubagentStart({ agent_id: 'ok', agent_type: 'Explore' })
    await d.clock.settle()
    d.world.appSession.failSet = 'the app said no'
    d.world.appSession.title = 'Tendai: PLAN-23 Agent mode'
    await $.classic.SubagentStop({ agent_id: 'ok', agent_type: 'Explore' })
    await d.clock.settle()
    expect(d.toasts.filter(t => t.includes('the app said no'))).toHaveLength(2)
  })
})

describe('the event-relay fault toast keeps its place', () => {
  test('a fault raised inside the start-up grace period is held, then told once after it', async ($, on) => {
    const d = dashboard(on)
    for (let i = 0; i < 3; i++) d.relay.server.script.push(() => ({ deny: 'request timed out after 60000ms' }) as any)
    await startSession($, d, 'desktop')
    expect(d.toasts.filter(t => t.startsWith('events: relay retrying'))).toEqual([])
    await d.clock.advance(EVENTS_TOAST_GRACE_MS)
    expect(d.toasts.filter(t => t.startsWith('events: relay retrying'))).toHaveLength(1)
  })
})
