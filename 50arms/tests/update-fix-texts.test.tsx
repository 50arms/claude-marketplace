import "./run-tests-with-npm-test.generated"
// CP-378 (PLAN-169 RULE-3): a running session updates in place and in no other way, so while its update waits no message of the plugin says to restart the session, start a new one, revert the
// plugin release or reconnect the server: each message a newer plugin or server would end says the update is applied at the session's next compaction.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { NO_BEHAVIOR, owedAt } from '../hooks/bundle/state'
import { UPDATE_READY_EVENT } from '../hooks/update/session-update'
import { HOME_DIR, OWN_SESSION, answerReportEvents, bundleEvent, dashboard, firstPrompt, said, startSession, test } from './plan-kit'

const APPLIED = "this session's update is applied at its next compaction"
const BY_HAND = /restart (the|this|your) |start a new session|revert the plugin|\/mcp/i
const CONTROL_FILE = `${HOME_DIR}/.config/danxbot/compaction/${OWN_SESSION.session_id}.json`
const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const line = (outcome: unknown) => ({ exitCode: 0, stdout: `${JSON.stringify(outcome)}\n` })
const answer = (body: unknown) => ({ value: { content: [{ type: 'text', text: JSON.stringify(body) }], isError: false } })
const tool = async ($: any) => said(await $.tool.call({ tool: 'Bash', command: 'ls' } as any))
// the hold line comes once the retry window has passed
const heldLine = async ($: any, d: any, source = 'startup') => {
  await firstPrompt($, source)
  await d.clock.advance(RETRY_WINDOW_MS + 10_000)
  return tool($)
}

// `before`: what stands as the session starts; `then`: what happens once its update waits, answering what a hook's result told the agent
type Case = { message: string; mcp?: string; connected?: false; before?: (d: any) => void; then?: ($: any, d: any) => Promise<unknown> }
const CASES: Case[] = [
  {
    // the server asks for each earlier session with that session's own key, and puts the fix of each that failed in its detail
    message: 'the lookup of the session a resumed one replaced met another sign-in key than the one recorded',
    connected: false,
    before: d => void (d.world.restart.json = { stopped: { reason: 'lookup_failed', detail: "no candidate answered (1 of 1 failed): credential_mismatch: the key file now yields credential ab, but this session's platform MCP server is using cd. Fix: restart this Claude Code session so its MCP server resolves its credential afresh, then call session_connect again.", fix: 'continue without it; call session_connect to connect this session to a plan or a card' } }),
    then: async $ => (await firstPrompt($, 'resume')).startLines?.join('\n'),
  },
  { message: 'the plugin is too old to read its instructions', before: d => void (d.world.bundle.override = { status: 426, body: { error: 'mcp_outdated', plugin: { have: null, need: '99.0.0' } } }), then: heldLine },
  { message: 'the server is too old for the fetch of the instructions', mcp: 'beforeReplyToFile', then: heldLine },
  { message: 'the relay is down and the check for changed instructions failed', before: d => void (d.world.momentOverride = { status: 500, body: { error: 'moment boom' } }), then: ($, d) => heldLine($, d, 'compact') },
  {
    message: 'the server is too old for a call of the plugin',
    then: async ($, d) => {
      d.setMcp('strictKeys')
      await $.classic.SubagentStart({ agent_id: 'a1b2c3', agent_type: 'general-purpose' })
    },
  },
  {
    message: 'the compaction file of an older server lacks fields',
    then: async ($, d) => {
      d.world.files[CONTROL_FILE] = JSON.stringify({ v: 1, sessionId: OWN_SESSION.session_id, askedAt: null, control: { floorTokens: 400_000, passAtTokens: 907_000, windowTokens: 1_000_000, releaseUntilMs: null, releaseId: null } })
      await $.turn.start({ prompt: 'go', turnId: 't1' })
      await $.turn.complete({ reason: 'answer', answer: 'done', durationMs: 10, isAborted: false, turnId: 't1' })
    },
  },
  {
    message: 'the events of an older server lack fields',
    then: async (_$, d) => {
      d.relay.server.script.push(() => answer({ events: [{ cursor: 'c3', text: 'x', urgent: false, idleOnly: false }] }))
      d.relay.push({ cursor: 'c1', text: 'wake the wait' })
    },
  },
  {
    message: 'the relay inside the server failed, whose own fix is a restart',
    then: async (_$, d) => {
      d.relay.server.stopped = { reason: 'relay_failed', detail: 'the relay met a bug', fix: 'the next call tries again, and if it keeps failing restart this Claude Code session' }
      d.relay.push({ cursor: 'c1', text: 'wake the wait' })
    },
  },
  { message: 'a queued event is not in the shape the plugin stores', before: d => d.seedState('relayOutbox', [{ planId: 23, cursor: 'c1', text: 'old shape', urgent: false }]) },
  {
    message: 'the state of a release below 0.20.0 cannot be read',
    before: d => {
      d.world.bundle.omitted = ['session.start']
      d.seedState('behavior', { ...NO_BEHAVIOR, owed: { main: [owedAt('session.start')] } })
    },
    then: $ => tool($),
  },
]

describe('a message met while the session\'s update in place waits', () => {
  const met = async ($: any, on: any, c: Case, listed?: string) => {
    // CP-389: `listed` is the server version the session's tool list names once the update waits
    on('classic.SessionStart', () => ({}) as any)
    answerReportEvents(on)
    on('tool.call', () => ({ result: {}, text: 'done' }) as any)
    const d: any = dashboard(on, { entrypoint: 'claude-desktop', env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_test' }, stateSteps: true, ...(c.mcp === undefined ? {} : { mcp: c.mcp }), ...(c.connected === undefined ? {} : { connected: c.connected }) } as any)
    d.world.agent = { id: 7, name: 'Wren', avatar_url: null }
    d.world.clientVersions = BEHIND
    d.world.bundle.events[UPDATE_READY_EVENT] = bundleEvent(UPDATE_READY_EVENT, ['Your update is ready.'], { mechanism: 'plugin.prompt' })
    d.world.processes['node update-for-restart.mjs'] = line({ step: 'update', ok: true, detail: 'installed', installed: { platform_mcp: '0.1.648', plugin: 'skipped' } })
    d.world.processes['node check-reload.mjs'] = line({ ok: true, version: '0.18.0' })
    d.world.processes['node session-roots.mjs'] = line({ ok: true, removed: [] })
    c.before?.(d)
    await startSession($, d, 'desktop')
    await d.clock.settle()
    if (listed !== undefined) d.world.noticeDescription = `@50arms/platform-mcp ${listed}. Tells the agent about an update.`
    const told = await c.then?.($, d)
    await d.clock.settle()
    const lastOf = (key: string) => d.stateWrites.filter((w: any) => w.key === key).at(-1)?.value
    expect(lastOf('sessionUpdate')).toMatchObject({ step: 'waiting', failed: null })
    return [typeof told === 'string' ? told : '', ...d.toasts, ...d.relay.told, ...d.relay.submitted, lastOf('relay')?.detail ?? ''].join('\n')
  }
  for (const c of CASES) {
    test(`${c.message}: it names the update as the fix, and nothing to do by hand`, async ($, on) => {
      const all = await met($, on, c)
      expect(all).toContain(APPLIED)
      expect(all).not.toMatch(BY_HAND)
    })
  }

  // CP-389: the session's server was started again on the required version some other way, so no update is left to fix what a message names
  for (const c of CASES.filter(c => ['the relay is down and the check for changed instructions failed', 'the server is too old for a call of the plugin', 'the relay inside the server failed, whose own fix is a restart'].includes(c.message))) {
    test(`${c.message}, in a session whose server is already the required one: it never names the update as the fix`, async ($, on) => {
      const all = await met($, on, c, '0.1.648')
      expect(all).toMatch(BY_HAND)
      expect(all).not.toContain(APPLIED)
    })
  }
})
