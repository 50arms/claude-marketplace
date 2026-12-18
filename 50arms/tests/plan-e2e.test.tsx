import "./run-tests-with-npm-test.generated"
// DX-4232 E2E: one whole operator session per surface through the real hooks module with a
// stand-in dashboard MCP server: the band at session start counts the cards that need a person as a link and writes nothing to a card.
import { describe, expect } from 'claude-code/testing'

import { LISTENER_STARTING_REASON } from '../hooks/plan/config'

import { test, AGENT_NAME, bandSilent, eventsWarned, SURFACES, answerPlanConnect, bandLabelOf, dashboard, expectIndicator, footerText, holdAgent, mountIndicator, linksOf, pressFooter, needsYouBadgeOf, startSession, forceRefresh } from './plan-kit'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const text = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')

for (const surface of SURFACES) {
  describe(`end to end on ${surface}`, () => {
    test('band, the Needs You count as a link, the plan page as a link', async ($, on) => {
      const d = dashboard(on)
      d.world.cards[1]!.problems.push({
        id: 23,
        type: 'action',
        statement: 'Rotate the key',
        open: true,
      })
      await startSession($, d, surface)

      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      expect(await bandLabelOf(band)).toBe('PLAN-23 · 50 Arms plugin')
      expect(await needsYouBadgeOf(band)).toBe('⚠ 2')
      await expectIndicator(band, surface, 25)
      expect((await linksOf(band)).map(l => l.key)).toEqual(['needs-you', 'open-plan'])
      // nothing the band does writes to a card
      expect(d.writes()).toEqual([])
    })
  })
}

// DX-4374: the indicator flow, end to end on both surfaces.
for (const surface of SURFACES) {
  describe(`the indicator flow on ${surface}`, () => {
    test('connected, dismiss, one footer press restores the band, the listener degrades (stored, never drawn), disconnect', async ($, on) => {
      const d = dashboard(on)
      answerPlanConnect(on, d)
      await startSession($, d, surface)
      await holdAgent($, d)
      const band = await $.ui.mount({ plugin: '50arms', surface, ...BAND })
      const footer = await mountIndicator($, surface, ['focus'])
      expect(await footerText(footer)).toBe(`${AGENT_NAME} · PLAN-23`)
      await expectIndicator(band, surface, 25)
      expect(eventsWarned(d)).toBeNull()
      await bandSilent(band)

      await band.press({ key: 'band-close' })
      expect(await band.find({ key: 'disconnect' })).toBeUndefined()
      await pressFooter(footer)
      expect(await band.find({ key: 'disconnect' })).toBeDefined()

      // CP-399: a listener the dashboard reads as starting is no warning
      d.setListener('unattached', LISTENER_STARTING_REASON)
      await forceRefresh($, d)
      expect(eventsWarned(d)).toBeNull()

      d.setListener('unattached')
      await forceRefresh($, d)
      // the degraded listener is the session's stored warning and a toast; the band draws none of it
      expect(eventsWarned(d)).toBe('events: unattached')
      await bandSilent(band)

      await band.press({ key: 'revoke' })
      await d.clock.settle()
      // CP-89: the Revoke ends the session's sign-in, so the band's next read is the revoked key's and the footer says so
      expect(await footerText(footer)).toBe('50 Arms: access revoked')
      expect(await band.find({ type: 'Svg' })).toBeUndefined()
      expect(await band.find({ type: 'Text', text: /^events: / })).toBeUndefined()
      expect(await text(band)).not.toMatch(/events|%/)
    })
  })
}
