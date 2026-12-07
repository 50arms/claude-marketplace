import "./run-tests-with-npm-test.generated"
// CP-226 (PLAN-169): the rules of a desktop session's restart onto a new version, as pure decisions (hooks/restart/handshake.ts): which answer starts it (the
// session's own row read, once per release by the floors the session must reach; a refusal only asks for that read), only on a desktop session in auto or
// bypass permissions mode; the quiet-point gate (the agent said it is ready, nothing of the session runs) and the asks; the step order; the progress reports, the predecessor's and the fork's; the sign-in hold;
// the two judgements of the hand-off: the predecessor's of the fork's report (which is the take-over itself), and the fork's own of its row; and what one
// of the session's own dashboard answers proves about its key (keyEndedOf), from the answers each platform MCP version really gives (DEC-5066).
import { describe, expect, test } from 'claude-code/testing'

import {
  FORK_FOLLOW_MS,
  FORK_JUDGE_WAIT_MS,
  FORK_READ_WAIT_MS,
  PROGRESS_FAILED_MAX,
  RESTART_READY_TOOL,
  REMIND_IDLE_MS,
  REMIND_MAX_MS,
  reminderDue,
  RESTART_STEPS,
  MAX_RESTART_ASKS,
  advance,
  archiveReasonOf,
  archiveRefusalText,
  archiveRefusedToast,
  askedOutText,
  backgroundWorkOf,
  compareVersions,
  inFlightOf,
  readyAnswer,
  waitingOn,
  waitingPath,
  waitingRecordText,
  failRun,
  failedStepToReport,
  forkedRun,
  failureToast,
  firstConnectOf,
  forkReportPath,
  forkStall,
  sessionGoneAnswer,
  forkStepsToReport,
  holdsSignIn,
  isRestartAppTool,
  judgeReport,
  judgeTakeOver,
  newForkWatch,
  newRun,
  notAutomatic,
  outdatedSignalOf,
  parseArchiveRefusal,
  parseRecord,
  parseReport,
  permitsRestart,
  progressBody,
  progressOutcomeOf,
  quietStep,
  recordText,
  releaseOfClientVersions,
  reportText,
  restartRecordPath,
  startedSessionIdOf,
  startsRestart,
  runningSubAgentsOf,
  successionGrantOf,
  undecidedToast,
  updateOutcomeOf,
} from '../hooks/restart/handshake'
import type { ForkReport, OutdatedRelease, RestartRecord, RestartRun } from '../hooks/restart/handshake'
import { isOwnServerCall } from '../hooks/relay/refusal'
import { keyEndedOf, textOutcome } from '../hooks/plan/mcp'
import { KEY_LAPSED_HALT, KEY_REVOKED_HALT, KEY_SUPERSEDED_HALT, SIGN_IN_HALT } from './plan-kit'

const BEHIND = { outdated: true, mcp: { version: '0.1.646', required: '0.1.648' }, plugin: { version: '0.17.204', required: null } }
const row = (clientVersions: unknown, session: unknown = null) => ({ session, clientVersions })
const RELEASE = releaseOfClientVersions(row(BEHIND)) as OutdatedRelease
const REFUSAL = { error: 'mcp_outdated', endpoint: 'GET /api/plans/:id', behind: 'mcp', mcp: { have: '0.1.646', need: '0.1.577' }, plugin: null, message: 'update' }
const GRANT = { id: 'grant-1', agentId: 7, agentName: 'Wren', target: { plan_id: 169 } as const }
const FORK = 'local_fork-1'

// a run that reached the hand-off: the grant written and the fork started
const handingOver = (over: Partial<RestartRun> = {}): RestartRun => ({ ...newRun(RELEASE), step: 'handover', appSessionId: 'local_old-1', grant: GRANT, fork: { sessionId: FORK, deadline: 200_000 }, ...over })
const report = (over: Partial<ForkReport> = {}): ForkReport => ({ v: 1, fork_session_id: FORK, agent_id: 7, plan_id: 169, card_id: null, mcp_version: '0.1.648', failed: null, read_failed: null, at: 5_000, ...over })
const record = (over: Partial<RestartRecord> = {}): RestartRecord => ({ v: 1, predecessor: 'local_old-1', release: RELEASE.key, grant_id: 'grant-1', agent_id: 7, agent_name: 'Wren', target: { plan_id: 169 }, fork_session_id: FORK, written_at: 3, taken_up_at: null, ...over })

describe('which answer starts a restart', () => {
  test("the session's own row read names the release by the floors it must reach", () => {
    expect(RELEASE).toEqual({ key: 'mcp@0.1.648', mcp: { have: '0.1.646', need: '0.1.648' }, plugin: null })
    expect(releaseOfClientVersions(row({ ...BEHIND, mcp: { version: null, required: '0.1.648' } }))).toEqual({ key: 'mcp@0.1.648', mcp: { have: null, need: '0.1.648' }, plugin: null })
    expect(releaseOfClientVersions(row({ ...BEHIND, plugin: { version: '0.17.200', required: '0.17.204' } }))?.key).toBe('mcp@0.1.648 plugin@0.17.204')
  })

  test('a row that is not outdated, or whose clientVersions is missing or unreadable, names no release', () => {
    expect(releaseOfClientVersions(row({ ...BEHIND, outdated: false }))).toBeNull()
    expect(releaseOfClientVersions({ session: null })).toBeNull()
    expect(releaseOfClientVersions(row({ ...BEHIND, mcp: { version: '0.1.646', required: 'latest' } }))).toBeNull()
    expect(releaseOfClientVersions(row({ ...BEHIND, mcp: { version: '0.1.648', required: '0.1.648' } }))).toBeNull()
  })

  test('a refusal names one endpoint\'s floor only, so it names no release: it asks for the row read', () => {
    expect(outdatedSignalOf('GET', '/api/plans/23', 426, REFUSAL)).toEqual({ kind: 'refused' })
    expect(outdatedSignalOf('GET', '/api/plan-sessions/me', 200, row(BEHIND))).toEqual({ kind: 'release', release: RELEASE })
    expect(outdatedSignalOf('get', '/api/plan-sessions/me', 200, row(BEHIND))).toEqual({ kind: 'release', release: RELEASE })
    expect(outdatedSignalOf('GET', '/api/plans/23', 200, row(BEHIND))).toBeNull()
    expect(outdatedSignalOf('GET', '/api/plan-sessions/me', 500, row(BEHIND))).toBeNull()
    expect(outdatedSignalOf('GET', '/api/plan-sessions/me', 200, row({ ...BEHIND, outdated: false }))).toBeNull()
  })

  test('only a desktop session starts one, once per release, and never beside a run still going', () => {
    expect(startsRestart(null, RELEASE, false)).toBe(false)
    expect(startsRestart(null, RELEASE, true)).toBe(true)
    const done = { ...newRun(RELEASE), outcome: 'failed' as const }
    expect(startsRestart(done, RELEASE, true)).toBe(false)
    const next = releaseOfClientVersions(row({ ...BEHIND, mcp: { version: '0.1.646', required: '0.1.650' } })) as OutdatedRelease
    expect(startsRestart(done, next, true)).toBe(true)
    expect(startsRestart(newRun(RELEASE), next, true)).toBe(false)
  })

  test('only auto and bypass permissions modes restart by themselves; any other mode keeps the manual restart', () => {
    expect(permitsRestart('auto')).toBe(true)
    expect(permitsRestart('bypassPermissions')).toBe(true)
    for (const mode of ['default', 'acceptEdits', 'plan', undefined]) expect(permitsRestart(mode)).toBe(false)
    expect(notAutomatic(newRun(RELEASE), 'default')).toMatchObject({ outcome: 'not_automatic', step: null })
  })
})

describe('the quiet point', () => {
  const said = { ready: true, askEnded: true, turnRunning: false, subAgents: [] as string[], shells: [] as string[] }
  test('the agent having said it is ready with nothing running is the quiet point, whatever turns came before', () => {
    expect(quietStep(said, 1)).toBe('ready')
    expect(quietStep({ ...said, askEnded: false }, 1)).toBe('ready')
  })
  test('anything running is finishing, however long it takes and however often it was asked', () => {
    for (const running of [{ turnRunning: true }, { subAgents: ['a1b2c3'] }, { shells: ['bash-1', 'bash-2'] }]) {
      expect(quietStep({ ...said, ...running }, 1)).toBe('finishing')
      expect(quietStep({ ...said, ready: false, ...running }, MAX_RESTART_ASKS)).toBe('finishing')
    }
  })
  test('a session that has not said it is ready is asked again after a turn ended with nothing running, until the asks are spent', () => {
    const silent = { ...said, ready: false }
    expect(quietStep({ ...silent, askEnded: false }, 1)).toBe('finishing')
    expect(quietStep(silent, 1)).toBe('ask_again')
    expect(quietStep(silent, MAX_RESTART_ASKS - 1)).toBe('ask_again')
    expect(quietStep(silent, MAX_RESTART_ASKS)).toBe('asked_out')
    expect(askedOutText(MAX_RESTART_ASKS)).toContain(`${MAX_RESTART_ASKS} times`)
  })
})

describe("the engine's own list of agents decides which sub-agents still run", () => {
  test("a sub-agent starting, in a turn, or waiting on work of its own runs; one that ended or rests does not, and a teammate is not the session's work", () => {
    const agent = (id: string, status: string, type = 'general-purpose') => ({ id, type, status, description: `task ${id}` })
    expect(
      runningSubAgentsOf([agent('pending-1', 'pending'), agent('turn-1', 'running'), agent('waiting-1', 'waiting'), agent('done-1', 'completed'), agent('failed-1', 'failed'), agent('killed-1', 'killed'), agent('idle-1', 'idle'), agent('mate-1', 'running', 'teammate')]),
    ).toEqual(['task pending-1 (pending-1)', 'task turn-1 (turn-1)', 'task waiting-1 (waiting-1)'])
  })
})

describe('the background work the restart waits for', () => {
  const task = (id: string, type: string, status: string, description = '') => ({ id, type, status, description })
  test("the Stop snapshot's running or pending work other than sub-agents is in flight: a command, a monitor, a workflow; ended work and sub-agents are not", () => {
    expect(
      inFlightOf([task('sh1', 'shell', 'running', 'npm run dev'), task('mon1', 'monitor', 'pending', 'watch the log'), task('wf1', 'workflow', 'running', 'review'), task('sh2', 'shell', 'completed'), task('sh3', 'shell', 'killed'), task('sub1', 'subagent', 'running')]).map(t => t.id),
    ).toEqual(['sh1', 'mon1', 'wf1'])
  })
  test('a command the plugin saw start that no snapshot lists yet still counts, each piece of work named once', () => {
    const named = backgroundWorkOf(['sh1', 'sh9'], [{ id: 'sh1', type: 'shell', description: 'npm run dev' }, { id: 'wf1', type: 'workflow', description: 'review' }])
    expect(named).toEqual(['shell npm run dev (sh1)', 'workflow review (wf1)', 'background command (sh9)'])
  })
})

describe('what a waiting run says it waits on', () => {
  const idle = { ready: true, askEnded: true, turnRunning: false, subAgents: [] as string[], shells: [] as string[] }
  test('each thing that runs is named, and a run that is at its quiet point or only waits for an answer says so', () => {
    expect(waitingOn({ ...idle, ready: false, subAgents: ['review (a1)'], shells: ['shell npm run dev (sh1)'], turnRunning: true }, 1)).toBe('a turn runs, sub-agents review (a1), background work shell npm run dev (sh1) (the agent has not said it is ready)')
    expect(waitingOn(idle, 1)).toContain('quiet point')
    expect(waitingOn({ ...idle, ready: false }, 2)).toContain(`asked 2 of ${MAX_RESTART_ASKS} times`)
    expect(waitingOn({ ...idle, ready: false, askEnded: false }, 1)).toContain('not yet ended a turn')
  })
  test('the record beside the restart record is named by the desktop session id and carries what the run waits on', () => {
    expect(waitingPath('/h', 'local_x-1')).toBe('/h/.config/danxbot/restart/local_x-1.waiting.json')
    expect(waitingPath('/h', '../x')).toBeNull()
    expect(JSON.parse(waitingRecordText({ release: 'r', at: 5, asks: 1, ready: false, askedAt: 2, askEnded: false, waitingOn: 'a turn runs' }))).toMatchObject({ v: 1, asks: 1, waitingOn: 'a turn runs' })
  })
  test('the ready tool answers with each thing that still runs, by name, and names none when nothing runs or no restart waits', () => {
    const labels = ['shell npm run dev (sh1)', 'workflow review (wf1)']
    for (const said of ['noted', 'again'] as const) for (const label of labels) expect(readyAnswer(said, labels)).toContain(label)
    expect(readyAnswer('noted', [])).not.toContain('(sh1)')
    expect(readyAnswer('none', labels)).not.toContain('(sh1)')
  })
})

describe('the step order', () => {
  test("the steps are the progress route's, in its order", () => {
    expect(RESTART_STEPS).toEqual(['update', 'quiet', 'stop', 'fork', 'handover', 'detach', 'archive', 'done'])
  })
  test('a run takes each step once, forward only, and ends at done', () => {
    let run: RestartRun | null = newRun(RELEASE)
    for (const step of RESTART_STEPS) {
      run = advance(run, step)
      expect(run?.step).toBe(step)
      expect(advance(run, step)).toBeNull()
    }
    expect(run?.outcome).toBe('done')
  })
  test('a step behind the one reached, a step past the next one, or any step of a run that ended, is not taken', () => {
    const updating = advance(newRun(RELEASE), 'update')
    expect(advance(updating, 'stop')).toBeNull()
    expect(advance(newRun(RELEASE), 'quiet')).toBeNull()
    const forking = advance(advance(advance(updating, 'quiet'), 'stop'), 'fork')
    expect(advance(forking, 'stop')).toBeNull()
    expect(advance(failRun(forking as RestartRun, 'boom'), 'handover')).toBeNull()
    expect(failRun(failRun(forking as RestartRun, 'first'), 'second').reason).toBe('first')
  })
})

describe('the progress reports', () => {
  test('a report names its step, and a failure its reason, cut to what the route takes', () => {
    expect(progressBody('quiet', null)).toEqual({ step: 'quiet' })
    expect(progressBody('fork', 'the grant was refused')).toEqual({ step: 'fork', failed: 'the grant was refused' })
    expect(progressBody('update', 'x'.repeat(400)).failed).toHaveLength(PROGRESS_FAILED_MAX)
  })

  test("a step the session's row already holds counts as reported; any other refusal is a refusal", () => {
    const outOfOrder = (last: string) => ({ error: 'restart_out_of_order', message_values: { step: 'handover', last } })
    expect(progressOutcomeOf('handover', null, true, 200, { step: 'handover' })).toEqual({ kind: 'recorded' })
    expect(progressOutcomeOf('handover', null, false, 409, outOfOrder('handover'))).toEqual({ kind: 'already' })
    expect(progressOutcomeOf('handover', null, false, 409, outOfOrder('update'))).toEqual({ kind: 'refused' })
    expect(progressOutcomeOf('handover', 'boom', false, 409, outOfOrder('handover'))).toEqual({ kind: 'refused' })
    expect(progressOutcomeOf('handover', null, false, 401, { error: 'key_superseded' })).toEqual({ kind: 'refused' })
  })

  test('the predecessor reports a failure up to handover (update before its first step); from detach on the fork does', () => {
    expect(failedStepToReport(null)).toBe('update')
    for (const step of ['update', 'quiet', 'stop', 'fork', 'handover'] as const) expect(failedStepToReport(step)).toBe(step)
    for (const step of ['detach', 'archive', 'done'] as const) expect(failedStepToReport(step)).toBeNull()
  })

  test('the fork reports detach once it was detached, then archive and done once its predecessor is archived', () => {
    expect(forkStepsToReport('handover', { detached: false, parentArchived: false })).toEqual([])
    expect(forkStepsToReport('handover', { detached: true, parentArchived: false })).toEqual(['detach'])
    expect(forkStepsToReport('handover', { detached: true, parentArchived: true })).toEqual(['detach', 'archive', 'done'])
    expect(forkStepsToReport('detach', { detached: true, parentArchived: true })).toEqual(['archive', 'done'])
    // never an archive before the detach
    expect(forkStepsToReport('handover', { detached: false, parentArchived: true })).toEqual([])
    expect(forkStepsToReport('done', { detached: true, parentArchived: true })).toEqual([])
  })

  test('a predecessor that did not finish in time is the next step failing, with why', () => {
    expect(forkStall('handover')).toEqual({ step: 'detach', failed: `the previous session did not detach this fork within ${FORK_FOLLOW_MS / 1000} s` })
    expect(forkStall('detach')).toEqual({ step: 'archive', failed: `the previous session was not archived within ${FORK_FOLLOW_MS / 1000} s` })
    expect(forkStall('done')).toBeNull()
  })

  test("only the app's own answer that a session does not exist proves it gone; a failed read proves nothing", () => {
    expect(sessionGoneAnswer('get_session: Session local_a not found.', 'local_a')).toBe(true)
    expect(sessionGoneAnswer('get_session: Session local_b not found.', 'local_a')).toBe(false)
    expect(sessionGoneAnswer('get_session: connection closed', 'local_a')).toBe(false)
    expect(sessionGoneAnswer('get_session: Session state unavailable; cannot verify tool permissions.', 'local_a')).toBe(false)
  })

  test('a failure after the take-over tells the person the fork carries the work on; before it, that this session keeps running', () => {
    expect(failureToast('archive', 'refused')).toContain('the fork took over')
    expect(failureToast('handover', 'nothing came')).toContain('This session keeps running')
  })

  test('a failed archive names the session to archive when its title is known', () => {
    expect(failureToast('archive', 'refused', 'Wren: PLAN-169')).toContain('Archive the session "Wren: PLAN-169" by hand')
    expect(failureToast('archive', 'refused')).toContain('Archive this session by hand')
  })

  test("the reason an archive was refused is read from the app's words, the same for an error and an ordinary answer; any other wording is kept whole", () => {
    const reason = 'the app is keeping it for the user (pinned or in use). Wait or ask the user; they can also archive it from the sidebar.'
    const answer = `Session local_c9bad9c5-edbf-4c8e-9f10-f6ba3d3c25e5 ("Wren: PLAN-169") was not archived: ${reason}`
    expect(archiveReasonOf(answer)).toBe(reason)
    expect(archiveReasonOf(`archive_session: ${answer}`)).toBe(reason)
    expect(archiveReasonOf('The session is not archived because a command runs')).toBe('because a command runs')
    expect(archiveReasonOf('archive_session: Session state unavailable')).toBe('archive_session: Session state unavailable')
    expect(archiveReasonOf('')).toBe('the app gave no reason')
  })

  test('the reason the predecessor leaves for its fork is read back with the fork it is for, and a half-written file is no reason', () => {
    expect(parseArchiveRefusal(archiveRefusalText('pinned', 'local_fork-1'))).toEqual({ reason: 'pinned', fork_session_id: 'local_fork-1' })
    expect(parseArchiveRefusal('{"v":1,"rea')).toBeNull()
    expect(parseArchiveRefusal(JSON.stringify({ v: 1, reason: '' }))).toBeNull()
    expect(parseArchiveRefusal(JSON.stringify({ v: 1, reason: 'pinned' }))).toBeNull()
  })

  test("the fork's toast for an archive the app refused says which session to close, then why", () => {
    expect(archiveRefusedToast('Wren', 'pinned').startsWith('50 Arms restart: close the previous session "Wren" by hand')).toBe(true)
    expect(archiveRefusedToast(null, 'pinned')).toContain('pinned')
  })
})

describe('the hand-off', () => {
  test('the sign-in paths do nothing once the fork took over, or while the run is past fork; a run that failed before the take-over holds nothing', () => {
    expect(holdsSignIn(null)).toBe(false)
    expect(holdsSignIn({ ...newRun(RELEASE), step: 'fork' })).toBe(false)
    expect(holdsSignIn(handingOver())).toBe(true)
    expect(holdsSignIn({ ...handingOver(), step: 'archive' })).toBe(true)
    expect(holdsSignIn(failRun(handingOver(), 'the fork took nothing over'))).toBe(false)
    expect(holdsSignIn({ ...failRun(handingOver(), 'nothing proven'), unsettled: { kind: 'undecided', reason: 'nothing proven' } })).toBe(true)
    expect(holdsSignIn({ ...failRun(handingOver(), 'the fork took nothing over'), unsettled: { kind: 'fork_archived' } })).toBe(true)
    expect(holdsSignIn({ ...failRun({ ...handingOver(), step: 'archive' }, 'archive refused'), takenOver: true })).toBe(true)
  })

  test("a report from this run's fork as the grant's agent on its target is the take-over; another session, agent or hold is not", () => {
    expect(judgeReport(handingOver(), report())).toEqual({ ok: true })
    const cases: [Partial<ForkReport>, string][] = [
      [{ fork_session_id: 'local_other' }, 'not the fork'],
      [{ agent_id: 12 }, 'not Wren (7)'],
      [{ agent_id: null }, 'agent none'],
      [{ plan_id: 170 }, 'PLAN-170'],
      [{ plan_id: null, card_id: 'DX-1' }, 'DX-1'],
      [{ agent_id: null, plan_id: null, mcp_version: null, read_failed: "reading this fork's own session row failed: 503 GET did not get an answer" }, 'could not read its own session row'],
    ]
    for (const [over, says] of cases) {
      const verdict = judgeReport(handingOver(), report(over))
      expect(verdict.ok).toBe(false)
      expect((verdict as { reason: string }).reason).toContain(says)
    }
    const card = handingOver({ grant: { ...GRANT, target: { card_id: 'CP-9' } } })
    expect(judgeReport(card, report({ plan_id: null, card_id: 'CP-9' })).ok).toBe(true)
    const ready = handingOver({ grant: { ...GRANT, target: { ready: true } } })
    expect(judgeReport(ready, report({ plan_id: null })).ok).toBe(true)
    // a waiting session held nothing: its agent alone proves the take-over, even when the fork was already given a job
    expect(judgeReport(ready, report({ plan_id: null, card_id: 'CP-9' })).ok).toBe(true)
    expect(judgeTakeOver(record({ target: { ready: true } }), { session: { agent: { id: 7, name: 'Wren' }, plan_id: null, card_id: 'CP-9' }, clientVersions: { ...BEHIND, outdated: false, mcp: { version: '0.1.648', required: '0.1.648' } } })).toEqual({ ok: true })
  })

  test("after it, the fork judges itself from its own row: the record's agent and hold, and no longer listed as behind", () => {
    const me = (over: Record<string, unknown> = {}) => ({ session: { agent: { id: 7, name: 'Wren' }, plan_id: 169, card_id: null }, clientVersions: { ...BEHIND, outdated: false, mcp: { version: '0.1.648', required: '0.1.648' } }, ...over })
    expect(judgeTakeOver(record(), me())).toEqual({ ok: true })
    const behind = judgeTakeOver(record(), me({ clientVersions: BEHIND }))
    expect(behind.ok).toBe(false)
    expect((behind as { reason: string }).reason).toContain('platform MCP 0.1.646 (floor 0.1.648)')
    expect((judgeTakeOver(record(), me({ clientVersions: undefined })) as { reason: string }).reason).toContain('no clientVersions')
    expect((judgeTakeOver(record(), me({ session: { agent: { id: 12 }, plan_id: 169, card_id: null } })) as { reason: string }).reason).toContain('not Wren (7)')
    expect((judgeTakeOver(record(), me({ session: { agent: { id: 7 }, plan_id: 170, card_id: null } })) as { reason: string }).reason).toContain('PLAN-170')
    expect(judgeTakeOver(record({ target: { card_id: 'CP-9' } }), me({ session: { agent: { id: 7 }, plan_id: null, card_id: 'CP-9' } })).ok).toBe(true)
  })

  test("a restart's fork holds its parent's release as done: no trigger starts a second restart for it, a later release does", () => {
    expect(startsRestart(forkedRun(RELEASE.key), RELEASE, true)).toBe(false)
    const later = releaseOfClientVersions(row({ ...BEHIND, mcp: { version: '0.1.648', required: '0.1.660' } })) as OutdatedRelease
    expect(startsRestart(forkedRun(RELEASE.key), later, true)).toBe(true)
    expect(parseRecord(recordText((({ v: _v, ...r }) => r)(record())))?.release).toBe(RELEASE.key)
    expect(parseRecord(JSON.stringify({ ...record(), release: undefined }))).toBeNull()
  })

  test("the fork's watch starts with nothing judged, its read window and its whole judgement bounded from the take-up", () => {
    expect(newForkWatch('local_old-1', FORK, record(), 1_000)).toEqual({ parent: 'local_old-1', self: FORK, hold: { agent_id: 7, agent_name: 'Wren', target: { plan_id: 169 } }, last: null, readUntil: 1_000 + FORK_READ_WAIT_MS, reportedUnread: false, until: 1_000 + FORK_JUDGE_WAIT_MS })
  })

  test('the report round-trips, and a text that is no report names its fault', () => {
    const { v: _v, ...fields } = report({ failed: 'this fork still runs below the floor' })
    expect(parseReport(reportText(fields))).toEqual(report({ failed: 'this fork still runs below the floor' }))
    const { v: _w, ...unread } = report({ agent_id: null, plan_id: null, mcp_version: null, read_failed: 'reading failed' })
    expect(parseReport(reportText(unread))).toEqual(report({ agent_id: null, plan_id: null, mcp_version: null, read_failed: 'reading failed' }))
    expect(parseReport('{"v":1')).toBe('the fork report is not JSON')
    expect(typeof parseReport(JSON.stringify({ v: 1, fork_session_id: FORK, at: 1, agent_id: 'Wren' }))).toBe('string')
  })

  test('the record carries what the fork must hold, names its fork once the start answered, and says when the fork took it up', () => {
    const { v: _v, ...fields } = record({ fork_session_id: null })
    expect(parseRecord(recordText(fields))).toEqual(record({ fork_session_id: null }))
    expect(parseRecord(recordText({ ...fields, fork_session_id: FORK, taken_up_at: 9 }))).toMatchObject({ fork_session_id: FORK, taken_up_at: 9 })
    expect(parseRecord(recordText({ ...fields, target: {} as any }))).toBeNull()
    expect(parseRecord('half a reco')).toBeNull()
    expect(parseRecord(null)).toBeNull()
  })

  test("both files sit beside each other, named by the predecessor's plain desktop session id", () => {
    expect(restartRecordPath('/home/u', 'local_old-1')).toBe('/home/u/.config/danxbot/restart/local_old-1.json')
    expect(forkReportPath('/home/u', 'local_old-1')).toBe('/home/u/.config/danxbot/restart/local_old-1.report.json')
    expect(restartRecordPath('/home/u', '../x')).toBeNull()
  })
})

describe('the answers the steps read', () => {
  test("the update step's outcome line: installed, or why not", () => {
    const line = (ok: boolean) => `npm notice\n${JSON.stringify({ step: 'update', ok, detail: ok ? 'platform MCP 0.1.648 installed' : 'npm failed', installed: {} })}\n`
    expect(updateOutcomeOf(0, line(true))).toEqual({ ok: true, detail: 'platform MCP 0.1.648 installed' })
    expect(updateOutcomeOf(1, line(false))).toEqual({ ok: false, reason: 'npm failed' })
    expect(updateOutcomeOf(1, 'Error: boom')).toMatchObject({ ok: false })
  })

  test('the succession grant answer, or what it lacks', () => {
    expect(successionGrantOf({ grant: { id: 'grant-1', agent: { id: 7, name: 'Wren' }, target: { plan_id: 169 }, succeeds_session_id: 's' } })).toEqual(GRANT)
    expect(successionGrantOf({ grant: { id: 'g', agent: { id: 7, name: 'Wren' }, target: {} } })).toContain('no target')
    expect(successionGrantOf({})).toContain('no grant id')
  })

  test('the session id the start tool answers', () => {
    expect(startedSessionIdOf('Started session "T" (session_id: local_aa650234-5b8d, name: cp226-probe-fork). It runs on its own.')).toBe('local_aa650234-5b8d')
    expect(startedSessionIdOf('Refused: this session cannot start sessions that way')).toBeNull()
  })

  test("the fork's first call follows the grant's target", () => {
    expect(firstConnectOf(GRANT)).toContain('"PLAN-169"')
    expect(firstConnectOf({ ...GRANT, target: { card_id: 'CP-9' } })).toContain('"CP-9"')
    expect(firstConnectOf({ ...GRANT, target: { ready: true } })).toContain('`launch_grant` "grant-1"')
  })

  test('versions compare as numbers', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBe(1)
    expect(compareVersions('0.1.9', '0.1.9')).toBe(0)
    expect(() => compareVersions('latest', '0.1.9')).toThrow()
  })
})

describe("the plugin's own calls to the desktop app's session tools", () => {
  const plugin = { plugin: '50arms' }
  test("the restart tools the plugin raises pass its permission check; the model's own and other tools do not", () => {
    for (const tool of ['mcp__ccd_session__start_session', 'mcp__ccd_session_mgmt__detach_session', 'mcp__ccd_session_mgmt__archive_session', 'mcp__ccd_sidebar__set_pinned']) {
      expect(isRestartAppTool(tool)).toBe(true)
      expect(isOwnServerCall(plugin, tool)).toBe(true)
      expect(isOwnServerCall({ plugin: 'engine' }, tool)).toBe(false)
    }
    expect(isOwnServerCall(plugin, 'mcp__ccd_session_mgmt__delete_session')).toBe(false)
  })
  test("the ready tool the restart lists passes the permission check for the model's own call too, and no other tool of the plugin's name does", () => {
    expect(isOwnServerCall({ plugin: 'engine' }, RESTART_READY_TOOL)).toBe(true)
    expect(isOwnServerCall({ plugin: 'engine' }, 'mcp__50arms__another_tool')).toBe(false)
  })
})

describe("what the session's own dashboard answer proves about its key", () => {
  // each answer as the plugin reads the MCP's tool result (textOutcome): a halt or a thrown call is an error text, an envelope is the JSON it answers
  const halt = (text: string) => textOutcome(text, true)
  const envelope = (status: number, body: unknown) => textOutcome(JSON.stringify({ ok: status < 400, status, body }, null, 2), false)
  // the 503 the platform MCP answers once a read retried out (danxbot packages/danx-dashboard-mcp/src/dashboard-errors.ts failureAnswer)
  const UNREACHABLE = { error: 'dashboard_unreachable', message: 'GET did not get an answer from 50 Arms after retrying for 30 s (HTTP 503). Never carry on as if this call had worked.', unreachable_since: '2026-10-03T08:04:00.000Z', detail: 'HTTP 503' }

  test("ended: an older platform MCP's signed-out halts, a newer one's superseded halt, and the dashboard's own 401 key_superseded", () => {
    expect(keyEndedOf(halt(KEY_LAPSED_HALT))).toBe('ended')
    expect(keyEndedOf(halt(SIGN_IN_HALT))).toBe('ended')
    expect(keyEndedOf(halt(KEY_SUPERSEDED_HALT))).toBe('ended')
    expect(keyEndedOf(envelope(401, { error: 'key_superseded', supersededBy: 'local_fork-1', supersededAt: '2026-10-03T08:05:00.000Z', message: 'superseded' }))).toBe('ended')
  })

  test('live: the dashboard answered 2xx', () => {
    expect(keyEndedOf(envelope(200, { session: null }))).toBe('live')
  })

  test("unknown: an unreachable dashboard, a server error, a thrown call, the MCP's outdated error, a person's revoke, another refusal", () => {
    expect(keyEndedOf(envelope(503, UNREACHABLE))).toBe('unknown')
    expect(keyEndedOf(envelope(500, { error: 'server_error', message: '50 Arms answered 500: it is running but failed this request.', status: 500, detail: 'boom' }))).toBe('unknown')
    expect(keyEndedOf(halt('request timed out after 60000ms'))).toBe('unknown')
    expect(keyEndedOf(halt("[platform-mcp] mcp_outdated: this MCP is running @50arms/platform-mcp@0.1.646, but the dashboard's endpoint requires >= 0.1.648. Restart your Claude Code session to pick up the published update."))).toBe('unknown')
    expect(keyEndedOf(halt(KEY_REVOKED_HALT))).toBe('unknown')
    expect(keyEndedOf(envelope(401, { error: 'unauthorized' }))).toBe('unknown')
  })

  test('nothing proven: the person is told both sessions are kept and to close the one that does not hold the agent', () => {
    const said = undecidedToast(handingOver(), 'the fork took nothing over within 180 s')
    expect(said).toContain('both this session and its fork are kept')
    expect(said).toContain('does not hold Wren')
  })
})

describe('the reminder of an idle session that the restart still waits on', () => {
  test('is due only once the session has been idle for the wait, which doubles with each reminder up to a ceiling; never while a turn or sub-agent runs', () => {
    expect(reminderDue(null, 0)).toBe(false)
    expect(reminderDue(REMIND_IDLE_MS - 1, 0)).toBe(false)
    expect(reminderDue(REMIND_IDLE_MS, 0)).toBe(true)
    expect(reminderDue(REMIND_IDLE_MS, 1)).toBe(false)
    expect(reminderDue(REMIND_IDLE_MS * 2, 1)).toBe(true)
    expect(reminderDue(REMIND_MAX_MS - 1, 50)).toBe(false)
    expect(reminderDue(REMIND_MAX_MS, 50)).toBe(true)
  })
})
