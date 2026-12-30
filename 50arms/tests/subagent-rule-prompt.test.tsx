import "./run-tests-with-npm-test.generated"
// CP-437: the bundle's `prompt.submit` text is the sub-agent rule, told with each prompt a person sent and with no other. Written for the kit's stand-in dashboard (`plan-kit.tsx`).
import { describe, expect } from 'claude-code/testing'

import { starterOn } from './behavior-bundle-kit'
import { test, SURFACES, bundleEvent } from './plan-kit'

const RULE = 'Split a request with parts between sub-agents.'
const NOTICE = '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent finished</summary>\n<result>done</result>\n</task-notification>'

for (const surface of SURFACES) {
  describe(`the prompt.submit text on ${surface}`, () => {
    const started = starterOn(surface)
    const say = ($: any, text: string, kind: string) => $.prompt.submit({ text, origin: { kind } } as any)
    const rules = (r: any) => (r.context ?? []).filter((line: string) => line === RULE)

    async function rulesSession($: any, on: any) {
      const d = await started($, on)
      d.world.bundle.events['prompt.submit'] = bundleEvent('prompt.submit', [RULE], { id: 4000 })
      return d
    }

    test('each prompt a person sent carries the text, typed at the composer or sent through the bridge', async ($, on) => {
      await rulesSession($, on)
      expect(rules(await say($, 'do these two things', 'composer'))).toEqual([RULE])
      expect(rules(await say($, 'and a third', 'bridge'))).toEqual([RULE])
    })

    test('a task notice and an event the relay submits carry none', async ($, on) => {
      await rulesSession($, on)
      expect(rules(await say($, NOTICE, 'task-notification'))).toEqual([])
      expect(rules(await say($, 'A card was assigned to you.', 'plugin'))).toEqual([])
    })
  })
}
