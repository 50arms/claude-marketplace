import "./run-tests-with-npm-test.generated"
// CP-296: every wait of the plan event relay names the folder the session stands in, so 50 Arms lists the session under that folder's repo and may offer it queued cards of other repos. The surface makes no difference
// to any of it, so one is tested.
import { describe, expect } from 'claude-code/testing'

import { BACKOFF_MS } from '../hooks/relay/config'
import { OUTDATED_SERVER_FIX, outdatedServerDetail } from '../hooks/relay/text'
import { test, dashboard, REQUIRED_VERSIONS_RUN, startSession } from './plan-kit'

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

  // CP-301: a server that refuses the folder is older than the plugin: the relay stops with the update step, delivers nothing and never waits without the folder
  for (const refusesRoot of ['rejection', 'error result'] as const) {
    test(`a server that refuses the folder (its refusal a ${refusesRoot}) stops the relay with the restart to load the current platform MCP, and never waits without it`, async ($, on) => {
      const d = await started($, on, d => {
        d.world.clientVersions = REQUIRED_VERSIONS_RUN
        d.relay.server.refusesRoot = refusesRoot
      })
      d.relay.push({ cursor: 'c1', text: 'c1' })
      await d.clock.advance(BACKOFF_MS[0] + 60_000)
      expect(texts(d)).toEqual([])
      expect(rootsNamed(d)).toEqual([FIRST])
      expect(d.relay.told).toEqual([`[50 Arms plan event] events stopped: events are NOT reaching this session: ${outdatedServerDetail('it refused session_root')}. Fix: ${OUTDATED_SERVER_FIX}.`])
    })
  }
})
