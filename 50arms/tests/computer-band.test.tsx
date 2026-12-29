import "./run-tests-with-npm-test.generated"
// The part of the plan's line that says how far connecting this computer is, on both surfaces.
import { describe, expect } from 'claude-code/testing'

import { test, DASHBOARD_URL, SURFACES, dashboard, holdAgent, linksOf, sha256Hex, startSession } from './plan-kit'

const COMMAND = 'docker run -d --name 50arms-abcdefgh ghcr.io/50arms/client:1 https://app.example.test CODE-abc123'
const SECRET_FILE = `/home/u/.config/danxbot/machine-secrets/${sha256Hex(DASHBOARD_URL).slice(0, 12)}.json`
const CLAIM = '/api/computer-requests/claim'
const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const URL = 'https://app.example.test/settings/agents/machines/m1'
const MACHINE = (signedIn: boolean | null) => ({ id: 'm1', name: 'maya', url: URL, client: { signed_in: signedIn } })

const texts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' ')
const connect = ($: any) => $.command.run({ command: '50arms', args: 'connect' })
const claims = (d: any) => d.api.filter((a: any) => a.method === 'POST' && a.path === CLAIM).length
const tick = async (d: any, ms = 3_000) => {
  await d.clock.advance(ms)
  await d.clock.settle()
}
const link = async (ui: any, key: string) => (await linksOf(ui)).find(l => l.key === key)

async function ready($: any, on: any, surface: string, options: any = {}) {
  const d = dashboard(on, { ...options, env: { DANXBOT_DASHBOARD_URL: DASHBOARD_URL, COMPUTERNAME: 'maya' } })
  d.world.files[SECRET_FILE] = JSON.stringify({ schemaVersion: 1, dashboardUrl: DASHBOARD_URL, secret: 'm'.repeat(64), createdAt: '2026-10-01T00:00:00.000Z' })
  d.world.processes.docker = { stdout: '29.1.1\n' }
  await startSession($, d, surface)
  await holdAgent($, d)
  return d
}
const mount = ($: any, surface: string) => $.ui.mount({ plugin: '50arms', surface, ...BAND })

for (const surface of SURFACES) {
  describe(`connecting this computer on ${surface}`, () => {
    test('the band shows the link and code, then the start, then the connected computer', async ($, on) => {
      const d = await ready($, on, surface)
      const ui = await mount($, surface)
      expect(await ui.find({ key: 'computer-words' })).toBeUndefined()
      await connect($)
      expect((await link(ui, 'confirm-computer'))?.href).toBe('https://app.example.test/connect/computer/abc')
      expect(await texts(ui)).toContain('code 7KQ2-M9')
      expect(await ui.find({ type: 'Link' })).toBeUndefined()
      d.world.computerClaim = { state: 'confirmed', command: COMMAND }
      await tick(d)
      expect(await texts(ui)).toContain('Starting the client')
      d.world.computerClaim = { state: 'connected', machine: MACHINE(false) }
      await tick(d)
      expect(await texts(ui)).toContain('Computer connected')
      expect(d.calls.filter((c: any) => c.server === 'Claude_Browser')).toEqual([])
    })

    test('it is drawn in a session with no plan, and the command brings a closed band back', async ($, on) => {
      const d = await ready($, on, surface, { connected: false })
      const ui = await mount($, surface)
      await ui.press({ type: 'Button', text: '×' })
      await connect($)
      expect(await texts(ui)).toContain('Connect computer')
    })

    test('closing the band ends the part, and a request then confirmed still starts the client', async ($, on) => {
      const d = await ready($, on, surface)
      const ui = await mount($, surface)
      await connect($)
      await ui.press({ type: 'Button', text: '×' })
      await $.command.run({ command: '50arms-plan' })
      expect(await ui.find({ key: 'computer-words' })).toBeUndefined()
      d.world.computerClaim = { state: 'confirmed', command: COMMAND }
      await tick(d)
      expect(d.spawns).toHaveLength(1)
      d.world.computerClaim = { state: 'connected', machine: MACHINE(true) }
      await tick(d)
      const count = claims(d)
      await tick(d, 9_000)
      expect(claims(d)).toBe(count)
    })

    for (const [name, claim] of [['a connected computer', { state: 'connected', machine: MACHINE(false) }], ['a shown problem', { state: 'denied' }]] as const) {
      test(`closing the band on ${name} drops the request: no more claims, and the command asks anew`, async ($, on) => {
        const d = await ready($, on, surface)
        const ui = await mount($, surface)
        await connect($)
        d.world.computerClaim = claim
        await tick(d)
        await ui.press({ type: 'Button', text: '×' })
        const count = claims(d)
        await tick(d, 9_000)
        expect(claims(d)).toBe(count)
        await connect($)
        expect(d.api.filter((a: any) => a.path === '/api/computer-requests')).toHaveLength(2)
      })
    }

    test('while it connects the close control stands beside the part that wraps, not inside it', async ($, on) => {
      const d = await ready($, on, surface)
      const ui = await mount($, surface)
      await connect($)
      const find = (n: any, key: string): any => (n?.props?.key === key ? n : (n?.children ?? []).map((c: any) => find(c, key)).find((x: any) => x != null) ?? null)
      const tree = await ui.drawn()
      const line = find(tree, 'band-line')
      expect(line.props.flexWrap).toBeUndefined()
      const wrap = find(line, 'band-wrap')
      expect(wrap.props.flexWrap).toBe('wrap')
      expect(find(wrap, 'computer')).not.toBeNull()
      expect(find(wrap, 'band-close')).toBeNull()
      expect(find(line, 'band-close')).not.toBeNull()
      expect(d.spawns).toEqual([])
    })

    test('a connected machine with no sign-in links to sign in and stays; once signed in it leaves a minute later', async ($, on) => {
      const d = await ready($, on, surface)
      const ui = await mount($, surface)
      await connect($)
      d.world.computerClaim = { state: 'connected', machine: MACHINE(false) }
      await tick(d)
      expect(await link(ui, 'sign-in-machine')).toMatchObject({ label: 'Sign in on the machine ↗', href: URL })
      await tick(d, 120_000)
      expect(await texts(ui)).toContain('Computer connected')
      d.world.computerClaim = { state: 'connected', machine: MACHINE(true) }
      await tick(d)
      expect(await link(ui, 'open-machine')).toMatchObject({ href: URL })
      const count = claims(d)
      await tick(d, 54_000)
      expect(await texts(ui)).toContain('Computer connected')
      await tick(d, 9_000)
      expect(await texts(ui)).not.toContain('Computer connected')
      expect(claims(d)).toBe(count)
    })

    test('a connected machine nobody signs in on leaves the band after an hour, with no more claims', async ($, on) => {
      const d = await ready($, on, surface)
      const ui = await mount($, surface)
      // a long cadence: the hour is some sixty claims
      d.world.computerAsk = { ...(d.world.computerAsk as object), poll_ms: 60_000 }
      await connect($)
      d.world.computerClaim = { state: 'connected', machine: MACHINE(false) }
      await tick(d, 60_000)
      await tick(d, 3_540_000)
      expect(await texts(ui)).toContain('Computer connected')
      await tick(d, 120_000)
      expect(await texts(ui)).not.toContain('Computer connected')
      const count = claims(d)
      await tick(d, 180_000)
      expect(claims(d)).toBe(count)
    })

    test('a connected answer with no machine draws no link', async ($, on) => {
      const d = await ready($, on, surface)
      const ui = await mount($, surface)
      await connect($)
      d.world.computerClaim = { state: 'connected', machine: null }
      await tick(d)
      expect(await texts(ui)).toContain('Computer connected')
      for (const key of ['open-machine', 'sign-in-machine']) expect(await link(ui, key)).toBeUndefined()
    })
  })
}
