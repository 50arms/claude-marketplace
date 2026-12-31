import "./run-tests-with-npm-test.generated"
// CP-108: Claude Code's notices of a sub-agent, how the plugin reads one, and that each reaches the main session as it is, an interim one (the sub-agent stopped with a command of its own still running) included.
import { describe, expect } from 'claude-code/testing'

import { INTERIM_NOTE, taskNoticeOf } from '../hooks/context/task-notice'
import { test, SURFACES, dashboard, startSession } from './plan-kit'

const notice = (taskId: string, extra: string, status = 'completed') =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<status>${status}</status>\n<summary>Agent "work" finished</summary>\n${extra}</task-notification>`
const INTERIM = (taskId: string) => notice(taskId, `<note>This agent ${INTERIM_NOTE}. It may resume on its own when that work completes or reports.</note>\n<result>not reported yet</result>\n`)
const FINAL = (taskId: string) => notice(taskId, '<result>done: commit abc123</result>\n')
const FROM_ENGINE = { kind: 'task-notification' } as const

describe('reading a notice', () => {
  test('an interim notice names its task and is interim', () => {
    expect(taskNoticeOf(FROM_ENGINE, INTERIM('a1'))).toEqual({ taskId: 'a1', interim: true })
  })

  test('a result is not interim, and a failed or killed task is not either', () => {
    expect(taskNoticeOf(FROM_ENGINE, FINAL('a1'))).toEqual({ taskId: 'a1', interim: false })
    expect(taskNoticeOf(FROM_ENGINE, notice('a1', '', 'failed'))).toEqual({ taskId: 'a1', interim: false })
    expect(taskNoticeOf(FROM_ENGINE, notice('a1', '', 'killed'))).toEqual({ taskId: 'a1', interim: false })
  })

  test('only an engine task notification counts: the same words from a person or a plugin are text', () => {
    expect(taskNoticeOf({ kind: 'composer' }, INTERIM('a1'))).toBeNull()
    expect(taskNoticeOf({ kind: 'plugin' }, INTERIM('a1'))).toBeNull()
    expect(taskNoticeOf(undefined, INTERIM('a1'))).toBeNull()
  })

  test('a task notification naming no task is read as none', () => {
    expect(taskNoticeOf(FROM_ENGINE, 'task finished')).toBeNull()
  })
})

for (const surface of SURFACES) {
  describe(`a sub-agent's task notices on ${surface}`, () => {
    test('CP-108: the notice of one that stopped with its own command still running reaches the model at once, as Claude Code sent it, and so does its later final report', async ($, on) => {
      const d = dashboard(on, { connected: false })
      await startSession($, d, surface)
      const waiting = await $.prompt.submit({ text: INTERIM('a1'), origin: FROM_ENGINE } as any)
      expect(waiting.drop).toBeUndefined()
      expect(waiting.text).toBe(INTERIM('a1'))
      expect(d.relay.submitted).toEqual([INTERIM('a1')])
      const final = await $.prompt.submit({ text: FINAL('a1'), origin: FROM_ENGINE } as any)
      expect(final.drop).toBeUndefined()
      expect(final.text).toBe(FINAL('a1'))
      expect(d.relay.submitted).toEqual([INTERIM('a1'), FINAL('a1')])
    })
  })
}
