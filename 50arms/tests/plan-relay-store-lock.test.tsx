import "./run-tests-with-npm-test.generated"
// CP-297: every session of the computer shares one `$.store` file, and Claude Code refuses a store write (`set`, `delete`; never `get` or `keys`) once it has waited about 0.7 s for another session's
// lock on it. The relay took that refusal, met while it cleaned up old sessions' cursors, as final and stopped.
import { describe, expect } from 'claude-code/testing'

import { CURSOR_KEEP, CURSOR_PREFIX } from '../hooks/relay/config'
import { STORE_LOCK_WAIT_MS } from '../hooks/store/locked'
import { test, SURFACES, dashboard, startSession } from './plan-kit'

const KEY = `${CURSOR_PREFIX}sess-own`
const OLDEST = `${CURSOR_PREFIX}old-0`
const BRIEF_MS = 2_000
const line = (text: string) => `[50 Arms plan event] ${text}`
const delivered = (d: any) => d.relay.delivered.map((x: any) => x.text)
// one cursor more than the store keeps, so a run's start has one to clean up
const storeOldCursors = (d: any) => {
  for (let i = 0; i < CURSOR_KEEP + 1; i++) d.stored.set(`${CURSOR_PREFIX}old-${i}`, { planId: 23, cursor: 'c1', at: 100 + i })
}

for (const surface of SURFACES) {
  describe(`the relay beside other sessions' use of the store file on ${surface}`, () => {
    test('a lock held for a moment stops nothing: events arrive, and the cursor and the clean-up are written once it is free', async ($, on) => {
      const d = dashboard(on)
      storeOldCursors(d)
      const unlock = d.relay.lockStore()
      await startSession($, d, surface)
      d.relay.push({ cursor: 'c5', text: 'digest' })
      await d.clock.settle()
      expect(delivered(d)).toEqual([line('digest')])
      await d.clock.advance(BRIEF_MS)
      unlock()
      await d.clock.advance(BRIEF_MS)
      expect(d.stored.get(KEY)).toMatchObject({ cursor: 'c5' })
      expect(d.stored.has(OLDEST)).toBe(false)
      d.relay.push({ cursor: 'c6', text: 'another digest' })
      await d.clock.settle()
      expect(delivered(d)).toEqual([line('digest'), line('another digest')])
      expect(d.relay.told).toEqual([])
    })

    test('a clean-up of old cursors that fails is one toast with its cause, and events still arrive', async ($, on) => {
      const d = dashboard(on)
      storeOldCursors(d)
      d.relay.failStoreDeletes('the disk is read-only')
      await startSession($, d, surface)
      d.relay.push({ cursor: 'c5', text: 'digest' })
      await d.clock.settle()
      expect(delivered(d)).toEqual([line('digest')])
      expect(d.relay.told).toEqual([])
      expect(d.toasts.filter((t: string) => t.includes('the disk is read-only'))).toHaveLength(1)
    })

    test('a lock still held when the wait ends is told to the session once, with its cause and the fix', async ($, on) => {
      const d = dashboard(on)
      await startSession($, d, surface)
      d.relay.lockStore()
      d.relay.push({ cursor: 'c5', text: 'digest' })
      await d.clock.settle()
      expect(d.relay.told).toEqual([])
      await d.clock.advance(STORE_LOCK_WAIT_MS)
      expect(d.relay.told).toHaveLength(1)
      expect(d.relay.told[0]).toContain('Lock file is already being held')
      expect(d.relay.told[0]).toContain('session_connect')
    })
  })
}
