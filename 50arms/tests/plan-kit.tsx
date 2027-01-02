// Shared stand-ins for the `claude plugin test 50arms` suites: a fake dashboard MCP server
// (50arms_api + session_connect), and recorders for the engine calls the
// plugin makes beneath it (toast, status, session.append, command.register).
import { expect, mock, test as baseTest } from 'claude-code/testing'
import type { On } from 'claude-code'

import { DASHBOARD_SERVERS, SERVER, serverToolName, toolName } from '../hooks/plan/config'
import { CURSOR_PREFIX as RELAY_CURSOR_PREFIX, RELAY_MARKER } from '../hooks/relay/config'

// what the server reads of a `session_connect` target: `PLAN-n` is plan n, anything else a card's id
export const planNumberOf = (target: unknown): number | undefined => (typeof target === 'string' && /^PLAN-[1-9][0-9]*$/.test(target) ? Number(target.slice(5)) : undefined)

// DX-4883: the runner's default is 5000 ms of REAL time per test, and a case that drives the mocked clock pays real time to settle every timer
// it fires (about 1 s to start a session plus about 55 ms per mocked minute: the plugin's pacing and usage tickers run each minute). A
// 25-minute keepalive case takes 2-3.5 s on a quiet machine and crossed 5 s under load, refusing a publish. Every case built on this kit gets
// this bounded ceiling instead; it is a ceiling on machine load, not an assertion about speed (R-48), and a real hang still fails.
export const KIT_TEST_TIMEOUT_MS = 60_000
// what a test makes a `$.process.run` answer (`throws`: the engine denies the run)
export type ProcessAnswer = { exitCode?: number; stdout: string; stderr?: string; throws?: string }
// The fixtures each test built, keyed by the `on` it was given: a test whose body returns with a one-shot hold (`apiHolds`, `processHolds`) never used fails, since a hold whose method, path or
// command no longer matches the plugin's call holds nothing, and the test would pass while testing nothing. A body that takes no `on` builds no fixture, so it runs as given.
const fixturesOf = new WeakMap<object, { apiHolds: { method: string; path: string }[]; processHolds: { command: string }[] }[]>()
export function assertHoldsUsed(on: object): void {
  const unused = (fixturesOf.get(on) ?? []).flatMap(world => [...world.apiHolds.map(h => `${h.method} ${h.path}`), ...world.processHolds.map(h => h.command)])
  if (unused.length > 0) throw new Error(`a one-shot hold the test set was never used, so it held nothing: ${unused.join(', ')}`)
}
// the body the kit's `test` runs: one that takes `on` ends with assertHoldsUsed
const kitBody = (body: (...args: any[]) => unknown): ((...args: any[]) => unknown) =>
  body.length < 2 ? body : async ($: any, on: any) => {
    await body($, on)
    assertHoldsUsed(on)
  }
// the kit's `test` on top of a runner's `test`: every body it is given runs as kitBody makes it
export const makeTest =
  (base: (name: string, options: object, body: (...args: any[]) => unknown) => void) =>
  (name: string, body: (...args: any[]) => unknown): void =>
    base(name, { timeoutMs: KIT_TEST_TIMEOUT_MS }, kitBody(body))
export const test = makeTest(baseTest as any)

/**
 * CP-236: the person's Stop. A Bash call whose command, a prompt whose text, a sub-agent start whose brief, or a compaction whose instructions are `STOPPED` is given up STOPPED_AFTER_MS after it began. The test engine has no Stop, so a hook above the plugin settles first, which the engine's types name beside the person's
 * interrupt as what aborts `next.signal`: the hooks beneath run on and nobody reads their answer. `testWithStop` is `test` with that hook loaded.
 */
export const STOPPED = 'given up by the person'
export const STOPPED_AFTER_MS = 500
const personStops = {
  name: 'person-stops',
  tier: 'prepend',
  // self-contained, as the runner loads it as a module of its own: it repeats the two values above
  register(on: any) {
    on('tool.call', { tool: 'Bash' }, async ($: any, e: any, next: any) => (e.command === 'given up by the person' ? Promise.race([next(e), $.clock.sleep(500).then(() => ({ deny: 'stopped' }))]) : next(e)))
    on('prompt.submit', async ($: any, e: any, next: any) => (e.text === 'given up by the person' ? Promise.race([next(e), $.clock.sleep(500).then(() => ({ drop: 'stopped' }))]) : next(e)))
    on('agent.spawn', async ($: any, e: any, next: any) => (e.prompt === 'given up by the person' ? Promise.race([next(e), $.clock.sleep(500).then(() => ({ deny: 'stopped' }))]) : next(e)))
    on('session.compact', async ($: any, e: any, next: any) => (e.instructions === 'given up by the person' ? Promise.race([next(e), $.clock.sleep(500).then(() => ({ skip: 'stopped' }))]) : next(e)))
  },
}
export const testWithStop = makeTest((name, options, body) => (baseTest as any)(name, { ...options, plugins: [personStops] }, body))
/** `test` with the plugin's `userConfig` values standing as `userConfig`. */
export const testWithOptions = (userConfig: Record<string, unknown>) => makeTest((name, options, body) => (baseTest as any)(name, { ...options, options: userConfig }, body))

// A path as the fixture's disk keys it: a Windows path (C:\Users\x) loses its drive letter and its backslashes, and the Linux test engine's resolution of it
// against its own working directory (/app/50arms/C:\Users\x) is undone, so a test holds the file at /Users/x
const fsKey = (path: string): string => path.replace(/^(?:.*\/)?[A-Za-z]:/, '').replaceAll('\\', '/')

export const SURFACES = ['terminal', 'desktop'] as const
// CP-67: the plugin's skills (one folder each under 50arms/skills; none since CP-314 removed ready-all). The test runtime refuses `node:fs` in a kit file ("a hooks module imports its own files by relative path and claude-code, nothing else"), so this list cannot be read from the folder and is kept by hand. The engine refuses a command named
// after one: `$.command.register: "/<name>" refused: it is the plugin's /50arms:<name>` (claude.exe 2.1.309), and the kit refuses it the same way.
export const PLUGIN_SKILLS: string[] = []

const text = (value: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(value) }], isError: false })
// DX-4317: the dashboard origin the fixture answers (`dashboard_url`): deliberately not the production
// one, so a link built on a constant instead of the answer fails every test that checks a href.
// DX-4234: the registry's effective text the fixture answers for an event (a distinct text per event, so a wrong event shows)
export const EVENT_TEXT = (event: string) => `The ${event} text.`
// CP-146: the words of the briefing a compaction (or a clear) is followed by are the bundle's, never the plugin's: the plugin only fills the slots (plan, cards, sub-agents, owed comments, git). The kit's own stand-in
// texts carry the slots and a mark each, so a test can find the briefing among the entries and check the values the plugin filled. `DEFAULT_BRIEFING` is the template filled for the fixture's plan (PLAN-23 50 Arms plugin),
// DX-9 in flight, no running sub-agent and a clean checkout of main. `TOLD(event)` is everything a start of that event is told on a connected session.
export const COMPACTED_MARK = 'Your conversation was just compacted'
export const CLEARED_MARK = 'Your conversation was just cleared'
// `clientVersions` of the session's own row, as the dashboard always sends it, for a session that runs the versions it must: no update is coming to it
export const REQUIRED_VERSIONS_RUN = { outdated: false, mcp: { version: '0.1.648', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }

export const BRIEFING_SLOTS = ['owed_list', 'plan_id', 'plan_name', 'card_list', 'agent_list', 'git_status']
export const BRIEFING_TEMPLATE = `[50 ARMS] ${COMPACTED_MARK}. Resume now, without asking the person. Comments you still owe an answer: {{slot:owed_list}}. Your plan is {{slot:plan_id}} {{slot:plan_name}}. Open cards on your plan: {{slot:card_list}}. Start a sub-agent on every card nothing holds, and read each card before you act on it. Sub-agents running: {{slot:agent_list}}. Work not pushed, {{slot:git_status}}.`
export const CLEARED_TEMPLATE = `[50 ARMS] ${CLEARED_MARK}. Read each card before you act on it. Your plan is {{slot:plan_id}} {{slot:plan_name}}. Open cards on your plan: {{slot:card_list}}.`
export const SUB_BRIEFING_TEMPLATE = `[50 ARMS] ${COMPACTED_MARK}. You are sub-agent {{slot:sub_agent_id}} ({{slot:sub_agent_name}}).`
export const SUB_BRIEFING = (id: string, name: string) => `[50 ARMS] ${COMPACTED_MARK}. You are sub-agent ${id} (${name}).`
export const DEFAULT_BRIEFING = `[50 ARMS] ${COMPACTED_MARK}. Resume now, without asking the person. Comments you still owe an answer: none. Your plan is PLAN-23 50 Arms plugin. Open cards on your plan: 1 open: DX-9 In flight card. Start a sub-agent on every card nothing holds, and read each card before you act on it. Sub-agents running: none running. Work not pushed, in the session's own checkout (branch main): no uncommitted changes, nothing unpushed.`
export const TOLD = (event: string) => (event === 'after_compaction' ? `${EVENT_TEXT(event)}

${DEFAULT_BRIEFING}` : EVENT_TEXT(event))
// DX-4234: where the fixture's machine keeps the MCP server's connection record of a session (what makes a session locally known as plan-connected)
// CP-146: the stand-in dashboard's policy bundle (`GET /api/behavior-events/bundle`). Every plugin event the old registry route answered by name carries one attachment whose text is `EVENT_TEXT(name)`
// (or the text a test sets in `world.eventText`), so a suite that asserts on what a session is told keeps its words. A catalog key by the old event name:
export const BUNDLE_EVENT_KEY: Record<string, string> = {
  session_start: 'session.start',
  session_resume: 'session.resume',
  after_compaction: 'session.after_compaction',
  sub_agent_start: 'subagent.start',
  sub_agent_stop: 'subagent.stop',
  side_session_turn_end: 'side_session.turn_end',
}
export const BUNDLE_VERSION = `${'a'.repeat(63)}1`
export const NEXT_BUNDLE_VERSION = `${'b'.repeat(63)}2`
export const PLUGIN_VERSION = '0.17.170'
export const bundleFileText = (sessionId: string, version: string) => JSON.stringify({ v: 1, sessionId, version })
export const BUNDLE_FILE_PATH = (sessionId: string) => `${HOME_DIR}/.config/danxbot/behavior-bundle/${sessionId}.json`
/** CP-171: the call-time reads the hosted bundle names for an event (danxbot `CALL_TIME_READS`): the requested endpoints after a compaction, the open refs after a compaction, a clear and a sub-agent's compaction. */
export const CALL_TIME_READS = (event: string) => [
  ...(event === 'session.after_compaction' ? [{ key: 'requested_endpoints', path: '/api/behavior-events/requested-endpoints', mechanism: 'plugin.context' }] : []),
  ...(['session.after_compaction', 'session.after_clear', 'subagent.compacted'].includes(event) ? [{ key: 'open_refs', path: '/api/behavior-events/open-refs', mechanism: 'plugin.context' }] : []),
]
/** One bundle event with one attachment per text: `texts` are the sections, by mechanism (`plugin.context` unless named). */
export const bundleEvent = (event: string, texts: string[], extra: { mechanism?: string; frequency?: string; matcher?: Record<string, string> | null; id?: number; slots?: string[]; hookSlots?: string[]; computed?: unknown[]; reads?: { key: string; path: string; mechanism: string }[]; cap?: number; pointer?: string } = {}) => ({
  event,
  matchers: ['tool_name', 'tool_command', 'tool_path'],
  hook_slots: extra.hookSlots ?? [],
  mechanisms: [{ mechanism: extra.mechanism ?? 'plugin.context', cap: extra.cap ?? null, over_cap_pointer: extra.cap === undefined ? null : extra.pointer ?? 'It is {{slot:chars}} characters: read {{slot:carrier_file}}.' }],
  attachments: texts.map((text, i) => ({
    attachment_id: (extra.id ?? 1000) + i,
    mechanism: extra.mechanism ?? 'plugin.context',
    frequency: extra.frequency ?? 'every',
    matcher: extra.matcher ?? null,
    sections: [{ label: 'rule', kind: 'rule', text, chars: text.length, rules: [{ ref: `BPR-${(extra.id ?? 1000) + i}`, content_hash: 'c'.repeat(64) }], slots: extra.slots ?? [] }],
  })),
  computed: extra.computed ?? [],
  reads: extra.reads ?? CALL_TIME_READS(event),
})

/**
 * The wire shape of a bundle (DX-8225): each section and each mechanism listed once, an event naming its mechanisms by key and an attachment its sections by id. A test describes an event with `bundleEvent` (its sections inline);
 * this lists them once. Sections that are the same text with the same rules share one id, as the hosted bundle's do.
 */
export function assembleBundle(events: ReturnType<typeof bundleEvent>[]) {
  const sections: Record<string, unknown> = {}
  const ids = new Map<string, string>()
  const mechanisms: { mechanism: string; cap: number | null; over_cap_pointer: string | null }[] = []
  const wire = events.map(event => {
    // a mechanism has one cap in a bundle: the event a test gives a cap wins over the kit's uncapped default
    for (const m of event.mechanisms) {
      const listed = mechanisms.findIndex(x => x.mechanism === m.mechanism)
      if (listed === -1) mechanisms.push(m)
      else if (m.cap !== null) mechanisms[listed] = m
    }
    for (const r of event.reads) if (!mechanisms.some(x => x.mechanism === r.mechanism)) mechanisms.push({ mechanism: r.mechanism, cap: null, over_cap_pointer: null })
    return {
      event: event.event,
      matchers: event.matchers,
      hook_slots: event.hook_slots,
      mechanism_keys: [...new Set([...event.attachments.map(a => a.mechanism), ...event.mechanisms.map(m => m.mechanism), ...(event.computed as { mechanism: string }[]).map(c => c.mechanism), ...event.reads.map(r => r.mechanism)])],
      attachments: event.attachments.map(a => ({
        attachment_id: a.attachment_id,
        mechanism: a.mechanism,
        frequency: a.frequency,
        matcher: a.matcher,
        section_ids: a.sections.map(section => {
          const key = JSON.stringify(section)
          if (!ids.has(key)) {
            ids.set(key, ids.size.toString(16).padStart(16, '0'))
            sections[ids.get(key) as string] = section
          }
          return ids.get(key) as string
        }),
      })),
      computed: event.computed,
      reads: event.reads,
    }
  })
  return { sections, mechanisms, events: wire }
}

/** SHA-256 of a text's UTF-8 bytes, as lowercase hex: the kit's own, so the check the plugin makes of a reply file is not made with the plugin's own code (a kit file may import nothing else). */
export function sha256Hex(textValue: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
    0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
    0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]
  const bytes = [...new TextEncoder().encode(textValue)]
  const bitLength = bytes.length * 8
  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  for (let shift = 56; shift >= 0; shift -= 8) bytes.push(Math.floor(bitLength / 2 ** shift) & 0xff)
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  const w = new Array<number>(64)
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = ((bytes[offset + 4 * i] as number) << 24) | ((bytes[offset + 4 * i + 1] as number) << 16) | ((bytes[offset + 4 * i + 2] as number) << 8) | (bytes[offset + 4 * i + 3] as number)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15] as number, 7) ^ rotr(w[i - 15] as number, 18) ^ ((w[i - 15] as number) >>> 3)
      const s1 = rotr(w[i - 2] as number, 17) ^ rotr(w[i - 2] as number, 19) ^ ((w[i - 2] as number) >>> 10)
      w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) | 0
    }
    let [a, b, c, d, e, f, g, hh] = h as [number, number, number, number, number, number, number, number]
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + (K[i] as number) + (w[i] as number)) | 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      hh = g
      g = f
      f = e
      e = (d + t1) | 0
      d = c
      c = b
      b = a
      a = (t1 + t2) | 0
    }
    ;[a, b, c, d, e, f, g, hh].forEach((v, i) => void (h[i] = ((h[i] as number) + v) | 0))
  }
  return h.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('')
}

/**
 * The stand-in bundle's texts for the events the plugin fires at moments it measures or a person causes: it fills the slots, the words are these. A suite that wants other words sets
 * `world.bundle.events[<key>]`, which wins.
 */
const slotted = (event: string, id: number, text: string, slots: string[], mechanism = 'plugin.context') => bundleEvent(event, [text], { id, slots, hookSlots: slots, mechanism })
const PERMISSION_SLOTS = ['permission_code', 'permissions_asked']
export const MOMENT_EVENTS = [
  slotted('disk.maintenance_window', 2000, 'MAINTENANCE WINDOW OPEN since {{slot:window_opened_at}}: {{slot:window_reason}}', ['window_opened_at', 'window_reason']),
  slotted('disk.low', 2010, 'LOW DISK: C: has {{slot:disk_free_amount}} free, under the {{slot:disk_floor_amount}} floor.', ['disk_free_amount', 'disk_floor_amount']),
  slotted('disk.below_hard_minimum', 2020, 'Under the {{slot:disk_hard_minimum_amount}} hard minimum: host test runs refuse.', ['disk_hard_minimum_amount']),
  slotted('checkout.behind', 2030, 'The app is at {{slot:dashboard_version}} and this checkout is at {{slot:checkout_version}}: rebase onto origin/main now.', ['dashboard_version', 'checkout_version']),
  slotted('band.disconnect', 2040, 'The operator disconnected this session from {{slot:left_ref}} "{{slot:left_name}}" with the band. It is still signed in. Do not call session_connect to join a plan or card, and do not write to /api/plans/mine routes, until the operator asks.', ['left_ref', 'left_name']),
  slotted('permission.granted_all', 2050, 'Permission request {{slot:permission_code}} (asked: {{slot:permissions_asked}}) was approved: granted {{slot:permissions_granted}}. Retry the call that was refused.', [...PERMISSION_SLOTS, 'permissions_granted'], 'plugin.prompt'),
  slotted('permission.granted_part', 2060, 'Permission request {{slot:permission_code}} (asked: {{slot:permissions_asked}}) was approved in part: granted {{slot:permissions_granted}}. Not granted: {{slot:permissions_not_granted}}. Retry the call that was refused.', [...PERMISSION_SLOTS, 'permissions_granted', 'permissions_not_granted'], 'plugin.prompt'),
  slotted('permission.refused_call_granted_all', 2052, 'The person approved permission request {{slot:permission_code}} that your refused call {{slot:refused_call}} opened (asked: {{slot:permissions_asked}}): granted {{slot:permissions_granted}}. Nothing made that call again.', [...PERMISSION_SLOTS, 'permissions_granted', 'refused_call'], 'plugin.prompt'),
  slotted('permission.refused_call_granted_part', 2062, 'The person approved permission request {{slot:permission_code}} that your refused call {{slot:refused_call}} opened (asked: {{slot:permissions_asked}}): granted {{slot:permissions_granted}}. Not granted: {{slot:permissions_not_granted}}. Nothing made that call again.', [...PERMISSION_SLOTS, 'permissions_granted', 'permissions_not_granted', 'refused_call'], 'plugin.prompt'),
  slotted('permission.granted_none', 2070, 'Permission request {{slot:permission_code}} (asked: {{slot:permissions_asked}}) was approved but granted none of it: do not retry the refused call.', PERMISSION_SLOTS, 'plugin.prompt'),
  slotted('permission.denied', 2080, 'Permission request {{slot:permission_code}} (asked: {{slot:permissions_asked}}) was denied: do not retry the refused call.', PERMISSION_SLOTS, 'plugin.prompt'),
  slotted('session.agent_changed', 2090, 'Your team agent lapsed and this session signed in again as {{slot:agent_name}}. Sign as {{slot:agent_name}} from now on.', ['agent_name'], 'plugin.prompt'),
  slotted('subagent.finished', 2100, 'Finished: {{slot:sub_agent_labels}}.', ['sub_agent_labels']),
]
/** What the stand-in says of an agent change. */
export const agentChangedText = (name: string) => `Your team agent lapsed and this session signed in again as ${name}. Sign as ${name} from now on.`
/** What a finish is told as: the `subagent.finished` text, then the `subagent.stop` text. */
export const finishedAgentsText = (labels: readonly string[], stopText: string) => `Finished: ${labels.join('; ')}.\n\n${stopText}`
/**
 * CP-236: one text of a role read made at a moment (`moment_texts`), in the bundle's computed form: the moment's own text unless `key` names another kind (`plan_event_text`, `requested_endpoints`, `open_refs`), by `plugin.context` unless
 * `mechanism` names another.
 */
export const momentText = (text: string, extra: { key?: string; mechanism?: string } = {}) => ({ key: extra.key ?? 'moment_text', mechanism: extra.mechanism ?? 'plugin.context', frequency: 'every', text, chars: [...text].length, rules: [{ ref: 'BPR-7000', content_hash: 'd'.repeat(64) }] })
/** Each SessionStart source with the moment it reads its texts at. */
export const SESSION_MOMENTS = [
  ['startup', 'start'],
  ['resume', 'resume'],
  ['compact', 'compaction'],
  ['clear', 'clear'],
] as const
/** The role as the role route answers it. */
export const roleEntry = (text: string) => ({ key: 'role', mechanism: 'plugin.context', frequency: 'every', text, chars: [...text].length, rules: [] })
/** The bundle's `session.bind`, without which no role is told. */
export const bindRole = (d: { world: any }, cap = 10_000) => (d.world.bundle.events['session.bind'] = bundleEvent('session.bind', [], { cap }))
/** A text of `n` lines of 99 characters and a line break each, so a split has line breaks to cut at. */
export const textLines = (label: string, n: number): string => Array.from({ length: n }, (_, i) => `${label} ${String(i).padStart(6, '0')} ${'.'.repeat(80)}`).join('\n')
/** What a tool call told the model: its context, or the denial another hook gave it. */
export const said = (r: any): string => [...(typeof r?.deny === 'string' ? [r.deny] : []), ...((r?.context ?? []) as string[])].join('\n\n')
/** The texts a test sets for the clear moment (`world.momentTexts.clear`) so a clear is followed by the cleared briefing: a plain /clear tells nothing in the kit's default. */
export const clearedMoment = () => [momentText(EVENT_TEXT('after_clear')), momentText(CLEARED_TEMPLATE)]
/** CP-236: the four session events as DX-9464 leaves them in the bundle, with no attachment and no computed section: what a test sets (`world.bundle.events`) so a slot the plugin fills can come only from the moment texts' own markers. */
export const RETIRED_SESSION_EVENTS = ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear']
export const retireSessionEvents = (d: { world: any }) => {
  for (const event of RETIRED_SESSION_EVENTS) d.world.bundle.events[event] = bundleEvent(event, [], { reads: [] })
}
/** The most bytes one `$.fs.read` of the engine answers. */
export const FS_READ_MAX_BYTES = 4 * 1024 * 1024

/** What the plugin reported delivering for one catalog event (`GET`-free: from the recorded `POST behavior-events` bodies); `await d.clock.settle()` first, the reports go out in the background. */
export const deliveredReports = (d: { world: { deliveryReports: { body: any }[] } }, event: string): any[] =>
  d.world.deliveryReports.flatMap(r => r.body.reports as any[]).filter(r => r.kind === 'delivery' && r.event === event)

/** A policy edit in a running session: the text of one old event name changes, the bundle names a new version, and the relay's session file says so (the plugin then reads the bundle again, with no restart). */
export function editEventText(d: { world: any }, name: string, text: string) {
  d.world.eventText[name] = text
  d.world.bundle.version = NEXT_BUNDLE_VERSION
  d.world.files[BUNDLE_FILE_PATH(d.world.sessionId)] = bundleFileText(d.world.sessionId, NEXT_BUNDLE_VERSION)
}

export const HOME_DIR = '/home/u'
export const RECORD_PATH = (sessionId: string) => `${HOME_DIR}/.config/danxbot/plan-sessions/${sessionId}.json`
// CP-43: a session id that is not plain, and the one file every per-session kind would name for it. The runtime resolves `..` before a path reaches the fs hooks, so
// `<kind>/../other.json` arrives as `${HOME_DIR}/.config/danxbot/other.json`: a file a test plants for such an id must sit at this resolved path, or no read could ever find it
export const BAD_SESSION_ID = '../other'
export const BAD_SESSION_ID_PATH = `${HOME_DIR}/.config/danxbot/other.json`
export const DASHBOARD_URL = 'http://localhost:5555'
// `dashboardUrl: NO_DASHBOARD_URL` leaves the field out of the answer (a JSON null is sent as one)
export const NO_DASHBOARD_URL = Symbol('no dashboard_url')
// DX-4423 / DX-4418: what the dashboard MCP (0.1.225, session-access.ts and key-revoked-halt.ts) answers every tool but
// the connect tools while the session holds no key: an error result (the connect tools answer an approval request instead). SIGN_IN_HALT is a session that never signed in, KEY_LAPSED_HALT
// what the first call after a lapsed key's 401 answers (it ends in the sign-in sentence), and KEY_REVOKED_HALT the one stop halt
// for a key a PERSON revoked, which EVERY tool answers, session_connect included, with no access request. These are the server's
// words, for the agent: the plugin must never show them to the person.
// the folder the session stands in until a test moves it
export const SESSION_ROOT = '/work/repo'
// DX-4805: what the engine says when auto mode's classifier gave no verdict on a hook-initiated `$.mcp.call` (the incident's text)
export const CLASSIFIER_REFUSAL = 'The server-side auto mode classifier gave no verdict for mcp__plugin_50arms_platform__plan_events_wait'
export const SIGN_IN_HALT = "Not signed in to the 50 Arms dashboard. Call `session_connect` (with `title`: your session's own title) to request access; the user approves it in their browser, then this tool works."
export const KEY_LAPSED_HALT = `The dashboard no longer accepts this session's key (it lapsed after a day unused), so this session is signed out. ${SIGN_IN_HALT}`
export const REVOKER = 'dana'
export const REVOKED_AT = '2026-10-04T07:00:00.000Z'
export const KEY_REVOKED_HALT = `STOP ALL WORK NOW. ${REVOKER} revoked your access to the 50 Arms dashboard at ${REVOKED_AT}.\n\nCommit your work in progress now (commit what you have; do not run agent-finalize.sh and do not merge). Then end this session: tell the person what you committed and stop.\n\nDo not call session_connect or any other 50 Arms dashboard tool again, do not request access again and do not look for another route.`
// DX-5549: the MCP agent gate's answer to a dashboard call while the session holds no team agent: the sign-in's own block, as JSON
export const AGENT_GATE_HALT = (state: 'agent_needed' | 'agent_limit_reached') =>
  state === 'agent_needed'
    ? { state, instruction: 'You have no team agent to sign in as: none is free for this person. Propose one yourself.' }
    : { state, cap: 'member', limit: 1, held: 1, raised_by: 'a team owner or admin', instruction: 'No team agent is free. Tell the person.' }
export const APPROVAL_URL = 'http://localhost:5555/connect/abc123'
export const CONFIRM_CODE = 'WXYZ2345'
// the approval request session_connect answers while signed out, and what its next calls answer meanwhile (instruction text as the server words it)
export const APPROVAL_REQUIRED = { state: 'approval_required', approvalUrl: APPROVAL_URL, confirmCode: CONFIRM_CODE, expiresAt: '2026-10-03T08:10:00.000Z', instruction: 'Show the user the confirm code and open the approval URL in their browser; they check the code matches and approve. Then call `session_connect` again: it waits up to about 45 seconds for the approval.' }
export const REGISTRATION_URL = 'http://localhost:5555/register/xyz789'
export const CLAIM_CODE = 'CLAIM123'
// what session_connect answers an unregistered machine (the first call: required; the calls after it, while the registration is open: pending)
export const MACHINE_REQUIRED = { state: 'machine_registration_required', registrationUrl: REGISTRATION_URL, claimCode: CLAIM_CODE, instruction: 'Tell the user to open the registration URL and check the claim code.' }
export const MACHINE_PENDING = { ...MACHINE_REQUIRED, state: 'machine_registration_pending' }
export const APPROVAL_PENDING = { ...APPROVAL_REQUIRED, state: 'approval_pending', instruction: 'Still waiting for the user to approve. Remind them of the confirm code and the URL, then call `session_connect` again.' }

// the connected plan's counts: 4 / (3 + 5 + 1 + 3 + 4) = 25%; Cancelled (2) is not counted
export const DEFAULT_BREAKDOWN = { 'In Progress': 3, ToDo: 5, Backlog: 1, Review: 3, Done: 4, Cancelled: 2 }
// the dashboard's id of the session under test: its own row's `session_id`, and `session.sessionId` in a connect's answer
export const SESSION_ID = '41365fb5-6b43-443b-a01b-81245574f648'
const reply = (body: unknown, status = 200) => text({ ok: status < 400, status, body })

// DX-4458: the host refuses a tool result past its size limit, with a notice written for the model (captured 2026-10-04 from the
// session on DX-4443). The fixture's limit is lower than the real one so a fixture card can pass it.
export const HOST_LIMIT_CHARS = 60_000
export const HOST_OVERSIZE = (chars: number) => `Error: result (${chars.toLocaleString('en-US')} characters across 2,050 lines) exceeds maximum allowed tokens. Output has been saved to C:\tool-results\mcp-platform-50arms_api-1.txt
Format: JSON
Use offset and limit parameters to read specific portions of the file.`
function hostLimited(result: { content: { text: string }[]; isError: boolean }) {
  const chars = result.content[0].text.includes('"oversize":true') ? HOST_LIMIT_CHARS + 1 : result.content[0].text.length
  return chars > HOST_LIMIT_CHARS ? { content: [{ type: 'text', text: HOST_OVERSIZE(chars) }], isError: true } : result
}

// DX-3: 49 open questions on one card.
export function bigCard(): Card {
  return {
    id: 'DX-3',
    title: 'Big card',
    priority: 1,
    problems: Array.from({ length: 49 }, (_, i) => ({
      id: 300 + i,
      type: 'question' as const,
      statement: `Question ${i}?`,
      open: true,
    })),
  }
}

// The seven states the server answers for `sessionListenerAttached.state` (50 Arms src/issues/plan-session-listeners.ts
// ListenerHealthState). The fixture's next step for a state other than `healthy` is `NEXT_STEP(state)`.
export const LISTENER_STATES = ['unattached', 'stopped', 'reconnecting', 'credential_mismatch', 'plan_has_no_cards', 'inventory_unavailable', 'healthy'] as const
// The next step never contains the state's name, so a test that finds the state name cannot be satisfied by it.
export const NEXT_STEP = (state: string) => `Run session_connect again (step ${[...state].reduce((n, c) => n + c.charCodeAt(0), 0)}).`

export const CLOCK_START = Date.parse('2026-10-03T08:00:00.000Z')
export const OWN_SESSION = { session_id: 'sess-own', title: 'PLAN-23: 50 Arms plugin' }
// the engine's session id after the session under test is cleared once (its MCP server keeps SESSION_ID)
export const CLEARED_SESSION_ID = `${OWN_SESSION.session_id}-cleared-1`

// what answers the two engine events beneath the plugin when a /clear runs (claude.exe 2.1.317: see wipeState)
export const answerEngineClear = (on: any) => {
  on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
  on('classic.SessionStart', () => ({}) as any)
}

// a /clear as the engine runs it: the conversation ends, $.state is emptied, the next conversation starts under a new id
export const engineClears = async ($: any, d: any) => {
  await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
  d.wipeState()
  d.world.sessionId = CLEARED_SESSION_ID
  await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: CLEARED_SESSION_ID, transcript_path: '/work/cleared.jsonl' })
  await d.clock.settle()
}
export const OTHER_SESSION = { session_id: 'sess-other', title: 'PLAN-23: review pass' }
type Prob = { id: number; type: 'question' | 'action'; statement: string; open: boolean }
type Card = { id: string; title: string; priority: number; problems: Prob[] }

// DX-4448: the plan's every card id (all statuses, two boards): the fixture's own cards plus DX-30 (ToDo), DX-31 (Done) and SG-7 (gpt-manager)
const PLAN_CARD_IDS = ['DX-1', 'DX-2', 'DX-9', 'DX-30', 'DX-31', 'SG-7']

export type Dashboard = ReturnType<typeof dashboard>

// The fixture: two cards in priority order. DX-1 holds a question and an action; DX-2 holds one question.
export function dashboard(
  on: On,
  options: {
    connected?: boolean
    // DX-4420: PLAN-23's name, to try a name longer than the band
    planName?: string
    // `dashboard_url` on GET /api/plan-sessions/me: the default DASHBOARD_URL, an override (any value, so a bad one can
    // be tried), or NO_DASHBOARD_URL for an answer without the field
    dashboardUrl?: unknown
    // 'down': the engine's own "no such server" rejection; 'flaky': any other rejection
    // CP-299: 'beforeConversation', a platform MCP from before 0.1.809 that refuses the `conversation` argument as an unknown key
    mcp?: 'up' | 'down' | 'flaky' | 'refused' | 'strictKeys' | 'beforeReplyToFile' | 'beforeConversation'
    // the dashboard MCP servers this session really has (default: the plugin's own, the name an operator session has). A dispatched agent's clean-room
    // config names its server `platform` and loads no plugin server (`--strict-mcp-config`); a call to a name the session lacks is the engine's "no such server"
    servers?: string[]
    // `sessionListenerAttached` on GET /api/plan-sessions/me: a state (any string, so an unknown one can be tried; default
    // healthy, nextStep null) or null (the session has no listener row). A session on no plan always gets null,
    // as readCallerSessionOverlay does.
    listener?: string | null
    // ... and its `attached` flag when it should NOT follow the state (default: attached only when healthy)
    attached?: boolean
    // ... and its `starting` mark (default false; true is the dashboard's start-up grace)
    listenerStarting?: boolean
    // ... or the raw `sessionListenerAttached` value as sent, whatever its shape (overrides the two above)
    rawListener?: unknown
    // the connected plan's status counts: the default, an override, or none at all
    breakdown?: Record<string, unknown>
    noBreakdown?: boolean
    // the in-progress bucket: how many cards it has, whether its call fails or answers no total, and whether the card has an agent
    inProgressTotal?: number
    inProgressFails?: boolean
    // the briefing's work-list read (the issues list with no status filter) answers 500, while the In Progress read of the plan load answers
    workListFails?: boolean
    noInProgressTotal?: boolean
    // session_connect {disconnect: true}: the leave works (default), or the server refuses it a given way
    // ('rejected' is a THROWN call, the only error result; 'noLeftPlan' is a 200 without leftPlan)
    disconnect?: 'ok' | 'mismatch' | 'notConnected' | 'notFound' | 'rejected' | 'noLeftPlan'
    // the disconnect call takes this long on the fake clock
    disconnectTakesMs?: number
    sessionReadFails?: boolean
    // DX-4423: the session holds no dashboard key: every 50arms_api call is the MCP's error result (the first call after a revoke
    // answers KEY_LAPSED_HALT, a session that never signed in SIGN_IN_HALT; 'revoked' answers KEY_REVOKED_HALT to every tool and never asks) and the connect tools run the request-and-approve dance
    // (world.signIn): approval_required, then approval_pending after `waitMs` on the fake clock, until a test sets `approved`
    // (then the key is stored: the tools work again and session_connect connects to the plan it is given) or `answer`
    signedOut?: 'signed-out' | 'lapsed' | 'revoked'
    // CP-88: the machine has no registration yet
    unregistered?: boolean
    // session_connect refuses (ok: false, 409 plan_archived) / throws
    connectFails?: boolean
    connectThrows?: boolean
    // the first /api/plan-sessions/me call never settles until `release()`
    hangFirstLoad?: boolean
    // DX-5933: the plan read (GET /api/plans/:id) answers no bucket_counts
    planFieldsShape?: 'noNeedsYou'
    // ... and a plan holding this many more cards than the fixture's own (a large plan: 150 would have passed the host's limit with whole card rows)
    extraPlanCards?: number
    // DX-4458: DX-3, a needs-you card with 49 open problems (DX-4443's shape)
    bigCard?: boolean
    // DX-4458: GET /api/issues/<id> answers 500 for this card
    cardFails?: string | string[]
    // DX-4458: ... and the host refuses that card's answer as too large
    cardOversize?: string
    // DX-4336: the session's account uuid (CLAUDE_CODE_ACCOUNT_UUID, set only by a desktop-hosted session); none by default
    accountUuid?: string
    // DX-4806: the process's CLAUDE_CODE_ENTRYPOINT ('claude-desktop' for the desktop app, 'cli' for a terminal); none by default
    entrypoint?: string
    // Further process environment variables the session starts with (the Windows or WSL markers the disk notice reads)
    env?: Record<string, string>
    // DX-5231: a CLAUDE_AUTOCOMPACT_PCT_OVERRIDE the session's process starts with (a person's own)
    autocompactPct?: string
    // DX-5365: what `$.session.version()` answers: the engine's `base` release (default 2.1.298, one under the floor that runs `session.compact` per agent), no `base` at all, or a call that throws
    engineVersion?: { base: string | undefined } | 'throws'
    // DX-5231: the reason the host refuses the plugin's own `/compact` run with (a handler that throws)
    compactRunFails?: string
    // ... what the usage route answers a report with: accepted (default), the dashboard's refusal of a session on no plan (409), a server
    // error (500) or an answer that names no usable cadence
    usageReply?: 'ok' | 'notConnected' | 'boom' | 'noCadence'
    // ... and the cadence it asks for (`report_every_ms`; default 60 s, 50 Arms' own)
    usageEveryMs?: number
    // ... or `$.session.usage()` rejecting with this reason (a host that has no usage reading)
    usageReadFails?: string
    // DX-4340: what GET /api/pacing/line answers (the session's pacing verdict and line): a body (any shape) or an error status; the dashboard's 404 (unrouted) by default
    pacingLine?: { body: unknown } | { status: number }
    // DX-4631: each pacing line read answers only after this long on the harness clock (a slow or hung dashboard); the read is counted when it starts
    pacingHoldMs?: number
    // DX-5593 (C1): what DELETE /api/pacing/agents/claim (the claim given back) answers instead of the real release: an error status, or any body (a 200)
    claimRelease?: { status: number } | { body: unknown }
    // DX-4952: the test puts steps before reads of $.state (`beforeNextRead`), which needs the `state.get` hook from the start
    stateSteps?: boolean
  } = {},
) {
  // DX-4952: the machine asleep. A suspend moves the wall clock (`clock.now`, Date.now) on while no timer runs, which is what a relative
  // setTimeout does across a sleep (the engine's `clock.after` is one): `d.suspend(ms)` moves only what `$.clock.now()` reads, no wait resolves.
  // A hook name registers once, so the kit's own `clock.now` answer is wrapped as mock.clock registers it.
  let asleepMs = 0
  const clockOn = ((event: string, ...rest: any[]) => {
    if (event !== 'clock.now') return (on as any)(event, ...rest)
    const answer = rest.pop()
    return (on as any)(event, ...rest, async (...args: any[]) => {
      const r = await answer(...args)
      return typeof r === 'number' ? r + asleepMs : { ...r, value: r.value + asleepMs }
    })
  }) as typeof on
  // the fake clock starts at 2026-10-03T08:00:00Z, so an `updatedAt` reads as a real age
  const clock = mock.clock(clockOn, { now: Date.parse('2026-10-03T08:00:00.000Z') })
  // DX-4586: a call that never settles (hangFirstLoad) waits on this, not on an hour of fake clock: advancing an hour fires every
  // timer in it (a poll a minute, a report a minute), real time that times a test out under machine load. `release()` lets it answer.
  const hung = (() => { let release!: () => void; const promise = new Promise<void>(r => { release = r }); return { promise, release } })()
  // DX-3900: the surfaces the session draws on, as `$.session.surfaces()` reads them: terminal first under the REPL, then each client in the
  // order it attached. startSession fills it the way the engine does (the desktop app joins AFTER session.start, by session.attach).
  const roster: string[] = []
  on('session.surfaces', () => ({ value: [...roster] }) as any)
  on('session.attach', (_$: any, e: any) => ({ clientId: e.clientId }) as any)
  on('session.detach', (_$: any, e: any) => ({ clientId: e.clientId }) as any)
  const calls: { server: string; tool: string; args: any }[] = []
  const api: { method: string; path: string; body?: any; query?: any }[] = []
  const toasts: string[] = []
  // DX-5365: how many times the plugin asked the engine for its version
  let versionReads = 0
  const toastTimeouts: number[] = []
  const statuses: (string | undefined)[] = []
  const stateWrites: { plugin: string; key: string; value: unknown }[] = []
  const commands: string[] = []
  // DX-5231: the arguments of each `/compact` the plugin ran itself
  const compactRuns: unknown[] = []
  const world = {
    // CP-43 / DX-9227: the session's ready mark as the dashboard holds it (its sign-in marks it, the report that its clear ran marks it again; a test sets it for the sign-in), the releases the plugin reported cleared, a scripted answer to that report,
    // a scripted answer to the plan-less claim, the status a card read answers, what the plan read adds to its answer, and what the /clear command does
    readyMark: null as string | null,
    agentClaim: null as object | null,
    clearedReports: [] as string[],
    // `/50arms connect`: what the three computer-request routes answer (a test scripts another with `routeAnswers`), how the spawned client start ends, and
    // the system the computer says it runs (`hostSystem`)
    computerAsk: { ok: true, state: 'asked', url: 'https://app.example.test/connect/computer/abc', confirm_code: '7KQ2-M9', poll_ms: 3_000, expires_at: '2026-10-03T09:00:00.000Z' } as object,
    computerClaim: { state: 'waiting' } as object,
    computerFailure: { ok: true, state: 'failed' } as object,
    hostSystem: { sysname: 'Windows_NT', release: '10.0.26300' },
    spawnAnswer: { code: 0 } as { code: number; stderr?: string; throws?: string; hold?: Promise<void> },
    clearedRefusal: null as { status: number; body: any } | null,
    // the agent the next plan-less claim hands out, when not the one it held
    agentNext: null as { id: number; name: string; avatar_url: null } | null,
    // how many claims went through `session_connect`; a leave that throws in the engine; what refuses the mark; what holds the plan read and the card read
    leaveDeny: null as string | null,
    planReadHold: null as Promise<void> | null,
    cardReadHold: null as Promise<void> | null,
    // what the plan leave answers instead, as the MCP's tool result; what holds `request_permission` on its way
    planLeaveAnswer: null as { text: string; isError: boolean } | null,
    permissionAskHold: null as Promise<void> | null,
    // a `request_permission` that throws in the engine (a classifier refusal, say), after its hold
    permissionAskDeny: null as string | null,
    // what `request_permission` answers instead of an approval request, and how many were asked
    permissionAskRefused: null as string | null,
    permissionAsks: 0,
    claimsByConnect: 0,
    reposAnswer: null as { status: number; body: any } | null,
    // the team's boards by id (GET /api/boards/:id), and the board each card lives on (GET /api/issues/:id with board_id)
    boards: {} as Record<number, { repo_name: string }>,
    cardBoards: {} as Record<string, number>,
    // the card prefixes of the team's boards: GET /api/issues/batch answers a row for each asked ref with one of them (a Job card's `JOB-<prefix>-<n>` included) and names every other ref in `not_found`
    cardPrefixes: ['CP', 'DX', 'SG'] as string[],
    // the type of each card that is not a Story
    cardTypes: {} as Record<string, string>,
    // the whole dashboard answers nothing but an error: every route call of the session and of the plugin
    dashboardDown: false,
    repos: [] as { name: string; github_remote: { owner: string; repo: string } | null; worktree_card_command?: string[] | null }[],
    cardStatus: {} as Record<string, string>,
    // card id -> the acceptance-criteria counts GET /api/issues/<id> answers when `fields` names them (none seeded: a card with no criteria),
    // or any object to answer as is; and a switch that makes that read answer 500
    cardAc: {} as Record<string, Record<string, unknown>>,
    cardAcFails: false,
    planRead: {} as Record<string, unknown>,
    clearFails: undefined as string | undefined,
    // a /clear that answers but changes nothing
    clearDoesNothing: false,
    // a test can hold the reset's /clear (it waits for the session to be idle, and then runs) and act meanwhile; `clearsStarted` counts the /clears begun, held or not
    clearHold: null as Promise<void> | null,
    // a /compact that has been queued and has not run: its command comes back when this resolves
    compactHold: null as Promise<void> | null,
    clearsStarted: 0,
    // one-shot holds: the next 50arms_api call of that method and path, and the next `$.process.run` of that command line, waits on `hold`; and what holds the plan leave on its way
    // `early`: the answer is made when the call arrives and held on its way back, so it says what the dashboard held then
    apiHolds: [] as { method: string; path: string; hold: Promise<void>; early?: boolean }[],
    processHolds: [] as { command: string; hold: Promise<void> }[],
    // CP-387: while set, the session's server takes every 50arms_api call and answers none of them
    apiHangs: false,
    planLeaveHold: null as Promise<void> | null,
    // every step of a job's end, in the order the plugin took it: `leave <card>`, `clear`, and `mark <repo>` for a mark the dashboard took (a /compact the plugin ran shows here too, as `compact`)
    readySteps: [] as string[],
    // the session id the engine answers: another one after a /clear or a resume
    sessionId: OWN_SESSION.session_id,
    // CP-43 / DX-6692: the server's ready loop as `GET /api/plan-sessions/me` answers it (`ready_loop`), and whether the session agreed to clear (`POST /api/plan-sessions/me/clear-ready`), which lets the
    // rejoin's `PUT /api/plan-sessions/me/ready` leave the ended job the session still holds
    readyLoop: null as { repo: string; job: { kind: 'card'; id: string } | { kind: 'plan'; id: number } | null; ended: boolean } | null,
    clearAgreed: false,
    // CP-55: the release 50 Arms stands behind (`ready_loop.release_id`); the answers name it only while the job has ended
    releaseId: null as string | null,
    // DX-4400: the 50arms_api paths whose answer the MCP sends as `reply_file`, with the body written whole to a local file (a call that asks for one, `reply_to_file`, gets it whatever its path; an answer over the MCP's 40,000-character inline limit comes as one too)
    replyFilePaths: [] as string[],
    // the reply file the title-carrying connect (the plugin's second naming connect) answers with: one the plugin cannot read
    connectReplyFile: null as string | null,
    // the reply file is gone before the plugin reads it (a cleaned temp folder, say)
    replyFileLost: false,
    // the session's MCP relay is older than the clear handshake (0.1.426 or older): it writes no clear file. A current one writes it at every stream connect, nothing released included
    // every file path the plugin read, in order
    fsReads: [] as string[],
    // every file path the plugin checked for existence, in order
    fsExists: [] as string[],
    // every file path the plugin removed, in order
    fsRemoved: [] as string[],
    // CP-43: runs after each existence check is answered, so a test can land a write between two checks of one look
    afterExists: undefined as ((path: string) => void) | undefined,
    listener: (options.listener === undefined ? 'healthy' : options.listener) as string | null,
    listenerStarting: options.listenerStarting ?? false,
    inProgress: [{ id: 'DX-9', title: 'In flight card' }] as { id: string; title: string }[],
    // the plan's other open cards (ToDo, Backlog, Review...) the issues list answers when it is not filtered to In Progress, highest priority first after the In Progress ones; `holds` is what the `fields` tree asks for of each
    otherOpen: [] as { id: string; title: string; waitingOn?: string[]; openProblems?: number; blocked?: boolean; agent?: string }[],
    planId: options.connected === false ? (null as number | null) : 23,
    // DX-5554: the team agent the session signs in as (GET /api/plan-sessions/me `session.agent`), and the stand-alone card it holds instead of a plan
    // (`session.card_id` / `card_title`); neither by default. A session with none of a plan, a card and an agent has no session row (`session: null`).
    agent: null as { id: number; name: string; avatar_url: string | null } | null,
    card: null as { id: string; title: string } | null,
    // CP-149: the session holds a queued job (its plan_sessions row exists with no plan and no card)
    holdsQueuedJob: false,
    // CP-370: the card of the dispatch queue's ask that stands for the session (GET /api/plan-sessions/me `queue_ask`); null for none
    queueAsk: null as string | null,
    // what DELETE /api/plan-sessions/me/card (the band's leave of a held card) answers: the leave works (default), a 500, or a 200 that names no card left
    cardLeave: 'ok' as 'ok' | 'boom' | 'noLeftCard',
    // the order the band's leaves and Revoke ran in: `plan`, `card`, `person-disconnect`, `release` of the team agent
    leaveOrder: [] as string[],
    // DX-5554: what DELETE /api/plan-sessions/me/agent (the release at session exit) answers: `{released}` by default (true while an agent is held), an
    // error status, the engine's refusal (`deny`), or an answer that comes only after `delayMs` on the harness clock / never (`hangs`)
    release: {} as { status?: number; deny?: string; delayMs?: number; hangs?: boolean },
    // DX-5549 / DX-5554: the MCP's agent gate. After a session_connect answered that no team agent is free, every 50arms_api call but the two
    // proposal routes answers that same block (AGENT_GATE_HALT) as an error result, until a session_connect holds an agent
    agentGate: null as 'agent_needed' | 'agent_limit_reached' | 'agent_not_held' | null,
    // DX-4234: the context reads never answer (a hung dashboard), or answer after this many ms of the fake clock
    contextHangs: false,
    contextDelayMs: 0,
    // DX-3421: GET /api/plan-sessions/me (the session-plan read) answers this status (a dashboard fault) instead of the session
    sessionReadStatus: undefined as number | undefined,
    // DX-4234: whether the engine has bound the session. A desktop or headless startup, resume and fork run their SessionStart hook BEFORE it
    // binds (claude.exe: the session holder is empty until the session is built), where `$.mcp.call` and `$.tool.list` throw; `unbind()` /
    // `bind()` model that. Every kit session is bound unless a test unbinds it.
    bound: true,
    plansBody: undefined as unknown,
    // DX-5093: the desktop's Browser pane server (`Claude_Browser`) as the plan-tab keepalive reaches it: whether the session has the server, whether the
    // pane is open, the origins of its tabs, the failures of each tool (the text of an `isError` answer), how long `tabs_context` takes, and the calls made
    // (`tabs_context`, `tabs_create`, `navigate <url> <tabId|->`). Default: the pane holds a tab on the dashboard's site, so a look changes nothing.
    browser: {
      present: true,
      open: true,
      tabs: [new URL(DASHBOARD_URL).origin] as string[],
      errors: {} as Partial<Record<'tabs_context' | 'tabs_create' | 'navigate', string>>,
      rejects: undefined as string | undefined,
      // `tabs_create` hands back a tab that already existed
      reuses: false,
      delayMs: 0,
      calls: [] as string[],
    },
    // the desktop app's session server (`ccd_session_mgmt`) as the title mark reaches it: the app's title of this session and each title the
    // plugin set, in order
    // `afterRead`: one function per get_session, in order, run right after that read answered (the app is renamed between a reader's read and its write, as a model's set_session_title does)
    appSession: { title: 'Tendai: PLAN-23 Agent mode', set: [] as string[], reads: 0, afterRead: [] as (() => void)[], failSet: undefined as string | undefined, setDelayMs: 0, unavailable: false, refused: 0 },
    // CP-226: what else the app's session server answers and records for the restart: this session's id, permission mode and parent (a fork's), each detach and archive
    // call (`moves`, in order, as `<tool> <session_id>`), and a refusal a test scripts for one tool
    appRecord: { sessionId: 'local_test', permissionMode: 'bypassPermissions' as string | undefined, parentSessionId: undefined as string | undefined, moves: [] as string[], refuse: {} as Record<string, string>,
      // CP-226: whether this session was moved to top level (a fork's `detached`), and the records `get_session` answers for other sessions by id (a fork reads its parent's `isArchived`)
      detached: undefined as boolean | undefined, others: {} as Record<string, Record<string, unknown>>,
      // CP-226: run right after each detach or archive took effect, with its move (a test changes the world at that moment, as a fork connecting just then does)
      afterMove: undefined as ((move: string) => void) | undefined },
    // CP-226: what GET /api/plan-sessions/me answers as `clientVersions` (where the session's clients stand against the Upgrade required floors); left out while undefined
    clientVersions: undefined as unknown,
    // CP-241: the description `restart_notice` has in the session's tool list (the platform MCP version marker); the tool is not listed while undefined
    noticeDescription: undefined as string | undefined,
    storeDeleteFails: undefined as string | undefined,
    sessionIdFail: undefined as { skip: number; reason: string } | undefined,
    // CP-226: the app's start-session server (`ccd_session`): each start's arguments, and the answer a test scripts (default: the session started, as the real tool says it)
    appStart: { calls: [] as any[], answer: undefined as { text: string; isError?: boolean } | undefined },
    // CP-226: answers a test scripts for a dashboard route by `<METHOD> <path>`, served before every other route
    // (a function answers by the call's body, null for the kit's own answer)
    routeAnswers: {} as Record<string, { status: number; body: unknown } | ((body: any) => { status: number; body: unknown } | null)>,
    // CP-226: a 50arms_api call (`<METHOD> <path>`) that the engine rejects before the server answers it, with this message (a thrown call, status 0)
    routeThrows: {} as Record<string, string>,
    // CP-169: the desktop app's connectors server (`ccd_connectors`): each `reconnect_session_connector` call's `server`, in order (a stale-MCP hold asks for none: the reconnect re-dials only a failed server, EV-205)
    connectors: { reconnects: [] as string[] },
    // DX-4233: the plugin server's tools the session lists (see toolListAnswer)
    // 'signed-out': the server a session with no key has connected, which lists only `session_connect` and `restart_notice`, so the engine rejects every other tool as "no connected MCP tool";
    // once the key is stored the list follows `listDelayMs` later on the fake clock (the app updates its tool list a little after the sign-in); `keyStoredAt` is when the key was stored (a sign-in's approval sets it, else the first read of the list that finds the key stored)
    tools: 'full' as 'full' | 'old' | 'none' | 'signed-out',
    listDelayMs: 0,
    keyStoredAt: null as number | null,
    // DX-4234: the engine's file-exists check rejects with this text (a disk fault), when set
    fsError: undefined as string | undefined,
    // DX-4234: other sessions that hold a connection record on disk (a session a /clear ended that was on a plan)
    records: [] as string[],
    // DX-4234: whether this session has a connection record on disk (a connected session does; a signed-out or unconnected one does not)
    localRecord: options.connected !== false,
    // DX-4234: what GET /api/reminders/event/<event> answers: the default EVENT_TEXT(event), a text, or a status
    eventText: {} as Record<string, string>,
    // CP-146: the policy bundle the stand-in serves: its version, the lowest plugin version it accepts, the version of the floor lines the team holds, the events a test adds or replaces by catalog key,
    // and a whole-answer override (an error status with its body). a bundle has no per-event failure: a failed read is `bundle.override`.
    bundle: { version: BUNDLE_VERSION, minPlugin: '0.17.0', floorVersion: null as string | null, events: {} as Record<string, ReturnType<typeof bundleEvent>>, override: undefined as undefined | { status: number; body?: unknown }, omitted: [] as string[] },
    pluginVersion: PLUGIN_VERSION,
    // CP-146: what the plugin read and sent: each bundle read's query, each POST /api/plan-sessions/me/behavior-events body (`{reports: [...]}`), each PUT /api/plan-sessions/me/plugin-floor body
    bundleReads: [] as { plugin_version?: string; known_version?: string }[],
    deliveryReports: [] as { body: any }[],
    // DX-8225: what the requested-endpoints read answers as its `computed` (null: the session read no spec), each read's query and whether it asked for a file, and a whole-answer override
    requestedEndpoints: null as unknown,
    // CP-171: what the open-refs read answers as its `computed` (null: none), each read's query and whether it asked for a file, and a whole-answer override
    openRefs: null as unknown,
    // CP-298: `conversation`, the conversation the read named, recorded only when it named one
    openRefReads: [] as { plugin_version?: string; agent_id?: string; reply_to_file?: boolean; conversation?: string }[],
    openRefsOverride: undefined as undefined | { status: number; body?: unknown },
    requestedEndpointReads: [] as { plugin_version?: string; reply_to_file?: boolean }[],
    requestedEndpointsOverride: undefined as undefined | { status: number; body?: unknown },
    // CP-166: what the role read (`GET /api/plan-sessions/me/role`) answers as its `computed` (null: a session on neither a plan nor a card), each read's query and whether it asked for a file, and a whole-answer override
    role: null as unknown,
    // DX-8624: the card's policy parts the role read answers as `card_policies` (empty for a session holding no card; undefined: a malformed answer without the key)
    cardPolicies: [] as unknown,
    roleReads: [] as { plugin_version?: string; reply_to_file?: boolean }[],
    roleOverride: undefined as undefined | { status: number; body?: unknown },
    // CP-236: the role read made at a moment (`moment`, `moment_id` in its query) answers `{computed: role, moment_texts}`. `momentTexts` are the texts a test made up for a moment (a moment it does not set answers the kit's default: the
    // texts the bundle told for that moment's event before the role read carried them, `defaultMomentTexts`); `momentReads` each such read's query (`roleReads` lists only the reads with no moment); `momentsRecorded` each occurrence the
    // stand-in recorded, once per id (as the dashboard records a repeated id's read nothing); `momentOverride` an error answer for every moment read while set (`roleOverride` answers them too, as it answers the whole route);
    // `momentThrows` the engine's refusal of the call; `momentDelayMs` how long after it is asked a read answers (it records then, whether the plugin still waits or not)
    momentTexts: {} as Record<string, unknown[]>,
    momentReads: [] as { moment?: string; moment_id?: string; plugin_version?: string; reply_to_file?: boolean }[],
    momentsRecorded: [] as { moment: string; moment_id: string }[],
    momentOverride: undefined as undefined | { status: number; body?: unknown },
    momentThrows: undefined as undefined | string,
    momentDelayMs: 0,
    // a one-shot hold of the next role read, one made at a moment too: its answer is made as the call arrives (`reached` is then called) and is on its way until `until` resolves
    roleHold: null as null | { reached: () => void; until: Promise<void> },
    // the same for the next `session_connect` the plugin makes itself: it connects nothing until `until` resolves
    connectHold: null as null | { reached: () => void; until: Promise<void> },
    // DX-8226: the stand-in MCP answers a `reply_to_file` call inline instead of with the file form (a broken MCP), or names a sha256 that is not the file's
    inlineReplies: false,
    // the paths the stand-in MCP answered with the file form, in order; and whether the machine refuses the plugin's write of an over-cap text's carrier file
    repliedAsFile: [] as string[],
    carrierWriteFails: false,
    // only the carrier files whose path holds this text (an event's name) cannot be written
    carrierWriteFailsFor: null as string | null,
    // CP-249: a path part whose write the machine refuses (any file)
    fsWriteDeniedFor: null as string | null,
    replySha256: undefined as string | undefined,
    floorSends: [] as { body: any }[],
    // DX-4234: what the server's `restart_notice` tool answers (DX-4632): `{notice: null}` unless a test sets a JSON answer (`json`), a raw
    // result (`raw`), or a rejection (`deny`). `delayMs` / `hangs`: it answers late / never.
    restart: {} as { json?: unknown; raw?: unknown; deny?: string; delayMs?: number; hangs?: boolean },
    // DX-4508: this session's sub-agents as `$.agent.list()` answers them (the engine's own list), none by default
    agents: [] as { id: string; type: string; description: string; status: string; parentId?: string }[],
    // CP-426: the engine cannot answer that list
    agentsUnreadable: false,
    titleSeen: undefined as string | undefined,
    // DX-4997: what GET /api/plan-sessions/me/pause answers as `pause` (null, an agent pause, a usage pause)
    pause: null as unknown,
    // DX-5692: what GET /api/plan-sessions/me/owed-comments answers as `owedComments` (the comments the session still owes an answer)
    owedComments: [] as unknown[],
    // DX-4235: a per-route override of a report's answer (`<METHOD> <path>`): an error status (with its body), the engine's refusal (`deny`), or an answer that comes only after `delayMs` on the harness clock
    reportReplies: {} as Record<string, { status?: number; body?: unknown; deny?: string; delayMs?: number }>,
    // CP-292: the open-permission-prompt reports (PUT /api/plan-sessions/me/permission-prompt) the stand-in took, in order, as the route stores them: a report at or before the stored `reported_at` answers `stale` and changes nothing
    permissionPrompts: [] as { open_since: string | null; reported_at: string }[],
    permissionPromptStored: null as { open_since: string | null; reported_at: string } | null,
    // each report of a question the session asked (POST /api/plan-sessions/me/question-asked) that reached the stand-in, and what it answers; a `reportReplies` entry for the route answers
    // an error, the engine's refusal or a delay
    questionReports: [] as { body: any; background: unknown }[],
    questionAnswer: { asked_in_wrong_place: false, text: null } as { asked_in_wrong_place: boolean; text: string | null },
    // CP-366: each report of what the session's person typed (POST /api/plan-sessions/me/person-message) that reached the stand-in, taken or refused, in order
    personMessages: [] as string[],
    // those of them the stand-in took
    personMessagesTaken: [] as string[],
    // DX-4993: the context `$.session.usage()` answers (tokens now, the model's window): none by default, a session before its first response
    context: {} as { tokens?: number; window?: number },
    // DX-4993: files on the fixture's disk by path (the compaction control the relay writes), as `$.fs.exists` / `$.fs.read` see them
    files: {} as Record<string, string>,
    // CP-175: a file's modification time (epoch ms) as `$.fs.stat` answers it; a file with none answers 0
    fileTimes: {} as Record<string, number>,
    // CP-439: the refusal `$.fs.read` answers for a file that exists but cannot be read, by its path; none by default
    fsReadDenial: undefined as undefined | ((path: string) => string | undefined),
    // CP-450: how long `$.fs.read` takes to answer a file, by its path; none answers at once
    fsReadDelayMs: {} as Record<string, number>,
    // DX-4993: what `git status --porcelain=v1 -b` prints in the session's directory (the resume briefing), or its exit code when it fails
    gitStatus: { exitCode: 0, stdout: '## main...origin/main\n' } as { exitCode: number; stdout: string },
    // CP-206: extra fields a card connect (`session_connect` with a card id as target) answers in its body, by that id: `fixJob` (a fix Job card's job), `queueItem` ({purpose, context})
    cardConnect: {} as Record<string, Record<string, unknown>>,
    // CP-390: the error a card connect the plugin makes is refused with (409), by the card's id; none by default
    cardConnectRefused: {} as Record<string, string>,
    // CP-215 (DX-7788): what DELETE /api/plan-sessions/me/connect (a fix Job card given back with its worktree error) answers: the dashboard's accepted answer by default
    giveBack: { status: 200, body: { ok: true } } as { status: number; body: unknown },
    // What a `$.process.run` answers by its program (argv[0], for example `df` or `cmd.exe`); a program with no entry answers the git status above. An entry may be a function of the whole argv and the folder it runs in, for a program a test answers per command.
    processes: {} as Record<string, ProcessAnswer | ((argv: string[], cwd: string | undefined) =>ProcessAnswer | Promise<ProcessAnswer>)>,
    // the folder the session's shell is in (null: it cannot be read), and the session's project root
    cwd: SESSION_ROOT as string | null,
    root: SESSION_ROOT,
    // DX-4336: the rate-limit windows `$.session.usage()` answers (none by default: a session off a subscription, or before its first response)
    rateLimits: [] as { kind: string; percentUsed: number; resetsAt?: string }[],
    // DX-4423: null while the session holds a key
    signedOut: (options.signedOut ?? null) as 'signed-out' | 'lapsed' | 'revoked' | null,
    signIn: { requested: false, approved: false, waitMs: 45_000, expireAfterCalls: undefined as number | undefined, answer: undefined as { text: string; isError?: boolean; waits?: boolean } | undefined, calls: [] as any[] },
    // CP-88: the machine's registration. Registered by default; `unregistered` opens it. A `registration_only` call is kept out of `calls` (the suites that count the
    // sign-in's session_connect calls stay about their own subject) and recorded here: the first answers required, the next ones wait `waitMs` and answer pending until `registered` is set
    fixJobGiveBack: null as { status: number; body: any } | null,
    machine: { registered: !options.unregistered, requested: false, waitMs: 45_000, refuse: false as false | 'deny' | 'error', active: 0, maxActive: 0, calls: [] as any[] },
    // DX-4435: what the key's own claim route (POST /api/permission-requests/:publicId/claim) answers: a status, or 'notFound'
    // DX-4686: the key's claim route answers only after this long on the harness clock (a step after the plan load that holds the refresh lock)
    permissionClaimDelayMs: 0,
    permissionClaim: 'pending' as 'pending' | 'approved' | 'claimed' | 'denied' | 'expired' | 'notFound' | 'boom',
    // DX-4530: the subset the owner granted, which the claim answers once approved (and on every later, `claimed`, claim)
    permissionGranted: ['team.members.view'] as string[],
    // the call a refusal opened the request for, which the claim answers as `refused_call`; null for a request asked for with request_permission
    permissionRefusedCall: null as { method: string; path: string } | null,
    cards: [
      {
        id: 'DX-1',
        title: 'First card',
        priority: 5,
        problems: [
          { id: 11, type: 'question', statement: 'Which route?', open: true },
          { id: 12, type: 'action', statement: 'Allow the site', open: true },
        ],
      },
      {
        id: 'DX-2',
        title: 'Second card',
        priority: 3,
        problems: [{ id: 21, type: 'question', statement: 'Second one?', open: true }],
      },
    ] as Card[],
  }
  if (options.bigCard) world.cards.push(bigCard())
  // CP-55: the ready loop as the server answers it, with the release it stands behind only while the job has ended
  const readyLoopView = () => (world.readyLoop === null ? null : { ...world.readyLoop, release_id: world.readyLoop.ended ? world.releaseId : null })
  // DX-5232: every card of the plan (any status, either board): the fixture's own cards and the others
  const planCardIds = [...new Set([...PLAN_CARD_IDS, ...world.cards.map(c => c.id), ...Array.from({ length: options.extraPlanCards ?? 0 }, (_, i) => `DX-${1000 + i}`)])]
  // the plan's Needs You bucket counts CARDS holding an open problem, on the plan read
  const needsYouCards = () => world.cards.filter(c => c.problems.some(p => p.open)).length
  const plans = [
    { id: 23, ref: 'PLAN-23', name: options.planName ?? '50 Arms plugin', status: 'building', archived_at: null, get bucket_counts() { return { 'needs-you': needsYouCards() } } },
    { id: 24, ref: 'PLAN-24', name: 'Agent mode', status: 'building', archived_at: null, bucket_counts: { 'needs-you': 0 } },
    { id: 25, ref: 'PLAN-25', name: 'Archived', status: 'done', archived_at: 'x', bucket_counts: {} },
  ]

  fixturesOf.set(on, [...(fixturesOf.get(on) ?? []), world])

  function route(method: string, path: string, body: any, query: any) {
    if (world.dashboardDown) return reply({ error: 'the dashboard is down' }, 503)
    const answers = world.routeAnswers[`${method} ${path}`]
    const scripted = typeof answers === 'function' ? answers(body) : answers
    if (scripted !== undefined && scripted !== null) return reply(scripted.body, scripted.status)
    if (method === 'POST' && /^\/api\/plan-sessions\/me\/start-names\/start-[A-Za-z0-9_-]+\/(started|given-up)$/.test(path)) return reply({ outcome: 'recorded' })
    if (method === 'POST' && path === '/api/computer-requests') return reply(world.computerAsk)
    if (method === 'POST' && path === '/api/computer-requests/claim') return reply(world.computerClaim)
    if (method === 'POST' && path === '/api/computer-requests/failure') return reply(world.computerFailure)
    if (method === 'GET' && path === '/api/plan-sessions/me') {
      // DX-4233: GET /api/plan-sessions/me answers this as its body, whatever its shape (a string makes the plugin's session read throw)
      if (world.plansBody !== undefined) return reply(world.plansBody)
      if (world.sessionReadStatus !== undefined) return reply({ error: 'session boom' }, world.sessionReadStatus)
      if (options.sessionReadFails) return reply({ error: 'boom' }, 500)
      return reply({
        // DX-5551 / DX-5553: the session row as the plan_session resource projects it, for any registered session (on a plan, holding a card, or
        // on neither); null only for a session with no row
        session:
          world.planId === null && world.card === null && world.agent === null
            ? null
            : {
                session_id: SESSION_ID,
                plan_id: world.planId,
                plan_name: world.planId === null ? null : (plans.find(p => p.id === world.planId)?.name ?? 'Far plan'),
                card_id: world.card?.id ?? null,
                card_title: world.card?.title ?? null,
                agent: world.agent,
                ready: world.readyMark === null ? null : { repo: world.readyMark, since: '2026-10-03T08:00:00.000Z' },
              },
        // DX-5553: a session holding a card is bound to work and keeps its health, as one on a plan does
        sessionListenerAttached:
          options.rawListener !== undefined
            ? options.rawListener
            : (world.planId === null && world.card === null) || world.listener === null
            ? null
            : { attached: options.attached ?? world.listener === 'healthy', state: world.listener, nextStep: world.listener === 'healthy' ? null : NEXT_STEP(world.listener), starting: world.listenerStarting, reason: world.listener === 'healthy' ? null : { text: NEXT_STEP(world.listener) } },
        // DX-6692: the session's ready loop and whether its job has ended, as the server judges it
        ready_loop: readyLoopView(),
        queue_ask: world.queueAsk === null ? null : { card_id: world.queueAsk },
        ...(options.dashboardUrl === NO_DASHBOARD_URL ? {} : { dashboard_url: options.dashboardUrl === undefined ? DASHBOARD_URL : options.dashboardUrl }),
        ...(world.clientVersions === undefined ? {} : { clientVersions: world.clientVersions }),
      })
    }
    // CP-226: the restart progress route takes every report (a test scripts a refusal through routeAnswers) and answers the step
    if (method === 'POST' && path === '/api/session-restart-progress') return reply({ step: body?.step })
    const planOne = /^\/api\/plans\/(\d+)$/.exec(path)
    if (method === 'GET' && planOne) {
      const p = plans.find(x => x.id === Number(planOne[1]))
      if (!p) return reply({ error: 'nope' }, 404)
      return reply({
        id: p.id,
        ref: p.ref,
        name: p.name,
        status: p.status,
        card_count: planCardIds.length,
        ...(options.noBreakdown ? {} : { status_breakdown: options.breakdown ?? DEFAULT_BREAKDOWN }),
        // as the real route answers: `bucket_counts` always (the needs-you bucket counts CARDS holding an open problem)
        ...(options.planFieldsShape === 'noNeedsYou' ? {} : { bucket_counts: { 'needs-you': needsYouCards() } }),
        ...world.planRead,
      })
    }
    // CP-135: the plan's card-list route answers whole card rows (measured on PLAN-129: about 4.6 KB each, 14 In Progress cards = 64,825 characters), which the
    // host refuses past its limit; the issues list answers the compact row (about 0.5 KB) and takes the plan and status as its filter.
    // CP-135: the In Progress cards come from the issues list (the compact row, about 0.5 KB each), with the plan and status as its filter; the plan's card-list route answers whole rows (about 4.6 KB each: 14 cards went over the host's limit)
    if (method === 'GET' && path === '/api/issues' && query?.filter?.plans?.id?.eq !== undefined) {
      if (options.inProgressFails) return reply({ error: 'in-progress boom' }, 500)
      // the In Progress read filters on the status; the briefing's work-list read does not (the issues list leaves closed cards out by itself)
      const wholeList = query.filter.status === undefined
      if (wholeList && options.workListFails) return reply({ error: 'work-list boom' }, 500)
      const all = wholeList ? [...world.inProgress, ...world.otherOpen] : world.inProgress
      const row = (c: any) => ({
        id: c.id, type: 'Story', title: c.title, status: world.inProgress.includes(c) ? 'In Progress' : 'ToDo', parent_id: null, priority: 4, rev: 1, created_at: 1, updated_at: 1, assigned_agent: c.agent === undefined ? null : `agent-${c.agent}`, content_hash: 'h'.repeat(64),
        ...(query.fields?.assigned_agent_name ? { assigned_agent_name: c.agent ?? null } : {}),
        ...(query.fields?.open_problem_count ? { open_problem_count: c.openProblems ?? 0 } : {}),
        ...(query.fields?.waiting_on_dep_ids ? { waiting_on_dep_ids: Object.fromEntries((c.waitingOn ?? []).map((id: string, i: number) => [id, 1000 + i])) } : {}),
        ...(query.fields?.blocked ? { blocked: c.blocked ? { at: 1, reason: 'held' } : null } : {}),
      })
      return reply({
        issues: all.slice(0, query.limit).map(row),
        ...(options.noInProgressTotal ? {} : { total: wholeList ? all.length : (options.inProgressTotal ?? world.inProgress.length) }),
      })
    }
    const cardBoard = /^\/api\/issues\/([A-Z][A-Z0-9]*-[0-9]+)$/.exec(path)
    if (method === 'GET' && cardBoard && query?.fields?.board_id === true && world.cardBoards[cardBoard[1]] !== undefined) return reply({ id: cardBoard[1], type: world.cardTypes[cardBoard[1]] ?? 'Story', board_id: world.cardBoards[cardBoard[1]] })
    const issue = /^\/api\/issues\/([A-Z]+-\d+)$/.exec(path)
    if (method === 'GET' && issue && [options.cardFails ?? []].flat().includes(issue[1])) return reply({ error: 'boom' }, 500)
    if (method === 'GET' && issue && options.cardOversize === issue[1]) return text({ oversize: true })
    // the held card's progress read (the band's donut): the acceptance-criteria counts the test seeded for the card; none seeded is a card with no criteria
    if (method === 'GET' && issue && query?.fields?.ac_total) {
      if (world.cardAcFails) return reply({ error: 'progress boom' }, 500)
      return reply({ id: issue[1], title: 'x', ...(world.cardAc[issue[1]] ?? { ac_total: 0, ac_done: 0 }) })
    }
    if (method === 'GET' && issue) {
      const c = world.cards.find(x => x.id === issue[1])
      if (!c) return reply({ error: 'nope' }, 404)
      // as the real route answers: scalars always, a relation only when `fields` names it
      return reply({ id: c.id, title: c.title, ...(world.cardStatus[c.id] === undefined ? {} : { status: world.cardStatus[c.id] }), ...(query?.fields?.problems ? { problems: c.problems } : {}), ...(query?.fields?.open_problem_count ? { open_problem_count: c.problems.filter(p => p.open).length } : {}) })
    }
    // DX-4336: the usage route as it answers a report (50 Arms handleUsage's view)
    if (method === 'PUT' && path === '/api/plan-sessions/me/usage') {
      if (options.usageReply === 'boom') return reply({ error: 'usage boom' }, 500)
      if (options.usageReply === 'notConnected') return reply({ error: 'session_not_connected', message: 'This session is not connected to a plan.' }, 409)
      if (options.usageReply === 'noCadence') return reply({ applied: true })
      return reply({ applied: true, report_every_ms: options.usageEveryMs ?? 60_000 })
    }
    if (method === 'POST' && /^\/api\/permission-requests\/[^/]+\/claim$/.test(path)) {
      if (world.permissionClaim === 'notFound') return reply({ error: 'Not found' }, 404)
      if (world.permissionClaim === 'boom') return reply({ error: 'boom' }, 500)
      const decided = world.permissionClaim === 'approved' || world.permissionClaim === 'claimed'
      return reply({ status: world.permissionClaim, granted: decided ? world.permissionGranted : null, refused_call: world.permissionRefusedCall })
    }
    // DX-9227: the session's report that its /clear ran (`POST /api/plan-sessions/me/cleared {release_id}`, plan-sessions-routes handleCleared). While the release stands (the job ended, the session agreed, the release is the one the
    // stream named) the ended job the session still holds is left and the session is marked ready for the loop's repo, in one step; any other release changes nothing. The answer is the mark the session holds now, so a repeat after a lost reply reads it again.
    if (method === 'POST' && path === '/api/plan-sessions/me/cleared') {
      world.clearedReports.push(body.release_id)
      if (world.clearedRefusal !== null) return reply(world.clearedRefusal.body, world.clearedRefusal.status)
      const loop = world.readyLoop
      if (loop !== null && loop.ended && world.clearAgreed && world.releaseId === body.release_id) {
        const held = world.planId !== null ? world.planId : world.card !== null ? world.card.id : null
        if (held !== null) world.readySteps.push(`leave ${held}`)
        world.planId = null
        world.card = null
        world.readyMark = loop.repo
        world.clearAgreed = false
        world.readyLoop = { repo: loop.repo, job: null, ended: false }
        world.readySteps.push(`mark ${loop.repo}`)
      }
      return reply({ rejoined: world.readyMark !== null, repo: world.readyMark, since: world.readyMark === null ? null : '2026-10-03T08:00:00.000Z', ready_loop: readyLoopView() })
    }
    // the plan-less claim: an open route, so the hold gate lets it through, and a no-agent answer is a 200
    if (method === 'POST' && path === '/api/plan-sessions/me/agent') {
      if (world.agentClaim !== null) return reply(world.agentClaim)
      world.agent = world.agentNext ?? world.agent ?? { id: 6, name: 'Tendai', avatar_url: null }
      world.agentGate = null
      return reply({ state: 'agent_held', agent: world.agent, instruction: 'Use this name.' })
    }
    // as the real routes answer: the list pages (50 by default), one repo by name is its bare row, and `github_remote` is opt-in on both: a read whose `fields` does not name it gets none
    // `worktree_card_command` is opt-in too, and a repo that sets none declares null
    const repoRow = (r: (typeof world.repos)[number]) => {
      const { worktree_card_command, ...rest } = r
      return { name: r.name, ...(query?.fields?.github_remote === true ? { github_remote: rest.github_remote } : {}), ...(query?.fields?.worktree_card_command === true ? { worktree_card_command: worktree_card_command ?? null } : {}) }
    }
    if (method === 'GET' && path === '/api/repos') {
      if (world.reposAnswer !== null) return reply(world.reposAnswer.body, world.reposAnswer.status)
      const from = query?.offset ?? 0
      return reply({ repos: world.repos.slice(from, from + (query?.limit ?? 50)).map(repoRow), total: world.repos.length })
    }
    if (method === 'GET' && path === '/api/issues/batch') {
      const ids = String(query?.ids ?? '').split(',')
      const isCard = (ref: string) => world.cardPrefixes.includes(ref.replace(/^JOB-/, '').split('-')[0])
      return reply({ issues: ids.filter(isCard).map(id => ({ id, type: id.startsWith('JOB-') ? 'Job' : 'Story', title: `Card ${id}`, status: 'In Progress' })), not_found: ids.filter(id => !isCard(id)) })
    }
    const boardOne = /^\/api\/boards\/([0-9]+)$/.exec(path)
    if (method === 'GET' && boardOne) return world.boards[Number(boardOne[1])] === undefined ? reply({ error: 'Not found' }, 404) : reply({ id: Number(boardOne[1]), ...world.boards[Number(boardOne[1])] })
    const repoOne = /^\/api\/repos\/([^/]+)$/.exec(path)
    if (method === 'GET' && repoOne) {
      const row = world.repos.find(r => r.name === repoOne[1])
      return row === undefined ? reply({ error: 'Not found' }, 404) : reply(repoRow(row))
    }
    if (method === 'DELETE' && path === '/api/plan-sessions/me/connect') {
      // CP-326: an accepted give-back ends the session's hold of the card it names, as the dashboard's leave does
      if (world.giveBack.status < 300 && world.card?.id === query?.target) world.card = null
      return reply(world.giveBack.body, world.giveBack.status)
    }
    // DX-9096, CP-344: the give-back of a job accepted beside a plan or card; `world.fixJobGiveBack` is the refusal a test scripts (answers ok otherwise)
    if (method === 'POST' && /^\/api\/dispatch-queue\/jobs\/[^/]+\/give-back$/.test(path)) return world.fixJobGiveBack === null ? reply({ ok: true }) : reply(world.fixJobGiveBack.body, world.fixJobGiveBack.status)
    return reply({ error: `unrouted ${method} ${path}` }, 404)
  }

  // DX-4233: the dashboard server's `plan_events_wait` as the contract words it (50 Arms packages/platform-mcp): answers
  // the records after the call's cursor (those at or below it are dropped; an answer itself is never a drain), or an empty list
  // when `timeout_ms` passes on the fake clock; or {stopped}. A test scripts one-off answers (`script`) and feeds events (`push`).
  const server = {
    calls: [] as { plan_id: number; cursor: string | null; timeout_ms: number; transcript_path?: string; session_root?: string }[],
    // CP-296: a server from before the release that takes `session_root` (0.1.806 or older) refuses a call that carries it: as a rejection, or as an error result; null is a server that takes it
    refusesRoot: null as 'rejection' | 'error result' | null,
    buffer: [] as { cursor: string; text: string; urgent: boolean; idleOnly?: boolean; acks: { eventId: number; attempt: number }[]; askCard?: string; shownReport?: string }[],
    plan: undefined as number | undefined,
    script: [] as (() => any)[],
    stopped: undefined as { reason: string; detail: string; fix: string } | undefined,
    wake: null as (() => void) | null,
    // CP-290: ends the wait that is open now, with no events: a newer wait does, as on the real server
    endOlderWait: null as (() => void) | null,
    // a call that finds nothing waits until an event is pushed and never on the fake clock, so a test that moves the clock a long way
    // (a 30-minute cache, a sub-agent's life) does not also run a 20 s wait per step. A test of the wait itself sets how long it lasts
    // on the fake clock: the call's own `timeout_ms`, or this many ms.
    holdMs: undefined as number | 'timeout_ms' | undefined,
    // DX-5398: waits in flight now and the most there ever were together (the relay holds exactly one wait loop)
    inFlight: 0,
    maxInFlight: 0,
    dropped: 0,
  }
  async function planEventsWait(args: any) {
    server.inFlight++
    server.maxInFlight = Math.max(server.maxInFlight, server.inFlight)
    try {
      return await planEventsWaitOnce(args)
    } finally {
      server.inFlight--
    }
  }
  async function planEventsWaitOnce(args: any) {
    server.calls.push(args)
    server.endOlderWait?.()
    if (server.refusesRoot !== null && args.session_root !== undefined) {
      // the words of the real server (0.1.805), its list printed over several lines
      const refusal = `MCP error -32602: Input validation error: Invalid arguments for tool plan_events_wait: ${JSON.stringify([{ code: 'unrecognized_keys', keys: ['session_root'], path: [], message: "Unrecognized key(s) in object: 'session_root'" }], null, 2)}`
      return server.refusesRoot === 'rejection' ? { deny: refusal } : { value: { content: [{ type: 'text', text: refusal }], isError: true } }
    }
    // DX-4993 / DX-6692: the stream's first frames on a connect are the session's compaction control, then its clear control. The relay writes the compaction file, then
    // the clear file, each `control: null` while nothing is asked. Neither is written while the stream is not up (`world.listener`)
    if (world.listener === 'healthy') {
      const compactionFile = `${HOME_DIR}/.config/danxbot/compaction/${SESSION_ID}.json`
      if (!(compactionFile in world.files)) world.files[compactionFile] = JSON.stringify({ v: 1, sessionId: SESSION_ID, control: null, askedAt: null })
      const clearFile = `${HOME_DIR}/.config/danxbot/clear/${SESSION_ID}.json`
      if (!(clearFile in world.files)) world.files[clearFile] = JSON.stringify({ v: 1, sessionId: SESSION_ID, control: null, askedAt: null })
    }
    const scripted = server.script.shift()
    if (scripted) return scripted()
    if (server.stopped) return { value: text({ stopped: server.stopped }) }
    // one plan: a call naming another plan than the last starts clean
    if (server.plan !== args.plan_id) server.buffer = []
    server.plan = args.plan_id
    // one cursor, opaque: what follows the record that carries it. An answer is never a drain (records stay until a LATER call presents their cursor), but
    // DX-5398: the real server DROPS every record at or below the cursor a call presents (the cursor acknowledges them), so a record the caller took and has
    // not delivered is gone from the server once the next poll presents its cursor; `dropped` counts them. A cursor the buffer does not hold (one the test
    // seeded) drops nothing and leaves every record
    if (args.cursor !== null) {
      const at = server.buffer.findIndex(r => r.cursor === args.cursor)
      if (at !== -1) {
        server.dropped += at + 1
        server.buffer = server.buffer.slice(at + 1)
      }
    }
    const ready = () => server.buffer
    if (ready().length === 0) {
      const woken = new Promise<void>(resolve => (server.wake = resolve))
      let isReplaced = false
      const replaced = new Promise<void>(resolve => (server.endOlderWait = () => resolve(void (isReplaced = true))))
      await Promise.race([woken, replaced, ...(server.holdMs === undefined ? [] : [clock.sleep(server.holdMs === 'timeout_ms' ? args.timeout_ms : server.holdMs)])])
      if (isReplaced) return { value: text({ events: [] }) }
      server.wake = null
      server.endOlderWait = null
    }
    return { value: text({ events: ready() }) }
  }
  // what the plugin handed the session as a prompt (the relayed events only: a test's own prompts are not recorded), and the rows it
  // appended to the conversation with $.session.append (DX-4793: since Claude Code 2.1.293 the kit lets the append through and calls the
  // test's session.append hook with the row; what the live engine then does with the row is proved on a live session)
  const delivered: { text: string }[] = []
  // DX-5093: every prompt the plugin submitted, marked or not (`delivered` holds only the plan-event ones)
  const submitted: string[] = []
  // what every prompt the session took carried beside its text, the plugin's own prompts too (a test sees no answer of those)
  const promptContexts: string[] = []
  // every prompt submit the plugin made, refused ones too, with the fake-clock time it was made at (a retry is one of these; the outbox tests count them)
  const attempts: { at: number; text: string }[] = []
  const told: string[] = []
  const deliveryFlags = {
    submitDrops: undefined as string | undefined,
    submitRejects: undefined as string | undefined,
    duringPrompt: undefined as undefined | (() => Promise<void>),
    appendRejects: undefined as string | undefined,
    // DX-5398: while set, a prompt submit settles only when this resolves (see relay.holdPrompts)
    promptGate: undefined as undefined | Promise<void>,
    promptsHeld: 0,
  }
  // DX-4793: the row a plugin appends is one user message of text blocks; a test sets appendRejects to make the engine refuse it
  on('session.append', (_$: any, e: any, next: any) => {
    if (deliveryFlags.appendRejects !== undefined) return { deny: deliveryFlags.appendRejects } as any
    told.push(e.message.content.map((block: any) => block.text).join(''))
    return next(e)
  })
  // the engine answers a turn's start with its id
  on('turn.start', () => ({ turnId: 't1' }) as any)
  on('prompt.submit', async (_$: any, e: any) => {
    attempts.push({ at: clock.now(), text: e.text })
    await deliveryFlags.duringPrompt?.()
    // DX-5398: the engine (claude.exe 2.1.299) settles a plugin's `$.prompt.submit` only when the queued prompt ENTERS the session, which behind a
    // running turn is when the turn ends. The prompt is then recorded as submitted at that moment, not at the call.
    const gate = deliveryFlags.promptGate
    if (gate !== undefined) {
      deliveryFlags.promptsHeld++
      try {
        await gate
      } finally {
        deliveryFlags.promptsHeld--
      }
    }
    if (deliveryFlags.submitRejects !== undefined) throw new Error(deliveryFlags.submitRejects)
    if (deliveryFlags.submitDrops !== undefined) return { drop: deliveryFlags.submitDrops } as any
    submitted.push(e.text)
    promptContexts.push(...((e.context ?? []) as string[]))
    if (e.text.startsWith(RELAY_MARKER)) delivered.push({ text: e.text })
    // core answers the context it was given beside the text
    return { text: e.text, context: e.context } as any
  })

  // DX-4340: the pacing line is read by every session at start and by each spawn: kept out of `calls` and `api` so the suites that count a
  // load's reads stay about their own subject, and answered unknown (pacing off) unless a test gives `pacingLine`
  // DX-4234: the engine's own refusal of an engine call made before the session is bound (claude.exe 2.1.286, the `Yu()` guard), and the calls
  // that hit it: a test asserts a hook made none
  const unboundCalls: string[] = []
  const unboundCall = (call: string) => {
    unboundCalls.push(call)
    return { deny: `${call} is not available in this mode: no session is bound in this process (the REPL has not mounted and no headless session is built); catch it and carry on` } as any
  }
  const notConnected = () => options.mcp === 'down'
  const sessionServers = () => options.servers ?? [SERVER]
  // every dashboard server name a hook called, whichever the session has
  const serversCalled = new Set<string>()
  const pacingReads: number[] = []
  // DX-5593: the spawn claim (POST /api/pacing/agents/claim) and its give-back (DELETE ...?client_token=): every attempt, the ids 50 Arms allowed, the ids given back (each by the token its claim carried)
  const claimAttempts = { n: 0 }
  const claimsAllowed: string[] = []
  const claimsReleased: string[] = []
  // DX-8451 (DEC-3533): the claim each client token names, so a give-back by token is recorded as the claim it gives back
  const claimIdsByToken = new Map<string, string>()
  // DX-5593 (N2): the body of every claim POST, to see what reading it carried
  const claimBodies: any[] = []
  const heldClaims = new Set<string>()
  // DX-4234: the paths of the context reads (see isContextRead), in order
  const contextReads: string[] = []
  // DX-4632: the arguments of each `restart_notice` call
  const restartCalls: unknown[] = []
  // DX-5554: each release of the session's team agent (DELETE /api/plan-sessions/me/agent), kept out of `calls` and `api` like the context reads
  const releaseCalls: { method: string; path: string; background: unknown }[] = []
  // CP-89: each call of the band's Revoke route (POST /api/plan-sessions/me/person-disconnect), kept out of `calls` and `api` like the release
  const personDisconnects: { method: string; path: string; background: unknown }[] = []
  // DX-4997 / DX-5033: the dashboard's rule for the agent pause. A `50arms_api` call marked `background: true` (the plugin's own work) never ends it;
  // an unmarked one (the agent's own call) does, except the route that manages the pause itself.
  const serverPauseRule = (args: any) => {
    const managesPause = args.path === '/api/plan-sessions/me/pause'
    if (!managesPause && args.background !== true && (world.pause as { limit?: string } | null)?.limit === 'agent') world.pause = null
  }
  // DX-4997: every 50arms_api call the plugin made WITHOUT `background: true` (there must be none)
  const unmarked: string[] = []
  // DX-5062: the calls an MCP in `strictKeys` mode (one older than the DX-5033 release) refused for carrying `background`
  const backgroundRefusals: string[] = []
  const replyToFileRefusals: string[] = []
  // CP-299: the calls an MCP in `beforeConversation` mode refused for carrying `conversation`
  const conversationRefusals: string[] = []
  // DX-4235: the reports' calls and the pause and owed-comments reads, in order, kept out of `calls` and `api` like the context reads (every suite that
  // counts a load's reads or a session's writes stays about its own subject)
  const reportCalls: { method: string; path: string; body?: any; query?: any; board?: string }[] = []
  // DX-5694: the turn activity sends, in order
  const relayHoldCalls: any[] = []
  // CP-184: how the relay-hold route answers: a refusal status, and/or a hold on the harness clock (a hung dashboard)
  const relayHoldAnswer: { status?: number; holdMs: number } = { holdMs: 0 }
  const turnActivityCalls: { activity: string; since: string }[] = []
  // DX-4235: the report calls and the plugin server's tool calls in the order they were made (`report <METHOD> <path>`, `tool <name>`)
  const sequence: string[] = []
  const isActivityReport = (a: any) => a.method === 'POST' && a.path === '/api/plan-sessions/me/activity'
  // CP-402: the report that a relayed record was shown
  const isShownReport = (a: any) => a.method === 'POST' && /^\/api\/plan-sessions\/me\/pacing-tickets\/\d+\/shown$/.test(a.path)
  const isReportCall = (a: any) =>
    isActivityReport(a) ||
    isShownReport(a) ||
    (a.method === 'GET' && (a.path === '/api/plan-sessions/me/pause' || a.path === '/api/plan-sessions/me/owed-comments'))
  // ... answered as the real routes answer them (50 Arms plan-sessions-routes)
  function reportAnswer(a: any) {
    if (a.path === '/api/plan-sessions/me/activity') return reply({ runningActivities: 1 })
    if (isShownReport(a)) return reply({ outcome: 'recorded', ticket_id: Number(a.path.split('/').at(-2)), hold_end: null })
    if (a.path === '/api/plan-sessions/me/pause') return reply({ pause: world.pause })
    return reply({ owedComments: world.owedComments })
  }
  const isContextRead = (a: any) => a.method === 'GET' && a.path === '/api/behavior-events/bundle'
  // the bundle: one attachment per old registry event (its text a test may set), the events a test adds or replaces by catalog key, `{version, unchanged: true}` for the known version, and a 426 below the floor
  function contextAnswer(a: any) {
    const query = a.query ?? {}
    world.bundleReads.push({ plugin_version: query.plugin_version, known_version: query.known_version })
    if (world.bundle.override !== undefined) return reply(world.bundle.override.body ?? { error: 'bundle boom' }, world.bundle.override.status)
    if (typeof query.plugin_version === 'string' && query.plugin_version.localeCompare(world.bundle.minPlugin, undefined, { numeric: true }) < 0) return reply({ error: 'mcp_outdated', plugin: { have: query.plugin_version, need: world.bundle.minPlugin } }, 426)
    if (query.known_version === world.bundle.version) return reply({ version: world.bundle.version, unchanged: true, floor_lines_plugin_version: world.bundle.floorVersion })
    const names = Object.keys(BUNDLE_EVENT_KEY)
    // a session on a plan is followed by the briefing after a compaction, and its sub-agent by the sub-agent's own: the bundle is rendered for the session, and a session on no plan carries neither
    const named = names.map(name => {
      const given = world.eventText[name]
      const texts = [typeof given === 'string' ? given : EVENT_TEXT(name)]
      const id = 100 * (names.indexOf(name) + 1)
      if (name === 'after_compaction' && world.planId !== null) return bundleEvent(BUNDLE_EVENT_KEY[name], [...texts, BRIEFING_TEMPLATE], { id, slots: BRIEFING_SLOTS })
      return bundleEvent(BUNDLE_EVENT_KEY[name], texts, { id })
    })
    if (world.planId !== null) named.push(bundleEvent('subagent.compacted', [SUB_BRIEFING_TEMPLATE], { id: 1100, slots: ['sub_agent_id', 'sub_agent_name'] }))
    // `omitted`: events the stand-in bundle does not list at all (CP-237: the four session events, as 50 Arms serves the bundle since DX-9951)
    const events = [...[...named, ...MOMENT_EVENTS].filter(e => !(e.event in world.bundle.events)), ...Object.values(world.bundle.events)].filter(e => !world.bundle.omitted.includes(e.event))
    return reply({ version: world.bundle.version, min_plugin_version: world.bundle.minPlugin, floor_lines_plugin_version: world.bundle.floorVersion, ...assembleBundle(events) })
  }
  const isRoleRead = (a: any) => a.method === 'GET' && a.path === '/api/plan-sessions/me/role'
  const isMomentRead = (a: any) => isRoleRead(a) && a.query?.moment !== undefined
  // CP-236: the kit's texts for a moment a test did not set: the moment event's text as the stand-in bundle tells it (the briefing after a compaction of a session on a plan), and the call-time sections the old reads answered (the requested
  // endpoints after a compaction, the open refs after a compaction or a clear). A clear has no text of its own here, as the default bundle has none for it.
  function defaultMomentTexts(moment: string): unknown[] {
    const own = (name: string) => momentText(typeof world.eventText[name] === 'string' ? world.eventText[name] : EVENT_TEXT(name))
    const texts = moment === 'start' ? [own('session_start')] : moment === 'resume' ? [own('session_resume')] : moment === 'compaction' ? [own('after_compaction'), ...(world.planId !== null ? [momentText(BRIEFING_TEMPLATE)] : [])] : []
    const endpoints = moment === 'compaction' && world.requestedEndpoints !== null ? [world.requestedEndpoints] : []
    const refs = (moment === 'compaction' || moment === 'clear') && world.openRefs !== null ? [world.openRefs] : []
    return [...texts, ...endpoints, ...refs]
  }
  // what every read of the role route answers: the role and, from a dashboard that serves them, the card's policy parts
  const roleBody = () => ({ computed: world.role, ...(world.cardPolicies === undefined ? {} : { card_policies: world.cardPolicies }) })
  // the role route's override answers every read of the route, one made at a moment too; `momentOverride` answers only those
  function momentAnswer(query: any) {
    if (world.momentOverride !== undefined) return reply(world.momentOverride.body ?? { error: 'moment boom' }, world.momentOverride.status)
    if (world.roleOverride !== undefined) return reply(world.roleOverride.body ?? { error: 'role boom' }, world.roleOverride.status)
    if (!world.momentsRecorded.some(r => r.moment_id === query.moment_id)) world.momentsRecorded.push({ moment: query.moment, moment_id: query.moment_id })
    return reply({ ...roleBody(), moment_texts: world.momentTexts[query.moment] ?? defaultMomentTexts(query.moment) })
  }
  function roleAnswer(a: any) {
    const query = a.query ?? {}
    if (query.moment !== undefined) return momentAnswer(query)
    world.roleReads.push({ plugin_version: query.plugin_version, reply_to_file: a.reply_to_file })
    if (world.roleOverride !== undefined) return reply(world.roleOverride.body ?? { error: 'role boom' }, world.roleOverride.status)
    return reply(roleBody())
  }
  const isRequestedEndpointsRead =(a: any) => a.method === 'GET' && a.path === '/api/behavior-events/requested-endpoints'
  const isOpenRefsRead = (a: any) => a.method === 'GET' && a.path === '/api/behavior-events/open-refs'
  function openRefsAnswer(a: any) {
    const query = a.query ?? {}
    world.openRefReads.push({ plugin_version: query.plugin_version, ...(query.agent_id === undefined ? {} : { agent_id: query.agent_id }), reply_to_file: a.reply_to_file, ...(a.conversation === undefined ? {} : { conversation: a.conversation }) })
    if (world.openRefsOverride !== undefined) return reply(world.openRefsOverride.body ?? { error: 'open refs boom' }, world.openRefsOverride.status)
    return reply({ computed: world.openRefs })
  }
  function requestedEndpointsAnswer(a: any) {
    const query = a.query ?? {}
    world.requestedEndpointReads.push({ plugin_version: query.plugin_version, reply_to_file: a.reply_to_file })
    if (world.requestedEndpointsOverride !== undefined) return reply(world.requestedEndpointsOverride.body ?? { error: 'requested endpoints boom' }, world.requestedEndpointsOverride.status)
    return reply({ computed: world.requestedEndpoints })
  }
  // DX-8226: the stand-in MCP's answer to a call that asked for a reply file (`reply_to_file`) or whose path a test lists in `replyFilePaths`: `{ok, status, reply_file: {path, bytes, chars, sha256}}` and no body, the body written whole to the file named from its hash.
  // Any other result is held to the host's size limit, as Claude Code holds a tool result.
  function replied(args: any, answered: { content: { text: string }[]; isError: boolean }) {
    const asked = args.reply_to_file === true && !world.inlineReplies
    if (!asked && !world.replyFilePaths.includes(args.path)) return hostLimited(answered)
    world.repliedAsFile.push(args.path)
    const whole = JSON.parse(answered.content[0].text)
    const body = JSON.stringify(whole.body)
    const sha256 = sha256Hex(body)
    const file = `${HOME_DIR}/tmp/danx-api/${sha256.slice(0, 16)}.json`
    if (!world.replyFileLost) world.files[file] = body
    return text({ ok: whole.ok, status: whole.status, reply_file: { path: file, bytes: new TextEncoder().encode(body).length, chars: body.length, sha256: world.replySha256 ?? sha256, instruction: 'The reply was over the inline limit, so its body is this file, whole.' } })
  }
  // ... every attempt, including the ones the MCP being down refuses
  const pacingAttempts = { n: 0 }
  // DX-4578: the pacing reads are kept out of `calls` and `api`; the plugin's server is the one every call goes to
  const pacingPath = (e: any, path: string) => e.server === 'plugin:50arms:platform' && e.tool === '50arms_api' && e.args.path === path
  on('mcp.call', async (_$: any, e: any) => {
    if (!world.bound) return unboundCall('$.mcp.call')
    // DX-5093: the Browser pane's server, as the real one answers (tabs_context: `{browserOpen, tabs: [{tabId, origin, isActive}]}`; tabs_create: `{serverId,
    // tabId, reused, type}`)
    if (e.server === 'Claude_Browser') {
      const browser = world.browser
      if (!browser.present) return { deny: `$.mcp.call: no connected MCP tool "${e.tool}" on a server named "Claude_Browser"` }
      if (browser.rejects !== undefined) return { deny: browser.rejects }
      if (browser.delayMs > 0) await clock.sleep(browser.delayMs)
      const failed = browser.errors[e.tool as 'tabs_context']
      if (e.tool === 'tabs_context') {
        browser.calls.push('tabs_context')
        if (failed !== undefined) return { value: { content: [{ type: 'text', text: failed }], isError: true } }
        // DX-5093: the real answer is ONE text block: the pretty-printed object, a newline, then a sentence (read from a live trace)
        const body = { browserOpen: browser.open, tabs: browser.open ? browser.tabs.map((origin, i) => ({ tabId: `tab-${i}`, origin, isActive: i === 0 })) : [] }
        const sentence = browser.open ? 'The Browser pane is currently hidden.' : "The Browser pane isn't open yet, so there are no tabs. Call preview_start or navigate with {\"url\": \"https://…\"} to open it."
        return { value: { content: [{ type: 'text', text: `${JSON.stringify(body, null, 2)}\n${sentence}` }], isError: false } }
      }
      if (e.tool === 'tabs_create') {
        browser.calls.push('tabs_create')
        if (failed !== undefined) return { value: { content: [{ type: 'text', text: failed }], isError: true } }
        return { value: text({ serverId: 'preview-local_x', tabId: `tab-${browser.tabs.length}`, reused: browser.reuses, type: 'browser' }) }
      }
      if (e.tool === 'navigate') {
        browser.calls.push(`navigate ${e.args.url} ${e.args.tabId ?? '-'}`)
        if (failed !== undefined) return { value: { content: [{ type: 'text', text: failed }], isError: true } }
        browser.open = true
        browser.tabs.push(new URL(e.args.url).origin)
        return { value: { content: [{ type: 'text', text: `Navigated to ${e.args.url}` }], isError: false } }
      }
      return { deny: `unknown Browser tool ${e.tool}` }
    }
    // the dashboard servers a session can have: a call to one it lacks is the engine's "no such server"; one it has is served by the handlers below, which key on the plugin's name
    if (DASHBOARD_SERVERS.includes(e.server)) {
      serversCalled.add(e.server)
      if (!sessionServers().includes(e.server)) return { deny: `$.mcp.call: no connected MCP tool "${e.tool}" on a server named "${e.server}"` }
      e = { ...e, server: SERVER }
    }
    // a server that lists only its bootstrap tools: the engine rejects any other tool with the same words as a missing server
    if (e.server === SERVER && world.tools === 'signed-out' && e.tool !== 'session_connect' && e.tool !== 'restart_notice') {
      // a held call (`apiHolds`) is refused only once its hold is released, so a test can change the world while the call is out
      const held = e.tool === '50arms_api' ? world.apiHolds.findIndex(h => h.method === e.args.method && h.path === e.args.path) : -1
      if (held !== -1) await world.apiHolds.splice(held, 1)[0].hold
      return { deny: `$.mcp.call: no connected MCP tool "${e.tool}" on a server named "plugin:50arms:platform"` }
    }
    // DX-4997 / DX-5033: the dashboard's rule for the agent pause, applied to every 50arms_api call the plugin makes
    if (e.server === SERVER && e.tool === '50arms_api') {
      if (options.mcp === 'strictKeys' && 'background' in e.args) {
        backgroundRefusals.push(`${e.args.method} ${e.args.path}`)
        return { deny: `MCP error -32602: Input validation error: Invalid arguments for tool 50arms_api: [ { "code": "unrecognized_keys", "keys": [ "background" ], "path": [], "message": "Unrecognized key(s) in object: 'background'" } ]` }
      }
      // an MCP from before DX-8226 accepts `background` and refuses `reply_to_file` as an unknown key
      if (options.mcp === 'beforeReplyToFile' && 'reply_to_file' in e.args) {
        replyToFileRefusals.push(`${e.args.method} ${e.args.path}`)
        return { deny: `MCP error -32602: Input validation error: Invalid arguments for tool 50arms_api: [ { "code": "unrecognized_keys", "keys": [ "reply_to_file" ], "path": [], "message": "Unrecognized key(s) in object: 'reply_to_file'" } ]` }
      }
      // CP-299: an MCP from before 0.1.809 refuses `conversation` as an unknown key
      if (options.mcp === 'beforeConversation' && 'conversation' in e.args) {
        conversationRefusals.push(`${e.args.method} ${e.args.path}`)
        return { deny: `MCP error -32602: Input validation error: Invalid arguments for tool 50arms_api: [ { "code": "unrecognized_keys", "keys": [ "conversation" ], "path": [], "message": "Unrecognized key(s) in object: 'conversation'" } ]` }
      }
      if (e.args.background !== true) unmarked.push(`${e.args.method} ${e.args.path}`)
      serverPauseRule(e.args)
    }
    if (pacingPath(e, '/api/pacing/line')) {
      pacingAttempts.n++
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (options.mcp === 'refused') return { deny: CLASSIFIER_REFUSAL }
      pacingReads.push(pacingReads.length + 1)
      // the answer is fixed when the read starts: a dashboard change during the hold belongs to the next read
      const given = options.pacingLine ?? { body: { account: null, level: null, budget: null, resets_at: null, main_agents: null, sub_agents: null, reserved_agents: null, line: null, reason: 'no_usage_account' } }
      if (options.pacingHoldMs !== undefined) await clock.sleep(options.pacingHoldMs)
      return { value: 'status' in given ? reply({ error: 'line boom' }, given.status) : reply(given.body) }
    }
    // CP-89 / DX-7026: the band's Revoke, an open route of the agent gate (a session holding no agent must still be revocable). It frees the agent and revokes the
    // presented key, so every later call answers the revoked halt and only session_connect with person_sign_in leaves it; it answers {released, revoked: true}. world.release shapes it as it shapes the exit-time release.
    if (e.server === SERVER && e.tool === '50arms_api' && e.args.method === 'POST' && e.args.path === '/api/plan-sessions/me/person-disconnect') {
      personDisconnects.push({ method: e.args.method, path: e.args.path, background: e.args.background })
      if (world.release.hangs) await hung.promise
      if (world.release.delayMs !== undefined) await clock.sleep(world.release.delayMs)
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (world.release.deny !== undefined) return { deny: world.release.deny }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      if (world.release.status !== undefined) return { value: reply({ error: 'release boom' }, world.release.status) }
      const released = world.agent !== null
      world.leaveOrder.push('person-disconnect')
      world.agent = null
      world.agentGate = null
      world.signedOut = 'revoked'
      return { value: reply({ released, revoked: true }) }
    }
    // DX-5549: the agent gate closes every 50arms_api call but the proposal routes (packages/platform-mcp agent-gate.ts); each refused call is still
    // recorded where its suite counts it
    // CP-412: the dashboard's own gate (`agent_not_held`) leaves the activity route open, so a session without its agent still reports its sub-agents (EV-2553)
    if (e.server === SERVER && e.tool === '50arms_api' && world.agentGate !== null && !(e.args.method === 'POST' && e.args.path.startsWith('/api/team/agent-proposals')) && !(world.agentGate === 'agent_not_held' && e.args.method === 'POST' && e.args.path === '/api/plan-sessions/me/agent') && !(world.agentGate === 'agent_not_held' && isActivityReport(e.args))) {
      if (isContextRead(e.args)) contextReads.push(e.args.path)
      else if (e.args.method === 'DELETE' && e.args.path === '/api/plan-sessions/me/agent') releaseCalls.push({ method: e.args.method, path: e.args.path, background: e.args.background })
      else calls.push({ server: e.server, tool: e.tool, args: e.args })
      // the dashboard's own refusal for a session whose agent was released: a 403 envelope, not the MCP's error result
      if (world.agentGate === 'agent_not_held') return { value: replied(e.args, reply({ error: 'agent_not_held', state: 'agent_not_held', instruction: 'You hold no team agent: call session_connect to claim one.' }, 403)) }
      return { value: { content: [{ type: 'text', text: JSON.stringify(AGENT_GATE_HALT(world.agentGate)) }], isError: true } }
    }
    // DX-5593: the spawn claim, decided like 50 Arms does under its lock: refuse when the level is not on pace or the live count (the line's
    // `sub_agents` plus the claims held) has reached the budget; unknown (a `reason`, no level) claims nothing. The answer is the line plus {claimed, claim_id}.
    if (e.server === 'plugin:50arms:platform' && e.tool === '50arms_api' && typeof e.args.path === 'string' && e.args.path.startsWith('/api/pacing/agents/claim')) {
      if (e.args.method === 'POST') {
        claimAttempts.n++
        claimBodies.push(e.args.body)
      }
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (options.mcp === 'refused') return { deny: CLASSIFIER_REFUSAL }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      if (e.args.method === 'DELETE') {
        // DX-8451 (DEC-3533): the give-back names its claim by the client token the claim carried
        const token = new URL(e.args.path, 'http://dashboard.local').searchParams.get('client_token') as string
        const id = claimIdsByToken.get(token) ?? `unknown-token:${token}`
        claimsReleased.push(id)
        if (options.claimRelease !== undefined) return { value: 'status' in options.claimRelease ? reply({ error: 'release boom' }, options.claimRelease.status) : reply(options.claimRelease.body) }
        return { value: reply({ released: heldClaims.delete(id) }) }
      }
      const given = options.pacingLine ?? { body: { account: null, level: null, budget: null, resets_at: null, main_agents: null, sub_agents: null, reserved_agents: null, line: null, reason: 'no_usage_account' } }
      if (options.pacingHoldMs !== undefined) await clock.sleep(options.pacingHoldMs)
      if ('status' in given) return { value: reply({ error: 'claim boom' }, given.status) }
      const line = given.body as any
      if (line === null || typeof line !== 'object') return { value: reply(line) }
      const known = line.level !== null && line.level !== undefined
      const live = known && Number.isInteger(line.sub_agents) ? line.sub_agents + heldClaims.size : line.sub_agents
      // DX-5595: the slots held for woken sessions (`reserved_agents`) count as taken, as 50 Arms' claim counts them
      const room = known && line.level === 'on_pace' && (line.budget === null || live + (line.reserved_agents ?? 0) < line.budget)
      // DX-5595: the cause 50 Arms' `refusalOf` names, in its order: the level, the budget against the live count, then the budget against the count plus the held slots
      const refusal = !known ? null : line.level !== 'on_pace' ? 'level' : line.budget !== null && live >= line.budget ? 'budget' : 'reserved'
      if (!room) return { value: reply({ ticket: null, ...line, sub_agents: live, claimed: false, claim_id: null, refusal }) }
      const id = `claim-${claimsAllowed.length + 1}`
      claimsAllowed.push(id)
      heldClaims.add(id)
      claimIdsByToken.set(claimBodies[claimBodies.length - 1]?.client_token, id)
      return { value: reply({ ticket: null, ...line, sub_agents: live, claimed: true, claim_id: id, refusal: null }) }
    }
    // DX-4234 / DX-4632: the restart notice is the server's own tool, named without arguments; kept out of `calls` like the context reads
    if (e.server === SERVER && e.tool === 'restart_notice') {
      restartCalls.push(e.args)
      if (world.restart.hangs) await hung.promise
      if (world.restart.delayMs !== undefined) await clock.sleep(world.restart.delayMs)
      if (world.restart.deny !== undefined) return { deny: world.restart.deny }
      if (world.restart.raw !== undefined) return { value: world.restart.raw }
      return { value: text(world.restart.json ?? { notice: null }) }
    }
    // DX-5554: the release of the session's team agent at session exit, answered as the real route answers (`{released}`)
    if (e.server === SERVER && e.tool === '50arms_api' && e.args.method === 'DELETE' && e.args.path === '/api/plan-sessions/me/agent') {
      releaseCalls.push({ method: e.args.method, path: e.args.path, background: e.args.background })
      if (world.release.hangs) await hung.promise
      if (world.release.delayMs !== undefined) await clock.sleep(world.release.delayMs)
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (world.release.deny !== undefined) return { deny: world.release.deny }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      if (world.release.status !== undefined) return { value: reply({ error: 'release boom' }, world.release.status) }
      const released = world.agent !== null
      world.leaveOrder.push('release')
      world.agent = null
      return { value: reply({ released }) }
    }
    // DX-4234: the reads the context hooks make (is the session on a plan, the registry's event text, an earlier session's restart notice) are
    // kept out of `calls` and `api` like the pacing reads, so the suites that count a load's reads stay about their own subject
    if (e.server === SERVER && e.tool === '50arms_api' && isContextRead(e.args)) {
      contextReads.push(e.args.path)
      if (world.contextHangs) await hung.promise
      if (world.contextDelayMs > 0) await clock.sleep(world.contextDelayMs)
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (options.mcp === 'refused') return { deny: CLASSIFIER_REFUSAL }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      return { value: replied(e.args, contextAnswer(e.args)) }
    }
    // DX-8225: the requested endpoints a compaction is followed by, read only then: kept out of `calls` and of the context reads
    if (e.server === SERVER && e.tool === '50arms_api' && isRequestedEndpointsRead(e.args)) {
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      return { value: replied(e.args, requestedEndpointsAnswer(e.args)) }
    }
    // CP-171: the agent's open refs, read when a compaction, a clear or a sub-agent's compaction is told: kept out of `calls` and of the context reads
    if (e.server === SERVER && e.tool === '50arms_api' && isOpenRefsRead(e.args)) {
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      return { value: replied(e.args, openRefsAnswer(e.args)) }
    }
    // CP-166: the session's role, read only when `session.bind` is told: kept out of `calls` and of the context reads. CP-236: a read made at a moment is recorded in `momentReads`, and may be refused or answer late
    if (e.server === SERVER && e.tool === '50arms_api' && isRoleRead(e.args)) {
      if (isMomentRead(e.args)) {
        const query = e.args.query
        world.momentReads.push({ moment: query.moment, moment_id: query.moment_id, plugin_version: query.plugin_version, reply_to_file: e.args.reply_to_file })
        if (world.momentThrows !== undefined) return { deny: world.momentThrows }
        if (world.momentDelayMs > 0) await clock.sleep(world.momentDelayMs)
      }
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      const answered = roleAnswer(e.args)
      const hold = world.roleHold
      if (hold !== null) {
        world.roleHold = null
        hold.reached()
        await hold.until
      }
      return { value: replied(e.args, answered) }
    }
    // CP-146: the plugin's reports of what it delivered and held (POST behavior-events) and its floor lines (PUT plugin-floor), kept in their own lists; a `reportReplies` entry for the route answers an error or a delay
    if (e.server === SERVER && e.tool === '50arms_api' && ((e.args.method === 'POST' && e.args.path === '/api/plan-sessions/me/behavior-events') || (e.args.method === 'PUT' && e.args.path === '/api/plan-sessions/me/plugin-floor'))) {
      const floor = e.args.method === 'PUT'
      const over = world.reportReplies[`${e.args.method} ${e.args.path}`]
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (over?.delayMs !== undefined) await clock.sleep(over.delayMs)
      if (over?.deny !== undefined) return { deny: over.deny }
      ;(floor ? world.floorSends : world.deliveryReports).push({ body: e.args.body })
      if (over?.status !== undefined) return { value: reply(over.body ?? { error: 'report boom' }, over.status) }
      return { value: floor ? reply({ plugin_version: e.args.body.plugin_version }) : reply({ recorded: e.args.body.reports?.length ?? 0 }) }
    }
    // CP-184: the relay hold reports (PUT /api/plan-sessions/me/relay-hold), kept in their own list
    if (e.server === SERVER && e.tool === '50arms_api' && e.args.method === 'PUT' && e.args.path === '/api/plan-sessions/me/relay-hold') {
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      relayHoldCalls.push(e.args.body)
      if (relayHoldAnswer.holdMs > 0) await clock.sleep(relayHoldAnswer.holdMs)
      if (relayHoldAnswer.status !== undefined) return { value: reply({ error: 'relay hold refused' }, relayHoldAnswer.status) }
      return { value: reply({ outcome: e.args.body.held === true ? 'held' : 'cleared' }) }
    }
    // CP-292: the permission prompt report; a `reportReplies` entry for the route answers an error, and every send is recorded, taken or not
    if (e.server === SERVER && e.tool === '50arms_api' && e.args.method === 'PUT' && e.args.path === '/api/plan-sessions/me/permission-prompt') {
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      world.permissionPrompts.push(e.args.body)
      const over = world.reportReplies['PUT /api/plan-sessions/me/permission-prompt']
      if (over?.deny !== undefined) return { deny: over.deny }
      if (over?.status !== undefined) return { value: reply(over.body ?? { error: 'permission prompt boom' }, over.status) }
      if (world.permissionPromptStored !== null && Date.parse(e.args.body.reported_at) <= Date.parse(world.permissionPromptStored.reported_at)) return { value: reply({ outcome: 'stale' }) }
      world.permissionPromptStored = e.args.body
      return { value: reply({ outcome: e.args.body.open_since === null ? 'cleared' : 'recorded' }) }
    }
    if (e.server === SERVER && e.tool === '50arms_api' && e.args.method === 'POST' && e.args.path === '/api/plan-sessions/me/question-asked') {
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      world.questionReports.push({ body: e.args.body, background: e.args.background })
      const over = world.reportReplies['POST /api/plan-sessions/me/question-asked']
      if (over?.delayMs !== undefined) await clock.sleep(over.delayMs)
      if (over?.deny !== undefined) return { deny: over.deny }
      if (over?.status !== undefined) return { value: reply(over.body ?? { error: 'question boom' }, over.status) }
      return { value: reply(world.questionAnswer) }
    }
    // CP-366: the report of what the person typed; a `reportReplies` entry for the route answers an error or a delay, and a session with no key is answered its sign-in halt, which reaches no dashboard
    if (e.server === SERVER && e.tool === '50arms_api' && e.args.method === 'POST' && e.args.path === '/api/plan-sessions/me/person-message') {
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      world.personMessages.push(e.args.body.message)
      sequence.push(`person ${e.args.body.message}`)
      const over = world.reportReplies['POST /api/plan-sessions/me/person-message']
      if (over?.delayMs !== undefined) await clock.sleep(over.delayMs)
      if (over?.status !== undefined) return { value: reply(over.body ?? { error: 'person message boom' }, over.status) }
      world.personMessagesTaken.push(e.args.body.message)
      return { value: reply({ clear_withdrawn: false }) }
    }
    // DX-5694: the turn activity sends (PUT /api/plan-sessions/me/turn-activity), kept in their own list so every suite that asserts on `reports` stays about its own subject
    if (e.server === SERVER && e.tool === '50arms_api' && e.args.method === 'PUT' && e.args.path === '/api/plan-sessions/me/turn-activity') {
      const over = world.reportReplies[`PUT ${e.args.path}`]
      if (notConnected()) {
        turnActivityCalls.push({ activity: e.args.body.activity, since: e.args.body.since })
        return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      }
      // CP-149: a session on no plan and no card has no plan_sessions row unless the test says it holds a queued job (`holdsQueuedJob`): the dashboard answers 404 and records nothing
      if (world.planId === null && world.card === null && world.holdsQueuedJob !== true) return { value: reply({ error: 'session_not_found' }, 404) }
      turnActivityCalls.push({ activity: e.args.body.activity, since: e.args.body.since })
      if (over?.delayMs !== undefined) await clock.sleep(over.delayMs)
      if (over?.deny !== undefined) return { deny: over.deny }
      if (over?.status !== undefined) return { value: reply(over.body ?? { error: 'turn activity boom' }, over.status) }
      return { value: reply({ status: 'updated' }) }
    }
    if (e.server === SERVER && e.tool === '50arms_api' && isReportCall(e.args)) {
      reportCalls.push({ method: e.args.method, path: e.args.path, body: e.args.body, query: e.args.query, board: e.args.board })
      sequence.push(`report ${e.args.method} ${e.args.path}`)
      const over = world.reportReplies[`${e.args.method} ${e.args.path}`]
      if (over?.delayMs !== undefined) await clock.sleep(over.delayMs)
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (options.mcp === 'refused') return { deny: CLASSIFIER_REFUSAL }
      if (world.signedOut !== null) return { value: { content: [{ type: 'text', text: world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT }], isError: true } }
      if (over?.deny !== undefined) return { deny: over.deny }
      if (over?.status !== undefined) return { value: reply(over.body ?? { error: 'report boom' }, over.status) }
      return { value: reportAnswer(e.args) }
    }
    // the desktop app's session server, as the real one answers (kept out of `calls` and `sequence`, which are the dashboard's): get_session is one text block, the session's metadata as JSON
    if (e.server === 'ccd_session_mgmt') {
      const app = world.appSession
      // CP-187: the desktop app holds no state for a session that has only just started and refuses every call of it (Claude desktop 6.28899.6.0)
      if (app.unavailable && e.tool === 'get_session') app.refused++
      if (app.unavailable) return { value: { content: [{ type: 'text', text: 'Session state unavailable; cannot verify tool permissions.' }], isError: true } }
      if (e.tool === 'get_session') app.reads++
      if (e.tool === 'get_session') {
        const rec = world.appRecord
        const id = e.args?.session_id
        const other = id !== 'self' && id !== rec.sessionId ? rec.others[id] : undefined
        if (other !== undefined) return { value: { content: [{ type: 'text', text: JSON.stringify({ sessionId: id, ...other }, null, 2) }], isError: false } }
        const answer = { value: { content: [{ type: 'text', text: JSON.stringify({ sessionId: rec.sessionId, title: app.title, isArchived: false, permissionMode: rec.permissionMode, parentSessionId: rec.parentSessionId, detached: rec.detached }, null, 2) }], isError: false } }
        app.afterRead.shift()?.()
        return answer
      }
      if (e.tool === 'set_session_title' && app.failSet !== undefined) return { value: { content: [{ type: 'text', text: app.failSet }], isError: true } }
      // the app refuses a title longer than this (CP-371)
      if (e.tool === 'set_session_title' && (e.args.title.length < 1 || e.args.title.length > 200)) return { value: { content: [{ type: 'text', text: 'title must be 1 to 200 characters.' }], isError: true } }
      if (e.tool === 'detach_session' || e.tool === 'archive_session') {
        const refused = world.appRecord.refuse[e.tool]
        if (refused !== undefined) return { value: { content: [{ type: 'text', text: refused }], isError: true } }
        world.appRecord.moves.push(`${e.tool} ${e.args.session_id}`)
        world.appRecord.afterMove?.(`${e.tool} ${e.args.session_id}`)
        return { value: { content: [{ type: 'text', text: e.tool === 'detach_session' ? `Session ${e.args.session_id} is now a top-level session.` : `Archived session ${e.args.session_id}.` }], isError: false } }
      }
      if (e.tool === 'set_session_title') {
        // the app takes the title only after this long (a write in flight while another caller acts)
        if (app.setDelayMs > 0) await clock.sleep(app.setDelayMs)
        app.set.push(e.args.title)
        const was = app.title
        app.title = e.args.title
        return { value: { content: [{ type: 'text', text: `Renamed this session to "${app.title}" (was "${was}").` }], isError: false } }
      }
    }
    if (e.server === 'ccd_session' && e.tool === 'start_session') {
      world.appStart.calls.push(e.args)
      const scripted = world.appStart.answer
      if (scripted !== undefined) return { value: { content: [{ type: 'text', text: scripted.text }], isError: scripted.isError === true } }
      return { value: { content: [{ type: 'text', text: `Started session "${e.args.title}" (session_id: local_fork-1, name: fork). It runs on its own; you get a note here when its turn ends.` }], isError: false } }
    }
    if (e.server === 'ccd_connectors') {
      if (e.tool === 'reconnect_session_connector') {
        world.connectors.reconnects.push(e.args.server)
        return { value: { content: [{ type: 'text', text: `Reconnect of ${e.args.server} queued.` }], isError: false } }
      }
    }
    if (e.server === SERVER && e.tool === 'session_connect' && e.args.registration_only === true) {
      const machine = world.machine
      machine.calls.push(e.args)
      // an MCP older than the flag refuses it: every tool's input schema is strict
      if (machine.refuse === 'deny') return { deny: 'session_connect: unrecognized key registration_only' }
      if (machine.refuse === 'error') return { value: { content: [{ type: 'text', text: 'MCP error -32602: Invalid arguments: unrecognized key registration_only' }], isError: true } }
      if (machine.registered) return { value: text({ state: 'machine_registered' }) }
      const first = !machine.requested
      machine.requested = true
      // the calls in flight at once (the watch is one at a time)
      machine.active++
      machine.maxActive = Math.max(machine.maxActive, machine.active)
      try {
        if (!first) {
          await clock.sleep(machine.waitMs)
          if (machine.registered) return { value: text({ state: 'machine_registered' }) }
        }
      } finally {
        machine.active--
      }
      return { value: text(first ? MACHINE_REQUIRED : MACHINE_PENDING) }
    }
    calls.push({ server: e.server, tool: e.tool, args: e.args })
    if (e.tool !== '50arms_api') sequence.push(`tool ${e.tool}`)
    if (e.server === 'plugin:50arms:platform') {
      // a deny reaches the plugin as a rejection that carries the reason
      if (notConnected()) return { deny: '$.mcp.call: no connected MCP tool "50arms_api" on a server named "plugin:50arms:platform"' }
      if (options.mcp === 'flaky') return { deny: 'request timed out after 60000ms' }
      if (options.mcp === 'refused') return { deny: CLASSIFIER_REFUSAL }
      if (e.tool === '50arms_api' && world.routeThrows[`${e.args.method} ${e.args.path}`] !== undefined) return { deny: world.routeThrows[`${e.args.method} ${e.args.path}`] }
      const haltText = () => (world.signedOut === 'revoked' ? KEY_REVOKED_HALT : world.signedOut === 'lapsed' ? KEY_LAPSED_HALT : SIGN_IN_HALT)
      // DX-4233: a scripted wait answer is the engine's own (a refusal it makes before the server sees the call: not connected, not bound), so it
      // comes first, whatever the key's state
      if (e.tool === 'plan_events_wait' && server.script.length > 0) return planEventsWait(e.args)
      // a revoked key stops EVERY tool, session_connect included, and asks for nothing; only session_connect with person_sign_in clears it and asks
      if (world.signedOut === 'revoked' && e.tool === 'session_connect' && e.args.person_sign_in === true) world.signedOut = 'signed-out'
      // a revoked key stops every tool, session_connect included
      if (world.signedOut === 'revoked' || (world.signedOut !== null && e.tool !== 'session_connect')) {
        return { value: { content: [{ type: 'text', text: haltText() }], isError: true } }
      }
      // an unregistered machine answers a plain session_connect with its registration, and makes no access request
      if (world.signedOut !== null && e.tool === 'session_connect' && !world.machine.registered) {
        world.machine.requested = true
        return { value: text(MACHINE_REQUIRED) }
      }
      if (world.signedOut !== null && e.tool === 'session_connect') {
        const dance = world.signIn
        dance.calls.push(e.args)
        // `waits`: the answer comes after the MCP's wait, as a still-pending request's does (a repeating caller must not spin)
        if (dance.answer?.waits) await clock.sleep(dance.waitMs)
        if (dance.answer) return { value: { content: [{ type: 'text', text: dance.answer.text }], isError: dance.answer.isError ?? false } }
        // approved: the key is stored, and the call goes on to connect the plan it was given (or answers signed_in)
        const approvedAnswer = () => {
          world.signedOut = null
          world.keyStoredAt = clock.now()
          if (e.args.target === undefined) return { value: text({ state: 'signed_in', instruction: 'This session is signed in. Call `session_connect` with `target` to connect it to a plan or a card.' }) }
          world.titleSeen = e.args.title
          if (planNumberOf(e.args.target) === undefined) return { value: text({ ok: true, status: 200, body: { session: { cardId: e.args.target } } }) }
          world.planId = planNumberOf(e.args.target)
          return { value: text({ ok: true, status: 200, body: { session: { planId: world.planId } } }) }
        }
        if (dance.approved) return approvedAnswer()
        if (!dance.requested) {
          dance.requested = true
          return { value: text(APPROVAL_REQUIRED) }
        }
        // the call waits for the approval (the MCP's ~45 s), and answers the moment it comes; one that outlives the request
        // (`expireAfterCalls` calls in) answers a NEW request, as session-access.ts does after an expiry
        await clock.sleep(dance.waitMs)
        if (dance.approved) return approvedAnswer()
        if (dance.expireAfterCalls !== undefined && dance.calls.length >= dance.expireAfterCalls) {
          return { value: text({ ...APPROVAL_REQUIRED, approvalUrl: `${APPROVAL_URL}-renewed`, confirmCode: 'NEWCODE9', note: 'The previous request expired before it was approved.' }) }
        }
        return { value: text(APPROVAL_PENDING) }
      }
      if (e.tool === 'plan_events_wait') return planEventsWait(e.args)
      // the real envelope (packages/platform-mcp jsonResult, the server's leave routes): pretty-printed JSON text, and a refusal is `ok: false`, never an error result
      const envelope = (ok: boolean, status: number, body: unknown) => ({
        value: { content: [{ type: 'text', text: JSON.stringify({ ok, status, body }, null, 2) }], isError: false },
      })
      // a leave with no `target`, or one that is not a string or is empty: the server's 400 (`DELETE /me/connect` with no `?target=`), whichever kind it would have been
      if (e.tool === 'session_connect' && e.args.disconnect && (typeof e.args.target !== 'string' || e.args.target === '')) {
        return envelope(false, 400, {
          error: 'target is required: the plan (PLAN-n) or the card the session believes it holds (?target=)',
          message_id: 'issues.connectTargetQueryRequired',
        })
      }
      // the leave of a held card, from the model or the band's Disconnect: `session_connect` with a card's id as `target` and `disconnect: true`, guarded on that id (409 card_mismatch / session_holds_no_card), answering {session, leftCard}
      if (e.tool === 'session_connect' && e.args.disconnect && planNumberOf(e.args.target) === undefined) {
        if (world.leaveDeny !== null) return { deny: world.leaveDeny }
        if (world.cardLeave === 'boom') return envelope(false, 500, { error: 'card boom' })
        if (world.card === null) return envelope(false, 409, { error: 'session_holds_no_card', message: `Session ${SESSION_ID} holds no card, so there is nothing to leave.` })
        if (world.card.id !== e.args.target) return envelope(false, 409, { error: 'card_mismatch', message: `Session ${SESSION_ID} holds ${world.card.id}, not ${e.args.target}; nothing was changed.` })
        const leftCard = world.card
        world.leaveOrder.push('card')
        world.card = null
        if (world.cardLeave === 'noLeftCard') return envelope(true, 200, { session: { sessionId: SESSION_ID, cardId: null } })
        return envelope(true, 200, { session: { sessionId: SESSION_ID, cardId: null }, leftCard: { id: leftCard.id, title: leftCard.title } })
      }
      if (e.tool === 'request_permission') {
        world.permissionAsks++
        if (world.permissionAskHold !== null) await world.permissionAskHold
        if (world.permissionAskDeny !== null) return { deny: world.permissionAskDeny }
        return { value: text(world.permissionAskRefused === null ? APPROVAL_REQUIRED : { ok: false, status: 403, body: { error: world.permissionAskRefused } }) }
      }
      if (e.tool === 'session_connect' && e.args.disconnect) {
        if (world.leaveDeny !== null) return { deny: world.leaveDeny }
        if (world.planLeaveHold !== null) await world.planLeaveHold
        if (world.planLeaveAnswer !== null) return { value: { content: [{ type: 'text', text: world.planLeaveAnswer.text }], isError: world.planLeaveAnswer.isError } }
        if (options.disconnect === 'rejected') return { deny: 'session_connect is not available' }
        if (options.disconnectTakesMs) await clock.sleep(options.disconnectTakesMs)
        if (options.disconnect === 'mismatch') {
          world.planId = 24
          return envelope(false, 409, {
            error: 'plan_mismatch',
            session_id: SESSION_ID,
            expected_plan_id: planNumberOf(e.args.target),
            actual_plan: { id: 24, name: 'Agent mode' },
            message: `Session ${SESSION_ID} is on plan 24, not plan ${planNumberOf(e.args.target)}; nothing was changed.`,
          })
        }
        if (options.disconnect === 'notConnected' || world.planId === null) {
          world.planId = null
          return envelope(false, 409, {
            error: 'session_not_connected',
            session_id: SESSION_ID,
            message: `Session ${SESSION_ID} is not connected to a plan, so there is nothing to leave.`,
          })
        }
        if (options.disconnect === 'notFound') return envelope(false, 404, { error: 'Not found' })
        const left = plans.find(p => p.id === world.planId)
        world.planId = null
        world.leaveOrder.push('plan')
        // the fake's plan leave keeps the session's key and its team agent because the server rule now keeps them: the dashboard frees an agent only on a revoke or the session's end
        if (options.disconnect === 'noLeftPlan') return envelope(true, 200, { session: { sessionId: SESSION_ID, planId: null } })
        return envelope(true, 200, {
          session: { sessionId: SESSION_ID, planId: null },
          leftPlan: { id: left?.id, name: left?.name },
        })
      }
      if (e.tool === 'session_connect') {
        const connectHold = world.connectHold
        if (connectHold !== null) {
          world.connectHold = null
          connectHold.reached()
          await connectHold.until
        }
        // a THROWN call (argument validation, an outdated MCP): the one error-result path
        if (options.connectThrows) return { deny: 'session_connect: the MCP server is outdated' }
        // refusals are `ok: false` envelopes (handleConnect / lockPlanForConnect / planArchivedError)
        if (options.connectFails) {
          return {
            value: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(
                    {
                      ok: false,
                      status: 409,
                      body: {
                        error: 'PLAN-24 is archived. Restore it before doing this: an archived plan connects no sessions and runs no lifecycle behaviour.',
                        code: 'plan_archived',
                      },
                    },
                    null,
                    2,
                  ),
                },
              ],
              isError: false,
            },
          }
        }
        // CP-43: a session_connect with no target claims a team agent and connects nothing (the agent gate's answers are the kit's `agentClaim`)
        if (e.args.target === undefined) {
          world.claimsByConnect++
          if (world.agentClaim !== null) return { value: text(world.agentClaim) }
          world.agent = world.agentNext ?? world.agent ?? { id: 6, name: 'Tendai', avatar_url: null }
          world.agentGate = null
          return { value: text({ state: 'agent_held', agent: world.agent, instruction: 'Use this name.' }) }
        }
        world.titleSeen = e.args.title
        if (world.connectReplyFile !== null && e.args.title !== undefined) return { value: text({ ok: true, status: 200, reply_file: { path: world.connectReplyFile, sha256: 'ab'.repeat(32) } }) }
        const refused = world.cardConnectRefused[e.args.target]
        if (refused !== undefined) return { value: text({ ok: false, status: 409, body: { error: refused } }) }
        if (planNumberOf(e.args.target) === undefined) {
          world.card = { id: e.args.target, title: 'x' }
          return { value: text({ ok: true, status: 200, body: { session: { cardId: e.args.target }, missedEvents: { events: [], omitted: 0 }, ...(world.cardConnect[e.args.target] ?? {}) } }) }
        }
        world.planId = planNumberOf(e.args.target)
        return { value: text({ ok: true, status: 200, body: { session: { planId: world.planId }, missedEvents: { events: [], omitted: 0 } } }) }
      }
      api.push({ method: e.args.method, path: e.args.path, body: e.args.body, query: e.args.query })
      if (world.apiHangs) await hung.promise
      const apiHold = world.apiHolds.findIndex(h => h.method === e.args.method && h.path === e.args.path)
      if (apiHold !== -1) {
        const h = world.apiHolds.splice(apiHold, 1)[0]
        if (h.early) {
          const answered = route(e.args.method, e.args.path, e.args.body, e.args.query)
          await h.hold
          return { value: hostLimited(answered) }
        }
        await h.hold
      }
      if (e.args.method === 'GET' && /^\/api\/plans\/\d+$/.test(String(e.args.path)) && world.planReadHold !== null) await world.planReadHold
      if (e.args.method === 'GET' && /^\/api\/issues\/[^/]+$/.test(String(e.args.path)) && world.cardReadHold !== null) await world.cardReadHold
      if (options.hangFirstLoad && e.args.path === '/api/plan-sessions/me' && api.filter(a => a.path === '/api/plan-sessions/me').length === 2) {
        return hung.promise.then(() => ({ value: route(e.args.method, e.args.path, e.args.body, e.args.query) }))
      }
      // DX-5232: the plan read is one path now (load and session probe alike), so a slow dashboard slows it as it slows a context read
      if (e.args.path === '/api/plan-sessions/me' && world.contextDelayMs > 0) await clock.sleep(world.contextDelayMs)
      if (world.permissionClaimDelayMs > 0 && /\/claim$/.test(String(e.args.path))) await clock.sleep(world.permissionClaimDelayMs)
      // DX-4635: every 50arms_api read answers after `apiHoldMs` on the harness clock (a slow dashboard), and the card reads in flight together are counted
      const isIssueRead = String(e.args.path).startsWith('/api/issues/')
      if (isIssueRead) {
        issueReads.active++
        issueReads.max = Math.max(issueReads.max, issueReads.active)
      }
      try {
        if (flags.apiHoldMs > 0) await clock.sleep(flags.apiHoldMs)
      } finally {
        if (isIssueRead) issueReads.active--
      }
      const answered = route(e.args.method, e.args.path, e.args.body, e.args.query)
      // DX-4400, DX-8226: an answer the MCP sends as a file (asked for, or listed in `replyFilePaths`), any other held to the host's limit
      return { value: replied(e.args, answered) }
    }
    return { deny: `no stand-in for ${e.server}` }
  })
  // what the plugin keeps in $.state (a test has no `$.state` of its own to read back)
  const flags = { viewWriteFails: false, refusedViewWrites: 0, apiHoldMs: 0 }
  // keys whose next write the host refuses (once each): the way a plugin's own bookkeeping call throws after the engine call it follows worked
  const refuseNextWrite = new Set<string>()
  const issueReads = { active: 0, max: 0 }
  let seededPending: string[] | undefined
  let seededRelay: { phase: string; planId: number | null; detail: string | null } | undefined
  // DX-4952: a step of the test that runs exactly between two steps of the plugin, once, before the next host read / write of a $.state key
  // reaches the host: the way a test makes a turn start, a plan disconnect or a long wait land at one precise point of an async function
  const beforeStateRead = new Map<string, () => Promise<void>>()
  const beforeStateWrite = new Map<string, () => Promise<void>>()
  // CP-236: a step before the first write of a key whose value passes `when` (once): the way a test lands a step, such as a wait on the harness clock the hook's deadline fires during, on one precise state change of the plugin's
  const beforeStateWriteWhere: { key: string; when: (value: any) => boolean; step: () => Promise<void> }[] = []
  const takeStep = async (steps: Map<string, () => Promise<void>>, key: string) => {
    const step = steps.get(key)
    if (step === undefined) return
    steps.delete(key)
    await step()
  }
  on('state.set', async (_$: any, e: any, next: any) => {
    if (beforeStateWrite.size > 0) await takeStep(beforeStateWrite, e.key)
    const where = beforeStateWriteWhere.findIndex(w => w.key === e.key && w.when(e.value))
    if (where !== -1) await beforeStateWriteWhere.splice(where, 1)[0].step()
    if (refuseNextWrite.delete(e.key)) return { deny: `${e.key} write refused` } as any
    // a write of the plugin's view that the host refuses: the one way a refresh can throw past its own catch
    if (flags.viewWriteFails && e.key === 'view') {
      flags.refusedViewWrites++
      return { deny: 'view write refused' } as any
    }
    // DX-4721: the next write of a running turn carries these urgent notes as appended and not yet read (a note the plugin appends can never
    // succeed under `claude plugin test`, so the state it would leave is seeded)
    if (e.key === 'turn' && e.value?.isRunning === true && seededPending !== undefined) {
      e = { ...e, value: { ...e.value, pending: seededPending } }
      seededPending = undefined
    }
    // DX-4233: the next write of the relay's state is this one instead (a state left behind by a run on another plan)
    if (e.key === 'relay' && seededRelay !== undefined) {
      e = { ...e, value: seededRelay }
      seededRelay = undefined
    }
    stateWrites.push({ plugin: e.plugin, key: e.key, value: e.value })
    const set = await next(e)
    if (stateWiped) rewrittenSinceWipe.add(e.key)
    return set
  })
  // claude.exe 2.1.317 empties the plugin's whole $.state when a /clear starts the new conversation (measured with a probe module): `wipeState()` is that moment, and from it every
  // key reads as never written until the plugin writes it again. The engine's version of a key is kept, so a write made from such a read lands.
  let stateWiped = false
  const rewrittenSinceWipe = new Set<string>()
  const wipeState = () => {
    if (!stateGetHooked) throw new Error('wipeState needs dashboard(on, { stateSteps: true })')
    stateWiped = true
    rewrittenSinceWipe.clear()
  }
  // DX-4806: a value the host already holds when the module loads (what a reload of the module finds: $.state outlives it). It is read until the
  // plugin writes the key.
  const seededState = new Map<string, unknown>()
  // the one `state.get` hook: the seeds, and the steps a test puts before a read. It is added by the first seed or by the option `stateSteps`
  // (before the test's first call), so a test that needs neither has no extra hook on its reads: an extra hook is an extra turn of the event
  // loop on every read, enough to reorder the unawaited report writes of the reports suites.
  let stateGetHooked = false
  const hookStateGet = () => {
    if (stateGetHooked) return
    stateGetHooked = true
    on('state.get', async (_$: any, e: any, next: any) => {
      if (beforeStateRead.size > 0) await takeStep(beforeStateRead, e.key)
      const read = await next(e)
      if (stateWiped && !rewrittenSinceWipe.has(e.key)) return { ...read, value: { ...read.value, value: undefined } }
      return seededState.has(e.key) && !stateWrites.some(w => w.key === e.key) ? { ...read, value: { ...read.value, value: seededState.get(e.key) } } : read
    })
  }
  if (options.stateSteps === true) hookStateGet()
  const seedState = (key: string, value: unknown) => {
    hookStateGet()
    seededState.set(key, value)
  }
  // DX-4521: the plugin's $.store (what survives the session), one fresh map per fixture
  const stored = new Map<string, unknown>()
  let storeSetFails: string | undefined
  const storeSets: string[] = []
  // DX-5577: a broken store: every store call is refused with this reason. The runner hands the plugin a fake's refusal as `<plugin>: $.store.<op>: <reason>`, never the bare
  // message the real program throws, so this kit can only stand in for store errors the plugin must NOT recover; the recovery itself is tested through hooks/store/recover.ts
  let storeBroken: string | undefined
  // CP-297: another session holds the store file's lock: every write is refused in the host's words (a read takes no lock); and a delete refused for a cause of its own
  let storeLocked = false
  let storeDeleteFails: string | undefined
  const lockRefusal = (op: 'set' | 'delete') => (storeLocked ? ({ deny: `50arms@50arms: $.store.${op} failed: Lock file is already being held` } as any) : undefined)
  const storeRefusal = () => (storeBroken === undefined ? undefined : ({ deny: storeBroken } as any))
  on('store.get', (_$: any, e: any) => storeRefusal() ?? ({ value: stored.get(e.key) }) as any)
  on('store.set', (_$: any, e: any) => {
    const refused = storeRefusal() ?? lockRefusal('set')
    if (refused !== undefined) return refused
    if (storeSetFails !== undefined && String(e.key).startsWith(RELAY_CURSOR_PREFIX)) return { deny: storeSetFails } as any
    storeSets.push(String(e.key))
    return (stored.set(e.key, e.value), { value: undefined }) as any
  })
  // DX-4233: a test can hold `store.keys` (the clean-up at a relay run's start) until it releases it
  let storeKeysHold: Promise<void> | undefined
  on('store.keys', async () => {
    await storeKeysHold
    return storeRefusal() ?? ({ value: [...stored.keys()] }) as any
  })
  // CP-241: a test makes every store delete refuse with this reason (a fault inside the update's last step); otherwise main's refusals (failStoreDeletes, a held lock)
  on('store.delete', (_$: any, e: any) => (world.storeDeleteFails !== undefined ? ({ deny: world.storeDeleteFails } as any) : storeRefusal() ?? lockRefusal('delete') ?? (storeDeleteFails === undefined ? undefined : ({ deny: storeDeleteFails } as any)) ?? (stored.delete(e.key), { value: undefined }) as any))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  // the tools the session lists: the plugin's when its server is connected
  // DX-4234: how many times the session's tool list was read (a poll for the plugin's server that outlives its deadline keeps counting)
  const toolLists = { n: 0 }
  // DX-4233: which of the plugin server's tools the session lists: all of them (default), a list without plan_events_wait (`old`),
  // or none (the server is not connected)
  const toolListAnswer = () => {
    const tool = (server: string, name: string) => ({ name: serverToolName(server, name), description: '', mcp: true })
    if (notConnected() || world.tools === 'none') return { value: [] } as any
    if (world.tools === 'signed-out' && world.signedOut === null) {
      world.keyStoredAt ??= clock.now()
      if (clock.now() - world.keyStoredAt >= world.listDelayMs) world.tools = 'full'
    }
    if (world.tools === 'signed-out') return { value: sessionServers().flatMap(server => [tool(server, 'session_connect'), tool(server, 'restart_notice')]) } as any
    // CP-241: `restart_notice` is listed with the description a test names (the announcement of the platform MCP version the update's check reads); none by default
    const notice = (server: string) => (world.noticeDescription === undefined ? [] : [{ ...tool(server, 'restart_notice'), description: world.noticeDescription }])
    return { value: sessionServers().flatMap(server => (world.tools === 'old' ? [tool(server, '50arms_api')] : [tool(server, '50arms_api'), tool(server, 'plan_events_wait'), ...notice(server)])) } as any
  }
  on('tool.list', () => (toolLists.n++, world.bound ? toolListAnswer() : unboundCall('$.tool.list')))
  // the engine's per-session path as the OS spells it (C:\home\u\... on Windows)
  on('fs.exists', (_$: any, e: any) => {
    if (world.fsError !== undefined) return { deny: world.fsError } as any
    const path = fsKey(e.path)
    world.fsExists.push(path)
    const value = (world.localRecord && path === RECORD_PATH(world.sessionId)) || world.records.some(id => path === RECORD_PATH(id)) || path in world.files || Object.keys(world.files).some(file => file.startsWith(path + '/'))
    world.afterExists?.(path)
    return { value } as any
  })
  // DX-4993: the compaction control file, the window the plugin arms, and the git status of the resume briefing
  on('fs.read', async (_$: any, e: any) => {
    const path = fsKey(e.path)
    world.fsReads.push(path)
    if (world.fsReadDelayMs[path] !== undefined) await clock.sleep(world.fsReadDelayMs[path]!)
    // CP-146: the plugin names its own version from its manifest (`<plugin root>/.claude-plugin/plugin.json`), whatever the root is
    if (path.endsWith('/.claude-plugin/plugin.json')) return { value: JSON.stringify({ name: '50arms', version: world.pluginVersion }) } as any
    if (!(path in world.files)) return { deny: `ENOENT: no such file ${path}` } as any
    const denial = world.fsReadDenial?.(path)
    if (denial !== undefined) return { deny: denial } as any
    // CP-415: a range of a file's bytes, and the engine's refusal of a read that would answer more than 4 MiB
    const bytes = new TextEncoder().encode(world.files[path])
    const asked = e.as === 'bytes' ? bytes.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? bytes.length)) : bytes
    if (asked.length > FS_READ_MAX_BYTES) return { deny: `$.fs.read: ${path} refused: the file is over 4 MiB` } as any
    return { value: e.as === 'bytes' ? { base64: (asked as any).toBase64() } : world.files[path] } as any
  })
  // CP-175: a file of the fixture's disk, with its modification time; a path with no file is ENOENT
  on('fs.stat', (_$: any, e: any) => {
    const path = fsKey(e.path)
    if (!(path in world.files)) return { deny: `ENOENT: no such file ${path}` } as any
    return { value: { kind: 'file', size: new TextEncoder().encode(world.files[path]).length, mtimeMs: world.fileTimes[path] ?? 0, isLink: false } } as any
  })
  // a directory listing from the fixture's disk: the first path segment under it of every file held there. An entry is a dir when something lies deeper or its text is empty
  on('fs.list', (_$: any, e: any) => {
    const dir = fsKey(e.path).replace(/\/$/, '')
    const kinds = new Map<string, 'file' | 'dir'>()
    for (const [path, text] of Object.entries(world.files)) {
      if (!path.startsWith(dir + '/')) continue
      const rest = path.slice(dir.length + 1)
      const name = rest.split('/')[0]
      const dirLike = rest.includes('/') || text === ''
      kinds.set(name, dirLike || kinds.get(name) === 'dir' ? 'dir' : 'file')
    }
    return { value: [...kinds].map(([name, kind]) => ({ name, kind, size: 0, mtimeMs: world.fileTimes[`${dir}/${name}`] ?? 0, isLink: false })) } as any
  })
  // a file the plugin removes leaves `world.files` (and is listed in `world.fsRemoved`); a path with no file is ENOENT
  on('fs.remove', (_$: any, e: any) => {
    const path = fsKey(e.path)
    if (!(path in world.files)) return { deny: `ENOENT: no such file ${path}` } as any
    delete world.files[path]
    world.fsRemoved.push(path)
    return { value: undefined } as any
  })
  // a file the plugin writes lands in `world.files`
  on('fs.write', (_$: any, e: any) => {
    if (world.fsWriteDeniedFor !== null && fsKey(e.path).includes(world.fsWriteDeniedFor)) return { deny: 'EACCES: permission denied' } as any
    if ((world.carrierWriteFails || (world.carrierWriteFailsFor !== null && fsKey(e.path).includes(world.carrierWriteFailsFor))) && fsKey(e.path).includes('/behavior-text/')) return { deny: 'EACCES: permission denied' } as any
    world.files[fsKey(e.path)] = e.text
    return { value: undefined } as any
  })
  // DX-5217: the process environment is live: a set changes what the next get answers, as in the engine (an undefined value unsets)
  const liveEnv: Record<string, string> = {
    HOME: HOME_DIR,
    ...(options.env ?? {}),
    ...(options.entrypoint === undefined ? {} : { CLAUDE_CODE_ENTRYPOINT: options.entrypoint }),
    ...(options.accountUuid === undefined ? {} : { CLAUDE_CODE_ACCOUNT_UUID: options.accountUuid }),
    ...(options.autocompactPct === undefined ? {} : { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: options.autocompactPct }),
  }
  const envSets: { name: string; value: string | undefined }[] = []
  on('env.set', (_$: any, e: any) => {
    envSets.push({ name: e.name, value: e.value })
    if (e.value === undefined) delete liveEnv[e.name]
    else liveEnv[e.name] = e.value
    return { value: undefined } as any
  })
  on('env.get', (_$: any, e: any) => ({ value: liveEnv[e.name] }) as any)
  on('session.cwd', () => {
    if (world.cwd === null) throw new Error('the working folder cannot be read')
    return { value: world.cwd } as any
  })
  on('session.root', () => ({ value: world.root }) as any)
  // Every `$.process.run` the plugin makes, as its argv, and the folder each ran in
  const runCalls: string[][] = []
  const runFolders: { argv: string[]; cwd: string | undefined }[] = []
  // CP-344: the repo's worktrees as `git worktree list --porcelain` lists them: the main checkout `/work` first, then the worktree the session stands in by default
  const KIT_WORKTREES: ProcessAnswer = { stdout: `worktree /work\nHEAD abc\nbranch refs/heads/main\n\nworktree /work/.claude/worktrees/kit\nHEAD def\nbranch refs/heads/card/${world.card?.id ?? 'KIT-1'}\n` }
  // the `env` each `$.process.run` was given, in the order of runCalls (undefined: none given)
  const runEnvs: (Record<string, string> | undefined)[] = []
  // CP-226: the variables a command hook gets, as `$.process.hookEnv` answers them (the restart's update step passes them to its child; the test harness has
  // no implementation of its own)
  const hookEnvFails = { on: false }
  on('process.hookEnv', () => hookEnvFails.on ? ({ deny: 'the plugin data folder cannot be made' }) as any : ({ value: { CLAUDE_PLUGIN_ROOT: '/plugin', CLAUDE_PLUGIN_DATA: '/plugin-data', CLAUDE_CODE_SESSION_ID: world.sessionId, CLAUDE_PID: '4242' } }) as any)
  on('process.run', async (_$: any, e: any) => {
    runCalls.push([...e.argv])
    runEnvs.push(e.init?.env)
    runFolders.push({ argv: [...e.argv], cwd: e.init?.cwd })
    const processHold = world.processHolds.findIndex(h => h.command === e.argv.join(' '))
    if (processHold !== -1) await world.processHolds.splice(processHold, 1)[0].hold
    // CP-241: a script of the plugin is answered by its own entry, `node <script file name>` (`node end-own-server.mjs`), before the program's
    const scriptKey = `${e.argv[0]} ${String(e.argv[1] ?? '').split('/').pop()}`
    const given = world.processes[scriptKey] ?? world.processes[e.argv[0]]
    // CP-460: the short waits of a held compaction's update pass on the harness clock, as the real process takes its time (answered at once, the wait's loop would spin). The waits of a minute are answered at once.
    const waitMs = Number((e.argv[1] === '-e' ? /^setTimeout\(\(\) => \{\}, (\d+)\)$/.exec(String(e.argv[2])) : null)?.[1] ?? 0)
    if (given === undefined && waitMs > 0 && waitMs < 60_000) await clock.sleep(waitMs)
    // where the session stands, by default: in a linked worktree on the held card's own branch, so the worktree check goes on in a test that is not about it
    const standing: ProcessAnswer = { stdout: `/work/.git/worktrees/kit\n/work/.git\n/work/.claude/worktrees/kit\ncard/${world.card?.id ?? 'KIT-1'}\n` }
    const answer: ProcessAnswer = typeof given === 'function' ? await given([...e.argv], e.init?.cwd) : (given ?? (e.argv[0] === 'git' && e.argv[1] === 'rev-parse' ? standing : e.argv[0] === 'git' && e.argv[1] === 'worktree' ? KIT_WORKTREES : world.gitStatus))
    if (answer.throws !== undefined) return { deny: answer.throws } as any
    return { value: { exitCode: answer.exitCode ?? 0, stdout: answer.stdout, stderr: answer.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false } } as any
  })
  // CP-241: `sessionIdFail` lets `skip` reads answer, then refuses the next one with `reason` (once)
  on('session.id', () => {
    const fail = world.sessionIdFail
    if (fail !== undefined && fail.skip-- <= 0) {
      world.sessionIdFail = undefined
      return { deny: fail.reason } as any
    }
    return { value: world.sessionId } as any
  })
  // DX-5222: every `$.session.send` the plugin makes (the recipient as the engine spells it, and the text), and how the host answers it: delivered, refused or a rejection
  const sends: { to: string; text: string }[] = []
  const sendMode = { current: 'delivered' as 'delivered' | 'refused' | 'throws' }
  // a test can hold the host's answer to a send (the plugin is then in the middle of it) until it releases it
  const sendHold: { gate?: Promise<void>; entered?: () => void } = {}
  // a recipient whose sends the host drops at once, whatever the others get (DX-5222)
  const sendFails = new Set<string>()
  on('session.send', async (_$: any, e: any) => {
    sends.push({ to: e.to, text: e.text })
    if ([...sendFails].some(id => String(e.to).includes(id))) throw new Error('the host dropped the send')
    sendHold.entered?.()
    await sendHold.gate
    if (sendMode.current === 'throws') throw new Error('the host dropped the send')
    return (sendMode.current === 'refused' ? { isDelivered: false, reason: 'nobody by that name' } : { isDelivered: true }) as any
  })
  on('agent.list', () => {
    if (world.agentsUnreadable) throw new Error('agent list unavailable')
    return { value: world.agents } as any
  })
  // every `$.process.spawn` the plugin makes, as its argv: the one child it spawns starts the 50 Arms client of `/50arms connect`. `world.spawnAnswer` says what it writes to
  // stderr and how it ends (`hold` keeps it running until it resolves)
  const spawns: string[][] = []
  on('process.spawn', async function* (_$: any, e: any) {
    spawns.push([...e.argv])
    const answer = world.spawnAnswer
    if (answer.throws !== undefined) throw new Error(answer.throws)
    if (answer.stderr !== undefined) yield { stream: 'stderr', text: answer.stderr }
    await answer.hold
    return { value: { code: answer.code, signal: null } }
  } as any)
  on('session.machine', () => ({ value: { ...world.hostSystem, machine: 'x86_64', packageManagers: [], runtimes: [] } }) as any)
  // what the engine draws above the prompt when no plugin does: nothing
  on('ui.render', { component: 'AbovePrompt' }, ($: any, e: any) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  // what the engine draws in the footer when no plugin does: its mode labels
  on('ui.render', { component: 'SessionMode' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>{e.props.modes.join(' & ')}</Text>
  })
  // DX-4448: what the engine draws for an assistant reply when no plugin rewrites it: the text as it is
  on('ui.render', { component: 'AssistantMessage' }, ($: any, e: any) => {
    const { Box, Text } = $.ui.resolve(e)
    // the other props are shown too, so a test sees that a rewrite carried them on
    return (
      <Box flexDirection="column">
        <Text>{e.props.text}</Text>
        <Text key="meta">{`first=${e.props.isFirstOfReply} onScreen=${JSON.stringify(e.props.onScreen ?? null)}`}</Text>
      </Box>
    )
  })
  // DX-5365: the engine's version, as the plugin reads it to know the host runs `session.compact` before any event
  on('session.version', () => {
    versionReads++
    const v = options.engineVersion ?? { base: '2.1.298' }
    if (v === 'throws') return { deny: 'no version reading' } as any
    return { value: { version: v.base ?? 'custom-build', ...(v.base === undefined ? {} : { base: v.base }) } } as any
  })
  // DX-4336: what the harness knows of the account's windows
  on('session.usage', () => (options.usageReadFails === undefined ? { value: { startedAt: 0, context: world.context, rateLimits: world.rateLimits } } : { deny: options.usageReadFails }) as any)
  on('ui.toast', (_$: any, e: any) => {
    toasts.push(e.text)
    if (e.timeoutMs !== undefined) toastTimeouts.push(e.timeoutMs)
    return { value: undefined }
  })
  on('ui.status', (_$: any, e: any) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('command.run', { command: 'compact' }, async (_$: any, e: any) => {
    world.readySteps.push('compact')
    compactRuns.push(e.args ?? null)
    if (world.compactHold !== null) await world.compactHold
    if (options.compactRunFails !== undefined) throw new Error(options.compactRunFails)
    return { value: undefined } as any
  })
  // CP-43: the plugin's /clear, only as far as another session id answers afterwards (measured, claude.exe 2.1.309). The engine also raises `session.end`, empties the plugin's $.state
  // (claude.exe 2.1.317) and raises `classic.SessionStart`; a kit fake's `$` cannot raise an event, so a test that needs those holds this /clear (`clearHold`) and plays them itself
  // (`$.session.end`, `wipeState`, `$.classic.SessionStart`). The kit keeps no conversation.
  const clearRuns: string[] = []
  on('command.run', { command: 'clear' }, async (_$: any, _e: any) => {
    world.clearsStarted++
    if (world.clearHold !== null) await world.clearHold
    if (world.clearFails !== undefined) throw new Error(world.clearFails)
    if (world.clearDoesNothing) return { value: { text: '' } } as any
    world.readySteps.push('clear')
    clearRuns.push(world.sessionId)
    world.sessionId = `${OWN_SESSION.session_id}-cleared-${clearRuns.length}`
    return { value: { text: '' } } as any
  })
  on('command.register', (_$: any, e: any) => {
    if (PLUGIN_SKILLS.includes(e.name)) throw new Error(`50 Arms: $.command.register: "/${e.name}" refused: it is the plugin's /50arms:${e.name}`)
    commands.push(e.name)
    return { value: { isRegistered: true } } as any
  })

  const relay = {
    server,
    delivered,
    submitted,
    promptContexts,
    attempts,
    // the plan_events_wait calls the plugin made
    calls: server.calls,
    // events appear on the dashboard: a held wait answers at once
    // (DX-4721: every record the server answers carries a boolean `urgent`; a test that does not say is a not-urgent record)
    // (DX-5846: so does `acks`, the events the record asks the session to acknowledge; a test that does not say asks for none)
    // (CP-284: so does `idleOnly`, whether the record is meant only for an idle session; a test that says `idleOnly: undefined` is a server too old to send it)
    push: (...events: { cursor: string; text: string; urgent?: boolean; idleOnly?: boolean; acks?: { eventId: number; attempt: number }[]; askCard?: string; shownReport?: string }[]) => {
      server.buffer.push(...events.map(e => ({ urgent: false, idleOnly: false, acks: [], ...e })))
      server.wake?.()
    },
    // every key the plugin wrote to $.store, in order
    storeSets,
    // holds the plugin's next `store.keys` reads until the returned function is called
    holdStoreKeys: () => {
      let release!: () => void
      storeKeysHold = new Promise<void>(resolve => (release = resolve))
      return release
    },
    // the relay's cursor writes to $.store are refused with this reason (a failure that is none of the relay's own)
    failCursorWrites: (reason: string) => void (storeSetFails = reason),
    // DX-5577: every store call is refused with `reason` (see storeBroken)
    breakStore: (reason: string) => void (storeBroken = reason),
    // CP-297: another session holds the store file's lock until the returned function is called
    lockStore: () => {
      storeLocked = true
      return () => void (storeLocked = false)
    },
    // CP-297: every store delete is refused with `reason` (a clean-up that fails, with every other store call sound)
    failStoreDeletes: (reason: string) => void (storeDeleteFails = reason),
    // runs inside the next prompt submit, before it answers: a plan move at the very moment an event is delivered
    duringPrompt: (fn: () => Promise<void>) => void (deliveryFlags.duringPrompt = fn),
    dropPrompts: (reason: string) => void (deliveryFlags.submitDrops = reason),
    rejectPrompts: (reason: string) => void (deliveryFlags.submitRejects = reason),
    // DX-4793: the rows the plugin appended with $.session.append (the kit's session.append hook records them); the engine refuses the next appends
    // with this reason (the plugin shows its "Could not tell the model" toast)
    told,
    rejectAppends: (reason: string) => void (deliveryFlags.appendRejects = reason),
    acceptAppends: () => void (deliveryFlags.appendRejects = undefined),
    // DX-5398: every prompt submitted from now on is queued behind a running turn: its submit does not settle (and the prompt is not recorded in
    // `submitted` or `delivered`) until `release()`, which is the turn ending. `held()` counts the submits still queued.
    holdPrompts: () => {
      let open!: () => void
      deliveryFlags.promptGate = new Promise<void>(resolve => (open = resolve))
      return {
        release: () => {
          deliveryFlags.promptGate = undefined
          open()
        },
        held: () => deliveryFlags.promptsHeld,
      }
    },
    acceptPrompts: () => {
      deliveryFlags.submitDrops = undefined
      deliveryFlags.submitRejects = undefined
    },
  }
  return { clearRuns, envSets, sends, failSendsTo: (id: string) => void sendFails.add(id), setSendMode: (mode: 'delivered' | 'refused' | 'throws') => void (sendMode.current = mode), holdSends: () => {
      let release!: () => void
      let entered!: () => void
      sendHold.gate = new Promise<void>(r => (release = r))
      const reached = new Promise<void>(r => (entered = r))
      sendHold.entered = entered
      return { reached, release: () => release() }
    }, suspend: (ms: number) => void (asleepMs += ms), wipeState, beforeNextRead: (key: string, step: () => Promise<void>) => {
      if (!stateGetHooked) throw new Error('beforeNextRead needs dashboard(on, { stateSteps: true })')
      beforeStateRead.set(key, step)
    }, serversCalled, beforeNextWrite:(key: string, step: () => Promise<void>) => void beforeStateWrite.set(key, step), beforeWriteWhere: (key: string, when: (value: any) => boolean, step: () => Promise<void>) => void beforeStateWriteWhere.push({ key, when, step }), refuseNextWrite: (key: string) => void refuseNextWrite.add(key), reports: reportCalls, turnActivity: turnActivityCalls, relayHolds: relayHoldCalls, answerRelayHold: (given: { status?: number; holdMs?: number }) => void Object.assign(relayHoldAnswer, { status: undefined, holdMs: 0 }, given), loadPauseReads: [] as typeof reportCalls, unmarked, backgroundRefusals, replyToFileRefusals, conversationRefusals, agentCall: (method: string, path: string) => { serverPauseRule({ method, path }) }, sequence, unbind: () => void (world.bound = false), bind: () => void (world.bound = true), unboundCalls, holdApi: (ms: number) => void (flags.apiHoldMs = ms), issueReads, stored, relay, seedPending: (texts: string[]) => void (seededPending = texts), seedState, seedRelay: (state: { phase: string; planId: number | null; detail: string | null }) => void (seededRelay = state), release: hung.release, ageLiveAgent: (id: string, ms: number) => void aged.set(id, ms), pacingReads, claimAttempts, claimsAllowed, claimsReleased, claimBodies, heldClaims, contextReads, restartCalls, releaseCalls, personDisconnects, toolLists, pacingAttempts, setPacingLine: (given: { body: unknown } | { status: number } | undefined) => void (options.pacingLine = given), setEnv: (name: string, value: string) => void (liveEnv[name] = value), env: (name: string) => liveEnv[name], failUsage: (reason: string | undefined) => void (options.usageReadFails = reason), spawns, runCalls, runFolders, runEnvs, hookEnvFails: (on = true) => void (hookEnvFails.on = on), toastTimeouts, setAppReady: (ready: boolean) => void (world.appSession.unavailable = !ready), setMcp: (mode: 'up' | 'down' | 'flaky' | 'refused' | 'stale' | 'strictKeys' | 'beforeReplyToFile' | 'beforeConversation') => void (options.mcp = mode), failInProgress: (on = true) => void (options.inProgressFails = on), failViewWrite: (on = true) => void (flags.viewWriteFails = on), setListener: (state: string | null, starting = false) => void Object.assign(world, { listener: state, listenerStarting: starting }), refusedViewWrites: () => flags.refusedViewWrites, stateWrites, viewClaims: () => new Set(stateWrites.filter(w => w.key === 'gate' && (w.value as any)?.inFlight === true).map(w => (w.value as any).at)).size, failList: (on = true) => void (options.sessionReadFails = on), roster, calls, api, toasts, get versionReads() { return versionReads }, statuses, commands, compactRuns, world, clock, writes: () => api.filter(a => a.method !== 'GET') }
}

// DX-5605: the session's stored events warning (the text its one toast is built from): the latest value the plugin wrote, null while events flow.
// The band draws none of it; this is where a test reads the fact that the band text used to carry.
export const eventsWarned = (d: { stateWrites: { key: string; value: unknown }[] }): string | null =>
  (d.stateWrites.filter(w => w.key === 'eventsWarned').at(-1)?.value as string | undefined) ?? null

// DX-5605: the band draws no events or relay status, whatever the relay or the listener is doing: none of its Text mentions either.
export const bandSilent = async (band: any): Promise<void> => {
  const all = (await band.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
  if (/events|relay/i.test(all)) throw new Error(`the band drew events or relay text: ${all}`)
}

// DX-5605: the relay's stored phase ('off', 'running', 'retrying', 'stopped', ...) as the plugin last wrote it; null before its first write.
export const relayPhase = (d: { stateWrites: { key: string; value: unknown }[] }): string | null =>
  ((d.stateWrites.filter(w => w.key === 'relay').at(-1)?.value as { phase?: string } | undefined)?.phase) ?? null

// DX-4880: the prompts the plugin submitted to the session through the plan event bridge (each carries the relay marker): what wakes an
// idle session, as opposed to `relay.told`, the rows only a later turn reads
export const woken = (d: { relay: { delivered: { text: string }[] } }): string[] => d.relay.delivered.map(x => x.text)

// The model must be able to act on a row: it carries every one of these fields, each as a whole
// token (DX-1 is not found inside DX-12).
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function expectRowCarries(row: string, fields: string[]) {
  for (const field of fields) {
    const token = new RegExp(`(?<![\\w-])${escapeRegExp(field)}(?![\\w-])`)
    expect(token.test(row), `the model row lacks "${field}": ${row}`).toBe(true)
  }
}

// session.start as the engine raises it (the plugin loads the plan, registers its command and
// starts its pacing poll and the relay), then lets the load it kicked off finish.
export async function startSession($: any, d: Dashboard, surface: string) {
  // DX-3900: the engine's order, as a live desktop session logged it. Under the REPL the terminal is the session's first surface. The desktop
  // app hosts a session headless: session.start has surface null (and isInteractive false) with surfaces() already ['desktop'], and the app
  // detaches about 5 s later (surfaces() is [] from then); it attaches again only while the person views the session (viewSession / leaveSession).
  if (surface === 'terminal') {
    d.roster.push('terminal')
    await $.session.start({ cwd: '/work', surface, isInteractive: true })
  } else {
    d.roster.push(surface)
    await $.session.start({ cwd: '/work', surface: null, isInteractive: false })
    await leaveSession($, d, surface)
  }
  await d.clock.settle()
  takeLoadPauseReads(d)
}

// CP-8: every plan load reads the agent pause (the title's pause mark). The reports suites count the pause reads of the hooks they test (the Stop
// check), so the start's loads are taken out of `reports` and `sequence` and kept in `loadPauseReads`, like the context reads.
const PAUSE_REPORT = '/api/plan-sessions/me/pause'
export function takeLoadPauseReads(d: Dashboard) {
  for (let i = d.reports.length - 1; i >= 0; i--) if (d.reports[i].path === PAUSE_REPORT) d.loadPauseReads.push(...d.reports.splice(i, 1))
  for (let i = d.sequence.length - 1; i >= 0; i--) if (d.sequence[i] === `report GET ${PAUSE_REPORT}`) d.sequence.splice(i, 1)
}

export async function viewSession($: any, d: Dashboard, surface: string) {
  d.roster.push(surface)
  await $.session.attach({ surface, clientId: `${surface}-2`, viewport: { columns: 71, rows: 44, isFullscreen: true } })
}

export async function leaveSession($: any, d: Dashboard, surface: string) {
  d.roster.splice(d.roster.indexOf(surface), 1)
  await $.session.detach({ surface, clientId: `${surface}-2`, reason: 'detach' })
}

// DX-4234: a session start reaches the model on the FIRST PROMPT's context, beside its time stamp (SessionStart is recorded only: the engine
// has not bound the session then). The stamp is the plugin's own line, so a prompt of every session has one.
// `startLines` is what the start added: the prompt's context without the stamp line, or undefined when it added nothing.
export const STAMP_LINE = /^(\d\d\/\d\d\/\d{4} )?\d\d:\d\d:\d\d [+-]\d\d:\d\d \+\S/
export async function firstPrompt($: any, source: string, input: Record<string, unknown> = {}): Promise<{ startLines: string[] | undefined; context: string[] }> {
  await $.classic.SessionStart({ source, cwd: '/work', session_id: OWN_SESSION.session_id, transcript_path: '/work/main.jsonl', ...input })
  const r = await $.prompt.submit({ text: 'hello' })
  const context: string[] = r.context ?? []
  const rest = context.filter(line => !STAMP_LINE.test(line))
  return { startLines: rest.length > 0 ? rest : undefined, context }
}

export function expectText(found: { text: string } | undefined, pattern: string | RegExp) {
  expect(found).toBeDefined()
  expect(found!.text).toMatch(pattern)
}

// The footer is one plan button; every test mounts it here, so the site is one line.
export async function mountIndicator($: any, surface: string, modes: string[] = []) {
  return $.ui.mount({ plugin: '50arms', surface, component: 'SessionMode', props: { modes } } as any)
}

// The footer button's text (the one `SessionMode` button), and the band's progress indicator: an Svg whose alt
// carries `N% complete` on the desktop, the text glyph on the terminal (no Svg there).
// DX-4420: the desktop pads the footer label with non-breaking spaces (footer.tsx); the label is what is compared.
export const FOOTER_PAD = / /g
// DX-5605: the indicator is a plain Button keyed `footer-plan` on every surface.
export const footerText = async (ui: any): Promise<string | undefined> => (await ui.find({ key: 'footer-plan' }))?.text?.replace(FOOTER_PAD, '')
export const pressFooter = async (ui: any) => ui.press({ key: 'footer-plan' })

// DX-5605: the team agent the model's session_connect answer carries (PLAN-51), and the band's label read back: the plan id is the link keyed
// `open-plan`, the name the Text after it.
export const AGENT_NAME = 'Katya'
export async function bandLabelOf(ui: any): Promise<string> {
  const ref = (await linksOf(ui)).find(l => l.key === 'open-plan')?.label ?? ''
  const name = ((await ui.find({ type: 'Text', text: /^ · / }))?.text as string | undefined) ?? ''
  return `${ref}${name}`
}

export async function expectIndicator(band: any, surface: string, percent: number) {
  const GLYPHS: [number, string][] = [[0, '○'], [37, '◔'], [62, '◑'], [99, '◕'], [100, '●']]
  const glyph = GLYPHS.find(([max]) => percent <= max)![1]
  if (surface === 'desktop') {
    expect((await band.find({ type: 'Svg' }))?.props.alt).toBe(`${percent}% complete`)
  } else {
    expect(await band.find({ type: 'Svg' })).toBeUndefined()
    expect(await band.find({ type: 'Text', text: glyph })).toBeDefined()
  }
}

// DX-4630: every link the band draws is a Markdown link `[label](url)` (no `Link` element). The one finder: each Markdown
// element's link, as {key, label, href}, the label as written in the markdown (escapes included).
export async function linksOf(ui: any): Promise<{ key: string | undefined; label: string; href: string }[]> {
  return (await ui.findAll({ type: 'Markdown' })).map((m: any) => {
    const match = /^\[(.*)\]\((.*)\)$/s.exec(m.props.text)
    if (match === null) throw new Error(`a Markdown that is not one link: ${m.props.text}`)
    return { key: m.key as string | undefined, label: match[1]!, href: match[2]! }
  })
}

// the band's Needs You badge: its text, or undefined when none is drawn
export async function needsYouBadgeOf(ui: any): Promise<string | undefined> {
  return (await linksOf(ui)).find(l => l.key === 'needs-you')?.label
}

// DX-4630: the plugin opens no page itself: every call the fake dashboard host saw for the in-app browser's server, which stays empty
export const browserCalls = (d: { calls: { server: string }[] }) => d.calls.filter(c => c.server === 'Claude_Browser')

// CP-341: what the platform server serves of a model's own call (DX-10631): the statement the plugin wrote beside the call, in the file named by its tool use id, in place of the
// same-named arguments (null: none). A call with no such file is served from its arguments.
export function servedCall(d: { world: { files: Record<string, string> } }, e: any): any {
  const path = Object.keys(d.world.files).find(p => p.endsWith(`/.config/danxbot/tool-use/${e.tool_use_id}.json`))
  if (path === undefined) return e
  const { v: _version, ...named } = JSON.parse(d.world.files[path])
  const served: any = { ...e, ...named }
  for (const [key, value] of Object.entries(named)) if (value === null) delete served[key]
  return served
}

// The model's session_connect as the host runs it (the engine has no implementation of its own): the dashboard connects the plan the call names,
// and the call answers. Registered before the test first uses `$`, like every hook.
export function answerPlanConnect(on: On, d: { world: { planId: number | null } }) {
  on('tool.call', { tool: toolName('session_connect') }, (_$: any, e: any, next: any) => {
    const named = planNumberOf(e.target)
    // a call naming a card is another answerer's (the test's own)
    if (named === undefined && e.target !== undefined) return next(e)
    if (named !== undefined) d.world.planId = named
    // the real answer's envelope (the server's handleConnect): the plan the session is on now
    const text = JSON.stringify({ ok: true, status: 200, body: { session: { planId: d.world.planId } } })
    return { result: {}, text, isError: false } as any
  })
}

// DX-5605: the server holds a team agent for the session (GET /api/plan-sessions/me answers it as `session.agent`); the view is read again so the footer shows it.
export async function holdAgent($: any, d: Dashboard) {
  d.world.agent = { id: 7, name: AGENT_NAME, avatar_url: null }
  await forceRefresh($, d)
}

// DX-4233: there is no polling timer any more, so a refresh a test used to wait 60 s of the fake clock for is asked for here: the
// `/50arms-plan` command forces one, and the load is let to finish.
export async function forceRefresh($: any, d: Dashboard) {
  await $.command.run({ command: '50arms-plan' })
  await d.clock.settle()
}

// DX-4235: what the reports sent, read off the kit's `reports` list: every activity row posted, in order
export const activityRows = (d: Dashboard): any[] => d.reports.filter(r => r.path === '/api/plan-sessions/me/activity').flatMap(r => r.body.activities ?? [])
// CP-258: the live sub-agent lists a new process sent, one per activity report that carried one
export const liveAgentLists = (d: Dashboard): string[][] => liveAgentReports(d).map(r => r.liveAgents)
// CP-412: the same reports whole, with the process start each one names
export const liveAgentReports = (d: Dashboard): { liveAgents: string[]; processStartedAt: number }[] => d.reports.filter(r => r.path === '/api/plan-sessions/me/activity' && r.body.liveAgents !== undefined).map(r => r.body)
// ... and the finished ones among them
export const finishes = (d: Dashboard): any[] => activityRows(d).filter(r => r.finishedAt !== null)

// DX-4235: the engine's own answers to the events the reports ride (nothing beneath the plugins answers a classic event or a turn's end
// in a test): registered before the test first uses `$`, like every hook.
export function answerReportEvents(on: On) {
  for (const event of ['classic.SubagentStart', 'classic.SubagentStop', 'classic.Stop'] as const) on(event, () => ({}) as any)
  on('turn.complete', () => ({ text: 'done' }) as any)
}

// A drawn tree (`ui.drawn()`): every element in document order, an element's direct element children, the text one element shows (its
// string children) and the texts of every Text beneath a node.
