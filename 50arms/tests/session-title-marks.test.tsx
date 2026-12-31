import "./run-tests-with-npm-test.generated"
// The session title's ONE mark (sessionTitle): red once the session lost its plan or card connection, else the hand while the band shows a
// Needs You count (the same count, hidden on a failed load; the waiting mark instead while nothing of the session runs), else green while
// connected, else none (a session that never connected).
import { describe, expect } from 'claude-code/testing'

import { EMPTY } from '../hooks/plan/config'
import { RELAY_OFF } from '../hooks/relay/config'
import { BUILDING_TITLE_MARK, CONNECTED_TITLE_MARK, DISCONNECTED_TITLE_MARK, HOURGLASS_TITLE_MARK, NEEDS_YOU_TITLE_MARK, PAUSED_TITLE_MARK, WAITING_TITLE_MARK, appTitle, sessionTitle, titleConnection, unmarkedTitle, withAgentName, withoutAgentName } from '../hooks/plan/words'
import { test, CLOCK_START, answerReportEvents, dashboard, forceRefresh, servedCall, startSession } from './plan-kit'

const TITLE = '50 Arms I: PLAN-18 Card plugins'
const AGENT = { id: 1, name: '50 Arms I', avatar_url: null }
const PLAN = { id: 18, ref: 'PLAN-18', name: 'Card plugins', dashboardUrl: 'https://app.example' }
const OFF = RELAY_OFF as any
const on = (needsYou: number | null) => ({ ...EMPTY, phase: 'ready', needsYou, agent: AGENT, connected: PLAN }) as any
const UP = CONNECTED_TITLE_MARK
const DOWN = DISCONNECTED_TITLE_MARK
const HAND = NEEDS_YOU_TITLE_MARK
const PAUSE = PAUSED_TITLE_MARK
const BUILD = BUILDING_TITLE_MARK
const WAIT = WAITING_TITLE_MARK
// what the session is doing (TitleActivity): its turn running with no sub-agent, with one, or nothing running at all
// `slotRefused`: the session's last sub-agent spawn was refused by usage pacing and no spawn since was admitted (the hourglass)
const WORKING = { subAgents: false, turnRunning: true, slotRefused: false }
const SUBAGENT = { subAgents: true, turnRunning: true, slotRefused: false }
const IDLE_NOW = { subAgents: false, turnRunning: false, slotRefused: false }
const TURN = { reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' } as any
const PAUSE_PATH = '/api/plan-sessions/me/pause'
const LOADS_AT_START = 1
const paused = (needsYou: number | null) => ({ ...on(needsYou), paused: true }) as any
const agentPause = (until: number | null) => ({ limit: 'agent', state: 'agent_waiting', reason: 'waiting for a build', ends_when: null, since: '2026-10-03T07:00:00.000Z', until: until === null ? null : new Date(until).toISOString(), held: 0 })

const BARE = 'PLAN-18 Card plugins'

describe('the agent name in the title', () => {
  test('goes once the session holds no team agent, whatever the reason, and the connection mark and the rest stay', async () => {
    const none = [
      { ...on(0), phase: 'key-revoked', revokedBy: 'Dan' },
      { ...on(0), phase: 'signed-out' },
      { ...on(0), agentBlock: 'agent_not_held' },
      { ...on(0), agentBlock: 'agent_needed' },
      { ...on(0), agentBlock: 'agent_limit_reached' },
    ]
    for (const v of none) {
      const out = sessionTitle(TITLE, v as any, OFF, WORKING)
      expect(out.endsWith(BARE)).toBe(true)
      expect(out).not.toContain('50 Arms I')
    }
    expect(sessionTitle(`${DOWN}${TITLE}`, { ...on(0), agentBlock: 'agent_not_held' } as any, OFF, WORKING)).toBe(`${DOWN}${BARE}`)
  })

  test('stays while the agent is held, and a title with no agent prefix is left alone', async () => {
    expect(sessionTitle(TITLE, on(0), OFF, WORKING)).toBe(`${UP}${TITLE}`)
    expect(sessionTitle(BARE, { ...on(0), agentBlock: 'agent_not_held' } as any, OFF, WORKING)).toBe(`${DOWN}${BARE}`)
    expect(sessionTitle('Fix: the login page', { ...on(0), agentBlock: 'agent_not_held' } as any, OFF, WORKING)).toBe(`${DOWN}Fix: the login page`)
  })

  // DEC-728: a connected session's title always names its agent, so a plan or card title that lost the name gets it back
  test('comes back on a connected session holding its agent whose plan or card title lacks it', async () => {
    expect(sessionTitle(BARE, on(0), OFF, WORKING)).toBe(`${UP}${TITLE}`)
    expect(sessionTitle(`${HAND}${BARE}`, on(2), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    const onCard = { ...on(0), connected: null, card: { id: 'DX-1', title: 'A card' } }
    expect(sessionTitle('DX-1 A card', onCard, OFF, WORKING)).toBe(`${UP}50 Arms I: DX-1 A card`)
  })

  test("treats a title opening on a Job card's JOB-<prefix>-<n> ref as one opening on a card ref", async () => {
    expect(withAgentName('JOB-DX-5 Fix the batch', 'Zosia')).toBe('Zosia: JOB-DX-5 Fix the batch')
    expect(withoutAgentName('Zosia: JOB-DX-5 Fix the batch')).toBe('JOB-DX-5 Fix the batch')
    expect(withAgentName('DX-5 A card', 'Zosia')).toBe('Zosia: DX-5 A card')
    expect(withoutAgentName('Zosia: DX-5 A card')).toBe('DX-5 A card')
    expect(withAgentName('JOB fix the batch', 'Zosia')).toBe('JOB fix the batch')
  })

  test('is never added to a title that already names someone, a title of the person\'s own, or a session on neither a plan nor a card', async () => {
    expect(sessionTitle("Kofi: PLAN-18 Card plugins", on(0), OFF, WORKING)).toBe(`${UP}Kofi: PLAN-18 Card plugins`)
    expect(sessionTitle('Fix the login page', on(0), OFF, WORKING)).toBe(`${UP}Fix the login page`)
    expect(sessionTitle(BARE, { ...EMPTY, phase: 'ready', agent: AGENT } as any, OFF, WORKING)).toBe(BARE)
  })
})

describe('the hand', () => {
  test('marks the title while the plan has cards that need a person, and only then', async () => {
    expect(sessionTitle(TITLE, on(2), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(TITLE, on(0), OFF, WORKING)).toBe(`${UP}${TITLE}`)
    // an unknown count is no count: the band draws no badge
    expect(sessionTitle(TITLE, on(null), OFF, WORKING)).toBe(`${UP}${TITLE}`)
  })

  test('a lost connection outranks the hand: the title carries the red mark alone', async () => {
    expect(sessionTitle(TITLE, { ...on(2), agentBlock: 'agent_not_held' }, OFF, WORKING)).toBe(`${DOWN}${BARE}`)
    expect(sessionTitle(TITLE, on(2), { phase: 'stopped', planId: 18, detail: 'gone' }, WORKING)).toBe(`${DOWN}${TITLE}`)
  })

  test('a failed or refused load draws no badge, so the title carries no hand', async () => {
    expect(sessionTitle(TITLE, { ...on(3), phase: 'unreachable' }, OFF, WORKING)).toBe(`${DOWN}${TITLE}`)
    expect(sessionTitle(TITLE, { ...on(3), phase: 'blocked' }, OFF, WORKING)).toBe(`${DOWN}${TITLE}`)
  })
})

describe('the connection mark', () => {
  test('green while the session holds a plan or a card with its team agent', async () => {
    expect(titleConnection(on(0), OFF)).toBe('up')
    expect(titleConnection({ ...on(0), connected: null, card: { id: 'DX-1', title: 'A card' } }, OFF)).toBe('up')
  })

  test('red once a session that was connected lost it: a failed load, a revoked or lapsed key, no team agent, a stopped relay', async () => {
    expect(titleConnection({ ...on(0), phase: 'unreachable' }, OFF)).toBe('down')
    expect(titleConnection({ ...EMPTY, phase: 'key-revoked', revokedBy: 'Dan' } as any, OFF)).toBe('down')
    expect(titleConnection({ ...EMPTY, phase: 'signed-out', resumePlan: 18 } as any, OFF)).toBe('down')
    expect(titleConnection({ ...on(0), agentBlock: 'agent_not_held' }, OFF)).toBe('down')
    expect(titleConnection({ ...on(0), agent: null }, OFF)).toBe('down')
    expect(titleConnection(on(0), { phase: 'stopped', planId: 18, detail: 'gone' })).toBe('down')
  })

  test("a relay that only retries, or one left over from another plan, is not a lost connection", async () => {
    expect(titleConnection(on(0), { phase: 'retrying', planId: 18, detail: 'blip' })).toBe('up')
    expect(titleConnection(on(0), { phase: 'stopped', planId: 7, detail: 'old plan' })).toBe('up')
  })

  test('no mark on a session that never connected, or one signed in on nothing', async () => {
    expect(titleConnection({ ...EMPTY, phase: 'signed-out' } as any, OFF)).toBeNull()
    expect(titleConnection({ ...EMPTY, phase: 'unreachable', error: 'server not connected' } as any, OFF)).toBeNull()
    expect(titleConnection({ ...EMPTY, phase: 'ready', agent: AGENT } as any, OFF)).toBeNull()
    expect(sessionTitle(TITLE, { ...EMPTY, phase: 'signed-out' } as any, OFF, WORKING)).toBe(BARE)
  })

  test('a loading view knows nothing yet, so the title is left exactly as it is', async () => {
    expect(sessionTitle(`${DOWN}${TITLE}`, EMPTY as any, OFF, WORKING)).toBe(`${DOWN}${TITLE}`)
    expect(sessionTitle(TITLE, EMPTY as any, OFF, WORKING)).toBe(TITLE)
  })
})

describe('marks never stack', () => {
  test('a title keeps exactly one mark, whatever marks, forms, order or count it held', async () => {
    expect(sessionTitle(`${HAND}${TITLE}`, on(1), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(`✋ ${TITLE}`, on(1), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(`✋️ 🔴 ✋ 🟢 ${TITLE}`, on(1), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(`${HAND}${TITLE}`, { ...on(0), phase: 'unreachable' }, OFF, WORKING)).toBe(`${DOWN}${TITLE}`)
  })

  test('a mark later in the title is the title, never a mark', async () => {
    expect(sessionTitle(`Say ✋ 🟢 ${TITLE}`, on(0), OFF, WORKING)).toBe(`${UP}Say ✋ 🟢 ${TITLE}`)
  })

  test('an empty title stays empty', async () => {
    expect(sessionTitle('', on(4), OFF, WORKING)).toBe('')
    expect(sessionTitle(`${HAND}`, on(4), OFF, WORKING)).toBe('')
  })
})

const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
const API = 'mcp__plugin_50arms_platform__50arms_api'
const SET_TITLE = 'mcp__ccd_session_mgmt__set_session_title'
const KOFI_TITLE = "Kofi: DX-7050 A person's follow-up comments stack"
const OLD_TITLE = 'Overly loose comment search highlight'
const NEEDED = { status: 'needed', title: 'Dunnock: DX-7061 Overly loose comment search highlight' }
const connectCalls = (d: any) => d.calls.filter((c: any) => c.server === 'plugin:50arms:platform' && c.tool === 'session_connect')
const cardConnect = (naming: unknown) => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { session: { cardId: 'DX-7061' }, naming } }), isError: false }) as any
const pickupAnswer = (naming: unknown) => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: { connectedByPickup: true, naming } }), isError: false }) as any
const PICKUP = { tool: API, method: 'POST', path: '/api/issues/DX-7061/transition', body: { action: 'pickup', manual: true } } as any
const isPickupCall = (e: any): boolean => e.path === PICKUP.path
const NOT_RENAME = 'do not rename the thread'
// the note of a rename the plugin could not make: why, the exact title, and both steps left to the model
const expectToldToRename = (ran: any, why: string): void => {
  const told = (ran.context as string[]).find(c => c.includes(why))
  expect(told).toContain(`"${NEEDED.title}"`)
  expect(told).toContain('set_session_title')
  expect(told).toContain('session_connect')
  expect(told).not.toContain(NOT_RENAME)
}

// the desktop session of agent `name`, every card settled so the connection mark is green
// (`mocks` registers the tool mocks, which must come before the session first uses $)
async function desktop($: any, on: any, name: string, appTitle: string, mocks: (d: any) => void = () => {}, options?: any) {
  answerReportEvents(on)
  const d = dashboard(on, options)
  d.world.agent = { id: 9, name, avatar_url: null }
  for (const c of d.world.cards) for (const p of c.problems) p.open = false
  d.world.appSession.title = appTitle
  mocks(d)
  await startSession($, d, 'desktop')
  return d
}

// the model's own set_session_title
const renameCall = (title: string) => ({ tool: SET_TITLE, session_id: 'self', title }) as any

describe('a rename racing a title-mark sync (CP-93)', () => {
  test("a rename landing before the sync's re-read keeps the new title: the sync marks the new base", async ($, on) => {
    const d = await desktop($, on, 'Kofi', 'Kofi')
    const app = d.world.appSession
    expect(app.title).toBe(`${UP}Kofi`)
    app.afterRead.push(() => {
      app.title = KOFI_TITLE
    })
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(app.title).toBe(`${BUILD}${KOFI_TITLE}`)
    await $.classic.SubagentStop({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(app.title).toBe(`${UP}${KOFI_TITLE}`)
  })

  test("the model's own rename landing after the sync's re-read, before its write, is kept: the call waits for the write, then the sync marks it", async ($, on) => {
    // the plugin's titles written when the model's rename reaches the app: the call must not run while the sync sits between its re-read and its write
    let writtenWhenRenamed = -1
    const d = await desktop($, on, 'Kofi', 'Kofi', d => {
      on('tool.call', { tool: SET_TITLE }, () => {
        writtenWhenRenamed = d.world.appSession.set.length
        d.world.appSession.title = KOFI_TITLE
        return { result: {}, text: 'Renamed.', isError: false } as any
      })
    })
    const app = d.world.appSession
    const writtenBefore = app.set.length
    app.setDelayMs = 10
    let renamed: Promise<unknown> = Promise.resolve()
    // reads: the sync's first, then its re-read; the model's call is made right after the re-read answered
    app.afterRead.push(
      () => {},
      () => {
        renamed = $.tool.call(renameCall(KOFI_TITLE))
      },
    )
    const started = $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.advance(30)
    await started
    await renamed
    app.setDelayMs = 0
    await d.clock.advance(30)
    await d.clock.settle()
    expect(writtenWhenRenamed).toBe(writtenBefore + 1)
    expect(app.title).toBe(`${BUILD}${KOFI_TITLE}`)
  })

  test("the plugin's naming rename landing between a sync's read and its write is kept too: two writers never straddle each other", async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    const app = d.world.appSession
    let connected: Promise<unknown> = Promise.resolve()
    app.afterRead.push(
      () => {},
      () => {
        connected = $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
      },
    )
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await connected
    await d.clock.settle()
    expect(app.title).toBe(`${BUILD}${NEEDED.title}`)
  })

  test('the title a later sign-in sends to session_connect is the latest one, never the name from before the rename', async ($, on) => {
    const d = await desktop($, on, 'Kofi', 'Kofi', () => on('classic.SessionStart', () => ({}) as any), { signedOut: 'signed-out' })
    d.world.appSession.title = KOFI_TITLE
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    // an older title arrives with a new conversation's start event: the app's title, kept by the sync, is the later one
    await $.classic.SessionStart({ source: 'startup', session_title: 'Kofi' } as any)
    await d.clock.settle()
    d.world.signIn.answer = { text: JSON.stringify({ state: 'denied' }) }
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    const sent = d.world.signIn.calls.map((c: any) => c.title)
    expect(sent.length).toBeGreaterThan(0)
    // a signed-out session holds no team agent, so the agent name is dropped from the title it sends (sessionTitle); the rename itself is kept
    for (const t of sent) expect(t).toBe(KOFI_TITLE.replace('Kofi: ', ''))
  })
})

describe('a connect answer whose naming is needed (CP-93)', () => {
  test('on a desktop session the plugin sets the exact marked title, connects again with that title, and tells the model not to rename', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}${NEEDED.title}`)
    expect(connectCalls(d).filter((c: any) => c.args.title !== undefined).map((c: any) => c.args)).toEqual([{ target: 'DX-7061', title: NEEDED.title }])
    expect(JSON.stringify(ran)).toContain(NOT_RENAME)
  })

  // DEC-728: a launched session's first session_connect (target, no token: it signs in by its grant, DX-7586) signs the session in and connects it in one call, so the plugin's view still reads
  // signed out when the naming runs; the agent name 50 Arms gave must survive that.
  test("a session signed in by this same connect (a launched session's grant) keeps the agent name in 50 Arms' exact title", async ($, on) => {
    let d: any
    d = await desktop(
      $,
      on,
      'Dunnock',
      OLD_TITLE,
      () =>
        on('tool.call', { tool: CONNECT }, () => {
          d.world.signedOut = null
          return cardConnect(NEEDED)
        }),
      { signedOut: 'signed-out' },
    )
    const app = d.world.appSession
    const before = app.set.length
    await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    const written = app.set.slice(before).map((t: string) => unmarkedTitle(t))
    expect(written.length).toBeGreaterThan(0)
    for (const t of written) expect(t).toBe(NEEDED.title)
    expect(unmarkedTitle(app.title)).toBe(NEEDED.title)
  })

  test("the model's connect is served with the thread's real title, so a thread still titled for an older card is renamed whatever title the model passed (CP-219); the call itself goes out as the model sent it (CP-341)", async ($, on) => {
    const STALE = 'Dunnock: DX-9163 Fix delivery batch 182'
    const sent: unknown[] = []
    const asSent: unknown[] = []
    let world: any = null
    const d = await desktop($, on, 'Dunnock', STALE, () =>
      on('tool.call', { tool: CONNECT }, (_$: any, e: any) => {
        asSent.push(e.title)
        const served = servedCall({ world }, e)
        sent.push(served.title)
        return cardConnect(served.title === NEEDED.title ? { status: 'ok' } : NEEDED)
      }),
    )
    world = d.world
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061', title: NEEDED.title } as any)
    await d.clock.settle()
    expect(asSent[0]).toBe(NEEDED.title)
    expect(sent[0]).toBe(STALE)
    expect(d.world.appSession.title).toBe(`${UP}${NEEDED.title}`)
    expect(JSON.stringify(ran)).toContain(NOT_RENAME)
  })

  test('a desktop title that cannot be read serves no title on the model connect, tells the person once, and the connect goes ahead (CP-219)', async ($, on) => {
    const sent: any[] = []
    let world: any = null
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () =>
      on('tool.call', { tool: CONNECT }, (_$: any, e: any) => {
        sent.push(servedCall({ world }, e))
        return cardConnect({ status: 'ok' })
      }),
    )
    world = d.world
    d.world.appSession.title = ''
    await $.tool.call({ tool: CONNECT, target: 'DX-7061', title: 'Wrong claim' } as any)
    await d.clock.settle()
    expect(sent.length).toBe(1)
    expect(sent[0].title).toBeUndefined()
  })

  test('a pickup that connects the session names the thread the same way, with the same note', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: API }, () => pickupAnswer({ status: 'ok' })))
    d.world.cardConnect['DX-7061'] = { naming: NEEDED }
    const ran: any = await $.tool.call(PICKUP)
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}${NEEDED.title}`)
    // the plugin's own connect to the card carries the thread's real title; the answer said needed, so the rename and a second connect follow
    expect(connectCalls(d).filter((c: any) => c.args.title !== undefined).map((c: any) => c.args)).toEqual([{ target: 'DX-7061', title: OLD_TITLE }, { target: 'DX-7061', title: NEEDED.title }])
    expect(JSON.stringify(ran)).toContain(NOT_RENAME)
  })

  test('a pickup that did not connect the session, or whose naming is not needed, names nothing', async ($, on) => {
    let body: any = { connectedByPickup: false, naming: NEEDED }
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => {
      on('tool.call', { tool: API }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body }), isError: false }) as any)
    })
    const app = d.world.appSession
    const before = app.set.length
    await $.tool.call(PICKUP)
    expect(connectCalls(d).filter((c: any) => c.args.title !== undefined)).toEqual([])
    body = { connectedByPickup: true, naming: { status: 'ok', title: NEEDED.title } }
    await $.tool.call(PICKUP)
    await d.clock.settle()
    // a connecting pickup is followed by the plugin's connect with the real title; its answer is ok, so nothing is renamed
    expect(app.set.length).toBe(before)
    expect(connectCalls(d).filter((c: any) => c.args.title !== undefined).map((c: any) => c.args)).toEqual([{ target: 'DX-7061', title: OLD_TITLE }])
  })

  test('a terminal session has no title tool: nothing is set, no second connect is made, the model gets no note', async ($, on) => {
    const d = dashboard(on)
    d.world.appSession.title = OLD_TITLE
    on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED))
    await startSession($, d, 'terminal')
    const before = connectCalls(d).length
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    expect(d.world.appSession.set).toEqual([])
    expect(connectCalls(d).length).toBe(before)
    expect(JSON.stringify(ran)).not.toContain(NOT_RENAME)
  })

  test('a naming that is not needed changes nothing', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect({ status: 'ok', title: NEEDED.title })))
    const before = d.world.appSession.set.length
    await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    expect(d.world.appSession.set.length).toBe(before)
    expect(connectCalls(d).filter((c: any) => c.args.title !== undefined)).toEqual([])
  })

  // CP-390: 50 Arms orders the model no rename once DX-11073 is out, so only the plugin can tell it what is left
  test("a failing rename is toasted, not thrown out of the model's connect, and the model is told to rename the thread and connect again", async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    d.world.appSession.failSet = 'the desktop refused'
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    expect(d.toasts.some((t: string) => t.includes('Setting the thread title failed'))).toBe(true)
    expectToldToRename(ran, 'the desktop refused')
  })

  test('a failing rename after a pickup tells the model the same', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: API }, () => pickupAnswer(NEEDED)))
    d.world.cardConnect['DX-7061'] = { naming: NEEDED }
    d.world.appSession.failSet = 'the desktop refused'
    expectToldToRename(await $.tool.call(PICKUP), 'the desktop refused')
  })

  test("a pickup whose own connect by the plugin fails tells the model to take the title the pickup's answer gave", async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: API }, () => pickupAnswer(NEEDED)))
    d.world.cardConnectRefused['DX-7061'] = 'card_held'
    expectToldToRename(await $.tool.call(PICKUP), 'card_held')
  })

  test("the file beside a desktop session's pickup carries the thread's real title (DX-11073 reads it as: the plugin names this thread)", async ($, on) => {
    let served: any = null
    let world: any = null
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () =>
      on('tool.call', { tool: API }, (_$: any, e: any) => {
        if (isPickupCall(e)) served = servedCall({ world }, e)
        return pickupAnswer({ status: 'ok' })
      }),
    )
    world = d.world
    await $.tool.call(PICKUP)
    expect(served.title).toBe(OLD_TITLE)
  })

  test("the file beside a terminal session's pickup carries no title", async ($, on) => {
    let served: any = null
    const d = dashboard(on)
    d.world.appSession.title = OLD_TITLE
    on('tool.call', { tool: API }, (_$: any, e: any) => {
      if (isPickupCall(e)) served = servedCall(d, e)
      return pickupAnswer({ status: 'ok' })
    })
    await startSession($, d, 'terminal')
    await $.tool.call(PICKUP)
    expect('title' in served).toBe(false)
  })
})

describe("a 50 Arms title that leaves no room for the mark within the desktop app's 200 characters (CP-371)", () => {
  // as 50 Arms cuts a long card title: 200 characters, the last one an ellipsis
  const LONG = `${'Dunnock: DX-7061 '.padEnd(199, 'long card title ')}…`
  const LONG_NEEDED = { status: 'needed', title: LONG }
  const onLongTitle = ($: any, on: any) => desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(LONG_NEEDED)))
  const connect = ($: any) => $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)

  test('the thread is named with its mark in front, cut to the limit', async ($, on) => {
    const d = await onLongTitle($, on)
    await connect($)
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}${LONG.slice(0, 196)}…`)
  })

  test('the model is told the thread is named', async ($, on) => {
    await onLongTitle($, on)
    expect(JSON.stringify(await connect($))).toContain(NOT_RENAME)
  })

  test('the second connect sends 50 Arms the exact title it asked for', async ($, on) => {
    const d = await onLongTitle($, on)
    await connect($)
    await d.clock.settle()
    expect(connectCalls(d).filter((c: any) => c.args.title !== undefined).map((c: any) => c.args)).toEqual([{ target: 'DX-7061', title: LONG }])
  })

  test('a later status change replaces the mark', async ($, on) => {
    const d = await onLongTitle($, on)
    await connect($)
    await d.clock.settle()
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${BUILD}${LONG.slice(0, 196)}…`)
  })

  test("the model's next connect is served with the whole title, so 50 Arms does not ask for the rename again", async ($, on) => {
    const served: unknown[] = []
    let world: any = null
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () =>
      on('tool.call', { tool: CONNECT }, (_$: any, e: any) => {
        const { title } = servedCall({ world }, e)
        served.push(title)
        return cardConnect(title === LONG ? { status: 'ok' } : LONG_NEEDED)
      }),
    )
    world = d.world
    await connect($)
    await d.clock.settle()
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    await connect($)
    expect(served).toEqual([OLD_TITLE, LONG])
  })

  test('a cut never splits an emoji', async () => {
    expect(appTitle(`${'x'.repeat(198)}🟢 tail`)).toBe(`${'x'.repeat(198)}…`)
  })

  test("a person's own title that opens like the remembered one is taken as it stands", async ($, on) => {
    const served: unknown[] = []
    let world: any = null
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () =>
      on('tool.call', { tool: CONNECT }, (_$: any, e: any) => {
        served.push(servedCall({ world }, e).title)
        return cardConnect(served.length === 1 ? LONG_NEEDED : { status: 'ok' })
      }),
    )
    world = d.world
    await connect($)
    await d.clock.settle()
    d.world.appSession.title = `${LONG.slice(0, 40)}…`
    await connect($)
    expect(served[1]).toBe(`${LONG.slice(0, 40)}…`)
  })
})

describe('the title lock (CP-94)', () => {
  // a model rename that is still waiting on the desktop (a person's approval): it holds until `release()`
  const heldRename = (d: any, on: any) => {
    let release = () => {}
    const held = new Promise<void>(resolve => void (release = resolve))
    on('tool.call', { tool: SET_TITLE }, async () => {
      await held
      return { result: {}, text: 'Renamed.', isError: false } as any
    })
    return release
  }

  test("a rename of another session takes no lock and is never remembered as this session's title", async ($, on) => {
    let release = () => {}
    const d = await desktop($, on, 'Kofi', 'Kofi', d => {
      release = heldRename(d, on)
    })
    const app = d.world.appSession
    const other = $.tool.call({ tool: SET_TITLE, session_id: 'local_other-session', title: 'Another thread' } as any)
    await d.clock.settle()
    // the other session's rename is still in flight: a sync of this session must not wait on it
    const before = app.set.length
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(app.set.length).toBeGreaterThan(before)
    expect(app.title).toBe(`${BUILD}Kofi`)
    release()
    await other
    await d.clock.settle()
    // the other session's title was never taken for this session's own
    expect(d.stateWrites.filter((w: any) => w.key === 'title').map((w: any) => w.value)).not.toContain('Another thread')
  })

  test("a rename of this session that never finishes gives the lock up after a bounded wait: the next title write goes on", async ($, on) => {
    let release = () => {}
    const d = await desktop($, on, 'Kofi', 'Kofi', d => {
      release = heldRename(d, on)
    })
    const app = d.world.appSession
    const stuck = $.tool.call(renameCall(KOFI_TITLE))
    await d.clock.settle()
    const before = app.set.length
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    // the sync waits for the stuck rename, as it must while that is within its wait
    expect(app.set.length).toBe(before)
    await d.clock.advance(60_000)
    await d.clock.settle()
    expect(app.set.length).toBeGreaterThan(before)
    expect(app.title).toBe(`${BUILD}Kofi`)
    release()
    await stuck
  })

  test("the title of the model's own rename is remembered: a later sign-in sends it, whatever the app's title says", async ($, on) => {
    // the stand-in rename changes nothing in the app, so only the plugin's own memory of the title can carry it
    const d = await desktop($, on, 'Kofi', 'Kofi', () => on('tool.call', { tool: SET_TITLE }, () => ({ result: {}, text: 'Renamed.', isError: false }) as any), { signedOut: 'signed-out' })
    // the app answers nothing from here on, so no sync can read a title back: the memory of the rename is all the plugin has
    d.world.appSession.unavailable = true
    await $.tool.call(renameCall(KOFI_TITLE))
    await d.clock.settle()
    d.world.signIn.answer = { text: JSON.stringify({ state: 'denied' }) }
    const band = await $.ui.mount({ plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any)
    await band.press({ key: 'sign-in' })
    await d.clock.settle()
    expect(d.world.signIn.calls).toHaveLength(1)
    expect(d.world.signIn.calls[0].title).toBe(KOFI_TITLE)
  })
})

describe("the second naming connect (CP-94)", () => {
  const WHEN_CONNECT_FAILS = { connectFails: true }
  const MISSED = { id: 4411, event: 'comment_added', summary: 'A person asked for the new column' }

  test('a second connect the dashboard refused is told to the model as failed, never as connected again', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)), WHEN_CONNECT_FAILS)
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    const told = JSON.stringify(ran)
    expect(told).toContain(NOT_RENAME)
    expect(told).not.toContain('and connected again with it')
    expect(told).toContain('second connect with that title failed')
    expect(told).toContain('marked events held for this session as received that you never saw')
    expect(d.toasts.some((t: string) => t.includes('Telling 50 Arms the thread title failed'))).toBe(true)
  })

  test('an event the second connect took between the two connects is handed to the model in the note', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    d.world.cardConnect['DX-7061'] = { missedEvents: { events: [MISSED], omitted: 0 } }
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    const told = JSON.stringify(ran)
    expect(told).toContain('and connected again with it')
    expect(told).toContain('A person asked for the new column')
    // a second connect that worked is no failure: nothing is toasted
    expect(d.toasts.some((t: string) => t.includes('Telling 50 Arms the thread title failed'))).toBe(false)
  })

  test('a second connect whose reply file cannot be read is a failed connect: the events it took are unknown, so the note says it failed', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    d.world.connectReplyFile = '/tmp/danx-api/gone.json'
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    const told = JSON.stringify(ran)
    expect(told).toContain('second connect with that title failed')
    expect(told).not.toContain('and connected again with it')
  })

  test('a second connect whose answer carries no events list is a failed connect', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    d.world.cardConnect['DX-7061'] = { missedEvents: null }
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    expect(JSON.stringify(ran)).toContain('second connect with that title failed')
  })

  test('a second connect that took no event adds no events line', async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    d.world.cardConnect['DX-7061'] = { missedEvents: { events: [], omitted: 0 } }
    const ran: any = await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    expect(JSON.stringify(ran)).not.toContain('took these events')
  })

  test("the plugin's first write of the exact title carries the state mark", async ($, on) => {
    const d = await desktop($, on, 'Dunnock', OLD_TITLE, () => on('tool.call', { tool: CONNECT }, () => cardConnect(NEEDED)))
    const app = d.world.appSession
    const before = app.set.length
    await $.tool.call({ tool: CONNECT, target: 'DX-7061' } as any)
    await d.clock.settle()
    const written = app.set.slice(before)
    // the very first write already carries the state mark: a title set with no mark fails here, whatever a later sync would put right
    expect(written[0]).toBe(`${UP}${NEEDED.title}`)
  })
})

describe('the desktop app title follows the view', () => {
  test('a load with cards that need a person shows the waiting mark (no turn runs here); a load with none shows green; a right title is left alone', async ($, on) => {
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    const app = d.world.appSession
    await startSession($, d, 'desktop')
    expect(app.title).toBe(`${WAIT}Tendai: PLAN-23 Agent mode`)
    expect(app.set).toEqual([`${WAIT}Tendai: PLAN-23 Agent mode`])
    await forceRefresh($, d)
    expect(app.set).toHaveLength(1)
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await forceRefresh($, d)
    expect(app.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    expect(app.set).toHaveLength(2)
  })

  test('a failed load (an error answer) drops the Needs You mark and claims no connection either way; the next good load brings it back', async ($, on) => {
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    await startSession($, d, 'desktop')
    d.failList()
    await forceRefresh($, d)
    expect(d.world.appSession.title).toBe('Tendai: PLAN-23 Agent mode')
    d.failList(false)
    await forceRefresh($, d)
    expect(d.world.appSession.title).toBe(`${WAIT}Tendai: PLAN-23 Agent mode`)
  })

  test("the session's own card write re-reads the plan at once: no plan event echoes it, and no turn end is waited for", async ($, on) => {
    const API = 'mcp__plugin_50arms_platform__50arms_api'
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    on('tool.call', { tool: API }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }) as any)
    await startSession($, d, 'desktop')
    expect(d.world.appSession.title).toBe(`${WAIT}Tendai: PLAN-23 Agent mode`)
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await $.tool.call({ tool: API, method: 'GET', path: '/api/issues/DX-1/problems' })
    await d.clock.settle()
    // a read changes nothing, so it reloads nothing
    expect(d.world.appSession.title).toBe(`${WAIT}Tendai: PLAN-23 Agent mode`)
    await $.tool.call({ tool: API, method: 'DELETE', path: '/api/issues/DX-1/problems/7' })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
  })

  test('a terminal session has no app title to set', async ($, on) => {
    const d = dashboard(on)
    await startSession($, d, 'terminal')
    expect(d.world.appSession.set).toEqual([])
  })
})

describe('the pause mark', () => {
  test('the one mark runs red, hand, paused, green, none', async () => {
    expect(sessionTitle(TITLE, paused(0), OFF, WORKING)).toBe(`${PAUSE}${TITLE}`)
    expect(sessionTitle(TITLE, paused(null), OFF, WORKING)).toBe(`${PAUSE}${TITLE}`)
    expect(sessionTitle(TITLE, paused(2), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(TITLE, { ...paused(2), agentBlock: 'agent_not_held' }, OFF, WORKING)).toBe(`${DOWN}${BARE}`)
    expect(sessionTitle(TITLE, { ...paused(0), phase: 'unreachable' }, OFF, WORKING)).toBe(`${DOWN}${TITLE}`)
    expect(sessionTitle(TITLE, on(0), OFF, WORKING)).toBe(`${UP}${TITLE}`)
    expect(sessionTitle(TITLE, { ...EMPTY, phase: 'signed-out', paused: true } as any, OFF, WORKING)).toBe(BARE)
  })

  test('unmarkedTitle strips the pause mark with or without the selector, in any order with the others', async () => {
    expect(unmarkedTitle(`${PAUSE}${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`⏸ ${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`⏸️ 🔴 ✋ ⏸ 🟢 ${TITLE}`)).toBe(TITLE)
    expect(sessionTitle(`${HAND}${PAUSE}${TITLE}`, paused(0), OFF, WORKING)).toBe(`${PAUSE}${TITLE}`)
  })

  test('a pause mark later in the title is the title', async () => {
    expect(sessionTitle(`Say ⏸ ${TITLE}`, on(0), OFF, WORKING)).toBe(`${UP}Say ⏸ ${TITLE}`)
  })

  test('a load shows the mark for an unexpired agent pause; an expired one and a usage-limit pause show none', async ($, on) => {
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    d.world.pause = agentPause(CLOCK_START + 3_600_000)
    await startSession($, d, 'desktop')
    expect(d.world.appSession.title).toBe(`${PAUSE}Tendai: PLAN-23 Agent mode`)
    d.world.pause = agentPause(CLOCK_START - 1000)
    await forceRefresh($, d)
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    d.world.pause = { ...agentPause(CLOCK_START + 3_600_000), limit: 'usage' }
    await forceRefresh($, d)
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
  })

  test('a load shows the mark for an untimed agent pause (until null), which ends only on its event', async ($, on) => {
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    d.world.pause = { ...agentPause(null), waits_on: 'person' }
    await startSession($, d, 'desktop')
    expect(d.world.appSession.title).toBe(`${PAUSE}Tendai: PLAN-23 Agent mode`)
    d.world.pause = null
    await forceRefresh($, d)
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
  })

  test('a pause read that fails or answers no pause field shows no mark and leaves the load ready, with no toast', async ($, on) => {
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    d.world.pause = agentPause(CLOCK_START + 3_600_000)
    await startSession($, d, 'desktop')
    expect(d.world.appSession.title).toBe(`${PAUSE}Tendai: PLAN-23 Agent mode`)
    for (const answer of [{ status: 500, body: { error: 'pause boom' } }, { status: 200, body: {} }]) {
      d.world.reportReplies[`GET ${PAUSE_PATH}`] = answer
      await forceRefresh($, d)
      expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    }
    expect(d.toasts.filter(t => /Plan load failed/.test(t))).toEqual([])
  })

  test("the load's pause read never ends the pause: every one is marked background, and the pause stands across loads", async ($, on) => {
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    d.world.pause = agentPause(CLOCK_START + 3_600_000)
    await startSession($, d, 'desktop')
    await forceRefresh($, d)
    await forceRefresh($, d)
    expect(d.loadPauseReads).toHaveLength(LOADS_AT_START)
    expect(d.reports.filter((r: any) => r.path === PAUSE_PATH)).toHaveLength(2)
    expect(d.unmarked).toEqual([])
  })

  test("the agent's own pause and resume re-read the plan at once, and the load after the pause ended drops the mark", async ($, on) => {
    const API = 'mcp__plugin_50arms_platform__50arms_api'
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    on('tool.call', { tool: API }, () => ({ result: {}, text: JSON.stringify({ ok: true, status: 200, body: {} }), isError: false }) as any)
    await startSession($, d, 'desktop')
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    d.world.pause = agentPause(CLOCK_START + 3_600_000)
    await $.tool.call({ tool: API, method: 'PUT', path: PAUSE_PATH, body: { reason: 'waiting for a build' } })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${PAUSE}Tendai: PLAN-23 Agent mode`)
    d.world.pause = null
    await $.tool.call({ tool: API, method: 'DELETE', path: PAUSE_PATH })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
  })

  test('a pause held for sign-offs and written by its commit call re-reads the plan at the commit, so the mark shows at once', async ($, on) => {
    const API = 'mcp__plugin_50arms_platform__50arms_api'
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    on('tool.call', { tool: API }, (e: any) => {
      const answer = e.path === PAUSE_PATH
        ? { ok: false, status: 428, body: { error: 'behavior_signoffs_required', request_id: 'wr-7' } }
        : { ok: true, status: 200, body: { paused: true, renewed: false, until: null } }
      return { result: {}, text: JSON.stringify(answer), isError: false } as any
    })
    await startSession($, d, 'desktop')
    await $.tool.call({ tool: API, method: 'PUT', path: PAUSE_PATH, body: { reason: 'waiting for an answer', waits_on: 'person' } })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    d.world.pause = { ...agentPause(null), waits_on: 'person' }
    await $.tool.call({ tool: API, method: 'POST', path: '/api/write-requests/wr-7/commit', body: { behavior_rule_signoffs: [] } })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${PAUSE}Tendai: PLAN-23 Agent mode`)
  })
})

describe('the building mark', () => {
  test('the one mark runs red, hand, building, paused, green, none', async () => {
    expect(sessionTitle(TITLE, on(0), OFF, SUBAGENT)).toBe(`${BUILD}${TITLE}`)
    expect(sessionTitle(TITLE, on(null), OFF, SUBAGENT)).toBe(`${BUILD}${TITLE}`)
    expect(sessionTitle(TITLE, paused(0), OFF, SUBAGENT)).toBe(`${BUILD}${TITLE}`)
    expect(sessionTitle(TITLE, paused(0), OFF, WORKING)).toBe(`${PAUSE}${TITLE}`)
    expect(sessionTitle(TITLE, on(2), OFF, SUBAGENT)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(TITLE, { ...on(0), agentBlock: 'agent_not_held' }, OFF, SUBAGENT)).toBe(`${DOWN}${BARE}`)
    expect(sessionTitle(TITLE, { ...on(0), phase: 'unreachable' }, OFF, SUBAGENT)).toBe(`${DOWN}${TITLE}`)
    // a session that never connected carries no mark, sub-agents or not
    expect(sessionTitle(TITLE, { ...EMPTY, phase: 'signed-out' } as any, OFF, SUBAGENT)).toBe(BARE)
  })

  test('unmarkedTitle strips the building mark with or without the selector, in any run with the others', async () => {
    expect(unmarkedTitle(`${BUILD}${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`🔨️ ${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`🔨 ✋ ⏸️ 🔨 🔴 🟢 ${TITLE}`)).toBe(TITLE)
    expect(sessionTitle(`${HAND}${BUILD}${TITLE}`, on(0), OFF, SUBAGENT)).toBe(`${BUILD}${TITLE}`)
    expect(sessionTitle(`Say 🔨 ${TITLE}`, on(0), OFF, WORKING)).toBe(`${UP}Say 🔨 ${TITLE}`)
  })

  test('a sub-agent start shows the mark at once, its stop drops it, two overlapping agents keep it until both stop', async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await startSession($, d, 'desktop')
    const app = d.world.appSession
    expect(app.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    // the title is written at each crossing of 0 / 1 sub-agents, never between
    const writes = async (event: Promise<unknown>) => {
      const before = app.set.length
      await event
      await d.clock.settle()
      return app.set.length - before
    }
    expect(await writes($.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' }))).toBe(1)
    expect(app.title).toBe(`${BUILD}Tendai: PLAN-23 Agent mode`)
    expect(await writes($.classic.SubagentStart({ agent_id: 'b2', agent_type: 'Explore' }))).toBe(0)
    expect(await writes($.classic.SubagentStop({ agent_id: 'a1', agent_type: 'Explore' }))).toBe(0)
    expect(app.title).toBe(`${BUILD}Tendai: PLAN-23 Agent mode`)
    expect(await writes($.classic.SubagentStop({ agent_id: 'b2', agent_type: 'Explore' }))).toBe(1)
    expect(app.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    // one set to build, one to drop: nothing in between wrote the title
    expect(app.set).toEqual([`${UP}Tendai: PLAN-23 Agent mode`, `${BUILD}Tendai: PLAN-23 Agent mode`, `${UP}Tendai: PLAN-23 Agent mode`])
  })

  test("a failed sub-agent raises no stop, but its turn's end drops the mark; a resumed one counts again", async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await startSession($, d, 'desktop')
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${BUILD}Tendai: PLAN-23 Agent mode`)
    await $.turn.complete({ ...TURN, reason: 'error', agentId: 'a1' })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${BUILD}Tendai: PLAN-23 Agent mode`)
  })

  test('a start with no readable id counts nothing, and a stop of an agent never started changes nothing', async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await startSession($, d, 'desktop')
    const before = d.world.appSession.set.length
    await $.classic.SubagentStart({ agent_type: 'Explore' } as any)
    await $.classic.SubagentStop({ agent_id: 'never', agent_type: 'Explore' })
    await d.clock.settle()
    expect(d.world.appSession.set).toHaveLength(before)
  })

  test('the same agent started twice and stopped once is no longer running: the mark drops', async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await startSession($, d, 'desktop')
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    await $.classic.SubagentStop({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(d.world.appSession.title).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
  })

  test("a title event keeps the mark while a sub-agent runs, and a new conversation's title carries none of the old one's sub-agents", async ($, on) => {
    answerReportEvents(on)
    on('classic.SessionStart', () => ({}) as any)
    on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await startSession($, d, 'desktop')
    const titleOf = async () => ((await $.classic.SessionStart({ source: 'startup', session_title: 'Tendai: PLAN-23 Agent mode' } as any)) as any).sessionTitle
    expect(await titleOf()).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(await titleOf()).toBe(`${BUILD}Tendai: PLAN-23 Agent mode`)
    await $.session.end({ reason: 'clear', sessionId: 'sess-own' } as any)
    await d.clock.settle()
    expect(await titleOf()).toBe(`${UP}Tendai: PLAN-23 Agent mode`)
  })
})

describe('the waiting mark', () => {
  test('shows instead of the hand only while nothing of the session runs: no turn, no sub-agent', async () => {
    expect(sessionTitle(TITLE, on(2), OFF, IDLE_NOW)).toBe(`${WAIT}${TITLE}`)
    expect(sessionTitle(TITLE, paused(2), OFF, IDLE_NOW)).toBe(`${WAIT}${TITLE}`)
    expect(sessionTitle(TITLE, on(2), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(TITLE, on(2), OFF, { subAgents: true, turnRunning: false, slotRefused: false })).toBe(`${HAND}${TITLE}`)
    // with nothing waiting on a person, an idle session keeps its other marks
    expect(sessionTitle(TITLE, on(0), OFF, IDLE_NOW)).toBe(`${UP}${TITLE}`)
    expect(sessionTitle(TITLE, paused(0), OFF, IDLE_NOW)).toBe(`${PAUSE}${TITLE}`)
    // red still outranks it, and a failed load hides Needs You
    expect(sessionTitle(TITLE, { ...on(2), agentBlock: 'agent_not_held' }, OFF, IDLE_NOW)).toBe(`${DOWN}${BARE}`)
    expect(sessionTitle(TITLE, { ...on(2), phase: 'unreachable' }, OFF, IDLE_NOW)).toBe(`${DOWN}${TITLE}`)
  })

  test('unmarkedTitle strips the waiting mark with or without the selector, in any run with the others', async () => {
    expect(unmarkedTitle(`${WAIT}${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`⚠ ${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`⚠️ ✋ 🔨 ⚠ 🟢 ${TITLE}`)).toBe(TITLE)
    expect(sessionTitle(`${WAIT}${TITLE}`, on(1), OFF, WORKING)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(`Say ⚠️ ${TITLE}`, on(0), OFF, WORKING)).toBe(`${UP}Say ⚠️ ${TITLE}`)
  })

  test("the main loop's turn start brings the hand back and its end the waiting mark, syncing only while Needs You is shown", async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    await startSession($, d, 'desktop')
    const app = d.world.appSession
    // the default world has a card waiting on a person and no turn has started: the session waits on them
    expect(app.title.startsWith(WAIT)).toBe(true)
    const writes = async (event: Promise<unknown>) => {
      const before = app.set.length
      await event
      await d.clock.settle()
      return app.set.length - before
    }
    expect(await writes($.turn.start({ turnId: 't1' } as any))).toBe(1)
    expect(app.title.startsWith(HAND)).toBe(true)
    await $.turn.complete(TURN)
    await d.clock.settle()
    expect(app.title.startsWith(WAIT)).toBe(true)
    // a sub-agent left running after the turn keeps the hand: the session is still at work
    await $.turn.start({ turnId: 't2' } as any)
    await $.classic.SubagentStart({ agent_id: 'a1', agent_type: 'Explore' })
    await $.turn.complete({ ...TURN, turnId: 't2' })
    await d.clock.settle()
    expect(app.title.startsWith(HAND)).toBe(true)
    await $.classic.SubagentStop({ agent_id: 'a1', agent_type: 'Explore' })
    await d.clock.settle()
    expect(app.title.startsWith(WAIT)).toBe(true)
    // with nothing waiting on a person a turn start writes no title
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    await forceRefresh($, d)
    expect(await writes($.turn.start({ turnId: 't3' } as any))).toBe(0)
  })
})

describe('the hourglass mark', () => {
  const HOURGLASS = HOURGLASS_TITLE_MARK
  // the session's last sub-agent spawn was refused by usage pacing: the title's slot-refused state (pacing-line)
  const REFUSED = { subAgents: false, turnRunning: true, slotRefused: true }
  const REFUSED_IDLE = { subAgents: false, turnRunning: false, slotRefused: true }
  const REFUSED_SUBAGENT = { subAgents: true, turnRunning: true, slotRefused: true }
  // a pause the dashboard says waits on usage pacing (`waits_on`, read with the pause)
  const pacingPaused = (needsYou: number | null) => ({ ...paused(needsYou), pausedWaitsOn: 'pacing' }) as any

  test('a connected session whose spawn was refused shows the hourglass in place of green', async () => {
    expect(sessionTitle(TITLE, on(0), OFF, REFUSED)).toBe(`${HOURGLASS}${TITLE}`)
    expect(sessionTitle(TITLE, on(0), OFF, REFUSED_IDLE)).toBe(`${HOURGLASS}${TITLE}`)
  })

  test('a pause that waits on pacing shows the hourglass in place of the pause mark; another pause keeps the pause mark', async () => {
    expect(sessionTitle(TITLE, pacingPaused(0), OFF, WORKING)).toBe(`${HOURGLASS}${TITLE}`)
    expect(sessionTitle(TITLE, { ...paused(0), pausedWaitsOn: 'person' }, OFF, WORKING)).toBe(`${PAUSE}${TITLE}`)
    expect(sessionTitle(TITLE, { ...paused(0), pausedWaitsOn: null }, OFF, WORKING)).toBe(`${PAUSE}${TITLE}`)
  })

  test('the hammer, the hand, the waiting mark and red keep their place ahead of the hourglass', async () => {
    expect(sessionTitle(TITLE, on(0), OFF, REFUSED_SUBAGENT)).toBe(`${BUILD}${TITLE}`)
    expect(sessionTitle(TITLE, pacingPaused(0), OFF, REFUSED_SUBAGENT)).toBe(`${BUILD}${TITLE}`)
    expect(sessionTitle(TITLE, on(2), OFF, REFUSED)).toBe(`${HAND}${TITLE}`)
    expect(sessionTitle(TITLE, on(2), OFF, REFUSED_IDLE)).toBe(`${WAIT}${TITLE}`)
    expect(sessionTitle(TITLE, { ...on(0), agentBlock: 'agent_not_held' }, OFF, REFUSED)).toBe(`${DOWN}${BARE}`)
  })

  test('a session that never connected carries no hourglass, refused or not', async () => {
    expect(sessionTitle(TITLE, { ...EMPTY, phase: 'signed-out' } as any, OFF, REFUSED)).toBe(BARE)
  })

  test('unmarkedTitle strips the hourglass with or without the selector, in any run with the others', async () => {
    expect(unmarkedTitle(`${HOURGLASS}${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`⏳ ${TITLE}`)).toBe(TITLE)
    expect(unmarkedTitle(`⏳️ 🔨 ⏳ 🟢 ${TITLE}`)).toBe(TITLE)
    expect(sessionTitle(`${HOURGLASS}${TITLE}`, on(0), OFF, WORKING)).toBe(`${UP}${TITLE}`)
    expect(sessionTitle(`Say ⏳ ${TITLE}`, on(0), OFF, WORKING)).toBe(`${UP}Say ⏳ ${TITLE}`)
  })

  test('a load of a session paused on pacing shows the hourglass from the pause read', async ($, on) => {
    const d = dashboard(on)
    d.world.agent = { id: 9, name: 'Tendai', avatar_url: null }
    for (const c of d.world.cards) for (const p of c.problems) p.open = false
    d.world.pause = { ...agentPause(CLOCK_START + 3_600_000), waits_on: 'pacing' }
    await startSession($, d, 'desktop')
    expect(d.world.appSession.title).toBe(`${HOURGLASS}Tendai: PLAN-23 Agent mode`)
    d.world.pause = { ...agentPause(CLOCK_START + 3_600_000), waits_on: 'person' }
    await forceRefresh($, d)
    expect(d.world.appSession.title).toBe(`${PAUSE}Tendai: PLAN-23 Agent mode`)
  })
})
