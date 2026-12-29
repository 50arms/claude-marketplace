import "./run-tests-with-npm-test.generated"
// CP-433: the Node a machine names for the plugin in FIFTY_ARMS_NODE (hooks/context/node.ts). The hooks start every script of the plugin on it, on `node` where the variable is not set, and on no
// other Node when the file it names is missing: the person and the agent are told the variable and the path then.
import { describe, expect } from 'claude-code/testing'

import { test, SURFACES, dashboard, startSession } from './plan-kit'

const NODE = '/opt/fifty-arms/bin/node'
// every script of the plugin a start ran, as the program it was started with
const programs = (d: any): string[] => d.runCalls.filter((argv: string[]) => String(argv[1]).endsWith('.mjs')).map((argv: string[]) => argv[0])
const toldOf = (d: any): string[] => d.relay.told.filter((t: string) => t.includes('FIFTY_ARMS_NODE'))

for (const surface of SURFACES) {
  describe(`the Node the plugin's scripts run on, on ${surface}`, () => {
    async function started($: any, on: any, env: Record<string, string>, files: string[] = []) {
      on('classic.SessionStart', () => ({}) as any)
      const d = dashboard(on, { connected: false, env })
      for (const file of files) d.world.files[file] = ''
      await startSession($, d, surface)
      await d.clock.settle()
      return d
    }

    test('a named Node that is there runs the script a start runs, and nobody is told anything', async ($, on) => {
      const d = await started($, on, { FIFTY_ARMS_NODE: NODE }, [NODE])
      expect(programs(d)).toEqual([NODE])
      expect(toldOf(d)).toEqual([])
    })

    test('with no variable the script runs on `node`, and nobody is told anything', async ($, on) => {
      const d = await started($, on, {})
      expect(programs(d)).toEqual(['node'])
      expect(toldOf(d)).toEqual([])
    })

    for (const [what, path] of [['names no file', NODE], ['is empty', '']] as const) {
      test(`a variable that ${what} starts no script on another Node, and tells the person and the agent the variable and the path`, async ($, on) => {
        const d = await started($, on, { FIFTY_ARMS_NODE: path })
        expect(programs(d)).toEqual([])
        expect(toldOf(d)).toHaveLength(1)
        expect(toldOf(d)[0]).toContain(`FIFTY_ARMS_NODE names the Node at "${path}"`)
        expect(d.toasts.filter((t: string) => t.includes(`FIFTY_ARMS_NODE names the Node at "${path}"`))).toHaveLength(1)
      })
    }
  })
}
