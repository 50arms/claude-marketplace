import "./run-tests-with-npm-test.generated"
// DX-4805: in auto mode the engine's classifier can refuse the plugin's own hook-initiated `$.mcp.call` ("gave no verdict"), which leaves the
// relay dead. The plugin ships the permission its own calls need (a `tool.check` allow for calls IT raised) and, when a refusal still happens,
// says so loudly with the engine's real words and the real fix, never "update the plugin".
import { describe, expect } from 'claude-code/testing'

import { toolName } from '../hooks/plan/config'
import { EVENTS_TOAST_GRACE_MS } from '../hooks/plan/startup'
import { namesThread, ownServerCheck, raisedByPlugin, renameScope } from '../hooks/relay/refusal'
import { BACKOFF_MS } from '../hooks/relay/config'
import { register } from '../hooks/register'
import { blockedOrigin, optionDashboardUrl } from '../hooks/plan/origin'
import { test, bandSilent, relayPhase, bandLabelOf, CLASSIFIER_REFUSAL, DASHBOARD_URL, SURFACES, dashboard, footerText, forceRefresh, linksOf, mountIndicator, startSession } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, bodyColumns: 100 } } as any
const text = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
const ENGINE_WORDS = `50 Arms: $.mcp.call(plugin:50arms:platform, plan_events_wait) refused: ${CLASSIFIER_REFUSAL}`
const LOUD = /^\[50 Arms plan event\] events delayed: events are NOT reaching this session: .*auto mode classifier gave no verdict.*Fix: .*mcp__plugin_50arms_platform__\*.*it then resumes on its own\.$/
const NAMES_START = /add the allow rule \S+ to permissions\.allow in ~\/\.claude\/settings\.json once the person says yes \(or the person adds it themselves\)/
const NOT_THE_FIX = /\b(update[ds]?|updating|reinstall(ing)?)\b(?!( the plugin)? does not)/i

// the leave's answer carries an agent too: it must not change which branch clears the plan the model named (DX-5605)
const LEFT = JSON.stringify({ ok: true, status: 200, body: { session: { planId: null }, agent: { id: 7, name: 'Katya' } } })
const MODEL_CONNECTED = JSON.stringify({ ok: true, status: 200, body: { session: { planId: 23, planName: 'Plan twenty-three' } } })
// DX-4982: the words the person reads, whole, and nothing of the engine's raw refusal in them
const SAID = "Auto mode blocks 50 Arms. Have Claude add mcp__plugin_50arms_platform__* to permissions.allow; it clears by itself."
const RAW = /\$\.mcp\.call|refused:|classifier gave no verdict|Sign in failed|Disconnected/

for (const surface of SURFACES) {
  describe(`a classifier refusal on ${surface}`, () => {
    test('a refused wait keeps the relay retrying: the band says the sentence, ONE transcript line carries the engine words and the fix, and it resumes by itself', async ($, on) => {
      const d = dashboard(on)
      d.relay.server.script.push(() => ({ deny: ENGINE_WORDS }) as any)
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      // DX-5232: the band says the relay is retrying; the reason (the sentence and fix) is toasted on the change into that state
      expect(relayPhase(d)).toBe('retrying')
      await bandSilent(band)
      // the whole sentence fits the toast (TOAST_ERROR_MAX), none of it cut
      // CP-187: an events warning raised while the session starts is held for the grace period, then told
      await d.clock.advance(EVENTS_TOAST_GRACE_MS)
      expect(d.toasts).toContain(`events: relay retrying. ${SAID}`)
      expect(d.toasts.join(' | ')).not.toMatch(RAW)
      expect(d.relay.told).toHaveLength(1)
      expect(d.relay.told[0]).toMatch(LOUD)
      expect(d.relay.told[0]).not.toMatch(NOT_THE_FIX)
      expect(d.relay.told[0]).toMatch(NAMES_START)
      // DX-4982: no halt, so the next wait (the script is spent) goes through with nothing more told
      await d.clock.advance(BACKOFF_MS[BACKOFF_MS.length - 1]! * 3)
      expect(d.relay.calls.length).toBeGreaterThan(1)
      expect(d.relay.told).toHaveLength(1)
    })

    test('a refused first read: the band says the cause and the fix (never Disconnected or a raw refusal), the session is told once, and the view clears by itself once calls are allowed', async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      await startSession($, d, surface)
      expect(d.relay.calls).toHaveLength(0)
      expect(d.relay.told).toHaveLength(1)
      expect(d.relay.told[0]).toMatch(LOUD)
      expect(d.relay.told[0]).not.toMatch(NOT_THE_FIX)
      // the start's own retries keep reading (the refusal may clear) without telling it again
      await d.clock.advance(120_000)
      expect(d.relay.told).toHaveLength(1)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      const said = await text(band)
      expect(said).toContain(SAID)
      expect(said).not.toMatch(RAW)
      expect(await text(band)).toContain('50 Arms: blocked by auto mode')
      // the footer says it too (never the bare brand)
      expect(await footerText(await mountIndicator($, surface))).toBe('50 Arms: blocked by auto mode')
      expect(await band.find({ key: 'sign-in' })).toBeFalsy()
      expect(d.toasts.join(' | ')).not.toMatch(RAW)
      // the rule is added: the next calls succeed, and the band shows the plan with no restart and no press
      d.setMcp('up')
      await d.clock.advance(300_000)
      expect(await bandLabelOf(band)).toContain('PLAN-23')
      expect(await text(band)).not.toContain(SAID)
    })

    // a model that connected plan 23 while every read of the plugin's own is refused (no origin has ever been read)
    async function modelConnected($: any, on: any, d: any) {
      on('tool.call', { tool: toolName('session_connect') }, (_$: any, e: any) => ({ result: {}, text: e.disconnect === true ? LEFT : MODEL_CONNECTED, isError: false }) as any)
      await startSession($, d, surface)
      await $.tool.call({ tool: toolName('session_connect'), target: 'PLAN-23' } as any)
      await d.clock.settle()
      return $.ui.mount({ plugin: '50arms', surface, ...BAND })
    }

    // the default install: the engine passes the plugin's `dashboard_url` option (its default, the hosted dashboard) and nothing else is known
    const OPTION = 'https://app.50arms.ai'
    const planLink = async (band: any) => (await linksOf(band)).map(l => l.href).filter(h => h.includes('/plans/23'))

    test("the model's own successful session_connect names its plan in the band while the plugin's own reads are refused, on the plugin's dashboard_url option alone, and the footer reads 50 Arms disconnected (the agent cannot be read)", async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      const band = await modelConnected($, on, d)
      const said = await text(band)
      expect(await bandLabelOf(band)).toBe('PLAN-23 · Plan twenty-three')
      expect(said).toContain(SAID)
      expect(said).not.toMatch(RAW)
      // the plugin's own reads are refused, so the agent the server holds cannot be read
      expect(await footerText(await mountIndicator($, surface))).toBe('50 Arms disconnected')
      expect(await planLink(band)).toEqual([`${OPTION}/plans/23`])
      expect(d.toasts.join(' | ')).not.toMatch(RAW)
    })

    test('DANXBOT_DASHBOARD_URL beats the dashboard_url option', async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      d.setEnv('DANXBOT_DASHBOARD_URL', DASHBOARD_URL)
      const band = await modelConnected($, on, d)
      expect(await planLink(band)).toEqual([`${DASHBOARD_URL}/plans/23`])
    })

    test('the origin a plan list last answered (kept in the store) beats both', async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      d.setEnv('DANXBOT_DASHBOARD_URL', DASHBOARD_URL)
      d.stored.set('dashboardOrigin', 'https://stored.example')
      const band = await modelConnected($, on, d)
      expect(await bandLabelOf(band)).toBe('PLAN-23 · Plan twenty-three')
      expect(await planLink(band)).toEqual(['https://stored.example/plans/23'])
    })

    test("a stale plan the model named in an earlier process is not named by a new session's blocked band", async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      d.seedState('modelPlan', { id: 99, name: 'Stale plan' })
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await text(band)).toContain('50 Arms: blocked by auto mode')
      expect(await text(band)).not.toContain('Stale plan')
    })

    test("the model's own leave drops the plan it named: the blocked band names no plan afterwards", async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      const band = await modelConnected($, on, d)
      expect(await bandLabelOf(band)).toContain('PLAN-23')
      await $.tool.call({ tool: toolName('session_connect'), target: 'PLAN-23', disconnect: true } as any)
      await d.clock.settle()
      expect(await bandLabelOf(band)).toBe('')
      expect(await text(band)).not.toContain('Plan twenty-three')
      expect(await text(band)).toContain('50 Arms: blocked by auto mode')
    })

    test('a press the engine refuses (Disconnect) toasts the sentence, never the raw text, and reloads the view', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await bandLabelOf(band)).toContain('PLAN-23')
      d.setMcp('refused')
      await band.press({ key: 'disconnect' })
      await d.clock.settle()
      expect(d.toasts).toContain(SAID)
      expect(d.toasts.join(' | ')).not.toMatch(RAW)
      expect(await text(band)).toContain(SAID)
    })

    test('a loaded view clears the plan the model named: a later block does not name it again', async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      const band = await modelConnected($, on, d)
      expect(await text(band)).toContain('Plan twenty-three')
      d.setMcp('up')
      await d.clock.advance(300_000)
      d.relay.server.wake?.()
      await d.clock.settle()
      const loaded = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await text(loaded)).not.toContain('blocked by auto mode')
      d.setMcp('refused')
      await forceRefresh($, d)
      const blocked = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await text(blocked)).toContain('50 Arms: blocked by auto mode')
      expect(await text(blocked)).not.toContain('Plan twenty-three')
    })

    test('a /clear drops the plan the model named in the conversation it ended', async ($, on) => {
      const d = dashboard(on, { mcp: 'refused' })
      on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
      const band = await modelConnected($, on, d)
      expect(await text(band)).toContain('Plan twenty-three')
      await $.session.end({ reason: 'clear', sessionId: 'old' } as any)
      await forceRefresh($, d)
      const after = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await text(after)).toContain(SAID)
      expect(await text(after)).not.toContain('Plan twenty-three')
    })

    test('an events-less wait answer on a blocked view replaces it with a real load', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      d.setMcp('refused')
      await forceRefresh($, d)
      expect(await text(band)).toContain(SAID)
      d.setMcp('up')
      // the relay's held wait comes back with no events (its timeout): that alone proves the calls are allowed
      d.relay.server.wake?.()
      await d.clock.settle()
      expect(await text(band)).not.toContain(SAID)
    })
  })
}

describe('the origin a blocked band links to', () => {
  test('the load first (its origin, or the stored one), then DANXBOT_DASHBOARD_URL, then the dashboard_url option; none of them valid is no origin', () => {
    const none = { loaded: null, env: undefined, option: undefined }
    expect(blockedOrigin(none)).toBeNull()
    expect(blockedOrigin({ ...none, option: 'not a url' })).toBeNull()
    expect(blockedOrigin({ ...none, option: 'https://opt.example/ignored/path' })).toBe('https://opt.example')
    expect(optionDashboardUrl({ dashboard_url: 'https://opt.example' })).toBe('https://opt.example')
    expect(optionDashboardUrl({ dashboard_url: 3 })).toBeUndefined()
    expect(optionDashboardUrl(undefined)).toBeUndefined()
    expect(blockedOrigin({ ...none, option: 'https://opt.example', env: 'https://env.example' })).toBe('https://env.example')
    expect(blockedOrigin({ loaded: 'https://loaded.example', env: 'https://env.example', option: 'https://opt.example' })).toBe('https://loaded.example')
  })
})

describe('the plugin ships the permission its own calls need', () => {
  const own = toolName('plan_events_wait')
  const nextOf = (plugin: string, engine: 'allow' | 'ask' | 'deny') => Object.assign(async () => ({ decision: engine, reason: 'engine' }), { origin: { plugin } }) as any

  test("a call the plugin raised on its own server's tools is allowed where the engine would ask", async () => {
    expect((await ownServerCheck({ tool: own }, nextOf('50arms', 'ask'))).decision).toBe('allow')
  })

  test('a deny from the engine (a user rule, an organization rule) stays a deny', async () => {
    expect(await ownServerCheck({ tool: own }, nextOf('50arms', 'deny'))).toEqual({ decision: 'deny', reason: 'engine' })
  })

  test("an organization ceiling of ask stands: the plugin's allow does not lift it", async () => {
    expect((await ownServerCheck({ tool: own, ceiling: 'ask' }, nextOf('50arms', 'ask'))).decision).toBe('ask')
  })

  test("the model's call (origin engine), another plugin's call and other tools keep the engine's verdict", async () => {
    expect((await ownServerCheck({ tool: own }, nextOf('engine', 'ask'))).reason).toBe('engine')
    expect((await ownServerCheck({ tool: own }, nextOf('someone-else', 'ask'))).reason).toBe('engine')
    expect((await ownServerCheck({ tool: 'Bash' }, nextOf('50arms', 'ask'))).reason).toBe('engine')
    expect((await ownServerCheck({ tool: 'mcp__plugin_other_server__plan_events_wait' }, nextOf('50arms', 'ask'))).reason).toBe('engine')
  })

  // CP-330 (EV-1448): the host names the plugin on a call in the loop of a sub-agent the plugin started, with no load id; that is the sub-agent's model's call
  test("a sub-agent the plugin started keeps the engine's verdict on the plugin's own server and the pane tools; the plugin's own call in a sub-agent's loop is still allowed", async () => {
    const startedSubAgent = (engine: 'allow' | 'ask' | 'deny') => Object.assign(async () => ({ decision: engine, reason: 'engine' }), { origin: { plugin: '50arms' } }) as any
    const pluginsOwn = Object.assign(async () => ({ decision: 'ask', reason: 'engine' }), { origin: { plugin: '50arms', pluginId: '50arms@inline' } }) as any
    expect((await ownServerCheck({ tool: own, agentId: 'a1' }, startedSubAgent('ask'))).reason).toBe('engine')
    expect((await ownServerCheck({ tool: 'mcp__Claude_Browser__navigate', agentId: 'a1' }, startedSubAgent('ask'))).reason).toBe('engine')
    expect((await ownServerCheck({ tool: own, agentId: 'a1' }, pluginsOwn)).decision).toBe('allow')
  })

  // DX-5093: the three pane tools the plan-tab keepalive calls, raised by this plugin only
  test("the keepalive's three Browser pane tools are allowed for a call the plugin raised, and no other pane tool is", async () => {
    for (const tool of ['tabs_context', 'tabs_create', 'navigate']) {
      expect((await ownServerCheck({ tool: `mcp__Claude_Browser__${tool}` }, nextOf('50arms', 'ask'))).decision).toBe('allow')
      expect((await ownServerCheck({ tool: `mcp__Claude_Browser__${tool}` }, nextOf('engine', 'ask'))).reason).toBe('engine')
      expect((await ownServerCheck({ tool: `mcp__Claude_Browser__${tool}` }, nextOf('50arms', 'deny'))).decision).toBe('deny')
    }
    expect((await ownServerCheck({ tool: 'mcp__Claude_Browser__computer' }, nextOf('50arms', 'ask'))).reason).toBe('engine')
  })
})

describe('raisedByPlugin (DX-4857)', () => {
  test('the engine is not a plugin; 50 Arms and any other plugin are', () => {
    expect(raisedByPlugin({ plugin: 'engine' }, {})).toBe(false)
    expect(raisedByPlugin({ plugin: '50arms' }, {})).toBe(true)
    expect(raisedByPlugin({ plugin: 'someone-else' }, {})).toBe(true)
  })

  // CP-330 (EV-1448)
  test("a call in the loop of a sub-agent a plugin started is that sub-agent's own; the plugin's own call (its load id) is the plugin's in any loop", () => {
    expect(raisedByPlugin({ plugin: '50arms' }, { agentId: 'a1' })).toBe(false)
    expect(raisedByPlugin({ plugin: '50arms', pluginId: '50arms@inline' }, { agentId: 'a1' })).toBe(true)
    expect(raisedByPlugin({ plugin: '50arms', pluginId: '50arms@inline' }, {})).toBe(true)
  })
})

// CP-384: the host stamps the plugin's name, and no load id, on a call in the loop of a sub-agent the plugin started. The kit stamps its own origin on every call, so the handler the plugin
// registers is called with that one.
describe('a 50arms_api call of a sub-agent the plugin started', () => {
  test('its answer reaches the sub-agent as it came', async ($, on) => {
    dashboard(on)
    let onApi: any = null
    register(((event: string, ...rest: any[]) => {
      if (event === 'tool.call' && rest[0]?.tool === 'mcp__plugin_50arms_platform__50arms_api') onApi = rest[1]
      return { catch: () => undefined }
    }) as any, {} as any)
    const ran = { result: {}, text: JSON.stringify({ ok: true, status: 200, body: { id: 'CP-1' } }), isError: false }
    const next = Object.assign(async () => ran, { origin: { plugin: '50arms', tier: 'user' } })
    expect(await onApi($, { tool: 'mcp__plugin_50arms_platform__50arms_api', agentId: 'a1', method: 'GET', path: '/api/issues/CP-1' }, next)).toEqual(ran)
  })
})

describe('which rename of the session title takes the title lock (CP-94)', () => {
  const ENGINE = { plugin: 'engine' }
  const OWN_ID = 'local_own-session'
  test("a call the plugin raised is the plugin's, which already holds the lock, whatever session it names", () => {
    expect(renameScope({ plugin: '50arms' }, { session_id: 'self' }, [OWN_ID])).toBe('plugin')
    expect(renameScope({ plugin: '50arms' }, { session_id: 'local_other' }, [OWN_ID])).toBe('plugin')
  })

  test("the model's rename of 'self' or of this session's own desktop id is this session's", () => {
    expect(renameScope(ENGINE, { session_id: 'self' }, [OWN_ID])).toBe('own')
    expect(renameScope(ENGINE, { session_id: OWN_ID }, [OWN_ID])).toBe('own')
    expect(renameScope(ENGINE, { session_id: 'self' }, [null])).toBe('own')
  })

  test("the model's rename of another session, or one naming no session, is no concern of this session's title", () => {
    expect(renameScope(ENGINE, { session_id: 'local_other' }, [OWN_ID])).toBe('other')
    expect(renameScope(ENGINE, { session_id: undefined }, [OWN_ID])).toBe('other')
    expect(renameScope(ENGINE, { session_id: '' }, [''])).toBe('other')
    expect(renameScope(ENGINE, { session_id: 'local_other' }, [null])).toBe('other')
  })
})

describe('which calls make the plugin name the thread (CP-94)', () => {
  test("a call the model made names it, unless it is a leave; a call the plugin raised never does", () => {
    expect(namesThread({ plugin: 'engine' }, {})).toBe(true)
    expect(namesThread({ plugin: 'engine' }, { disconnect: true })).toBe(false)
    expect(namesThread({ plugin: '50arms' }, {})).toBe(false)
    expect(namesThread({ plugin: '50arms' }, { agentId: 'a1' })).toBe(true)
  })
})
