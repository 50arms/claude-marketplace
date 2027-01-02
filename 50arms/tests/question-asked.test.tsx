import "./run-tests-with-npm-test.generated"
// CP-450: the plugin tells 50 Arms a question the main agent asks its person inside the session (a final answer that asks, or Claude Code's question dialog) and hands the agent the message
// 50 Arms answers with. The kit's dashboard keeps each report (`world.questionReports`) and answers `world.questionAnswer`.
import { describe, expect } from 'claude-code/testing'

import {
  QUESTION_MAX_CHARS,
  lastWroteIn,
  personWroteKey,
  questionOf,
  questionText,
  voiceWordsAt,
  wroteAtRecord,
} from '../hooks/reports/question-asked'
import { test, answerEngineClear, answerReportEvents, dashboard, engineClears, startSession } from './plan-kit'

const S = 1000
const HOST = 'local_11111111-1111-4111-8111-111111111111'
const ROUTE = 'POST /api/plan-sessions/me/question-asked'
const TRANSCRIPT = '/work/main.jsonl'
// the transcript `engineClears` opens
const CLEARED_TRANSCRIPT = '/work/cleared.jsonl'
const MESSAGE = 'Put that question on the card as a problem.'
const ASK = 'I have the branch ready. Should I merge it?'
const DIALOG = { tool: 'AskUserQuestion', questions: [{ question: 'Which library should I use?', header: 'Library', options: [], multiSelect: false }] } as any

const turn = (answer: string, more: object = {}) => ({ reason: 'answer', answer, durationMs: 10, isAborted: false, turnId: 't1', ...more }) as any
const say = ($: any, text: string, origin: object = { kind: 'composer' }, more: object = {}) => $.prompt.submit({ text, origin, ...more } as any)
const startTurn = ($: any, text: string) => $.turn.start({ text, turnId: 't1' } as any)
const reports = (d: any): any[] => d.world.questionReports.map((r: any) => r.body)
const handed = (d: any): string[] => d.relay.submitted.filter((t: string) => t.includes(MESSAGE))

async function ends($: any, d: any, answer: string = ASK, more: object = {}) {
  await $.turn.complete(turn(answer, more))
  await d.clock.settle()
}

// a signed-in desktop session whose transcript the plugin knows; the dialog answerer counts the dialogs that opened
async function start($: any, on: any, options: object = {}) {
  const opened = { count: 0 }
  answerReportEvents(on)
  answerEngineClear(on)
  on('tool.call', { tool: 'AskUserQuestion' }, () => (opened.count++, { result: {}, text: 'answered', isError: false }) as any)
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' }, text: 'running' }) as any)
  const d = dashboard(on, options)
  await startSession($, d, 'desktop')
  d.world.files[TRANSCRIPT] = ''
  await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: d.world.sessionId, transcript_path: TRANSCRIPT })
  await d.clock.settle()
  return { d, opened }
}

const voiceResult = (content: string) => ({ notifications: [{ notification_id: 'n1', origin: 'mcp_send_message', queued_at: '2026-10-03T08:00:00Z', content }], remaining: 0 })
const envelope = (at: string, voiced = 'cmsg_1', author = 'user') =>
  [
    '<cross-session-message from-session="s">',
    `<cited id="cmsg_1" author="${author}" at="${at}" age="under a minute">`,
    '    Yes, go.',
    '</cited>',
    `The message above with the id ${voiced} came from a voice call, so speech recognition may have misheard some of its words.`,
    'The note:',
    '    <cited id="cmsg_9" author="user" at="2030-01-01T00:00:00Z">',
    '    The message above with the id cmsg_9 came from a voice call.',
    '</cross-session-message>',
  ].join('\n')

describe('which final answers ask a person', () => {
  test('a question mark ending a sentence of the last paragraph counts, with the whole paragraph', () => {
    const paragraph = 'The tests are written. Should I merge it? I can also wait for the review.'
    expect(questionOf(`First part.\n\n${paragraph}`)).toBe(paragraph)
  })

  test('a last paragraph saying the work waits for the person counts with no question mark', () => {
    for (const paragraph of [
      'The release is held until you approve.',
      'I am waiting for your go-ahead before I delete the table.',
      'This needs your decision.',
      'Blocked on your answer.',
      'Awaiting approval from the person: the person\'s approval is needed.',
    ])
      expect(questionOf(paragraph)).toBe(paragraph)
  })

  test('no question, or a question only in an earlier paragraph, gives nothing', () => {
    for (const answer of ['Done. Pushed abc123.', 'Should I merge it?\n\nI merged it.', '']) expect(questionOf(answer)).toBeNull()
  })

  test('a question mark inside a quotation or a quoted name of an app text gives nothing', () => {
    for (const answer of [
      'The popover now says "Delete this card? It is permanent" on Escape.',
      'The button now reads “Ready? Press go” in both themes.',
      "The note says 'Sure? Think again' now.",
      'The banner now says "Waiting for your approval" in both themes.',
      '> Should I merge it?\nThat was the comment I answered.',
      'The flag `open? yes` is set.',
      'I followed [Why did it fail? A guide](https://example.com/why).',
      'The script prints this:\n```\nShould I merge it?\n```',
    ])
      expect(questionOf(answer)).toBeNull()
  })

  test('a heading the agent answers itself gives nothing', () => {
    for (const answer of ['## Why did it fail?\nThe lock was never freed.', '**What changed?** Only the route.']) expect(questionOf(answer)).toBeNull()
  })

  test('a statement whose waiting is denied or over gives nothing', () => {
    for (const answer of [
      'Nothing needs your decision.',
      'No card is blocked on you.',
      'Nothing in this card needs your decision.',
      'Nothing is waiting for your approval.',
      'This does not need your approval.',
      'The card no longer waits for your answer.',
      'I went on without waiting for your approval.',
      'I merged it once you approved.',
      'It was waiting for your approval and is merged now.',
      'None of the open items needs your answer.',
      "I don't think this needs your approval.",
    ])
      expect(questionOf(answer)).toBeNull()
  })

  // CP-459
  test('a denied wait that names its plan, card or batch gives nothing', () => {
    for (const answer of [
      'Nothing on PLAN-204 waits on you now.',
      'No card on PLAN-204 waits on you.',
      'Nothing on B2B-12 waits on you now.',
      'Nothing in DLVR-BTCH-1092 needs your decision.',
      'Nothing on the Feedback improvements plan (PLAN-193) is waiting on you now.',
      'Nothing on [PLAN-204](https://example.com/plans/204) waits on you now.',
    ])
      expect(questionOf(answer)).toBeNull()
  })

  test('a wait that names its plan or card still counts', () => {
    for (const answer of [
      'The change on PLAN-204 waits for your approval.',
      'Nothing is running on PLAN-204, which waits for your approval.',
      'Nothing in this card changed and it needs your approval.',
    ])
      expect(questionOf(answer)).toBe(answer)
  })

  test('a wait after a phrase that only says where something was still counts', () => {
    for (const answer of ['The change that was in this card still needs your approval.', 'The card that was in the queue is waiting for your approval.']) expect(questionOf(answer)).toBe(answer)
  })

  test('an answer that repeats itself is read at once', () => {
    // any number of such phrases took over a minute here, and read it as no wait
    const answer = `Nothing ${'in the is is '.repeat(30)}needs your approval.`
    expect(questionOf(answer)).toBe(answer)
  })

  test('an answer that repeats a phrase naming a plan hundreds of times is read at once', () => {
    const answer = `Nothing ${'on the Feedback improvements plan (PLAN-193) is on PLAN-204 is '.repeat(300)}needs your approval.`
    expect(questionOf(answer)).toBe(answer)
  })

  test('a wait beside a denial of something else still counts', () => {
    for (const answer of ['I have not merged it and need your approval.', 'I will not merge until you approve.', 'No merge until you approve.', 'Nothing until you confirm.', 'I will merge once you approve.']) expect(questionOf(answer)).toBe(answer)
  })

  test('a question after a sentence about another agent or a check item counts', () => {
    for (const answer of ['The builder is done: should I deliver it now?', 'I told the builder to rebase. Should I deliver it now?', 'CHK-12 needs a choice. Do you want A or B?']) expect(questionOf(answer)).toBe(answer)
  })

  test('a bold question that speaks to the person counts', () => {
    const answer = '**Should I merge it?** Reply when ready.'
    expect(questionOf(answer)).toBe(answer)
  })

  test('a last paragraph waiting on something that is no person gives nothing', () => {
    for (const answer of ['Waiting for the test run to finish.', 'The card is blocked on the build.', 'The fix is on hold until the delivery batch is green.']) expect(questionOf(answer)).toBeNull()
  })

  test('a question for another agent, or a reported finding, gives nothing', () => {
    for (const answer of ['For the builder: does the route read the key?', 'Questions for the builder: is it done? Does it read the key?', 'Question for the reviewer: is the limit right?', 'CHK-12: what happens on a timeout?'])
      expect(questionOf(answer)).toBeNull()
  })

  test('a real question beside a quoted one still counts', () => {
    const answer = 'The popover "Delete?" is fixed. Should I also fix the other one?'
    expect(questionOf(answer)).toBe(answer)
  })
})

describe('the words sent', () => {
  test('every problem ref the answer names, outside the last paragraph too, is in them', () => {
    const sent = questionText('Should I go on?', 'Filed PBLM-12 and PBLM-7.\n\nShould I go on?')
    expect(sent).toContain('Should I go on?')
    expect(sent).toContain('PBLM-12')
    expect(sent).toContain('PBLM-7')
  })

  test('a longer text is cut to exactly the limit in code points, keeping its end and every ref', () => {
    const question = `${'😀'.repeat(990)} PBLM-4321 ${'x'.repeat(40)} Merge it now?`
    const sent = questionText(question, `PBLM-99 and PBLM-100\n\n${question}`)
    expect([...sent]).toHaveLength(QUESTION_MAX_CHARS)
    expect(sent).toContain('Merge it now?')
    for (const ref of ['PBLM-99', 'PBLM-100', 'PBLM-4321']) expect(sent.match(new RegExp(`${ref}(?!\\d)`, 'g'))).toHaveLength(1)
  })

  test('a cut that falls inside a ref leaves no part of it', () => {
    // named twice, so the cut one is not put back: the limit falls after `PBLM-4`
    const end = ' PBLM-4321 Merge it now?'
    const kept = `321${'x'.repeat(QUESTION_MAX_CHARS - 3 - end.length)}${end}`
    const question = `${'a'.repeat(50)} PBLM-4${kept}`
    expect(questionText(question, question)).toBe(kept.slice(3))
  })
})

describe('words passed on from a voice call', () => {
  test('an unindented cited tag of the person the envelope names as from a voice call counts, by its time', () => {
    expect(voiceWordsAt(voiceResult(envelope('2026-10-03T07:59:00Z')))).toBe(Date.parse('2026-10-03T07:59:00Z'))
  })

  test('an indented tag, a tag no voice line names, another author and the note never count', () => {
    expect(voiceWordsAt(voiceResult(envelope('2026-10-03T07:59:00Z', 'cmsg_2')))).toBeNull()
    expect(voiceWordsAt(voiceResult(envelope('2026-10-03T07:59:00Z', 'cmsg_1', 'assistant')))).toBeNull()
    expect(voiceWordsAt({ stdout: 'x' })).toBeNull()
  })

  test('a transcript gives the latest human row, queued message or voice words, and no other', () => {
    const row = (o: object) => JSON.stringify(o)
    const rows = [
      row({ type: 'user', origin: { kind: 'human' }, timestamp: '2026-10-03T07:00:00Z' }),
      row({ type: 'user', origin: { kind: 'plugin' }, timestamp: '2026-10-03T09:00:00Z', message: { content: '"human"' } }),
      row({ type: 'user', origin: { kind: 'task-notification' }, timestamp: '2026-10-03T09:00:00Z', message: { content: '"human"' } }),
      row({ type: 'user', origin: { kind: 'peer' }, timestamp: '2026-10-03T09:00:00Z', message: { content: '"human"' } }),
    ]
    expect(lastWroteIn(rows.join('\n'))).toBe(Date.parse('2026-10-03T07:00:00Z'))
    const queued = row({ type: 'attachment', attachment: { type: 'queued_command', origin: { kind: 'human' }, timestamp: '2026-10-03T07:30:00Z' } })
    expect(lastWroteIn([...rows, queued].join('\n'))).toBe(Date.parse('2026-10-03T07:30:00Z'))
    const voice = row({ type: 'user', toolUseResult: voiceResult(envelope('2026-10-03T07:45:00Z')) })
    expect(lastWroteIn([...rows, queued, voice].join('\n'))).toBe(Date.parse('2026-10-03T07:45:00Z'))
    expect(lastWroteIn(rows.slice(1).join('\n'))).toBe('never')
    // the last row of a transcript still being written
    expect(lastWroteIn([...rows, '{"type":"user","origin":{"kind":"human"},"times'].join('\n'))).toBe(Date.parse('2026-10-03T07:00:00Z'))
  })
})

describe('a final answer that asks', () => {
  test('is reported once with the paragraph and the time since the person typed, as background work', async ($, on) => {
    const { d } = await start($, on)
    await say($, 'go')
    await startTurn($, 'go')
    await d.clock.advance(90 * S)
    await ends($, d, `All done.\n\n${ASK}`)
    expect(reports(d)).toEqual([{ question: ASK, asked_through: 'text', person_typed_seconds_ago: 90, answers_person: true }])
    expect(d.world.questionReports[0].background).toBe(true)
    expect(d.unmarked).toEqual([])
  })

  test('a sub-agent turn, a stopped or failed turn and an answer with no question send nothing, and a sub-agent dialog opens', async ($, on) => {
    const { d, opened } = await start($, on)
    await ends($, d, ASK, { agentId: 'a1' })
    await ends($, d, ASK, { isAborted: true, reason: 'aborted' })
    await ends($, d, ASK, { reason: 'error' })
    await ends($, d, 'Done.')
    await $.tool.call({ ...DIALOG, agentId: 'a1' })
    await d.clock.settle()
    expect(reports(d)).toEqual([])
    expect(opened.count).toBe(1)
  })
})

describe('whether the turn answers the person', () => {
  const answersOf = (d: any) => reports(d).map(r => r.answers_person)

  test('is true for a composer or bridge message that started the turn or came in while it ran', async ($, on) => {
    const { d } = await start($, on)
    for (const origin of [{ kind: 'composer' }, { kind: 'bridge' }]) {
      await say($, 'hello', origin)
      await startTurn($, 'hello')
      await ends($, d)
    }
    await startTurn($, '[50 Arms] a message')
    await say($, 'wait, also this', { kind: 'composer' }, { turnId: 't1' })
    await ends($, d)
    expect(answersOf(d)).toEqual([true, true, true])
  })

  test('is false for a turn a plugin message or a background command ending started, also right after one that answered', async ($, on) => {
    const { d } = await start($, on)
    await say($, 'hello')
    await startTurn($, 'hello')
    await ends($, d)
    for (const [text, kind] of [
      ['[50 Arms] a message', 'plugin'],
      ['a background command ended', 'task-notification'],
    ]) {
      await say($, text!, { kind })
      await startTurn($, text!)
      await ends($, d)
    }
    expect(answersOf(d)).toEqual([true, false, false])
  })

  test('is true for a message typed over a running turn that then starts a turn of its own', async ($, on) => {
    const { d } = await start($, on)
    await startTurn($, '[50 Arms] a message')
    await say($, 'and the docs?', { kind: 'composer' }, { turnId: 't1' })
    await ends($, d)
    await startTurn($, 'and the docs?')
    await ends($, d)
    expect(answersOf(d)).toEqual([true, true])
  })

  for (const [how, texts] of [
    ['one by one', ['first', 'second']],
    ['together', ['first\nsecond']],
  ] as const)
    test(`is true for turns that start from two messages typed over a running turn, ${how}`, async ($, on) => {
      const { d } = await start($, on)
      await startTurn($, '[50 Arms] a message')
      for (const text of ['first', 'second']) await say($, text, { kind: 'composer' }, { turnId: 't1' })
      await $.turn.complete(turn('Done.'))
      for (const text of [...texts, '[50 Arms] another message']) {
        await startTurn($, text)
        await ends($, d)
      }
      expect(answersOf(d)).toEqual([...texts.map(() => true), false])
    })

  test('is false for a plugin turn after a message of images alone that the running turn took', async ($, on) => {
    const { d } = await start($, on)
    await startTurn($, '[50 Arms] a message')
    await say($, '', { kind: 'composer' }, { turnId: 't1' })
    await $.turn.complete(turn('Done.'))
    await startTurn($, '[50 Arms] another\n\nmessage')
    await ends($, d)
    expect(answersOf(d)).toEqual([false])
  })

  test('is false after a typed message that started no turn', async ($, on) => {
    const { d } = await start($, on)
    d.relay.dropPrompts('blocked')
    await say($, 'hello')
    await startTurn($, '[50 Arms] a message')
    await ends($, d)
    expect(answersOf(d)).toEqual([false])
  })

  test('is false after a typed local command, which starts no turn', async ($, on) => {
    const { d } = await start($, on)
    await say($, '/model')
    await d.clock.advance(5 * S)
    await startTurn($, '[50 Arms] a message')
    await ends($, d)
    expect(answersOf(d)).toEqual([false])
  })

  test('is true for voice-call words another session passed on, with the seconds measured from their time, and not for those a sub-agent read', async ($, on) => {
    // set once the clock is known: the answerer is registered before the session starts
    let content = ''
    on('tool.call', { tool: 'ReadNotifications' }, () => ({ result: voiceResult(content), text: content, isError: false }) as any)
    const { d } = await start($, on)
    content = envelope(new Date(d.clock.now() - 30 * S).toISOString())
    d.setEnv('CLAUDE_CODE_HOST_SESSION_ID', HOST)
    await startTurn($, '')
    await $.tool.call({ tool: 'ReadNotifications', agentId: 'a1' } as any)
    await ends($, d)
    await $.tool.call({ tool: 'ReadNotifications' } as any)
    await ends($, d)
    expect(reports(d)).toEqual([
      expect.objectContaining({ answers_person: false, person_typed_seconds_ago: null }),
      expect.objectContaining({ answers_person: true, person_typed_seconds_ago: 30 }),
    ])
    expect(d.stored.get(personWroteKey(HOST))).toMatchObject({ wroteAt: d.clock.now() - 30 * S })
  })
})

describe('the time since the person last wrote', () => {
  const seconds = (d: any) => reports(d).map(r => r.person_typed_seconds_ago)

  test('is null when they never wrote in the session', async ($, on) => {
    const { d } = await start($, on)
    await ends($, d)
    expect(seconds(d)).toEqual([null])
  })

  test('is held across a plugin reload', async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    d.seedState('personPresence', { wroteAt: d.clock.now() - 40 * S, answers: false, next: false, queued: [] })
    await startSession($, d, 'desktop')
    await ends($, d)
    expect(seconds(d)).toEqual([40])
  })

  test('is held across a /clear', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    await say($, 'hello')
    await d.clock.advance(20 * S)
    await engineClears($, d)
    await ends($, d)
    expect(seconds(d)).toEqual([20])
  })

  const human = (at: number) => `${JSON.stringify({ type: 'user', origin: { kind: 'human' }, timestamp: new Date(at).toISOString() })}\n`

  test('not looked up before a /clear, is taken from the transcript of the conversation that ends', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    d.world.files[TRANSCRIPT] = human(d.clock.now() - 25 * S)
    d.world.files[CLEARED_TRANSCRIPT] = ''
    await engineClears($, d)
    await ends($, d)
    expect(seconds(d)).toEqual([25])
  })

  test('not looked up before a /clear, is taken from the store under the id of the conversation that ends', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    d.stored.set(personWroteKey(d.world.sessionId), wroteAtRecord(d.clock.now() - 35 * S, 0))
    d.world.files[CLEARED_TRANSCRIPT] = ''
    await engineClears($, d)
    await ends($, d)
    expect(seconds(d)).toEqual([35])
  })

  test('that could not be found as a /clear ran is never sent as null, by the next process either', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    delete d.world.files[TRANSCRIPT]
    d.world.files[CLEARED_TRANSCRIPT] = ''
    await engineClears($, d)
    await ends($, d)
    d.wipeState()
    await $.classic.SessionStart({ source: 'resume', cwd: '/work', session_id: d.world.sessionId, transcript_path: CLEARED_TRANSCRIPT })
    await d.clock.settle()
    await ends($, d)
    expect(reports(d)).toEqual([])
  })

  test('found only after the /clear stopped waiting for it, is sent with a question asked meanwhile and kept', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    const wroteAt = d.clock.now() - 25 * S
    d.world.files[TRANSCRIPT] = human(wroteAt)
    d.world.files[CLEARED_TRANSCRIPT] = ''
    d.world.fsReadDelayMs[TRANSCRIPT] = 5 * S
    const clearing = engineClears($, d)
    await d.clock.advance(3 * S)
    await clearing
    await ends($, d)
    expect(reports(d)).toEqual([])
    await d.clock.advance(2 * S)
    await d.clock.settle()
    expect(seconds(d)).toEqual([30])
    expect(d.stored.get(personWroteKey(d.world.sessionId))).toMatchObject({ wroteAt })
  })

  test('is looked up in the history of a conversation that is resumed in the same process', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    await ends($, d)
    const resumed = '/work/resumed.jsonl'
    d.world.files[resumed] = human(d.clock.now() - 45 * S)
    await $.session.end({ reason: 'resume', sessionId: d.world.sessionId } as any)
    d.wipeState()
    d.world.sessionId = 'sess-resumed'
    await $.classic.SessionStart({ source: 'resume', cwd: '/work', session_id: 'sess-resumed', transcript_path: resumed })
    await d.clock.settle()
    await ends($, d)
    expect(seconds(d)).toEqual([null, 45])
  })

  test('that shows they never wrote is looked up once', async ($, on) => {
    const { d } = await start($, on)
    await ends($, d)
    d.world.files[TRANSCRIPT] = human(d.clock.now() - 25 * S)
    await ends($, d)
    expect(seconds(d)).toEqual([null, null])
  })

  test('is kept for the next process of a terminal session under the conversation its /clear started', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    await say($, 'hello')
    const wroteAt = d.clock.now()
    await engineClears($, d)
    expect(d.stored.get(personWroteKey(d.world.sessionId))).toMatchObject({ wroteAt })
  })

  test('is stored as the person types, for a new process that holds nothing', async ($, on) => {
    const { d } = await start($, on, { stateSteps: true })
    d.setEnv('CLAUDE_CODE_HOST_SESSION_ID', HOST)
    await say($, 'hello')
    await d.clock.advance(60 * S)
    d.wipeState()
    await ends($, d)
    expect(seconds(d)).toEqual([60])
  })

  test('is never sent as null by a session that has named no transcript', async ($, on) => {
    answerReportEvents(on)
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    await ends($, d)
    expect(reports(d)).toEqual([])
  })

  test('is looked up in a transcript larger than one read answers', async ($, on) => {
    const { d } = await start($, on)
    const at = new Date(d.clock.now() - 15 * S).toISOString()
    const filler = `${JSON.stringify({ type: 'assistant', text: 'x'.repeat(1000) })}\n`.repeat(5000)
    d.world.files[TRANSCRIPT] = `${filler}${JSON.stringify({ type: 'user', origin: { kind: 'human' }, timestamp: at })}\n`
    await ends($, d)
    expect(seconds(d)).toEqual([15])
  })

  test('is never sent as null when the transcript cannot be read: nothing is reported, and the dialog opens', async ($, on) => {
    const { d, opened } = await start($, on)
    delete d.world.files[TRANSCRIPT]
    await ends($, d)
    await $.tool.call(DIALOG)
    await d.clock.settle()
    expect(reports(d)).toEqual([])
    expect(opened.count).toBe(1)
    expect(d.toasts.filter((t: string) => t.includes('is not known'))).toHaveLength(1)
  })
})

describe('the message for a text question', () => {
  for (const asked_in_wrong_place of [true, false])
    test(`is submitted once as the next prompt while a background command runs, asked_in_wrong_place ${asked_in_wrong_place}`, async ($, on) => {
      const { d } = await start($, on)
      d.world.questionAnswer = { asked_in_wrong_place, text: MESSAGE }
      await $.tool.call({ tool: 'Bash', command: 'sleep 99', run_in_background: true } as any)
      await ends($, d)
      expect(handed(d)).toHaveLength(1)
    })

  test('with no message, or a failed report, nothing is submitted', async ($, on) => {
    const { d } = await start($, on)
    const before = d.relay.submitted.length
    d.world.questionAnswer = { asked_in_wrong_place: true, text: null }
    await ends($, d)
    d.world.reportReplies[ROUTE] = { status: 500 }
    await ends($, d)
    expect(d.relay.submitted.length).toBe(before)
    expect(reports(d)).toHaveLength(2)
  })

  test('is not waited for by the end of the turn, and a late one is still submitted once after the session moved on', async ($, on) => {
    const { d } = await start($, on)
    d.world.questionAnswer = { asked_in_wrong_place: true, text: MESSAGE }
    d.world.reportReplies[ROUTE] = { delayMs: 25 * S }
    await $.turn.complete(turn(ASK))
    expect(handed(d)).toEqual([])
    await startTurn($, 'another turn')
    await d.clock.advance(25 * S)
    await d.clock.settle()
    expect(handed(d)).toHaveLength(1)
  })
})

describe('the question dialog', () => {
  test('answered with a message, it does not open: the call is refused with exactly the message, which is not submitted again', async ($, on) => {
    const { d, opened } = await start($, on)
    d.world.questionAnswer = { asked_in_wrong_place: true, text: MESSAGE }
    await say($, 'go')
    await startTurn($, 'go')
    const r: any = await $.tool.call(DIALOG)
    await d.clock.settle()
    expect(r.deny).toBe(MESSAGE)
    expect(opened.count).toBe(0)
    expect(reports(d)).toEqual([{ question: 'Which library should I use?', asked_through: 'dialog', person_typed_seconds_ago: 0, answers_person: true }])
    expect(handed(d)).toEqual([])
  })

  test('with no message, an error status or a refused call, it opens', async ($, on) => {
    const { d, opened } = await start($, on)
    await $.tool.call(DIALOG)
    d.world.reportReplies[ROUTE] = { status: 500 }
    await $.tool.call(DIALOG)
    d.world.reportReplies[ROUTE] = { deny: 'refused' }
    await $.tool.call(DIALOG)
    await d.clock.settle()
    expect(opened.count).toBe(3)
    expect(reports(d)).toHaveLength(3)
  })

  test('with no answer it opens at 5 s and not before, and the late message follows as a prompt', async ($, on) => {
    const { d, opened } = await start($, on)
    d.world.questionAnswer = { asked_in_wrong_place: true, text: MESSAGE }
    d.world.reportReplies[ROUTE] = { delayMs: 30 * S }
    const call = $.tool.call(DIALOG)
    await d.clock.advance(5 * S - 1)
    expect(opened.count).toBe(0)
    await d.clock.advance(1)
    await call
    expect(opened.count).toBe(1)
    await d.clock.advance(25 * S)
    await d.clock.settle()
    expect(handed(d)).toHaveLength(1)
  })
})

describe('a refused report', () => {
  const toldOf = (d: any): string[] => d.toasts.filter((t: string) => t.includes('a question this session asked'))

  test('of a key that is not the session own, or of a session signed out since, shows no toast', async ($, on) => {
    const { d } = await start($, on)
    const before = d.toasts.length
    d.world.reportReplies[ROUTE] = { status: 403, body: { error: 'session_key_required' } }
    await ends($, d)
    d.world.signedOut = 'signed-out'
    await ends($, d)
    expect(d.toasts.slice(before)).toEqual([])
  })

  test('of a revoked key tells nothing of the question', async ($, on) => {
    const { d } = await start($, on)
    d.world.signedOut = 'revoked'
    await ends($, d)
    expect(toldOf(d)).toEqual([])
  })

  test('of a server that is not connected tells nothing of the question', async ($, on) => {
    const { d } = await start($, on, { mcp: 'down' })
    await ends($, d)
    expect(toldOf(d)).toEqual([])
  })

  test('with any other status is told to the person in one toast', async ($, on) => {
    const { d } = await start($, on)
    d.world.reportReplies[ROUTE] = { status: 500, body: { error: 'boom' } }
    await ends($, d)
    await ends($, d)
    expect(toldOf(d)).toHaveLength(1)
  })
})
