import "./run-tests-with-npm-test.generated"
// CP-296: every wait of the plan event relay names the folder the session stands in, so 50 Arms lists the session under that folder's repo and may offer it queued cards of other repos. The surface makes no difference
// to any of it, so one is tested.
import { describe, expect } from 'claude-code/testing'

import { RELAY_NO_SESSION_ROOT_NOTICE } from '../hooks/relay/text'
import { test, dashboard, startSession } from './plan-kit'

const FIRST = '/work/app'
const SECOND = '/work/plugins'

describe('the folder the session stands in, on every wait of the relay', () => {
  async function started($: any, on: any, seed: (d: any) => void = () => {}) {
    const d = dashboard(on)
    d.world.root = FIRST
    seed(d)
    await startSession($, d, 'desktop')
    return d
  }
  const push = async (d: any, cursor: string) => {
    d.relay.push({ cursor, text: cursor })
    await d.clock.settle()
  }
  const texts = (d: any): string[] => d.relay.delivered.map((x: { text: string }) => x.text)
  const rootsNamed = (d: any) => d.relay.server.calls.map((c: any) => c.session_root)

  test('each wait names the folder as it is at that call, so a move shows by the next one', async ($, on) => {
    const d = await started($, on)
    d.world.root = SECOND
    await push(d, 'c1')
    expect(rootsNamed(d)).toEqual([FIRST, SECOND])
  })

  for (const refusesRoot of ['rejection', 'error result'] as const) {
    test(`a server too old to take the folder (its refusal a ${refusesRoot}) still brings every event, and the person is told once`, async ($, on) => {
      const d = await started($, on, d => (d.relay.server.refusesRoot = refusesRoot))
      await push(d, 'c1')
      await push(d, 'c2')
      expect(texts(d)).toEqual(['[50 Arms plan event] c1', '[50 Arms plan event] c2'])
      expect(rootsNamed(d).filter((root: unknown) => root !== undefined)).toEqual([FIRST])
      expect(d.toasts.filter((t: string) => t === RELAY_NO_SESSION_ROOT_NOTICE)).toHaveLength(1)
    })
  }

  test('a newer server that replaces the old one mid-session is named the folder again', async ($, on) => {
    const d = await started($, on, d => (d.relay.server.refusesRoot = 'rejection'))
    // the old server goes away under the wait, and the new one takes the folder
    d.relay.server.script.push(() => ({ deny: 'the connection closed' }))
    await push(d, 'c1')
    d.relay.server.refusesRoot = null
    await d.clock.advance(60_000)
    expect(rootsNamed(d).at(-1)).toBe(FIRST)
  })
})
