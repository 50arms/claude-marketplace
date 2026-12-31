import "./run-tests-with-npm-test.generated"
// The background work a stopping sub-agent leaves running (hooks/reports/own-work.ts), over the transcript shapes Claude Code writes; and the stop hook of register.tsx over the kit: it never refuses a stop
// (CP-444), reads `agent_transcript_path` and only it, and records what the stop left.
import { describe, expect } from 'claude-code/testing'

import { INTERIM_NOTE } from '../hooks/context/interim-notice'
import { movedOutputPaths, openWork, parseTranscript } from '../hooks/reports/own-work'
import { FS_READ_MAX_BYTES, SURFACES, dashboard, startSession, test } from './plan-kit'

const SID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const OUT = (id: string) => `/tmp/claude-1/x/${SID}/tasks/${id}.output`
const call = (id: string, name: string, input: object, extra: object = {}) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] }, ...extra })
const result = (id: string, text: string, extra: object = {}) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] }, ...extra })
const say = (text: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
const notice = (id: string) => ({ type: 'user', message: { content: [{ type: 'text', text: `<task-notification><tool-use-id>${id}</tool-use-id><status>completed</status></task-notification>` }] } })
// the line Claude Code writes as it asks the model for the sub-agent's next message
const request = { type: 'api-request', agentId: 'a1', querySource: 'agent:builtin:Explore' }
const queued = (prompt: string) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt } })
const LAUNCH = (id: string) => `Command running in background with ID: ${id}. Output is being written to: ${OUT(id)}`
const MOVED = (id: string) => `Command did not complete within its 120s timeout and was moved to the background (ID: ${id}). Output is being written to: ${OUT(id)}. You will be notified when it completes.`

// the ids of the tool calls whose work is still open
const open = (lines: any[], { existing = new Set<string>(), ended = new Set<string>() } = {}) => openWork(lines, 'a1', existing, ended)

describe('background Bash runs', () => {
  const started = [call('t1', 'Bash', { command: 'make test', run_in_background: true }), result('t1', LAUNCH('b1'))]

  test('a started run is open, and a read of its output closes nothing', () => {
    expect(open(started)).toEqual(['t1'])
    expect(open([...started, call('t2', 'Read', { file_path: OUT('b1') }), result('t2', 'partial')])).toEqual(['t1'])
  })

  test('a live completion notice (with a later assistant line) or a TaskStop closes it; a notice at the very end does not', () => {
    expect(open([...started, notice('t1'), say('done')])).toEqual([])
    expect(open([...started, queued('<task-notification><task-id>b1</task-id></task-notification>'), say('done')])).toEqual([])
    expect(open([...started, call('t3', 'TaskStop', { task_id: 'b1' })])).toEqual([])
    expect(open([...started, say('waiting'), notice('t1')])).toEqual(['t1'])
  })

  // CP-373: the check can read the file before the last message is written to it; the model request made after the notice is there already.
  test('a notice the model was asked to answer closes the run while the answer is not in the transcript yet', () => {
    expect(open([...started, request, say('report'), notice('t1'), request])).toEqual([])
  })

  test('a notice that landed after the last model request leaves the run open', () => {
    expect(open([...started, request, notice('t1')])).toEqual(['t1'])
  })

  test('a background run whose confirmation shape is unrecognized, or has not landed yet, is open', () => {
    expect(open([call('t1', 'Bash', { command: 'make test', run_in_background: true }), result('t1', 'started somehow')])).toEqual(['t1'])
    expect(open([call('t1', 'Bash', { command: 'make test', run_in_background: true })])).toEqual(['t1'])
  })

  // CP-244: the app refused the call before it started (is_error, no launch message): nothing runs, no notice can come, TaskStop has no id.
  test('a background call whose result is an error with no launch message opens no run', () => {
    const refused = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'Refusing to run it: the command names git in a form too complex to verify.' }] } }
    expect(open([call('t1', 'Bash', { command: 'git -C x status', run_in_background: true }), refused])).toEqual([])
    expect(open([call('t1', 'Bash', { command: 'git -C x status', run_in_background: true }), refused, call('t2', 'Bash', { command: 'make test', run_in_background: true }), result('t2', LAUNCH('b2'))])).toEqual(['t2'])
  })

  test('a background call that started is open even when its result is flagged an error alongside the launch message', () => {
    const flagged = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: LAUNCH('b1') }] } }
    expect(open([call('t1', 'Bash', { command: 'make test', run_in_background: true }), flagged])).toEqual(['t1'])
  })

  test('a foreground Bash call opens nothing, and a Bash call that quotes the launch message is no run', () => {
    expect(open([call('t1', 'Bash', { command: 'ls' }), result('t1', 'file.txt')])).toEqual([])
    expect(open([call('t1', 'Bash', { command: 'cat log' }), result('t1', LAUNCH('b1'))])).toEqual([])
  })

  describe('a moved run counts only with the harness vouching', () => {
    const lines = (extra: object, text = MOVED('m1')) => [call('t1', 'Bash', { command: 'sleep 999' }, { timestamp: '2026-11-26T10:00:00.000Z' }), result('t1', text, extra)]
    const HERE = { existing: new Set([OUT('m1')]) }
    const ranFor = (seconds: number, input: object = {}) => [
      call('t1', 'Bash', { command: 'python3 -', ...input }, { timestamp: '2026-11-26T10:00:00.000Z' }),
      result('t1', MOVED('m1'), { timestamp: new Date(Date.parse('2026-11-26T10:00:00.000Z') + seconds * 1000).toISOString() }),
    ]

    test("its toolUseResult.backgroundTaskId, equal to the message's id, vouches; a different id, an empty object or a string does not", () => {
      expect(open(lines({ toolUseResult: { backgroundTaskId: 'm1' } }))).toEqual(['t1'])
      expect(open(lines({ toolUseResult: { backgroundTaskId: 'other' } }))).toEqual([])
      expect(open(lines({ toolUseResult: {} }))).toEqual([])
      // a string toolUseResult (an error result) beside a quoted message naming an existing file is no run
      expect(open(lines({ toolUseResult: 'Error: boom' }), HERE)).toEqual([])
    })

    test('with no toolUseResult, a call that lasted its limit and whose output file exists on this host is a run', () => {
      expect(open(ranFor(120), HERE)).toEqual(['t1'])
    })

    test("with no toolUseResult, a message naming a file this host does not have only quotes another machine's run", () => {
      expect(open(ranFor(121))).toEqual([])
    })

    test("with no toolUseResult, a call that ended before the message's limit, or before the longer limit it asked for, only quotes an older run", () => {
      expect(open(ranFor(119), HERE)).toEqual([])
      expect(open(ranFor(300, { timeout: 600_000 }), HERE)).toEqual([])
    })

    test('a call that asked for more than the longest limit is a run once it lasted that limit', () => {
      const [asked, moved] = ranFor(600, { timeout: 900_000 })
      const text = MOVED('m1').replace('120s', '600s')
      expect(open([asked, { ...moved, ...result('t1', text) }], HERE)).toEqual(['t1'])
    })

    test('a transcript with no readable times counts the run', () => {
      expect(open(lines({}), HERE)).toEqual(['t1'])
    })

    test('a path without the harness shape is no run, whatever the file', () => {
      const text = 'Command did not complete within its 120s timeout and was moved to the background (ID: m1). Output is being written to: /home/u/notes/m1.output.'
      expect(movedOutputPaths(lines({}, text))).toEqual([])
      expect(open(lines({ toolUseResult: { backgroundTaskId: 'm1' } }, text))).toEqual([])
    })

    test("a moved run with the command's own output in front of the message is open, and the LAST message counts", () => {
      const printed = `partial output line\n${MOVED('m1')}\nmore output\n[cwd: /work]`
      expect(open(lines({ toolUseResult: { backgroundTaskId: 'm1' } }, printed))).toEqual(['t1'])
      const two = `${MOVED('old')}\n${MOVED('m1')}`
      expect(open(lines({ toolUseResult: { backgroundTaskId: 'm1' } }, two))).toEqual(['t1'])
    })
  })
})

describe('background sub-agents', () => {
  const LAUNCHED = (id: string) => `Async agent launched successfully. (This tool result is internal metadata.)\nagentId: ${id} (internal ID)`
  const spawned = [call('s1', 'Agent', { prompt: 'x' }), result('s1', LAUNCHED('ag9'))]
  const ended = (note = '') => queued(`<task-notification><task-id>ag9</task-id><status>completed</status>${note}</task-notification>`)

  test('a launched one is open until its completion notice is read or it is stopped; a mention of its id closes nothing', () => {
    expect(open(spawned)).toEqual(['s1'])
    expect(open([...spawned, call('s2', 'Bash', { command: 'tail /o/ag9.output' }), result('s2', 'agentId: ag9 works')])).toEqual(['s1'])
    expect(open([...spawned, ended()])).toEqual(['s1'])
    expect(open([...spawned, ended(), say('done')])).toEqual([])
    expect(open([...spawned, call('s3', 'TaskStop', { task_id: 'ag9' })])).toEqual([])
  })

  test('a launch answer in two text blocks gives its id from the block it is in, not glued to the next block', () => {
    const answered = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 's1', content: [{ type: 'text', text: 'Async agent launched successfully.\nagentId: ag9' }, { type: 'text', text: 'tail' }] }] } }
    expect(open([spawned[0], answered])).toEqual(['s1'])
    expect(open([spawned[0], answered, ended(), say('done')])).toEqual([])
  })

  test('a notice that it only waits for work of its own leaves it open', () => {
    expect(open([...spawned, ended(`<note>The agent ${INTERIM_NOTE}.</note>`), say('ok')])).toEqual(['s1'])
  })

  test('one the plugin knows to have ended is closed with no notice', () => {
    expect(open(spawned, { ended: new Set(['ag9']) })).toEqual([])
    expect(open(spawned, { ended: new Set(['other']) })).toEqual(['s1'])
  })

  test('a foreground call, or one not answered yet, opens nothing', () => {
    expect(open([call('s1', 'Agent', { prompt: 'x' }), result('s1', 'All built.\nagentId: ag9')])).toEqual([])
    expect(open([call('s1', 'Agent', { prompt: 'x' })])).toEqual([])
  })

  test("another agent's or the root session's spawn is not this agent's", () => {
    expect(open([{ ...spawned[0], isSidechain: false }, spawned[1]])).toEqual([])
    expect(open([{ ...spawned[0], agentId: 'other' }, spawned[1]])).toEqual([])
  })
})

describe('the transcript', () => {
  test('a malformed line is skipped', () => {
    const parsed = parseTranscript(`${JSON.stringify(say('a'))}\nnot json\n\n${JSON.stringify(say('b'))}\n`)
    expect(parsed).toEqual([say('a'), say('b')])
  })
})

const JSONL = (lines: any[]) => lines.map(l => JSON.stringify(l)).join('\n')

for (const surface of SURFACES) {
  describe(`the sub-agent stop hook on ${surface}`, () => {
    const running = JSONL([call('t1', 'Bash', { command: 'make test', run_in_background: true }), result('t1', LAUNCH('b1'))])
    const clean = JSONL([call('t1', 'Bash', { command: 'ls' }), result('t1', 'x')])
    const ENVELOPE = { agent_id: 'a1', session_id: 's1', agent_type: 'x', stop_hook_active: false, background_tasks: [] }
    const RECORDS = { a1: { description: 'Work', background: true, direct: true, parent: null, messageWaiting: false, runEnded: false, isOwnStart: true, ownWorkLeft: false } }
    // what the sub-agent's last stop recorded: whether it left work of its own running
    const leftWork = (d: any) => d.stateWrites.filter((w: any) => w.key === 'spawnedAgents').at(-1)?.value.a1.ownWorkLeft
    async function started($: any, on: any, children: Record<string, unknown> = {}) {
      on('classic.SubagentStop', () => ({}) as any)
      const d = dashboard(on, {})
      d.seedState('spawnedAgents', { ...RECORDS, ...children })
      await startSession($, d, surface)
      return d
    }

    const CHILD = JSONL([call('s1', 'Agent', { prompt: 'x' }), result('s1', 'Async agent launched successfully.\nagentId: ag9 (internal ID)')])
    for (const [what, transcript] of [['command', running], ['sub-agent', CHILD]] as const) {
      test(`CP-444: a sub-agent whose own background ${what} still runs is never refused a stop, however often it stops, and nobody is told of it`, async ($, on) => {
        const d = await started($, on)
        d.world.files['/work/agent.jsonl'] = transcript
        for (let stop = 0; stop < 2; stop++) {
          expect(await $.classic.SubagentStop({ ...ENVELOPE, agent_transcript_path: '/work/agent.jsonl' })).not.toHaveProperty('block')
          expect(leftWork(d)).toBe(true)
        }
        expect(d.toasts).toEqual([])
      })
    }

    for (const [what, childEnded] of [['that ended leaves nothing running, though no notice of its end is in the transcript', true], ['that still runs is left running', false]] as const) {
      test(`CP-444: a sub-agent's start of the plugin's own ${what}`, async ($, on) => {
        const d = await started($, on, { ag9: { ...RECORDS.a1, direct: false, parent: 'a1', runEnded: childEnded } })
        d.world.files['/work/agent.jsonl'] = CHILD
        await $.classic.SubagentStop({ ...ENVELOPE, agent_transcript_path: '/work/agent.jsonl' })
        expect(leftWork(d)).toBe(!childEnded)
      })
    }

    test("it reads the sub-agent's own file, `agent_transcript_path`, and never the main session's `transcript_path`", async ($, on) => {
      const d = await started($, on)
      const stop = () => $.classic.SubagentStop({ ...ENVELOPE, transcript_path: '/work/main.jsonl', agent_transcript_path: '/work/agent.jsonl' })
      d.world.files['/work/main.jsonl'] = clean
      d.world.files['/work/agent.jsonl'] = running
      await stop()
      expect(leftWork(d)).toBe(true)
      d.world.files['/work/main.jsonl'] = running
      d.world.files['/work/agent.jsonl'] = clean
      await stop()
      expect(leftWork(d)).toBe(false)
    })

    const skipToasts = (d: any) => d.toasts.filter((t: string) => t.startsWith('50 Arms sub-agent background-wait check skipped'))

    test('a missing agent_transcript_path lets the stop go with one toast naming it, told once', async ($, on) => {
      const d = await started($, on)
      d.world.files['/work/main.jsonl'] = running
      await $.classic.SubagentStop({ ...ENVELOPE, transcript_path: '/work/main.jsonl' })
      expect(leftWork(d)).toBe(false)
      await $.classic.SubagentStop({ ...ENVELOPE, transcript_path: '/work/main.jsonl' })
      expect(leftWork(d)).toBe(false)
      expect(skipToasts(d)).toEqual(['50 Arms sub-agent background-wait check skipped: the SubagentStop event has no agent_transcript_path'])
    })

    test('CP-439: a sub-agent whose own transcript file does not exist stops with no toast', async ($, on) => {
      const d = await started($, on)
      for (const id of ['a1', 'b1234567890abcdef']) {
        await $.classic.SubagentStop({ ...ENVELOPE, agent_id: id, agent_transcript_path: `/work/subagents/agent-${id}.jsonl` })
        expect(leftWork(d)).toBe(false)
      }
      expect(skipToasts(d)).toEqual([])
    })

    test('CP-439: transcripts of several sub-agents that exist but cannot be read for one cause are told in one toast, though each failure names its own file', async ($, on) => {
      const d = await started($, on)
      d.world.fsReadDenial = (path: string) => `EACCES: permission denied, open '${path}'`
      for (const id of ['a1', 'a2', 'a3']) {
        const path = `/work/subagents/agent-${id}.jsonl`
        d.world.files[path] = running
        await $.classic.SubagentStop({ ...ENVELOPE, agent_id: id, agent_transcript_path: path })
        expect(leftWork(d)).toBe(false)
      }
      expect(skipToasts(d)).toHaveLength(1)
      expect(skipToasts(d)[0]).toContain('EACCES: permission denied')
    })

    test('CP-415: a transcript larger than one file read answers is read whole, so its open run is seen', async ($, on) => {
      const d = await started($, on)
      // two bytes a letter: a read ends in the middle of one
      const long = JSONL([{ type: 'assistant', message: { content: [{ type: 'text', text: 'é'.repeat(FS_READ_MAX_BYTES / 2 + 1) }] } }])
      d.world.files['/work/agent.jsonl'] = `${long}\n${running}`
      await $.classic.SubagentStop({ ...ENVELOPE, agent_transcript_path: '/work/agent.jsonl' })
      expect(leftWork(d)).toBe(true)
      expect(d.toasts.filter((t: string) => t.includes('background-wait check skipped'))).toEqual([])
    })

    // the real times of a run that was left behind: the result came 120.7 s after the call, and the empty output file is 2.9 s older than the call
    const silentRun = JSONL([
      call('t1', 'Bash', { command: 'python3 -' }, { timestamp: '2026-12-17T01:23:41.949Z' }),
      result('t1', MOVED('m1'), { timestamp: '2026-12-17T01:25:42.633Z' }),
    ])

    test("a desktop sub-agent's moved run that printed nothing is left running, though its output file is older than the call", async ($, on) => {
      const d = await started($, on)
      d.world.files['/work/agent.jsonl'] = silentRun
      d.world.files[OUT('m1')] = ''
      d.world.fileTimes[OUT('m1')] = Date.parse('2026-12-17T01:23:39.071Z')
      await $.classic.SubagentStop({ ...ENVELOPE, agent_transcript_path: '/work/agent.jsonl' })
      expect(leftWork(d)).toBe(true)
    })

    test('a moved-run message whose output file is not on this host leaves nothing running', async ($, on) => {
      const d = await started($, on)
      d.world.files['/work/agent.jsonl'] = silentRun
      await $.classic.SubagentStop({ ...ENVELOPE, agent_transcript_path: '/work/agent.jsonl' })
      expect(leftWork(d)).toBe(false)
    })
  })
}
