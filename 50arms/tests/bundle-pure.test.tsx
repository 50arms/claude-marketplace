import "./run-tests-with-npm-test.generated"
// CP-146: the pure parts of the policy bundle: what a bundle read answers, when a held bundle may be used, how one plugin event is decided from it
// (matcher, frequency per agent context, slots, the over-cap pointer), the floor lines, the hold and the report queue. No host: each case hands the
// functions facts and reads their verdicts.
import { describe, expect, test } from 'claude-code/testing'

import { BundleShapeError, bundleFileOf, bundleQuery, changeSignalOf, compareVersions, contextKey, decide, deliveredText, entriesOf, fillSlots, floorIsStale, globMatches, isCurrent, matcherHolds, momentQuery, readBundleBody, readCallTimeBody, readMomentBody, readRoleBody, relayStreams, callTimeReadQuery, rewindTold, roleOfConnectReply, slotNames, splitText, startsNewContext } from '../hooks/bundle/bundle'
import { startMoment } from '../hooks/context/events'
import { fitDelivery } from '../hooks/bundle/fit'
import type { Bundle, BundleAttachment, BundleEvent, BundleMechanism, BundleSection } from '../hooks/bundle/bundle'
import { HOLD_FIXES, REPORTED_ON, SIGN_IN_INVITATION, TOLD_ON, WORKFLOW_FLOORS, floorBody, floorLines, floorText, workflowText } from '../hooks/bundle/floor'
import { RETRY_WINDOW_MS, failureOf, holdOn, holdReport, isNoticeDue, leavesReadyList, noticeLine, noticeOf, phaseOf, release, reportStepOf, timeoutFailure } from '../hooks/bundle/hold'
import { NO_BEHAVIOR, owe, owedAt, owedOfEarlierRelease, settleOwed } from '../hooks/bundle/state'
import type { Behavior } from '../hooks/bundle/state'
import { EMPTY_QUEUE, RETRY_DELAYS_MS, bandLine, dueRequests, enqueueDelivery, enqueueFloor, enqueueHold, enqueueTextSizes, hasFloorPending, isUnknownKind, settleFailure, settleOk, toTell, deliveryItem } from '../hooks/bundle/reports'

const V1 = 'a'.repeat(64)
const V2 = 'b'.repeat(64)
const RULE = { ref: 'BPR-1', content_hash: 'h1' }

const section = (text: string, rules = [RULE]) => ({ label: 'BP-1', kind: 'policy', text, chars: [...text].length, rules, slots: [] as string[] })
// the sections the attachments below name by id: a bundle lists each once, so `bundle` takes them from here
const SECTIONS: Record<string, BundleSection> = {}
const attachment = (id: number, text: string, over: Partial<BundleAttachment> = {}): BundleAttachment => {
  const sectionId = `${id}:${text}`
  SECTIONS[sectionId] = section(text)
  return { attachment_id: id, mechanism: 'plugin.context', frequency: 'every', matcher: null, section_ids: [sectionId], ...over }
}
const MECHANISMS: BundleMechanism[] = [{ mechanism: 'plugin.context', cap: 100, over_cap_pointer: 'It is {{slot:chars}} characters: read {{slot:carrier_file}}.', sub_agent: null }, { mechanism: 'plugin.subagent_start', cap: 100, over_cap_pointer: 'It is {{slot:chars}} characters: read {{slot:carrier_file}}.', sub_agent: null }, { mechanism: 'plugin.stop_block', cap: null, over_cap_pointer: null, sub_agent: null }]
const event = (key: string, attachments: BundleAttachment[], over: Partial<BundleEvent> = {}): BundleEvent => ({
  event: key,
  matchers: [],
  hook_slots: [],
  mechanism_keys: ['plugin.context', 'plugin.subagent_start', 'plugin.stop_block'],
  attachments,
  computed: [],
  reads: [],
  ...over,
})
const bundle = (events: BundleEvent[], version = V1, mechanisms = MECHANISMS): Bundle => ({ version, min_plugin_version: '0.17.167', floor_lines_plugin_version: null, sections: { ...SECTIONS }, mechanisms, events })
const moment = (key: string, over = {}) => ({ event: key, matchers: {}, slots: {}, card: null as string | null, mechanisms: null as readonly string[] | null, ...over })

describe('reading a bundle answer', () => {
  const body = { version: V1, min_plugin_version: '0.17.169', floor_lines_plugin_version: null, sections: { s1: section('hello') }, mechanisms: [{ mechanism: 'plugin.context', cap: 10000, over_cap_pointer: 'p', sub_agent: null }], events: [{ event: 'session.start', matchers: [], hook_slots: ['disk_free'], mechanism_keys: ['plugin.context'], attachments: [{ attachment_id: 7, mechanism: 'plugin.context', frequency: 'once_per_session', matcher: null, section_ids: ['s1'] }], computed: [], reads: [] }] }

  test('reads a bundle', () => {
    const r = readBundleBody(body)
    expect(r.kind).toBe('bundle')
    if (r.kind === 'bundle') {
      expect(r.bundle.events[0]?.attachments[0]?.attachment_id).toBe(7)
      expect(r.bundle.sections.s1?.text).toBe('hello')
      expect(r.bundle.mechanisms.map(m => m.mechanism)).toEqual(['plugin.context'])
    }
  })

  // DX-8589: the plugin context's own cap and pointer for a sub-agent's first context; CP-301: a mechanism without the key is a shape error, never read as none
  test("reads a mechanism's sub_agent cap and pointer, none when it is null, and refuses one that is absent or has no count", () => {
    const withSub = (sub: unknown) => ({ ...body, mechanisms: [{ mechanism: 'plugin.context', cap: 99_000, over_cap_pointer: null, ...(sub === undefined ? {} : { sub_agent: sub }) }] })
    const read = (sub: unknown) => {
      const r = readBundleBody(withSub(sub))
      return r.kind === 'bundle' ? r.bundle.mechanisms[0]?.sub_agent : 'not a bundle'
    }
    expect(read({ cap: 10_000, over_cap_pointer: 'p' })).toEqual({ cap: 10_000, over_cap_pointer: 'p' })
    expect(read(null)).toBeNull()
    expect(() => readBundleBody(withSub(undefined))).toThrow(/has no sub_agent/)
    expect(() => readBundleBody(withSub({ over_cap_pointer: 'p' }))).toThrow(/sub_agent.cap is not a count/)
  })

  test('refuses an attachment that names a section the bundle does not list, and an event that names a mechanism it does not list', () => {
    expect(() => readBundleBody({ ...body, sections: {} })).toThrow(/names the section "s1", which the bundle does not list/)
    expect(() => readBundleBody({ ...body, mechanisms: [] })).toThrow(/names the mechanism "plugin.context", which the bundle does not list/)
  })

  test('refuses a bundle in the shape that repeated every text in every event: it has no sections table', () => {
    const { sections: _sections, ...old } = body
    expect(() => readBundleBody(old)).toThrow(/answer.sections is not an object/)
  })

  test('reads the reads an event names, refuses an event without the field and a read whose mechanism the event does not name', () => {
    const read = { key: 'open_refs', path: '/api/behavior-events/open-refs', mechanism: 'plugin.context' }
    const withReads = (reads: unknown) => ({ ...body, events: [{ ...body.events[0], ...(reads === undefined ? { reads: undefined } : { reads }) }] })
    const r = readBundleBody(withReads([read]))
    expect(r.kind === 'bundle' ? r.bundle.events[0]?.reads : null).toEqual([read])
    expect(() => readBundleBody(withReads(undefined))).toThrow(/reads is not a list/)
    expect(() => readBundleBody(withReads([{ key: 'open_refs' }]))).toThrow(/reads\[0\] has no key/)
    expect(() => readBundleBody(withReads([{ ...read, mechanism: 'plugin.stop_block' }]))).toThrow(/does not name/)
  })

  test('reads a call-time read answer: its computed text carrying the read key, or null when it has nothing to tell', () => {
    const read = { key: 'requested_endpoints', path: '/api/behavior-events/requested-endpoints', mechanism: 'plugin.context' }
    const computed = { key: 'requested_endpoints', mechanism: 'plugin.context', frequency: 'every', text: 'Endpoints you read', chars: 18, rules: [RULE] }
    expect(readCallTimeBody({ computed }, read)).toEqual(computed)
    expect(readCallTimeBody({ computed: null }, read)).toBeNull()
    expect(() => readCallTimeBody({}, read)).toThrow(/no computed/)
    expect(() => readCallTimeBody({ computed: { key: 'requested_endpoints' } }, read)).toThrow(BundleShapeError)
    expect(() => readCallTimeBody({ computed: { ...computed, key: 'open_refs' } }, read)).toThrow(/not "requested_endpoints"/)
    expect(callTimeReadQuery('0.17.169', null)).toEqual({ plugin_version: '0.17.169' })
    expect(callTimeReadQuery('0.17.169', 'a1')).toEqual({ plugin_version: '0.17.169', agent_id: 'a1' })
  })

  test('reads the role answer: its computed role text, or null for a session on neither a plan nor a card', () => {
    const computed = { key: 'role', mechanism: 'plugin.context', frequency: 'every', text: 'Your role', chars: 9, rules: [RULE] }
    expect(readRoleBody({ computed, card_policies: [] }).role).toEqual(computed)
    expect(readRoleBody({ computed: null, card_policies: [] }).role).toBeNull()
    expect(() => readRoleBody({})).toThrow(/no computed/)
    expect(() => readRoleBody({ computed: { ...computed, key: 'other' } })).toThrow(BundleShapeError)
  })

  test('reads the policy parts of the role answer: every part in order, and an answer without the key or with anything but a list is an error', () => {
    const part = (text: string) => ({ key: 'card_policies', mechanism: 'plugin.context', frequency: 'every', text, chars: text.length, rules: [RULE] })
    expect(readRoleBody({ computed: null, card_policies: [part('A'), part('B')] }).parts).toEqual([part('A'), part('B')])
    expect(readRoleBody({ computed: null, card_policies: [] }).parts).toEqual([])
    expect(() => readRoleBody({ computed: { key: 'role', mechanism: 'plugin.context', frequency: 'every', text: 'Your role', chars: 9, rules: [RULE] } })).toThrow(/no card_policies/)
    expect(() => readRoleBody({ computed: null })).toThrow(/no card_policies/)
    expect(() => readRoleBody({ computed: null, card_policies: 'text' })).toThrow(BundleShapeError)
  })

  test('reads the unchanged answer with the floor version', () => {
    expect(readBundleBody({ version: V1, unchanged: true, floor_lines_plugin_version: '0.17.167' })).toEqual({ kind: 'unchanged', version: V1, floorLinesPluginVersion: '0.17.167' })
  })

  test('refuses an answer it cannot read, naming what is wrong', () => {
    expect(() => readBundleBody({ ...body, version: 'x' })).toThrow(BundleShapeError)
    expect(() => readBundleBody({ ...body, events: 'nope' })).toThrow(/events is not a list/)
    expect(() => readBundleBody({ version: V1, events: [] })).toThrow(/floor_lines_plugin_version/)
  })

  test('refuses a frequency it does not know instead of guessing every', () => {
    const odd = { ...body, events: [{ ...body.events[0], attachments: [{ ...body.events[0]!.attachments[0], frequency: 'weekly' }] }] }
    expect(() => readBundleBody(odd)).toThrow(/frequency "weekly"/)
  })

  test('the read names the plugin version, and the held version once there is one', () => {
    expect(bundleQuery('0.17.167', null)).toEqual({ plugin_version: '0.17.167' })
    expect(bundleQuery('0.17.167', V1)).toEqual({ plugin_version: '0.17.167', known_version: V1 })
  })
})

describe('versions', () => {
  test('compares by numeric parts, never as strings', () => {
    expect(compareVersions('0.17.9', '0.17.10')).toBe(-1)
    expect(compareVersions('0.17', '0.17.0')).toBe(0)
    expect(compareVersions('1.0.0', '0.99.99')).toBe(1)
  })

  test('the floor is stale when the team holds none or an older version', () => {
    expect(floorIsStale(null, '0.17.167')).toBe(true)
    expect(floorIsStale('0.17.9', '0.17.167')).toBe(true)
    expect(floorIsStale('0.17.167', '0.17.167')).toBe(false)
    expect(floorIsStale('0.18.0', '0.17.167')).toBe(false)
  })
})

describe('when a held bundle may be used', () => {
  const held = (confirmedAt: number) => ({ bundle: bundle([]), confirmedAt })
  const file = (version: string) => ({ kind: 'file' as const, version })
  const down = { kind: 'down' as const, why: null }

  test('current while the relay streams and its session file names its version', () => {
    expect(isCurrent(held(0), file(V1), 10 * 60_000)).toBe(true)
    expect(isCurrent(held(0), file(V2), 1)).toBe(false)
  })

  test('no change signal: current for 90 s after the answer that confirmed it, then not', () => {
    expect(isCurrent(held(1000), down, 1000 + 89_999)).toBe(true)
    expect(isCurrent(held(1000), down, 1000 + 90_000)).toBe(false)
    expect(isCurrent(held(1000), { kind: 'down', why: 'x' }, 1000 + 90_000)).toBe(false)
  })

  test('no bundle held is never current', () => {
    expect(isCurrent(null, file(V1), 0)).toBe(false)
  })

  test('the session file counts only while the plugin relay streams: the MCP never removes it when its stream stops', () => {
    expect(relayStreams('streaming')).toBe(true)
    expect(relayStreams('held')).toBe(true)
    for (const phase of ['off', 'retrying', 'stopped'] as const) expect(relayStreams(phase)).toBe(false)
    expect(changeSignalOf(true, { kind: 'version', version: V1 })).toEqual({ kind: 'file', version: V1 })
    expect(changeSignalOf(false, { kind: 'version', version: V1 })).toEqual({ kind: 'down', why: null })
    expect(changeSignalOf(true, { kind: 'absent' })).toEqual({ kind: 'down', why: null })
    expect(changeSignalOf(true, { kind: 'unreadable', reason: 'not JSON' })).toEqual({ kind: 'down', why: 'not JSON' })
  })

  test('reads the relay session file, and refuses one of another session or another shape', () => {
    expect(bundleFileOf(null, 's1')).toEqual({ kind: 'absent' })
    expect(bundleFileOf(JSON.stringify({ v: 1, sessionId: 's1', version: V1 }), 's1')).toEqual({ kind: 'version', version: V1 })
    expect(bundleFileOf(JSON.stringify({ v: 1, sessionId: 's2', version: V1 }), 's1').kind).toBe('unreadable')
    expect(bundleFileOf('{', 's1').kind).toBe('unreadable')
    expect(bundleFileOf(JSON.stringify({ v: 2, sessionId: 's1', version: V1 }), 's1').kind).toBe('unreadable')
  })
})

describe('owed start events', () => {
  const START = owedAt('session.start')
  const COMPACTED = owedAt('session.after_compaction')
  const SUB_START = { event: 'subagent.start', matchers: { profile: 'general-purpose' }, extra: { sub_agent_id: 'a1' } }
  const owed = { main: [START, COMPACTED], a1: [SUB_START] }

  test('the refusal of a tool call tells only them, any other call leaves them owed', () => {
    expect(settleOwed(owed, 'main', 'tool.before', 'only')).toEqual({ events: [START, COMPACTED], owed: { a1: [SUB_START] } })
    expect(settleOwed(owed, 'main', 'turn.stop', 'none')).toEqual({ events: [], owed })
  })

  test('an owed event a call tells itself is told once: it leaves the list and is not told again with the owed ones', () => {
    expect(settleOwed(owed, 'main', 'session.start', 'none')).toEqual({ events: [], owed: { main: [COMPACTED], a1: [SUB_START] } })
  })

  // CP-335: an owed start keeps the moment its hook saw, so it is told later as it fired
  test('an event is owed once per context, as its first hook saw it', () => {
    expect(owe(owed, 'a1', { ...SUB_START, matchers: { profile: 'fork' } })).toBe(owed)
    expect(owe({}, 'a1', SUB_START)).toEqual({ a1: [SUB_START] })
  })

  test('owed entries an earlier release kept as bare event names are read as those events with no matcher field or slot; a value of this release comes back as given', () => {
    const earlier = { ...NO_BEHAVIOR, owed: { a1: ['subagent.start'] } } as unknown as Behavior
    expect(owedOfEarlierRelease(earlier).owed).toEqual({ a1: [owedAt('subagent.start')] })
    const current = { ...NO_BEHAVIOR, owed }
    expect(owedOfEarlierRelease(current)).toBe(current)
  })
})

describe('matching and slots', () => {
  test('globs: * any run, ? one character, the rest literal', () => {
    expect(globMatches('Bash', 'Bash')).toBe(true)
    expect(globMatches('mcp__*__50arms_api', 'mcp__plugin_50arms_platform__50arms_api')).toBe(true)
    expect(globMatches('git p?sh*', 'git push origin')).toBe(true)
    expect(globMatches('a.b', 'axb')).toBe(false)
  })

  // CP-335: a leading `!` negates the glob after it, so a matcher can name every value but one
  test('globs: a leading ! holds for every value the rest does not match', () => {
    expect(globMatches('!fork', 'fork')).toBe(false)
    expect(globMatches('!fork', 'general-purpose')).toBe(true)
    expect(globMatches('!fork', '')).toBe(true)
    expect(globMatches('!f*', 'fork')).toBe(false)
    expect(globMatches('a!b', 'a!b')).toBe(true)
  })

  test('a matcher holds when every field it names matches; none matches every call', () => {
    expect(matcherHolds(null, {})).toBe(true)
    expect(matcherHolds({ tool_name: 'Bash' }, { tool_name: 'Bash' })).toBe(true)
    expect(matcherHolds({ tool_name: 'Bash' }, { tool_name: 'Edit' })).toBe(false)
    expect(matcherHolds({ tool_name: 'Bash', tool_command: 'git *' }, { tool_name: 'Bash' })).toBe(false)
  })

  test('fills a slot and names one it cannot fill, never leaving a blank', () => {
    expect(fillSlots('It is {{slot:disk_free}}.', { disk_free: '12:00' })).toEqual({ text: 'It is 12:00.', missing: [] })
    const r = fillSlots('Hi {{slot:who}} and {{slot:who}}', {})
    expect(r.missing).toEqual(['who'])
    expect(r.text).toBe('Hi [who unavailable] and [who unavailable]')
  })
})

describe('deciding an event from the bundle', () => {
  test('delivers the attachments that match, joined per mechanism, and reports what the bundle named', () => {
    const b = bundle([event('tool.before', [attachment(1, 'one', { matcher: { tool_name: 'Bash' } }), attachment(2, 'two', { matcher: { tool_name: 'Edit' } }), attachment(3, 'three')])])
    const d = decide(b, moment('tool.before', { matchers: { tool_name: 'Bash' } }), {})
    expect(d.deliveries).toHaveLength(1)
    expect(d.deliveries[0]?.text).toBe('one\n\nthree')
    expect(d.deliveries[0]?.attachmentIds).toEqual([1, 3])
    expect(d.deliveries[0]?.chars).toBe(8)
    expect(d.deliveries[0]?.rules).toEqual([RULE])
  })

  test('an event the bundle does not list delivers nothing', () => {
    expect(decide(bundle([]), moment('session.start'), {}).deliveries).toEqual([])
  })

  test('a once_per_session text is told once per agent context, and a sub-agent is its own context', () => {
    const b = bundle([event('subagent.start', [attachment(1, 'mantra', { frequency: 'once_per_session' })])])
    const first = decide(b, moment('subagent.start'), {})
    expect(first.deliveries).toHaveLength(1)
    expect(decide(b, moment('subagent.start'), first.told).deliveries).toHaveLength(0)
    // another sub-agent holds its own record
    const told = { a1: first.told, a2: {} }
    expect(decide(b, moment('subagent.start'), told.a2).deliveries).toHaveLength(1)
    expect(contextKey(null)).toBe('main')
    expect(contextKey('a1')).toBe('a1')
  })

  test('a once_per_card_per_session text is told again for another card', () => {
    const b = bundle([event('prompt.submit', [attachment(1, 'card text', { frequency: 'once_per_card_per_session' })])])
    const one = decide(b, moment('prompt.submit', { card: 'X-1' }), {})
    expect(one.deliveries).toHaveLength(1)
    expect(decide(b, moment('prompt.submit', { card: 'X-1' }), one.told).deliveries).toHaveLength(0)
    expect(decide(b, moment('prompt.submit', { card: 'X-2' }), one.told).deliveries).toHaveLength(1)
  })

  test("a sub-agent's compaction starts its context again: once-only texts are told again on the first event after it", () => {
    const b = bundle([event('subagent.compacted', [attachment(1, 'briefing', { frequency: 'once_per_session' })])])
    const first = decide(b, moment('subagent.compacted'), {})
    expect(first.deliveries).toHaveLength(1)
    // the same event again: the compaction itself restarts the count
    expect(decide(b, moment('subagent.compacted'), first.told).deliveries).toHaveLength(1)
    expect(startsNewContext('subagent.compacted')).toBe(true)
    expect(startsNewContext('prompt.submit')).toBe(false)
  })

  test('computed sections follow the attachments, by the mechanism and frequency the bundle names, with no attachment id', () => {
    const b = bundle([event('session.after_compaction', [attachment(1, 'a')], { computed: [{ key: 'plan_event_text', mechanism: 'plugin.context', frequency: 'every', text: 'plan text', chars: 9, rules: [] }] })])
    const d = decide(b, moment('session.after_compaction'), {})
    expect(d.deliveries.map(x => [x.computedKey, x.text, x.attachmentIds])).toEqual([[null, 'a', [1]], ['plan_event_text', 'plan text', []]])
  })

  test('fills the slots the plugin owns, and a slot it cannot fill is a line naming the slot and the event', () => {
    const b = bundle([event('prompt.submit', [attachment(1, 'It is {{slot:disk_free}} and {{slot:mood}}.')])])
    const d = decide(b, moment('prompt.submit', { slots: { disk_free: '12:00' } }), {}).deliveries[0]!
    expect(d.text).toContain('It is 12:00 and [mood unavailable].')
    expect(d.text).toContain('"mood" of the "prompt.submit" event')
    expect(d.missingSlots).toEqual(['mood'])
  })

  test('an over-cap entry of a mechanism other than the plugin context is delivered as the bundle pointer with the length and the file it was written to', () => {
    const long = 'x'.repeat(150)
    const b = bundle([event('session.start', [attachment(1, long, { mechanism: 'plugin.subagent_start' })])])
    const [entry] = entriesOf(b, decide(b, moment('session.start'), {}).deliveries)
    expect(entry?.overCap).toEqual({ cap: 100, pointer: 'It is {{slot:chars}} characters: read {{slot:carrier_file}}.', fullChars: 150 })
    expect(entry?.text).toBe(long)
    expect(deliveredText(entry!, '/tmp/full.txt')).toBe('It is 150 characters: read /tmp/full.txt.')
  })

  test('the cap holds for everything one hook tells through a mechanism: texts that are each under it but add up past it are one entry over it', () => {
    const b = bundle([event('session.start', [attachment(1, 'a'.repeat(60), { mechanism: 'plugin.subagent_start' }), attachment(2, 'b'.repeat(60), { mechanism: 'plugin.subagent_start' })], { computed: [{ key: 'plan_event_text', mechanism: 'plugin.subagent_start', frequency: 'every', text: 'c'.repeat(60), chars: 60, rules: [] }] })])
    const deliveries = decide(b, moment('session.start'), {}).deliveries
    expect(deliveries.map(d => d.text.length)).toEqual([122, 60])
    const entries = entriesOf(b, deliveries)
    expect(entries).toHaveLength(1)
    expect(entries[0]?.text).toBe(`${'a'.repeat(60)}\n\n${'b'.repeat(60)}\n\n${'c'.repeat(60)}`)
    expect(entries[0]?.overCap?.fullChars).toBe(184)
  })

  test('a mechanism with no cap never goes to a file, and each mechanism is its own entry', () => {
    const b = bundle([event('session.start', [attachment(1, 'x'.repeat(500), { mechanism: 'plugin.stop_block' }), attachment(2, 'short')])])
    const entries = entriesOf(b, decide(b, moment('session.start'), {}).deliveries)
    expect(entries.map(e => [e.mechanism, e.overCap])).toEqual([['plugin.stop_block', null], ['plugin.context', null]])
  })

  test('requested endpoints fetched for the moment are delivered after the event\'s own texts, by their own mechanism and frequency', () => {
    const b = bundle([event('session.after_compaction', [attachment(1, 'a')], { computed: [{ key: 'plan_event_text', mechanism: 'plugin.context', frequency: 'every', text: 'plan text', chars: 9, rules: [] }] })])
    const fetched = [{ key: 'requested_endpoints', mechanism: 'plugin.context', frequency: 'every' as const, text: 'endpoints', chars: 9, rules: [RULE] }]
    const d = decide(b, moment('session.after_compaction'), {}, fetched)
    expect(d.deliveries.map(x => [x.computedKey, x.text, x.attachmentIds])).toEqual([[null, 'a', [1]], ['plan_event_text', 'plan text', []], ['requested_endpoints', 'endpoints', []]])
  })

  test('told is put back for the keys a call moved and no other hook has moved since', () => {
    const before = { 'att:1': [''] }
    const mine = { 'att:1': [''], 'att:2': [''] }
    expect(rewindTold(mine, before, mine)).toEqual(before)
    // another hook told att:3 meanwhile: only this call's own key goes back
    expect(rewindTold({ ...mine, 'att:3': [''] }, before, mine)).toEqual({ ...before, 'att:3': [''] })
    // another hook moved att:2 further since: it is theirs now
    expect(rewindTold({ ...mine, 'att:2': ['', 'X-1'] }, before, mine)).toEqual({ ...before, 'att:2': ['', 'X-1'] })
  })

  test('a text of a mechanism the hook does not carry is never decided: it is not counted told and not delivered', () => {
    const b = bundle([event('turn.stop', [attachment(1, 'context text'), attachment(2, 'stop text', { mechanism: 'plugin.subagent_start' })])])
    const first = decide(b, moment('turn.stop', { mechanisms: ['plugin.subagent_start'] }), {})
    expect(first.deliveries.map(d => d.text)).toEqual(['stop text'])
    expect(first.told['att:1']).toBeUndefined()
  })

  test('a mechanism the event does not list is a shape error, not a guess', () => {
    const b = bundle([event('session.start', [attachment(1, 'x', { mechanism: 'plugin.nope' })])])
    expect(() => decide(b, moment('session.start'), {})).toThrow(BundleShapeError)
  })
})

describe('the floor', () => {
  test('the set has one line per (reason, event), each at most 10,000 characters, with no value of one session baked in', () => {
    const lines = floorLines()
    const identities = lines.map(l => `${l.reason}/${l.event}`)
    expect(new Set(identities).size).toBe(identities.length)
    expect(lines.length).toBeLessThanOrEqual(100)
    for (const l of lines) expect([...l.text].length).toBeLessThanOrEqual(10_000)
    expect(lines.find(l => l.reason === 'signed_out')).toEqual({ reason: 'signed_out', event: 'session.bind', text: SIGN_IN_INVITATION })
    // CP-196: every reported event is one the catalog keeps; what an agent is told stays TOLD_ON
    const RETIRED = ['tool.before', 'prompt.submit', 'signed_out', 'dashboard.unreachable', 'relay.broken', 'key.revoked']
    expect(lines.filter(l => RETIRED.includes(l.event))).toEqual([])
    expect(lines.filter(l => l.reason === 'key_revoked').map(l => l.event)).toEqual([...REPORTED_ON])
    expect(lines.filter(l => l.reason === 'loading').map(l => l.event)).toEqual([...REPORTED_ON])
    expect(REPORTED_ON).toEqual(['session.bind', 'subagent.start', 'subagent.compacted'])
    // CP-262: no line names a retired session key
    expect(lines.filter(l => ['session.start', 'session.resume', 'session.after_compaction', 'session.after_clear'].includes(l.event))).toEqual([])
    expect(TOLD_ON).toContain('prompt.submit')
    expect(TOLD_ON).toContain('tool.before')
    expect(floorBody('0.17.167').plugin_version).toBe('0.17.167')
  })

  // 50 Arms refuses the whole set when one reason is no snake_case key (danxbot src/behavior-delivery/plugin-floor.ts, SNAKE_KEY)
  test('the machine-registered note and each workflow event are lines of the set, every reason a key 50 Arms takes', () => {
    const lines = floorLines()
    for (const l of lines) expect(l.reason).toMatch(/^[a-z][a-z0-9_]{0,63}$/)
    expect(lines.find(l => l.reason === 'machine_registered')?.text).toContain('{{slot:code}}')
    // one line under each workflow event, whose reason is the event's key with underscores, and each text is the event's own floor line
    for (const [event, text] of Object.entries(WORKFLOW_FLOORS)) expect(lines.filter(l => l.event === event)).toEqual([{ reason: event.replaceAll('.', '_'), event, text }])
  })

  test('a workflow moment is the bundle text when one arrived and the floor line, with its slots filled, when none did', () => {
    const part = { event: 'subagent.refused.designer_effort_unknown' as const, slots: { design_grade_model: 'opus', design_grade_effort: 'high', design_floor_model: 'opus', design_floor_effort: 'high', agent_type: 'gate-designer' } }
    expect(workflowText(part, 'From the policy.')).toBe('From the policy.')
    const filled = workflowText(part, null)
    expect(filled).toContain('(gate-designer)')
    expect(filled).not.toContain('{{slot:')
    expect(workflowText({ ...part, slots: {} }, null)).toContain('[agent_type unknown]')
  })

  test('a line is filled with this session values, and a missing one is named', () => {
    expect(floorText('loading', { reason: 'a 503' })).toContain('(a 503)')
    expect(floorText('plugin_outdated', { reason: 'r', since: 's' })).toContain('[need_version unknown]')
  })
})

describe('holds', () => {
  const fail = (over = {}) => ({ status: 0, body: {}, serverNotConnected: false, classifierRefused: false, keyRevoked: false, staleMcp: false, relayDown: null as { why: string | null } | null, ...over })

  test('reads why the fetch failed', () => {
    expect(failureOf(fail({ keyRevoked: true })).reason).toBe('key_revoked')
    expect(failureOf(fail({ staleMcp: true, relayDown: { why: null } })).reason).toBe('stale_mcp')
    expect(failureOf(fail({ classifierRefused: true })).reason).toBe('classifier_refused')
    expect(failureOf(fail({ serverNotConnected: true })).reason).toBe('dashboard_unreachable')
    const unreachable = failureOf(fail({ status: 503, body: { error: 'dashboard_unreachable', unreachable_since: '2026-01-01T00:00:00.000Z', detail: 'HTTP 503' } }))
    expect(unreachable.reason).toBe('dashboard_unreachable')
    expect(unreachable.values.unreachable_since).toBe('2026-01-01T00:00:00.000Z')
    const outdated = failureOf(fail({ status: 426, body: { error: 'mcp_outdated', plugin: { have: null, need: '0.17.167' } } }))
    expect(outdated.reason).toBe('plugin_outdated')
    expect(outdated.values.need_version).toBe('0.17.167')
    expect(failureOf(fail({ status: 500, body: { error: 'boom' } })).reason).toBe('fetch_failed')
  })

  test('a value the plugin does not know is left out of the hold line, so the line names it unknown', () => {
    const notConnected = failureOf(fail({ serverNotConnected: true }))
    expect(notConnected.values).toEqual({})
    expect(noticeLine(holdOn({}, 'main', notConnected, 0).main!, 'held', false)).toContain('[unreachable_since unknown]')
    const noNeed = failureOf(fail({ status: 426, body: {} }))
    expect(noNeed.values).toEqual({})
    expect(noticeLine(holdOn({}, 'main', noNeed, 0).main!, 'held', false)).toContain('[need_version unknown]')
    expect(failureOf(fail({ status: 503, body: { error: 'dashboard_unreachable' } })).values).toEqual({})
  })

  test('relay down while a bundle is held: a fetch that fails is the failed check for a change, the relay_broken hold, naming why when the session file could not be read', () => {
    const f = failureOf(fail({ status: 500, body: { error: 'boom' }, relayDown: { why: 'the session file is not JSON' } }))
    expect(f.reason).toBe('relay_broken')
    expect(f.detail).toContain('the session file is not JSON')
    expect(failureOf(fail({ serverNotConnected: true, relayDown: { why: null } })).reason).toBe('relay_broken')
    expect(timeoutFailure({ why: null }).reason).toBe('relay_broken')
    expect(timeoutFailure(null).reason).toBe('fetch_failed')
    // a failure whose own line tells the fix keeps its reason
    expect(failureOf(fail({ keyRevoked: true, relayDown: { why: null } })).reason).toBe('key_revoked')
    expect(failureOf(fail({ status: 426, body: { plugin: { need: '1.0.0' } }, relayDown: { why: null } })).reason).toBe('plugin_outdated')
    expect(failureOf(fail({ status: 503, body: { error: 'dashboard_unreachable' }, relayDown: { why: null } })).reason).toBe('dashboard_unreachable')
  })

  test('with no update of the session under way, each hold line a newer plugin or server ends names what the person does', () => {
    const fixOf = (over: object) => noticeLine(holdOn({}, 'main', failureOf(fail(over)), 0).main!, 'held', false).split('The fix: ')[1]
    expect(fixOf({ status: 426, body: { plugin: { need: '1.0.0' } } })).toBe(`${HOLD_FIXES.plugin_outdated}.`)
    expect(fixOf({ status: 500, relayDown: { why: null } })).toBe(`${HOLD_FIXES.relay_broken}.`)
    expect(fixOf({ staleMcp: true })).toBe(`${HOLD_FIXES.stale_mcp}.`)
  })

  test('a context owed texts is due the loading line for the first 2 minutes and one owed nothing the unconfirmed line, then both the hold line naming the reason and since when', () => {
    const f = failureOf(fail({ status: 426, body: { plugin: { need: '0.17.200' } } }))
    const holds = holdOn({}, 'main', f, 1_000)
    const hold = holds.main!
    expect(phaseOf(hold, 1_000 + RETRY_WINDOW_MS - 1)).toBe('loading')
    expect(noticeOf(hold, 1_000 + 30_000, true)).toBe('loading')
    expect(noticeOf(hold, 1_000 + 30_000, false)).toBe('unconfirmed')
    expect(phaseOf(hold, 1_000 + RETRY_WINDOW_MS)).toBe('held')
    for (const isOwed of [true, false]) expect(noticeOf(hold, 1_000 + RETRY_WINDOW_MS, isOwed)).toBe('held')
    const line = noticeLine(hold, 'held', false)
    expect(line).toContain('0.17.200')
    expect(line).toContain(new Date(1_000).toISOString())
  })

  test('each notice is due once, and never after a later one', () => {
    const due = (told: Parameters<typeof isNoticeDue>[0]) => (['unconfirmed', 'loading', 'held'] as const).filter(n => isNoticeDue(told, n))
    expect(due(undefined)).toEqual(['unconfirmed', 'loading', 'held'])
    expect(due('unconfirmed')).toEqual(['loading', 'held'])
    expect(due('loading')).toEqual(['held'])
    expect(due('held')).toEqual([])
  })

  test('a later failure keeps the time the hold began', () => {
    const a = holdOn({}, 'main', failureOf(fail()), 1_000)
    const b = holdOn(a, 'main', failureOf(fail({ keyRevoked: true })), 50_000)
    expect(b.main?.since).toBe(1_000)
    expect(b.main?.reason).toBe('key_revoked')
  })

  test("one context's hold holds no other", () => {
    const holds = holdOn({}, 'a1', failureOf(fail()), 1)
    expect(holds.main).toBeUndefined()
    expect(release(holds, 'a1').ended?.reason).toBe('fetch_failed')
    expect(release(holds, 'main').ended).toBeNull()
  })

  test('the ready list is left only once the hold line starts, never during the loading window', () => {
    const hold = holdOn({}, 'main', failureOf(fail()), 0).main!
    expect(leavesReadyList(hold, 30_000)).toBe(false)
    expect(leavesReadyList(hold, RETRY_WINDOW_MS)).toBe(true)
    expect(leavesReadyList(undefined, RETRY_WINDOW_MS)).toBe(false)
  })

  test('the hold report: open once the hold line starts, the end once released, with agent_id null for the main conversation', () => {
    const hold = holdOn({}, 'main', failureOf(fail()), 0).main!
    // CP-196: the report names the context's kept event, whichever moment began the hold
    // a hold already persisted by 0.17.189 carries an `event` key of any retired moment: the report ignores it
    for (const began of ['tool.before', 'prompt.submit', 'tool.after', 'turn.stop', 'skill.loaded']) {
      const h = { ...holdOn({}, 'main', failureOf(fail()), 0).main!, event: began }
      expect(holdReport(h, null, '0.17.167', null).event).toBe('session.bind')
      expect(holdReport(h, 'a1', '0.17.167', null).event).toBe('subagent.start')
    }
    expect(reportStepOf(hold, 'loading', false)).toBe('none')
    expect(reportStepOf(hold, 'held', false)).toBe('open')
    expect(reportStepOf({ ...hold, reported: 'open' }, 'held', false)).toBe('none')
    expect(reportStepOf({ ...hold, reported: 'open' }, 'held', true)).toBe('ended')
    // a hold that ended inside the loading window was never reported open and needs no report
    expect(reportStepOf(hold, 'loading', true)).toBe('none')
    const item = holdReport(hold, null, '0.17.167', null)
    expect(item).toEqual({ kind: 'hold', reason: 'fetch_failed', event: 'session.bind', agent_id: null, plugin_version: '0.17.167', started_at: new Date(0).toISOString() })
    expect(holdReport(hold, 'a1', '0.17.167', '2026-01-01T00:00:00.000Z').ended_at).toBe('2026-01-01T00:00:00.000Z')
  })
})

describe('the report queue', () => {
  const delivery = (id: number) => deliveryItem(V1, { event: 'session.start', mechanism: 'plugin.context', text: 't', chars: 1, attachmentIds: [id], rules: [RULE], computedKey: null, missingSlots: [] }, '2026-01-01T00:00:00.000Z')

  test('a delivery item is the route shape: the version, event, attachments, mechanism, rules and characters as the bundle named them', () => {
    expect(delivery(5)).toEqual({ kind: 'delivery', version: V1, event: 'session.start', attachment_ids: [5], mechanism: 'plugin.context', rules: [RULE], chars: 1, delivered_at: '2026-01-01T00:00:00.000Z' })
  })

  test('deliveries are batched; a hold and a floor send each go in a request of their own', () => {
    let q = enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0)
    q = enqueueDelivery(q, delivery(2), 'main', 0)
    q = enqueueHold(q, { kind: 'hold' }, 'main', 0)
    q = enqueueFloor(q, { plugin_version: '0.17.167', lines: [] }, 0)
    const requests = dueRequests(q, 0)
    expect(requests.map(r => [r.path, r.ids.length])).toEqual([['reports', 2], ['reports', 1], ['floor', 1]])
    expect(hasFloorPending(q)).toBe(true)
  })

  test('only the newest floor set is kept pending', () => {
    const q = enqueueFloor(enqueueFloor(EMPTY_QUEUE, { v: 1 }, 0), { v: 2 }, 0)
    expect(q.entries.filter(e => e.route === 'floor').map(e => e.item)).toEqual([{ v: 2 }])
  })

  test('a sent report leaves the queue', () => {
    const q = enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0)
    expect(settleOk(q, [1]).entries).toEqual([])
  })

  test('a loud report failure leaves the band once a later report is sent', () => {
    const failed = settleFailure(enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0), [1], 400, 'contract mismatch', 5, '0.17.167').queue
    expect(bandLine(failed)).toContain('50 Arms report failed: delivery report failed')
    const later = enqueueDelivery(failed, delivery(2), 'main', 6)
    expect(bandLine(settleOk(later, [later.next - 1]))).toBeNull()
  })

  test('the report_failed sent for a loud failure leaves it on the band', () => {
    const failed = settleFailure(enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0), [1], 400, 'contract mismatch', 5, '0.17.167').queue
    const reportFailedId = failed.entries.find(e => e.what === 'report_failed report')?.id as number
    expect(bandLine(settleOk(failed, [reportFailedId]))).toContain('contract mismatch')
  })

  test('after a sent report, a new loud failure tells its agent context again', () => {
    const fail = (q: typeof EMPTY_QUEUE, id: number) => settleFailure(q, [id], 400, 'contract mismatch', 5, '0.17.167')
    const first = fail(enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0), 1)
    const toldOnce = toTell(first.queue, first.loud).queue
    const sent = enqueueDelivery(toldOnce, delivery(2), 'main', 6)
    const recovered = settleOk(sent, [sent.next - 1])
    const again = enqueueDelivery(recovered, delivery(3), 'main', 7)
    const second = fail(again, again.next - 1)
    expect(toTell(second.queue, second.loud).contexts).toEqual(['main'])
  })

  test('a failed report waits 1, 2 and 4 minutes and then fails loudly, naming the agent context once and sending report_failed on its own', () => {
    let q = enqueueDelivery(EMPTY_QUEUE, delivery(1), 'a1', 0)
    let now = 0
    for (const delay of RETRY_DELAYS_MS) {
      const s = settleFailure(q, [1], 503, 'unreachable', now, '0.17.167')
      expect(s.loud).toEqual([])
      q = s.queue
      expect(q.entries[0]?.nextAt).toBe(now + delay)
      expect(dueRequests(q, now + delay - 1)).toEqual([])
      now += delay
    }
    const last = settleFailure(q, [1], 503, 'unreachable', now, '0.17.167')
    expect(last.loud).toHaveLength(1)
    expect(last.loud[0]?.contexts).toEqual(['a1'])
    expect(last.queue.failed).toContain('delivery report failed')
    // the delivery is dropped; a report_failed is queued, in a request of its own
    expect(last.queue.entries.map(e => e.what)).toEqual(['report_failed report'])
    expect(dueRequests(last.queue, now)[0]?.body).toEqual({ reports: [{ kind: 'report_failed', reason: 'delivery report failed: the send and its 3 retries failed, the last with status 503', plugin_version: '0.17.167', at: new Date(now).toISOString() }] })
    const told = toTell(last.queue, last.loud)
    expect(told.contexts).toEqual(['a1'])
    expect(toTell(told.queue, last.loud).contexts).toEqual([])
  })

  for (const [status, reported] of [[0, 'no answer'], [503, 'status 503']] as const) {
    test(`a send whose last try ended with status ${status} is reported by that alone: the words of the failure stay in the session`, () => {
      let q = enqueueDelivery(EMPTY_QUEUE, delivery(1), 'a1', 0)
      for (const delay of RETRY_DELAYS_MS) q = settleFailure(q, [1], status, 'refused: cat notes.txt', delay, '0.17.167').queue
      const last = settleFailure(q, [1], status, 'refused: cat notes.txt', 9, '0.17.167')
      expect(last.loud[0]?.reason).toContain('cat notes.txt')
      expect(last.queue.entries.map(e => e.item.reason)).toEqual([`delivery report failed: the send and its 3 retries failed, the last with ${reported}`])
    })
  }

  test('a 400 is not retried: it fails loudly at once', () => {
    const q = enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0)
    const s = settleFailure(q, [1], 400, 'contract mismatch', 5, '0.17.167')
    expect(s.loud[0]?.reason).toContain('refused it (400)')
    expect(s.queue.entries.map(e => e.what)).toEqual(['report_failed report'])
  })

  test('a 428 (a sign-off the plugin never gives) fails loudly like a 400', () => {
    const q = enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0)
    expect(settleFailure(q, [1], 428, 'behavior_signoffs_required', 5, '0.17.167').loud).toHaveLength(1)
  })

  test('a hold report or a report_failed that fails loudly reports nothing further', () => {
    const hold = enqueueHold(EMPTY_QUEUE, { kind: 'hold' }, 'main', 0)
    const h = settleFailure(hold, [1], 400, 'no', 0, '0.17.167')
    expect(h.loud).toHaveLength(1)
    expect(h.queue.entries).toEqual([])
    const failed = settleFailure(enqueueDelivery(EMPTY_QUEUE, delivery(1), null, 0), [1], 400, 'no', 0, '0.17.167')
    const again = settleFailure(failed.queue, [2], 400, 'no', 0, '0.17.167')
    expect(again.loud).toHaveLength(1)
    expect(again.queue.entries).toEqual([])
  })

  test('the text sizes go in a request of their own, and only the newest are kept pending', () => {
    let q = enqueueDelivery(EMPTY_QUEUE, delivery(1), 'main', 0)
    q = enqueueTextSizes(enqueueTextSizes(q, { kind: 'text_sizes', n: 1 }, 0), { kind: 'text_sizes', n: 2 }, 0)
    expect(dueRequests(q, 0).map(r => r.body)).toEqual([{ reports: [delivery(1)] }, { reports: [{ kind: 'text_sizes', n: 2 }] }])
  })

  // the words 50 Arms refused the kind with before it listed text sizes
  const UNKNOWN_KIND = { error: 'plugin_report_invalid', message_values: { index: 0, why: 'kind is not delivery, hold or report_failed' } }

  test('text sizes refused by a 50 Arms that does not know the kind are dropped with nothing told, shown or reported', () => {
    const s = settleFailure(enqueueTextSizes(EMPTY_QUEUE, { kind: 'text_sizes' }, 0), [1], 400, 'refused', 5, '0.17.167', isUnknownKind(UNKNOWN_KIND))
    expect(s.loud).toEqual([])
    expect(s.queue.entries).toEqual([])
    expect(bandLine(s.queue)).toBeNull()
  })

  test('text sizes refused for any other cause fail loudly', () => {
    const malformed = { ...UNKNOWN_KIND, message_values: { index: 0, why: 'chars is not a character count' } }
    const s = settleFailure(enqueueTextSizes(EMPTY_QUEUE, { kind: 'text_sizes' }, 0), [1], 400, 'refused', 5, '0.17.167', isUnknownKind(malformed))
    expect(bandLine(s.queue)).toContain('text_sizes report failed')
    expect(s.queue.entries.map(e => e.what)).toEqual(['report_failed report'])
  })

  test('a failed floor send follows the same bound', () => {
    const q = enqueueFloor(EMPTY_QUEUE, { plugin_version: '0.17.167', lines: [] }, 0)
    const s = settleFailure(q, [1], 400, 'refused', 0, '0.17.167')
    expect(s.loud[0]?.what).toBe('floor send')
    expect(s.queue.entries.map(e => e.what)).toEqual(['report_failed report'])
  })
})

// CP-197 (RULE-11): written first. The plugin context mechanism's entry over its cap is split into consecutive entries within the cap, in order and whole: no file, no pointer.
describe('the plugin context mechanism splits an entry over its cap (CP-197)', () => {
  test('is split into entries each within the cap, in order and whole, with no file and no pointer', () => {
    const lines = Array.from({ length: 40 }, (_, n) => `rule ${n}: ${'w'.repeat(20)}`)
    const full = lines.join('\n')
    const b = bundle([event('session.start', [attachment(1, full)])])
    const entries = entriesOf(b, decide(b, moment('session.start'), {}).deliveries)
    expect(entries.length).toBeGreaterThan(1)
    expect(entries.every(e => e.mechanism === 'plugin.context' && e.overCap === null)).toBe(true)
    expect(entries.every(e => [...e.text].length <= 100)).toBe(true)
    expect(entries.map(e => deliveredText(e, null)).join('')).toBe(full)
    // cut at a line break where one is in reach: no rule is cut between two entries
    expect(entries.slice(0, -1).every(e => e.text.endsWith('\n'))).toBe(true)
  })

  test('a text with no line break is cut at the limit, never inside a character, and still joins to the whole text', () => {
    const full = '😀'.repeat(250)
    const b = bundle([event('session.start', [attachment(1, full)])])
    const entries = entriesOf(b, decide(b, moment('session.start'), {}).deliveries)
    expect(entries.map(e => [...e.text].length)).toEqual([100, 100, 50])
    expect(entries.map(e => e.text).join('')).toBe(full)
  })

  test("the per-entry limit is the mechanism's cap, and never above what was measured whole (99,000)", () => {
    const big = 'q'.repeat(120_000)
    const high = bundle([event('session.start', [attachment(1, big)])], V1, [{ mechanism: 'plugin.context', cap: 500_000, over_cap_pointer: null, sub_agent: null }, ...MECHANISMS.slice(1)])
    expect(entriesOf(high, decide(high, moment('session.start'), {}).deliveries).map(e => [...e.text].length)).toEqual([99_000, 21_000])
    const none = bundle([event('session.start', [attachment(1, big)])], V1, [{ mechanism: 'plugin.context', cap: null, over_cap_pointer: null, sub_agent: null }, ...MECHANISMS.slice(1)])
    expect(entriesOf(none, decide(none, moment('session.start'), {}).deliveries).map(e => [...e.text].length)).toEqual([99_000, 21_000])
  })

  // DX-8589: a sub-agent's first context keeps the settings-hook 10,000 with a pointer (`sub_agent`), every other entry of the mechanism is split within its 99,000
  test("a sub-agent's first context uses the mechanism's sub_agent cap and pointer; every other hook, and a mechanism whose sub_agent is null, splits", () => {
    const big = 'q'.repeat(30_000)
    const POINTER = 'It is {{slot:chars}} characters: read {{slot:carrier_file}}.'
    const served = bundle([event('subagent.start', [attachment(1, big)])], V1, [{ mechanism: 'plugin.context', cap: 99_000, over_cap_pointer: null, sub_agent: { cap: 10_000, over_cap_pointer: POINTER } }, ...MECHANISMS.slice(1)])
    const deliveries = decide(served, moment('subagent.start'), {}).deliveries
    const [start] = entriesOf(served, deliveries, true)
    expect(start).toMatchObject({ overCap: { cap: 10_000, pointer: POINTER, fullChars: 30_000 }, })
    expect(entriesOf(served, deliveries)).toEqual([{ mechanism: 'plugin.context', text: big, overCap: null, group: 0 }])
    // a sub_agent with no pointer is split within its own cap
    const split = bundle([event('subagent.start', [attachment(1, big)])], V1, [{ mechanism: 'plugin.context', cap: 99_000, over_cap_pointer: null, sub_agent: { cap: 10_000, over_cap_pointer: null } }, ...MECHANISMS.slice(1)])
    expect(entriesOf(split, decide(split, moment('subagent.start'), {}).deliveries, true).map(e => [...e.text].length)).toEqual([10_000, 10_000, 10_000])
    // a mechanism whose sub_agent is null: a sub-agent's first context is split within the mechanism's cap
    const today = bundle([event('subagent.start', [attachment(1, big)])], V1, [{ mechanism: 'plugin.context', cap: 10_000, over_cap_pointer: POINTER, sub_agent: null }, ...MECHANISMS.slice(1)])
    expect(entriesOf(today, decide(today, moment('subagent.start'), {}).deliveries, true).every(e => e.overCap === null && [...e.text].length <= 10_000)).toBe(true)
  })

  test('a text over what one delivery carries (132,000) is split into pieces within the entry cap, in order and whole, never dropped (CP-230)', () => {
    const text = 'r'.repeat(200_000)
    const b = bundle([event('session.bind', [attachment(1, text)])])
    const entries = entriesOf(b, decide(b, moment('session.bind'), {}).deliveries)
    expect(entries.length).toBeGreaterThan(1)
    expect(entries.every(e => e.overCap === null && [...e.text].length <= 99_000)).toBe(true)
    expect(entries.map(e => e.text).join('')).toBe(text)
  })

  test('a text within the limit is one piece, unchanged', () => {
    expect(splitText('short', 10)).toEqual(['short'])
    expect(splitText('', 10)).toEqual([''])
  })
})

// CP-236: the role read made at a session moment, the slots its texts name, the moment a start reads at, and the start state an earlier release left
describe('the role read at a moment (CP-236)', () => {
  const text = (key: string, value: string, mechanism = 'plugin.context') => ({ key, mechanism, frequency: 'every', text: value, chars: [...value].length, rules: [RULE] })
  const ROLE = text('role', 'You orchestrate PLAN-9.')

  test('the read names the plugin version, the moment and its occurrence', () => {
    expect(momentQuery('0.17.300', { moment: 'compaction', momentId: 'occ-1' })).toEqual({ plugin_version: '0.17.300', moment: 'compaction', moment_id: 'occ-1' })
  })

  test('reads the role and the moment texts in their order, each of any kind the dashboard names, and a session with no role', () => {
    const texts = [text('moment_text', 'Mantra.'), text('plan_event_text', 'Plan text.'), text('requested_endpoints', 'Endpoints.'), text('open_refs', 'Refs.', 'plugin.context')]
    expect(readMomentBody({ computed: ROLE, card_policies: [], moment_texts: texts })).toEqual({ role: ROLE, parts: [], texts })
    expect(readMomentBody({ computed: null, card_policies: [], moment_texts: [] })).toEqual({ role: null, parts: [], texts: [] })
    const part = text('card_policies', 'Part.')
    expect(readMomentBody({ computed: ROLE, card_policies: [part], moment_texts: texts })).toEqual({ role: ROLE, parts: [part], texts })
  })

  test('refuses an answer with no moment_texts list, a text it cannot read, and a role of another key', () => {
    expect(() => readMomentBody({ computed: null, card_policies: [] })).toThrow(BundleShapeError)
    expect(() => readMomentBody({ computed: null, card_policies: [], moment_texts: [{ key: 'moment_text', text: 'no mechanism' }] })).toThrow(/moment_texts\[0\]/)
    expect(() => readMomentBody({ computed: text('moment_text', 'x'), card_policies: [], moment_texts: [] })).toThrow(/key "moment_text", not "role"/)
  })

  test('lists the slots texts name, each once, in the order of first use', () => {
    expect(slotNames([])).toEqual([])
    expect(slotNames(['No slot here.'])).toEqual([])
    expect(slotNames(['Plan {{slot:plan_id}} {{slot:plan_name}}.'])).toEqual(['plan_id', 'plan_name'])
    expect(slotNames(['{{slot:owed_list}} then {{slot:owed_list}} again.', 'Cards: {{slot:card_list}}, {{slot:owed_list}}.'])).toEqual(['owed_list', 'card_list'])
    // a marker inside a call-time section counts the same
    expect(slotNames(['Your open refs with {{slot:disk_free}} free: DX-1.'])).toEqual(['disk_free'])
  })

  test('the moment a start reads at, by its source; the plugin\'s own clears read as a new session or a clear, and a fork or any other source reads at none', () => {
    const at = (source: string, extra: { loopReset?: true; compactionClear?: true } = {}) => startMoment({ source, ...extra })
    expect(['startup', 'sign-in', 'resume', 'compact', 'clear'].map(s => at(s))).toEqual(['start', 'start', 'resume', 'compaction', 'clear'])
    expect(at('fork')).toBeNull()
    expect(at('other')).toBeNull()
    expect(at('clear', { loopReset: true })).toBe('start')
    expect(at('clear', { compactionClear: true })).toBe('clear')
  })
})

describe('the role a connect reply carries (CP-197)', () => {
  const computed = (text: string, chars = [...text].length) => ({ computed: { key: 'role', mechanism: 'plugin.context', frequency: 'every', text, chars, rules: [] } })

  test('a reply whose role is read whole counts as the role told', () => {
    expect(roleOfConnectReply({ session: { planId: 5 }, role: { ...computed('Your role.'), card_policies: [] } })?.role.text).toBe('Your role.')
  })

  test('the policy parts of a reply are whole or left out (an error, a cut or unreadable part)', () => {
    const part = (text: string, chars = [...text].length) => ({ key: 'card_policies', mechanism: 'plugin.context', frequency: 'every', text, chars, rules: [] })
    const role = computed('Your role.')
    expect(roleOfConnectReply({ role: { ...role, card_policies: [part('A'), part('B')] } })?.parts).toEqual({ kind: 'whole', parts: [part('A'), part('B')] })
    expect(roleOfConnectReply({ role: { ...role, card_policies: [] } })?.parts).toEqual({ kind: 'whole', parts: [] })
    expect(roleOfConnectReply({ role, card_policies_error: 'too big' })?.parts).toEqual({ kind: 'left_out' })
    expect(roleOfConnectReply({ role: { ...role, card_policies: [part('cut', 50)] } })?.parts).toEqual({ kind: 'left_out' })
    expect(roleOfConnectReply({ role: { ...role, card_policies: 'text' } })?.parts).toEqual({ kind: 'left_out' })
  })

  test('texts of their own group are never joined with another text of their mechanism, so the role and each part are split on their own', () => {
    const b = bundle([event('session.bind', [])], V1, [{ mechanism: 'plugin.context', cap: 99_000, over_cap_pointer: null, sub_agent: null }, ...MECHANISMS.slice(1)])
    const own = ['role', 'part1', 'part2'].map((key, place) => ({ computed: { key, mechanism: 'plugin.context', frequency: 'every', text: 'x'.repeat(100_000), chars: 100_000, rules: [] }, place }))
    const entries = entriesOf(b, decide(b, moment('session.bind'), {}, [], own).deliveries)
    expect(entries.map(e => [...e.text].length)).toEqual([99_000, 1_000, 99_000, 1_000, 99_000, 1_000])
    expect(new Set(entries.map(e => e.group)).size).toBe(3)
  })

  test('a role with neither card_policies nor card_policies_error is none, never the role alone', () => {
    expect(roleOfConnectReply({ role: computed('Your role.') })).toBeNull()
  })

  test('no role, a null role, a role that cannot be read and a role shorter than its own count (a cut preview) are none', () => {
    expect(roleOfConnectReply({ session: {} })).toBeNull()
    expect(roleOfConnectReply({ role: null })).toBeNull()
    expect(roleOfConnectReply({ role: { computed: null } })).toBeNull()
    expect(roleOfConnectReply({ role: 'text' })).toBeNull()
    expect(roleOfConnectReply({ role: { computed: { key: 'other' } } })).toBeNull()
    expect(roleOfConnectReply({ role: { ...computed('Your ro', 200), card_policies: [] } })).toBeNull()
    expect(roleOfConnectReply(undefined)).toBeNull()
  })
})

describe('what one hook tells together (CP-197)', () => {
  const item = (n: number, role = false) => ({ text: 'x'.repeat(n), role })

  test("entries within the bound are all told, this hook's own first and the kept ones after", () => {
    const kept = [{ text: 'kept', role: false }]
    const fresh = [{ text: 'fresh', role: false }]
    expect(fitDelivery(kept, fresh, 100)).toEqual({ deliver: [...fresh, ...kept], keep: [] })
  })

  test('over the bound with no role: the longest prefix that fits is told and the rest is kept, in order and whole', () => {
    const fit = fitDelivery([], [item(60), item(30), item(30), item(10)], 100)
    expect(fit.deliver.map(i => i.text.length)).toEqual([60, 30])
    expect(fit.keep.map(i => i.text.length)).toEqual([30, 10])
  })

  test('texts and a role that together pass the bound are two deliveries: the texts now, the role alone in the next', () => {
    const texts = [item(40), item(30)]
    const role = [item(60, true), item(50, true)]
    const first = fitDelivery([], [...texts, ...role], 150)
    expect(first.deliver).toEqual(texts)
    expect(first.keep).toEqual(role)
    // the next hook has small texts of its own that still fit beside the role: told together, nothing passes the bound
    expect(fitDelivery(first.keep, [item(10)], 150)).toEqual({ deliver: [item(10), ...role], keep: [] })
    // ...and when they do not, the role is told alone and the texts wait: a role is deferred once, never starved
    const second = fitDelivery(first.keep, [item(60)], 150)
    expect(second.deliver).toEqual(role)
    expect(second.keep).toEqual([item(60)])
    expect(fitDelivery(second.keep, [], 150)).toEqual({ deliver: [item(60)], keep: [] })
  })

  test('an entry that alone passes the bound is still told, so it never stalls the queue', () => {
    expect(fitDelivery([], [item(500)], 100).deliver).toHaveLength(1)
  })
})
