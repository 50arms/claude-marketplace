import "./run-tests-with-npm-test.generated"
// DX-4435 (parent DX-4432): the model's `request_permission` (dashboard MCP, DX-4434) answers at once with an approval URL and
// confirm code. DX-4630: the plugin opens no page; it draws the link and the code in the band, which counts the requests
// still open and links the newest one's page with its code, and a request leaves the count when it is decided or expires.
import { describe, expect } from 'claude-code/testing'

import { PERMISSION_POLL_MS } from '../hooks/plan/config'
import { claimStatus, permissionRequestOf, refusalPermissionRequestOf } from '../hooks/plan/permission'
import { test, SURFACES, answerEngineClear, browserCalls, dashboard, engineClears, linksOf, startSession } from './plan-kit'
import { RELAY_MARKER } from '../hooks/relay/config'

const URL_A = 'https://50arms.example/connect/aaaa'
const URL_B = 'https://50arms.example/connect/bbbb'
// the MCP's answer as it is today, `expiresAt` included (the plugin does not read it)
const answer = (state: string, url: string, code: string) =>
  JSON.stringify({ state, approvalUrl: url, confirmCode: code, expiresAt: '2026-10-03T08:10:00.000Z', instruction: 'Show the code.' })
const TOOL = 'mcp__plugin_50arms_platform__request_permission'
const CALL = (permissions: string[]) => ({ tool: TOOL, permissions, reason: 'to read members' }) as any
const BAND = { plugin: '50arms', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false } } as any
// a minute past the 10 minutes a request once stayed open
const PAST_OLD_WINDOW_MS = 11 * 60_000
// the band's permission link label, or undefined when none is drawn
const permissionLabel = (links: { key: string | undefined; label: string }[]) => links.find(l => l.key === 'open-permission')?.label
const claims = (d: any) => d.api.filter((a: any) => /\/claim$/.test(a.path))

// DX-4625: a decision reaches an IDLE session as a submitted prompt (the plan event bridge's own delivery, relay/delivery.ts), which wakes it
const promptsOf = (d: any): string[] => d.relay.delivered.map((x: { text: string }) => x.text)

function answering(on: any, texts: string[]) {
  let i = 0
  on('tool.call', { tool: TOOL }, () => ({ result: {}, text: texts[Math.min(i++, texts.length - 1)], isError: false }) as any)
}

describe('permissionRequestOf', () => {
  test('reads a required or pending answer with the permissions asked for; anything else is null', () => {
    const want = { url: URL_A, code: 'CODE1', publicId: 'aaaa', permissions: ['team.members.view'] }
    expect(permissionRequestOf(answer('approval_required', URL_A, 'CODE1'), ['team.members.view'])).toEqual(want)
    expect(permissionRequestOf(answer('approval_pending', URL_A, 'CODE1'), ['team.members.view'])).toEqual(want)
    expect(permissionRequestOf(answer('approval_required', URL_A, 'CODE1'), undefined)?.permissions).toEqual([])
    // DX-4530: a request has no expiry clock (it is open until the requesting session ends), so the answer's expiry is not read
    expect(permissionRequestOf(JSON.stringify({ state: 'approval_required', approvalUrl: URL_A, confirmCode: 'CODE1', instruction: 'Show the code.' }), [])).toEqual({ ...want, permissions: [] })
    expect(permissionRequestOf(JSON.stringify({ ok: false, status: 400, body: { error: 'already_held' } }), [])).toBeNull()
    expect(permissionRequestOf('Not signed in to the 50 Arms dashboard.', [])).toBeNull()
    expect(permissionRequestOf(undefined, [])).toBeNull()
  })

  // DX-4625 (moved from DX-4435): an answer with no confirm code is not a request; it reads as null and never throws
  test('an approval answer with no confirmCode is null, without throwing', () => {
    const noCode = (extra: object = {}) => JSON.stringify({ state: 'approval_required', approvalUrl: URL_A, instruction: 'Show the code.', ...extra })
    expect(() => permissionRequestOf(noCode(), ['team.members.view'])).not.toThrow()
    expect(permissionRequestOf(noCode(), ['team.members.view'])).toBeNull()
    expect(permissionRequestOf(noCode({ confirmCode: '' }), ['team.members.view'])).toBeNull()
    expect(permissionRequestOf(noCode({ confirmCode: 7 }), ['team.members.view'])).toBeNull()
  })
})

describe('claimStatus', () => {
  test('answers the decision the claim route gives, with the permissions granted', () => {
    expect(claimStatus({ status: 'pending', granted: null })).toEqual({ kind: 'pending' })
    expect(claimStatus({ status: 'approved', granted: ['team.members.view'], refused_call: null })).toEqual({ kind: 'granted', granted: ['team.members.view'], refusedCall: null })
    expect(claimStatus({ status: 'claimed', granted: ['boards.view'], refused_call: { method: 'GET', path: '/api/repos' } })).toEqual({ kind: 'granted', granted: ['boards.view'], refusedCall: 'GET /api/repos' })
    expect(claimStatus({ status: 'denied', granted: null })).toEqual({ kind: 'denied', refusedCall: null })
    expect(claimStatus({ status: 'expired', granted: null })).toEqual({ kind: 'expired' })
  })

  test('an approval that grants nothing by name but names its call is that guarded call approved', () => {
    const call = { method: 'PUT', path: '/api/account/password' }
    expect(claimStatus({ status: 'approved', granted: null, refused_call: call })).toEqual({ kind: 'call-approved', refusedCall: 'PUT /api/account/password' })
  })

  test('anything it cannot read is unknown: a strange status, or an approval that names neither a grant nor a call', () => {
    expect(claimStatus({ status: 'maybe' })).toEqual({ kind: 'unknown' })
    expect(claimStatus({ status: 'approved', granted: null })).toEqual({ kind: 'unknown' })
    expect(claimStatus({ status: 'approved', granted: ['ok', 3] })).toEqual({ kind: 'unknown' })
    expect(claimStatus(null)).toEqual({ kind: 'unknown' })
    expect(claimStatus('approved')).toEqual({ kind: 'unknown' })
  })
})

describe('request_permission', () => {
  test('toasts nothing, opens no page, draws the link and code in the band, and tells the model so', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1'), answer('approval_pending', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    const band = await $.ui.mount(BAND)
    d.calls.length = 0
    d.toasts.length = 0
    const ran = await $.tool.call(CALL(['team.members.view', 'boards.view']))
    await d.clock.settle()
    expect(browserCalls(d)).toEqual([])
    expect(d.toasts).toEqual([])
    expect((await linksOf(band)).map(l => l.href)).toContain(URL_A)
    expect((await band.findAll({ type: 'Text' })).map((t: any) => t.text)).toContain('code CODE1')
    const note = ran.context.filter((c: string) => c.includes('approval link'))
    expect(note).toHaveLength(1)
    expect(note[0]).toContain('Do not open the link yourself')
    expect(note[0]).toContain('in the band')
    expect(note[0]).not.toContain('notification')
    await $.tool.call(CALL(['team.members.view', 'boards.view']))
    await d.clock.settle()
    expect(browserCalls(d)).toEqual([])
  })

  test('a refusal opens nothing and counts nothing', async ($, on) => {
    const d = dashboard(on)
    answering(on, [JSON.stringify({ ok: false, status: 400, body: { error: 'already_held' } })])
    await startSession($, d, 'desktop')
    d.calls.length = 0
    await $.tool.call(CALL(['team.members.view']))
    await d.clock.settle()
    expect(browserCalls(d)).toEqual([])
    const band = await $.ui.mount(BAND)
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
  })

  for (const surface of SURFACES) {
    test(`on ${surface} the band counts the open requests and its link goes to the newest one, with its code beside it`, async ($, on) => {
      const d = dashboard(on)
      answering(on, [answer('approval_required', URL_A, 'CODE1'), answer('approval_required', URL_B, 'CODE2')])
      await startSession($, d, surface)
      const band = await $.ui.mount({ ...BAND, surface })
      expect(await band.find({ key: 'open-permission' })).toBeUndefined()
      await $.tool.call(CALL(['team.members.view']))
      expect(permissionLabel(await linksOf(band))).toBe('⚠ 1 permission request')
      await $.tool.call(CALL(['boards.view']))
      await d.clock.settle()
      expect(permissionLabel(await linksOf(band))).toBe('⚠ 2 permission requests')
      const link = (await linksOf(band)).find(l => l.key === 'open-permission')
      expect(link?.href).toBe(URL_B)
      expect(await band.find({ type: 'Button', key: 'open-permission' })).toBeUndefined()
      expect(await band.findAll({ type: 'Link' })).toEqual([])
      expect((await band.findAll({ type: 'Text' })).map((t: any) => t.text)).toContain('code CODE2')
      expect(browserCalls(d)).toEqual([])
    })
  }

  for (const status of ['approved', 'claimed', 'denied', 'expired', 'notFound'] as const) {
    test(`a request the claim route says is ${status} leaves the band at the next refresh`, async ($, on) => {
      const d = dashboard(on)
      answering(on, [answer('approval_required', URL_A, 'CODE1')])
      await startSession($, d, 'desktop')
      const band = await $.ui.mount(BAND)
      await $.tool.call(CALL(['team.members.view']))
      await d.clock.advance(60_000)
      await d.clock.settle()
      expect(claims(d).length).toBeGreaterThan(0)
      expect(await band.find({ key: 'open-permission' })).toBeDefined()
      d.world.permissionClaim = status
      await d.clock.advance(60_000)
      await d.clock.settle()
      expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    })
  }

  // DX-4530: a request has no expiry clock: it waits for the person until the requesting session ends
  test('a request still pending is kept past the old 10-minute window, and the model is told nothing', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    const band = await $.ui.mount(BAND)
    await $.tool.call(CALL(['team.members.view']))
    await d.clock.settle()
    const before = claims(d).length
    // CP-414: only the wall clock moves past the window. Advancing the clock through it fires every timer on the way, real time that
    // times the test out on a busy machine. The one poll after it is the poll that would drop a request judged too old.
    d.suspend(PAST_OLD_WINDOW_MS)
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(claims(d).length).toBeGreaterThan(before)
    expect(await band.find({ key: 'open-permission' })).toBeDefined()
    expect(promptsOf(d)).toEqual([])
  })

  test('asking again for a request already open keeps one request in the band', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1'), answer('approval_pending', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    const band = await $.ui.mount(BAND)
    await $.tool.call(CALL(['team.members.view']))
    await $.tool.call(CALL(['team.members.view']))
    expect(permissionLabel(await linksOf(band))).toBe('⚠ 1 permission request')
  })

  test('a session that lost its key drops its requests at the next refresh', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    const band = await $.ui.mount(BAND)
    await $.tool.call(CALL(['team.members.view']))
    expect(await band.find({ key: 'open-permission' })).toBeDefined()
    d.world.signedOut = 'revoked'
    await d.clock.advance(60_000)
    await d.clock.settle()
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
  })

  test('a claim that fails for another reason keeps the request, to be asked again', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    const band = await $.ui.mount(BAND)
    await $.tool.call(CALL(['team.members.view']))
    d.world.permissionClaim = 'boom'
    await d.clock.advance(60_000)
    await d.clock.settle()
    expect(claims(d).length).toBeGreaterThan(0)
    expect(await band.find({ key: 'open-permission' })).toBeDefined()
  })

  test('with no request nothing is claimed', async ($, on) => {
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    await d.clock.advance(120_000)
    await d.clock.settle()
    expect(claims(d)).toHaveLength(0)
  })

  // DX-4530: the poll runs every PERMISSION_POLL_MS while a request is open, and stops once none is
  test('an open request is claimed on the fast poll, and claiming stops once it is decided', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    await $.tool.call(CALL(['team.members.view']))
    await d.clock.settle()
    const before = claims(d).length
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(claims(d).length).toBeGreaterThan(before)
    d.world.permissionClaim = 'approved'
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    const decided = claims(d).length
    await d.clock.advance(180_000)
    await d.clock.settle()
    expect(claims(d)).toHaveLength(decided)
  })

  test('a session start (a reload, or a new process) resumes the fast poll for a request still open', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    await $.tool.call(CALL(['team.members.view']))
    await startSession($, d, 'desktop')
    const before = claims(d).length
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(claims(d).length).toBeGreaterThan(before)
    d.world.permissionClaim = 'approved'
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    // one poll, not two stacked ones: told once
    expect(promptsOf(d)).toHaveLength(1)
  })
})

// DX-4530: the requesting session is told the decision once, in its chat (the MCP only frees its slot, DX-4435 comment 10745)
describe('the model is told the decision', () => {
  async function decide($: any, on: any, set: (d: any) => void, asked = ['team.members.view']) {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1'), answer('approval_pending', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    const band = await $.ui.mount(BAND)
    await $.tool.call(CALL(asked))
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(promptsOf(d)).toEqual([])
    set(d)
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    return { d, band }
  }

  for (const status of ['approved', 'claimed'] as const) {
    test(`${status}: told once which permissions were granted and to retry the refused call`, async ($, on) => {
      const { d, band } = await decide($, on, d => void (d.world.permissionClaim = status))
      expect(await band.find({ key: 'open-permission' })).toBeUndefined()
      const told = promptsOf(d)
      expect(told).toHaveLength(1)
      expect(told[0]).toContain('CODE1')
      expect(told[0]).toContain('granted team.members.view')
      expect(told[0]).toMatch(/[Rr]etry the call/)
      expect(told[0]).not.toContain('Not granted')
      // later polls and refreshes tell nothing more
      await d.clock.advance(180_000)
      await d.clock.settle()
      expect(promptsOf(d)).toHaveLength(1)
    })
  }

  // DX-4625: an idle agent is woken by the decision itself (a submitted prompt through the plan event bridge's delivery), so the
  // person types nothing; a grant tells it to retry, a denial tells it not to
  test('an idle session is woken by a prompt carrying the decision, in the bridge format', async ($, on) => {
    const { d } = await decide($, on, d => void (d.world.permissionClaim = 'approved'))
    expect(promptsOf(d)).toHaveLength(1)
    expect(promptsOf(d)[0].startsWith(RELAY_MARKER)).toBe(true)
    expect(d.relay.told).toEqual([])
  })

  test('a turn in flight gets a prompt, never a note (a decision is not urgent: DX-4721)', async ($, on) => {
    const d = dashboard(on)
    answering(on, [answer('approval_required', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    await $.tool.call(CALL(['team.members.view']))
    await $.turn.start({ turnId: 't1' } as any)
    d.world.permissionClaim = 'approved'
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(promptsOf(d)).toHaveLength(1)
    expect(promptsOf(d)[0]).toContain('granted team.members.view')
    expect(d.relay.told).toEqual([])
  })

  test('a grant of part of what was asked names what was not granted', async ($, on) => {
    const { d } = await decide($, on, d => {
      d.world.permissionClaim = 'approved'
      d.world.permissionGranted = ['boards.view']
    }, ['team.members.view', 'boards.view'])
    const told = promptsOf(d)
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('granted boards.view')
    expect(told[0]).toContain('Not granted: team.members.view')
  })

  test('denied: told once that the person denied it', async ($, on) => {
    const { d, band } = await decide($, on, d => void (d.world.permissionClaim = 'denied'))
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    const told = promptsOf(d)
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('CODE1')
    expect(told[0]).toContain('denied')
    expect(told[0]).toContain('team.members.view')
    expect(told[0]).not.toMatch(/[Rr]etry the call/)
  })

  for (const [name, set] of [
    ['expired', (d: any) => void (d.world.permissionClaim = 'expired')],
    // a request the dashboard no longer knows (another key now, or gone): the same as expired
    ['not found', (d: any) => void (d.world.permissionClaim = 'notFound')],
    // the key lapsed while the request waited: the session ended
    ['the key lapsed', (d: any) => void (d.world.signedOut = 'lapsed')],
  ] as const) {
    test(`${name}: told once the session ended, to reconnect it and request the permission again`, async ($, on) => {
      const { d, band } = await decide($, on, set)
      expect(await band.find({ key: 'open-permission' })).toBeUndefined()
      const told = promptsOf(d)
      expect(told).toHaveLength(1)
      expect(told[0]).toContain('CODE1')
      expect(told[0]).toContain('expired')
      expect(told[0]).toContain('session_connect')
      expect(told[0]).toContain('request_permission again for team.members.view')
    })
  }

  test('a key a person revoked drops the request and tells nothing: the session must stop, not ask again', async ($, on) => {
    const { d, band } = await decide($, on, d => void (d.world.signedOut = 'revoked'))
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    expect(promptsOf(d)).toEqual([])
  })

  test('a claim that fails for another reason tells nothing and keeps the request', async ($, on) => {
    const { d, band } = await decide($, on, d => void (d.world.permissionClaim = 'boom'))
    expect(await band.find({ key: 'open-permission' })).toBeDefined()
    expect(promptsOf(d)).toEqual([])
  })

  test('a request told once is never told again, even when it comes back into the list', async ($, on) => {
    const { d, band } = await decide($, on, d => void (d.world.permissionClaim = 'approved'))
    expect(promptsOf(d)).toHaveLength(1)
    // the same request back in the list (the model asked again and was answered the same request): its next claim says claimed
    await $.tool.call(CALL(['team.members.view']))
    expect(await band.find({ key: 'open-permission' })).toBeDefined()
    d.world.permissionClaim = 'claimed'
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    expect(promptsOf(d)).toHaveLength(1)
  })
})

// CP-333: a request belongs to the conversation that opened it; a /clear starts another one in the same session, which carries the open requests
describe('a decision that lands after a /clear', () => {
  async function askedThenCleared($: any, on: any) {
    answerEngineClear(on)
    const d = dashboard(on, { stateSteps: true })
    answering(on, [answer('approval_required', URL_A, 'CODE1'), answer('approval_pending', URL_A, 'CODE1')])
    await startSession($, d, 'desktop')
    await $.tool.call(CALL(['team.members.view']))
    await d.clock.settle()
    await engineClears($, d)
    return d
  }
  const decided = async (d: any, status: string) => {
    d.world.permissionClaim = status
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
  }
  const toldOfRequest = (d: any) => promptsOf(d).filter(t => t.includes('CODE1'))

  test('the request stays on the band and is claimed until decided, then leaves it, and the new conversation is told nothing', async ($, on) => {
    const d = await askedThenCleared($, on)
    const band = await $.ui.mount(BAND)
    const before = claims(d).length
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(claims(d).length).toBeGreaterThan(before)
    expect(permissionLabel(await linksOf(band))).toBe('⚠ 1 permission request')
    await decided(d, 'approved')
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    expect(toldOfRequest(d)).toEqual([])
  })

  test('a new conversation that asked for the same request itself is told its decision', async ($, on) => {
    const d = await askedThenCleared($, on)
    await $.tool.call(CALL(['team.members.view']))
    await decided(d, 'approved')
    expect(toldOfRequest(d)).toHaveLength(1)
  })
})

// a call the model made that the dashboard refused for permissions a person could grant opens a permission request by itself and names it in the refusal;
// the plugin watches it like one the model asked for, and a grant tells the model which call it was (nothing makes the call again)
const API = 'mcp__plugin_50arms_platform__50arms_api'
const REFUSAL = (granted = false) => ({
  error: 'forbidden',
  permission: 'boards.view',
  permission_request: { publicId: 'aaaa', approvalUrl: URL_A, confirmCode: 'CODE1', permissions: ['boards.view'], granted },
})

describe('refusalPermissionRequestOf', () => {
  test('reads the request a refusal names, and nothing from a body without one or one granted as it opened', () => {
    expect(refusalPermissionRequestOf(REFUSAL())).toEqual({ url: URL_A, code: 'CODE1', publicId: 'aaaa', permissions: ['boards.view'] })
    expect(refusalPermissionRequestOf(REFUSAL(true))).toBeNull()
    expect(refusalPermissionRequestOf({ error: 'forbidden', permission: 'boards.view' })).toBeNull()
    expect(refusalPermissionRequestOf({ permission_request: { publicId: 'aaaa', approvalUrl: URL_A } })).toBeNull()
    expect(refusalPermissionRequestOf(undefined)).toBeNull()
  })
})

describe('a request a refused call opened', () => {
  async function refuse($: any, on: any, body: unknown = REFUSAL()) {
    const d = dashboard(on)
    // the model's own call, as the dashboard MCP answers a 403 (a normal result whose envelope is not ok)
    on('tool.call', { tool: API }, () => ({ result: {}, text: JSON.stringify({ ok: false, status: 403, body }), isError: false }) as any)
    await startSession($, d, 'desktop')
    const band = await $.ui.mount(BAND)
    const ran = await $.tool.call({ tool: API, method: 'GET', path: '/api/repos' } as any)
    await d.clock.settle()
    return { d, band, ran }
  }

  test('the band shows it once, even when a second refusal names the same request, and the model is told the band has it', async ($, on) => {
    const { d, band, ran } = await refuse($, on)
    expect(permissionLabel(await linksOf(band))).toBe('⚠ 1 permission request')
    expect((await band.findAll({ type: 'Text' })).map((t: any) => t.text)).toContain('code CODE1')
    expect(ran.context.filter((c: string) => c.includes('approval link'))).toHaveLength(1)
    await $.tool.call({ tool: API, method: 'GET', path: '/api/repos' } as any)
    await d.clock.settle()
    expect(permissionLabel(await linksOf(band))).toBe('⚠ 1 permission request')
  })

  test('a request granted as it opened is not watched', async ($, on) => {
    const { d, band } = await refuse($, on, REFUSAL(true))
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(claims(d)).toHaveLength(0)
  })

  test('a grant tells the model once, naming the refused call', async ($, on) => {
    const { d, band } = await refuse($, on)
    d.world.permissionClaim = 'approved'
    d.world.permissionGranted = ['boards.view']
    d.world.permissionRefusedCall = { method: 'GET', path: '/api/repos' }
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    const told = promptsOf(d)
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('your refused call GET /api/repos opened')
    expect(told[0]).toContain('granted boards.view')
    expect(told[0]).not.toContain('Not granted')
  })

  test('a grant of part of what was asked names the call and what was not granted', async ($, on) => {
    const { d } = await refuse($, on, { ...REFUSAL(), permission_request: { ...REFUSAL().permission_request, permissions: ['boards.view', 'team.members.view'] } })
    d.world.permissionClaim = 'approved'
    d.world.permissionGranted = ['boards.view']
    d.world.permissionRefusedCall = { method: 'GET', path: '/api/repos' }
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    const told = promptsOf(d)
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('your refused call GET /api/repos opened')
    expect(told[0]).toContain('Not granted: team.members.view')
  })

  // an account, security, credential or approval action only a person may do: the refusal's request names no permission, and the claim answers the call alone
  const GUARDED = { error: 'person_only', permission_request: { publicId: 'aaaa', approvalUrl: URL_A, confirmCode: 'CODE1', permissions: [], granted: false } }
  const decideGuarded = async (d: any, status: string) => {
    d.world.permissionClaim = status
    d.world.permissionGranted = null
    d.world.permissionRefusedCall = { method: 'PUT', path: '/api/account/password' }
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
  }

  for (const status of ['approved', 'claimed']) {
    test(`a guarded call ${status}: the model is told once it may make that call now, and the request is checked no more`, async ($, on) => {
      const { d, band } = await refuse($, on, GUARDED)
      await decideGuarded(d, status)
      expect(await band.find({ key: 'open-permission' })).toBeUndefined()
      const told = promptsOf(d)
      expect(told).toHaveLength(1)
      expect(told[0]).toContain('Guarded call PUT /api/account/password (request CODE1) was approved')
      const decided = claims(d).length
      await d.clock.advance(PERMISSION_POLL_MS * 3)
      await d.clock.settle()
      expect(claims(d)).toHaveLength(decided)
      expect(promptsOf(d)).toHaveLength(1)
    })
  }

  test('a guarded call denied: the model is told so, naming the call', async ($, on) => {
    const { d, band } = await refuse($, on, GUARDED)
    await decideGuarded(d, 'denied')
    expect(await band.find({ key: 'open-permission' })).toBeUndefined()
    const told = promptsOf(d)
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('Guarded call PUT /api/account/password (request CODE1) was denied')
  })

  test('a denied request for permissions that a refused call opened is told by its permissions', async ($, on) => {
    const { d } = await refuse($, on)
    d.world.permissionRefusedCall = { method: 'GET', path: '/api/repos' }
    d.world.permissionClaim = 'denied'
    await d.clock.advance(PERMISSION_POLL_MS)
    await d.clock.settle()
    const told = promptsOf(d)
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('(asked: boards.view) was denied')
  })

  test('a guarded call whose request expired: the model is told to make the call again, never to ask for a permission', async ($, on) => {
    const { d } = await refuse($, on, GUARDED)
    await decideGuarded(d, 'expired')
    const told = promptsOf(d)
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('CODE1')
    expect(told[0]).toContain('make that call again')
    expect(told[0]).not.toContain('request_permission')
  })
})
