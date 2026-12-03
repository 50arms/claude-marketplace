import "./run-tests-with-npm-test.generated"
// CP-190 (AC 96122): the one recognition of a card orchestrator's build start (hooks/builder/start.ts). A build start is a main-conversation `agent.spawn` by a session holding a card, of one of the plugin's worker
// types, whose brief's first line names no agent profile and card. It answers the card the session holds, or null.
import { describe, expect } from 'claude-code/testing'

import { buildStartCardOf } from '../hooks/builder/start'
import { test } from './plan-kit'

const CARD = 'card:CP-190'
const start = (over: Record<string, unknown> = {}) =>
  ({ tool_use_id: 't1', prompt: 'Build acceptance item 96122.\n\nThe rest of the brief.', description: 'build', subagentType: '50arms:worker-sonnet-high', background: false, fork: false, ...over }) as any

describe('a card orchestrator build start', () => {
  test('is a main-conversation spawn of a plugin worker type by a session holding a card: it answers that card', () => {
    expect(buildStartCardOf(start(), CARD)).toBe('CP-190')
    expect(buildStartCardOf(start({ subagentType: '50arms:worker-haiku-low' }), 'card:DX-8549')).toBe('DX-8549')
    expect(buildStartCardOf(start({ subagentType: '50arms:worker-fable-high' }), 'card:PBLM-12')).toBe('PBLM-12')
  })

  test('names its card nowhere in the brief: any brief that is not a profile and card line, an empty one included, is a build start', () => {
    for (const prompt of ['', '   \n\nBuild it.', 'Build CP-190', 'Do the work of CP-190\nmore', 'CP-190']) {
      expect(buildStartCardOf(start({ prompt }), CARD)).toBe('CP-190')
    }
  })

  test('is no build start when the brief opens with an agent profile and a card: a designer, a gate reviewer, the work brief', () => {
    for (const prompt of ['gate-designer CP-190', 'gate-reviewer CP-190 code-quality', '\n  gate-reviewer CP-190 code-quality\r\nmore', 'work CP-190\n\nbody']) {
      expect(buildStartCardOf(start({ prompt }), CARD)).toBeNull()
    }
  })

  test('is no build start from a session that holds no card: a plan, no hold', () => {
    for (const key of ['plan:151', 'none', 'agent', 'card:', 'card:cp-190', 'card:CP-190 ', '']) expect(buildStartCardOf(start(), key)).toBeNull()
  })

  test('is no build start of any other agent type: a general-purpose, Explore, another plugin and a lookalike', () => {
    for (const subagentType of ['general-purpose', 'Explore', 'fork', 'teammate', 'other:worker-sonnet-high', '50arms:gate-reviewer', '50arms:worker-sonnet', '50arms:worker-sonnet-high-x', 'x50arms:worker-sonnet-high']) {
      expect(buildStartCardOf(start({ subagentType }), CARD)).toBeNull()
    }
  })

  test('is no build start of anything but the main conversation: a sub-agent spawn, a fork, a resume, a teammate and a workflow agent', () => {
    for (const over of [{ parentAgentId: 'a0' }, { fork: true }, { resume: { agentId: 'a0' } }, { isTeammate: true }, { workflow: { runId: 'wf_1', agentIndex: 1 } }]) {
      expect(buildStartCardOf(start(over), CARD)).toBeNull()
    }
  })

  test('reads nothing of the brief but its first line: a profile line later in the brief does not rule it out', () => {
    expect(buildStartCardOf(start({ prompt: 'Build it.\ngate-reviewer CP-190 code-quality' }), CARD)).toBe('CP-190')
  })
})
