import "./run-tests-with-npm-test.generated"
// CP-187 (DEC-3801): the one start-up state model. A step not up yet (the plugin's MCP tools, the desktop app's record of the session) is waited for and
// shown on the band, never toasted; one still down at the deadline turns the band red with the fix and ONE toast says the same words.
import { describe, expect } from 'claude-code/testing'

import { EMPTY } from '../hooks/plan/config'
import { STARTUP_DEADLINE_MS, STARTUP_FAILURE_LINE, STARTUP_POLL_MS, StartupFailure, notReadyStep, startupOpen, startupView, whenStepUp } from '../hooks/plan/startup'
import type { StartupDeps } from '../hooks/plan/startup'
import { bandLabel } from '../hooks/plan/words'
import { test, dashboard, startSession } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const text = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
const SESSION_STATE = 'get_session: Session state unavailable; cannot verify tool permissions.'
const TITLE_TOASTS = (d: any) => d.toasts.filter((t: string) => t.startsWith('The session title mark'))

// a clock the pure wait runs on: a sleep moves it
function fakeDeps() {
  let now = 0
  const log: string[] = []
  const deps: StartupDeps = {
    sleep: async ms => void (now += ms),
    now: async () => now,
    waiting: async step => void log.push(`waiting:${step}`),
    up: async step => void log.push(`up:${step}`),
    failed: async step => void log.push(`failed:${step}`),
  }
  return { deps, log, at: () => now }
}

describe('which words mean a step is not up yet', () => {
  test('the desktop app refusing a session it holds no state for, and the engine without the plugin server, are not-ready; any other failure is real', () => {
    expect(notReadyStep(SESSION_STATE)).toBe('session')
    expect(notReadyStep('x: $.mcp.call: no connected MCP tool "session_connect" on a server named "plugin:50arms:platform"')).toBe('mcp')
    expect(notReadyStep('set_session_title: a 500')).toBeNull()
  })

  test('the start-up window is open for STARTUP_DEADLINE_MS from the start and closed when no start was seen', () => {
    expect(startupOpen(STARTUP_DEADLINE_MS - 1, 0)).toBe(true)
    expect(startupOpen(STARTUP_DEADLINE_MS, 0)).toBe(false)
    expect(startupOpen(0, null)).toBe(false)
  })
})

describe('whenStepUp', () => {
  test('waits while the step is not up, then answers and marks the step up', async () => {
    const { deps, log, at } = fakeDeps()
    let tries = 0
    const got = await whenStepUp(deps, 'session', async () => {
      if (++tries < 3) throw new Error(SESSION_STATE)
      return 'ok'
    })
    expect(got).toBe('ok')
    expect(at()).toBe(2 * STARTUP_POLL_MS)
    expect(log).toEqual(['waiting:session', 'waiting:session', 'up:session'])
  })

  test('fails only at its deadline, once, as a StartupFailure carrying the band words', async () => {
    const { deps, log, at } = fakeDeps()
    const err: any = await whenStepUp(deps, 'session', async () => {
      throw new Error(SESSION_STATE)
    }).catch(e => e)
    expect(err).toBeInstanceOf(StartupFailure)
    expect(err.message).toBe(STARTUP_FAILURE_LINE.session)
    expect(at()).toBe(STARTUP_DEADLINE_MS)
    expect(log.filter(l => l === 'failed:session')).toHaveLength(1)
  })

  test('a failure that is not the waited step is thrown at once, never waited for', async () => {
    const { deps, at } = fakeDeps()
    const err: any = await whenStepUp(deps, 'session', async () => {
      throw new Error('set_session_title: a 500')
    }).catch(e => e)
    expect(err.message).toBe('set_session_title: a 500')
    expect(at()).toBe(0)
  })
})

describe('the band overlay', () => {
  test('a failed step is red with its words, a waiting step names itself on a ready view only', () => {
    const ready = { ...EMPTY, phase: 'ready' } as any
    expect(startupView(ready, { waiting: 'session', failed: null }).waitingFor).toBe('session')
    expect(bandLabel(startupView(ready, { waiting: 'session', failed: null }))).toBe('50 Arms: waiting for the session…')
    const failed = startupView(ready, { waiting: null, failed: 'session' })
    expect(failed).toMatchObject({ phase: 'start-failed', waitingFor: 'session', error: STARTUP_FAILURE_LINE.session })
    // a view with a failure of its own keeps it
    const signedOut = { ...EMPTY, phase: 'signed-out' } as any
    expect(startupView(signedOut, { waiting: 'session', failed: null })).toBe(signedOut)
  })
})

for (const surface of ['desktop'] as const) {
  describe(`a session start on ${surface} while the desktop app holds no state for it`, () => {
    test('the title sync waits: no toast, the band names the session, and the title is marked once the app answers', async ($, on) => {
      const d = dashboard(on)
      d.setAppReady(false)
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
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
      const d = dashboard(on)
      d.setAppReady(false)
      await startSession($, d, surface)
      await d.clock.advance(STARTUP_DEADLINE_MS + STARTUP_POLL_MS)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await text(band)).toContain(STARTUP_FAILURE_LINE.session)
      expect(d.toasts.filter(t => t === STARTUP_FAILURE_LINE.session)).toHaveLength(1)
      expect(TITLE_TOASTS(d)).toEqual([])
    })
  })
}

describe('an identical failure toasts once until its task succeeds', () => {
  test('a title write the app refuses for a real reason toasts once however many syncs ask, and again after a success', async ($, on) => {
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    d.world.appSession.failSet = 'the app said no'
    for (let i = 0; i < 3; i++) {
      await $.classic.SubagentStart({ agent_id: `a${i}`, agent_type: 'Explore' })
      await $.classic.SubagentStop({ agent_id: `a${i}`, agent_type: 'Explore' })
      await d.clock.settle()
    }
    expect(d.toasts.filter(t => t.includes('the app said no'))).toHaveLength(1)
    d.world.appSession.failSet = undefined
    await $.classic.SubagentStart({ agent_id: 'ok', agent_type: 'Explore' })
    await d.clock.settle()
    d.world.appSession.failSet = 'the app said no'
    await $.classic.SubagentStop({ agent_id: 'ok', agent_type: 'Explore' })
    await d.clock.settle()
    expect(d.toasts.filter(t => t.includes('the app said no'))).toHaveLength(2)
  })
})
