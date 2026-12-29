import "./run-tests-with-npm-test.generated"
// The policy bundle over a running session: a changed, stale, late or signed-out answer, the holds and owed starts it leaves, and the session that ends while it holds.
import { describe, expect } from 'claude-code/testing'

import { RETRY_WINDOW_MS } from '../hooks/bundle/hold'
import { CONTEXT_DEADLINE_MS } from '../hooks/context/events'
import { MIN, SUB, tool, holdsNow, reports, starterOn } from './behavior-bundle-kit'
import { test, BUNDLE_FILE_PATH, relayPhase, EVENT_TEXT, NEXT_BUNDLE_VERSION, SURFACES, bundleEvent, bundleFileText, dashboard, deliveredReports, firstPrompt, momentText, startSession, said } from './plan-kit'

const NEWER_THAN_ANSWER = `${'c'.repeat(63)}3`

for (const surface of SURFACES) {
  describe(`the policy bundle in a running session on ${surface}`, () => {
    const started = starterOn(surface)

    test('a policy edit reaches the running session through the behavior-bundle session file, with no restart', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.bundle.version = NEXT_BUNDLE_VERSION
      d.world.eventText['sub_agent_start'] = 'Edited mantra.'
      const reads = d.world.bundleReads.length
      // the relay writes the file naming the new version; the next call refetches with the known version (while the relay streams the file is read at once, otherwise the minute check finds the edit)
      d.world.files[`/home/u/.config/danxbot/behavior-bundle/${d.world.sessionId}.json`] = JSON.stringify({ v: 1, sessionId: d.world.sessionId, version: NEXT_BUNDLE_VERSION })
      await d.clock.advance(MIN)
      const sub = await $.classic.SubagentStart(SUB)
      expect(d.world.bundleReads.length).toBeGreaterThan(reads)
      expect(sub.additionalContext).toEqual(['Edited mantra.'])
    })

    test('with nothing telling the session its bundle changed, the plugin asks 50 Arms again every minute in the background, and no call waits for the answer', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.bundle.version = NEXT_BUNDLE_VERSION
      d.world.eventText['sub_agent_start'] = 'Edited mantra.'
      const reads = d.world.bundleReads.length
      await d.clock.advance(MIN + 1_000)
      expect(d.world.bundleReads.length).toBeGreaterThan(reads)
      expect(d.world.bundleReads.at(-1)).toMatchObject({ known_version: expect.any(String) })
      expect((await $.classic.SubagentStart(SUB)).additionalContext).toEqual(['Edited mantra.'])
    })

    test('a bundle that cannot be confirmed because the minute check fails is held as a broken relay once 90 s pass', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      d.world.bundle.override = { status: 500, body: { error: 'boom' } }
      await d.clock.advance(2 * MIN)
      expect(said(await tool($))).toMatch(/still apply/)
      await d.clock.advance(RETRY_WINDOW_MS + MIN)
      expect(said(await tool($))).toMatch(/relay that tells this session when its instructions change is broken/)
    })

    test('one hook waits for the bundle fetch once: a prompt over a hung fetch takes one wait, not one per event it tells, and a context never borrows another context\'s hold', async ($, on) => {
      const d = await started($, on)
      await firstPrompt($, 'startup')
      // the fetch hangs from now on: the minute check hangs with it, so the bundle is stale after 90 s
      d.world.contextHangs = true
      await d.clock.advance(2 * MIN)
      // the bundle is stale and the fetch hangs: the prompt tells the role, the prompt text and more, yet waits for the fetch once
      const pending = $.prompt.submit({ text: 'next' })
      await d.clock.settle()
      await d.clock.advance(4_000)
      expect(((await pending).context ?? []).join('\n')).toMatch(/still apply/)
      // a sub-agent has no hold of its own: its call waits its own first wait, and its refusal names the fetch not answering, not the main context's reason
      const sub = tool($, 'a1')
      await d.clock.settle()
      await d.clock.advance(4_000)
      expect(said(await sub)).toMatch(/had not answered within the hook deadline/)
      d.world.contextHangs = false
      d.release()
      await d.clock.settle()
    })

    // CP-146: a hook has ONE deadline. The bundle wait and a pending start's own reads (the plan read, then the event text) share it, so a dashboard that answers nothing holds a prompt for 8 s, never 16
    test('one deadline per hook: a prompt carrying a pending start over a dashboard whose bundle read and plan read both hang settles at the 8 s deadline, and the start is owed', async ($, on) => {
      const d = await started($, on)
      d.world.contextDelayMs = 60 * MIN
      const pending = firstPrompt($, 'startup')
      let settled = false
      void pending.then(() => (settled = true))
      await d.clock.advance(CONTEXT_DEADLINE_MS - 1_000)
      await d.clock.settle()
      expect(settled).toBe(false)
      // the bundle wait ends at 8 s with the whole of the budget used: the start's plan read has no time of its own to add
      await d.clock.advance(1_000 + 500)
      await d.clock.settle()
      expect(settled).toBe(true)
      const r = await pending
      expect((r.context ?? []).join('\n')).toMatch(/loading/)
      expect((r.context ?? []).join('\n')).not.toContain(EVENT_TEXT('session_start'))
      // the start is owed, not dropped: once the dashboard answers, the next prompt tells it
      d.world.contextDelayMs = 0
      await d.clock.advance(60 * MIN)
      expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain(EVENT_TEXT('session_start'))
    })

    const holdsWritten = (d: any) => d.stateWrites.filter((w: any) => w.key === 'behavior' && Object.keys(w.value?.holds ?? {}).length > 0)

    // a bundle read answers `signed-out` for a key that lapsed after the session view was drawn: the session is no outage, so no call of the hook holds it
    test('a hook whose one wait found the session signed out holds nothing at its later calls', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['After a tool.'], { id: 310 })
      await firstPrompt($, 'startup')
      d.world.bundle.version = NEXT_BUNDLE_VERSION
      d.world.files[BUNDLE_FILE_PATH(d.world.sessionId)] = bundleFileText(d.world.sessionId, NEXT_BUNDLE_VERSION)
      d.world.signedOut = 'lapsed'
      // the relay streams, so the session file makes the held bundle stale: the call fetches (one wait, answered signed-out), and its later events (the tool's own) run in the same hook
      expect(['streaming', 'held']).toContain(relayPhase(d))
      const reads = d.contextReads.length
      expect((await tool($)).deny).toBeUndefined()
      await d.clock.settle()
      expect(d.contextReads.length).toBeGreaterThan(reads)
      expect(holdsWritten(d)).toEqual([])
      expect(reports(d).filter(r => r.kind === 'hold')).toEqual([])
    })

    // the fetch answered, yet the relay's file names a version still newer than the answer: the hook goes on with what its one wait got, it does not hold the context for a timeout that never happened
    test('a hook whose one wait found a bundle goes on with it when the relay names a newer version than the answer', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['After a tool.'], { id: 310 })
      await firstPrompt($, 'startup')
      d.world.files[BUNDLE_FILE_PATH(d.world.sessionId)] = bundleFileText(d.world.sessionId, NEWER_THAN_ANSWER)
      expect(['streaming', 'held']).toContain(relayPhase(d))
      const reads = d.world.bundleReads.length
      expect((await tool($)).deny).toBeUndefined()
      await d.clock.settle()
      // the file makes the held bundle stale, so the call fetched; the answer is older than the file, and the hook still goes on with it
      expect(d.world.bundleReads.length).toBeGreaterThan(reads)
      expect(holdsWritten(d)).toEqual([])
      expect(deliveredReports(d, 'tool.after')).toHaveLength(1)
    })

    // a hold placed while the answer was unknown (the dashboard was down at the start) is let go when a later fetch finds the session signed out: nothing was ever down, so nothing is reported
    test('a signed-out answer releases a hold placed while the answer was unknown, with no hold report', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
      await firstPrompt($, 'startup')
      expect(holdsNow(d)).toEqual(['main'])
      d.world.bundle.override = undefined
      d.world.signedOut = 'lapsed'
      const reads = d.contextReads.length
      expect((await tool($)).deny).toBeUndefined()
      await d.clock.settle()
      expect(d.contextReads.length).toBeGreaterThan(reads)
      expect(holdsNow(d)).toEqual([])
      expect(reports(d).filter(r => r.kind === 'hold')).toEqual([])
    })

    // the start is owed in one place: the deadline fallback. A plan read that answers after it, when the start was owed and told long since, owes and holds nothing
    test('a start owed at the deadline and told on the next prompt is not owed again when its plan read answers later', async ($, on) => {
      const d = await started($, on)
      d.holdApi(20_000)
      const pending = firstPrompt($, 'startup')
      await d.clock.advance(CONTEXT_DEADLINE_MS + 500)
      await d.clock.settle()
      expect(((await pending).context ?? []).join('\n')).toMatch(/loading/)
      expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain(EVENT_TEXT('session_start'))
      // the held plan read answers now, after the start was told
      await d.clock.advance(30_000)
      await d.clock.settle()
      expect((await tool($)).deny).toBeUndefined()
      expect(((await $.prompt.submit({ text: 'more' })).context ?? []).join('\n')).not.toContain(EVENT_TEXT('session_start'))
      await d.clock.settle()
      // CP-236: one occurrence of the start moment, recorded once, whatever reads it took
      expect(d.world.momentsRecorded.map(m => m.moment)).toEqual(['start'])
      expect(new Set(d.world.momentReads.map(m => m.moment_id)).size).toBe(1)
    })

    // a signed-in session on no plan whose view has not loaded when its first prompt comes: no connection record, no loaded view, so the deadline fallback owes nothing for it. The start is owed by whoever finds it
    // signed in (the plan read's answer), once, and told once whichever order the deadline, the plan read and the slot reads come in
    async function startedViewHeld($: any, on: any) {
      on('classic.SessionStart', () => ({}) as any)
      on('classic.SubagentStart', () => ({}) as any)
      on('classic.Stop', () => ({}) as any)
      on('tool.call', () => ({ result: {}, text: 'done' }) as any)
      const d = dashboard(on, { connected: false })
      // the view's own load (the same plan read) is held for 20 s: the view is not loaded at the first prompt
      d.holdApi(20_000)
      await startSession($, d, surface)
      return d
    }

    test('no connection record, view not loaded, plan read answering signed in after the deadline: the start is owed by that answer and told once', async ($, on) => {
      const d = await startedViewHeld($, on)
      const pending = firstPrompt($, 'startup')
      await d.clock.advance(CONTEXT_DEADLINE_MS + 500)
      await d.clock.settle()
      expect(((await pending).context ?? []).join('\n')).not.toContain(EVENT_TEXT('session_start'))
      // the held reads answer: the view loads signed in, and the start's plan read says signed in
      await d.clock.advance(30_000)
      await d.clock.settle()
      expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain(EVENT_TEXT('session_start'))
      expect(((await $.prompt.submit({ text: 'more' })).context ?? []).join('\n')).not.toContain(EVENT_TEXT('session_start'))
      await d.clock.settle()
      expect(d.world.momentsRecorded.map(m => m.moment)).toEqual(['start'])
      expect(new Set(d.world.momentReads.map(m => m.moment_id)).size).toBe(1)
    })

    test('no connection record, view not loaded, plan read in time and the briefing slot reads past the deadline: the start is owed once and told once', async ($, on) => {
      const d = await startedViewHeld($, on)
      // only the view's load is held; the start's own reads answer at once, but its owed-comments slot read does not
      d.holdApi(0)
      d.world.momentTexts.compaction = [momentText('Compacted: {{slot:owed_list}}')]
      d.world.reportReplies['GET /api/plan-sessions/me/owed-comments'] = { delayMs: 60 * MIN }
      const pending = firstPrompt($, 'compact')
      await d.clock.advance(CONTEXT_DEADLINE_MS + 500)
      await d.clock.settle()
      expect(((await pending).context ?? []).join('\n')).not.toContain('Compacted:')
      delete d.world.reportReplies['GET /api/plan-sessions/me/owed-comments']
      await d.clock.advance(30_000)
      await d.clock.settle()
      expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain('Compacted:')
      expect(((await $.prompt.submit({ text: 'more' })).context ?? []).join('\n')).not.toContain('Compacted:')
      await d.clock.settle()
      // the read made before the slot reads ran out was recorded; its retry named the same occurrence, so nothing was recorded twice
      expect(d.world.momentsRecorded.map(m => m.moment)).toEqual(['compaction'])
      expect(new Set(d.world.momentReads.map(m => m.moment_id)).size).toBe(1)
    })

    // one release for every hold, by what the hold had reported: a hold whose open report went out (an outdated plugin) is closed with its end when a signed-out answer lets it go, or the alert 50 Arms opened for it never closes
    test('a signed-out answer ends a hold whose open report was sent with an end report', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.minPlugin = '9.0.0'
      await $.prompt.submit({ text: 'hello' })
      await d.clock.advance(RETRY_WINDOW_MS + 1_000)
      expect(said(await tool($))).toMatch(/9\.0\.0/)
      await d.clock.settle()
      expect(reports(d).filter(r => r.kind === 'hold')).toHaveLength(1)
      d.world.bundle.minPlugin = '0.17.0'
      d.world.signedOut = 'lapsed'
      expect((await tool($)).deny).toBeUndefined()
      await d.clock.settle()
      const holdReports = reports(d).filter(r => r.kind === 'hold')
      expect(holdReports.map(r => r.ended_at !== undefined)).toEqual([false, true])
      expect(holdReports[1].started_at).toBe(holdReports[0].started_at)
      expect(holdsNow(d)).toEqual([])
    })

    // a real outage that lasted past the hold line is reported with its end like an ordinary answer would, though the answer that ends it is signed out
    test('a signed-out answer ends a hold from an outage past the hold line with its one report', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
      await firstPrompt($, 'startup')
      await d.clock.advance(RETRY_WINDOW_MS + 1_000)
      expect(said(await tool($))).toMatch(/CRITICAL/)
      d.world.bundle.override = undefined
      d.world.signedOut = 'lapsed'
      expect((await tool($)).deny).toBeUndefined()
      await d.clock.settle()
      const holdReports = reports(d).filter(r => r.kind === 'hold')
      expect(holdReports).toHaveLength(1)
      expect(holdReports[0].ended_at).toBeDefined()
      expect(holdsNow(d)).toEqual([])
    })

    // DX-8223: the process ends while a hold's open report is out: its alert episode in 50 Arms closes only on the end report, and nothing runs after the session's end hook, so the end report is sent inside it
    describe('a session that ends while it holds', () => {
      const PROCESS_END = { reason: 'logout' } as const
      const endSession = ($: any, d: any, e: { reason: string } = PROCESS_END) => $.session.end({ ...e, sessionId: d.world.sessionId } as any)
      const heldOutdated = async ($: any, d: any) => {
        d.world.bundle.minPlugin = '9.0.0'
        await $.prompt.submit({ text: 'hello' })
        await d.clock.advance(RETRY_WINDOW_MS + 1_000)
        expect(said(await tool($))).toMatch(/9\.0\.0/)
        await d.clock.settle()
      }

      test('a hold already reported open sends its end report before the end hook returns, once', async ($, on) => {
        on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
        const d = await started($, on)
        await heldOutdated($, d)
        const open = reports(d).filter(r => r.kind === 'hold')
        expect(open).toHaveLength(1)
        expect(open[0].ended_at).toBeUndefined()
        await endSession($, d)
        // no settle: the process is gone once the hook returns
        const sent = reports(d).filter(r => r.kind === 'hold')
        expect(sent.map(r => r.ended_at !== undefined)).toEqual([false, true])
        expect(sent[1]).toMatchObject({ reason: 'plugin_outdated', agent_id: null, started_at: open[0].started_at })
        await d.clock.advance(10 * MIN)
        await d.clock.settle()
        expect(reports(d).filter(r => r.kind === 'hold')).toHaveLength(2)
      })

      test('a hold inside its loading window reports nothing', async ($, on) => {
        on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
        const d = await started($, on)
        d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
        await firstPrompt($, 'startup')
        await d.clock.advance(30_000)
        await endSession($, d)
        await d.clock.settle()
        expect(reports(d).filter(r => r.kind === 'hold')).toEqual([])
      })

      // an outage hold past the hold line is reported once it ends (`reportStepOf`), never open: the session's end is no end of that outage
      test('a hold past the hold line that was never reported open reports nothing', async ($, on) => {
        on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
        const d = await started($, on)
        d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
        await firstPrompt($, 'startup')
        await d.clock.advance(RETRY_WINDOW_MS + 1_000)
        expect(said(await tool($))).toMatch(/CRITICAL/)
        await endSession($, d)
        await d.clock.settle()
        expect(reports(d).filter(r => r.kind === 'hold')).toEqual([])
      })

      test('a /clear carries the open hold across and reports nothing', async ($, on) => {
        on('session.end', (_$: any, e: any) => ({ sessionId: e.sessionId }) as any)
        const d = await started($, on)
        await heldOutdated($, d)
        await endSession($, d, { reason: 'clear' })
        await d.clock.settle()
        expect(reports(d).filter(r => r.kind === 'hold')).toHaveLength(1)
      })
    })

    // the briefing slots of an after-compaction start read the dashboard: a read past the hook's deadline gives the start up before anything is counted told, so no delivery is reported that nobody saw
    test('a start whose briefing slots read past the deadline is owed, with nothing told or reported for it, and the next prompt tells it once', async ($, on) => {
      const d = await started($, on)
      d.world.reportReplies['GET /api/plan-sessions/me/owed-comments'] = { delayMs: 60 * MIN }
      const pending = firstPrompt($, 'compact')
      await d.clock.advance(CONTEXT_DEADLINE_MS + 1_000)
      await d.clock.settle()
      const first = await pending
      expect(first.context.join('\n')).toMatch(/loading/)
      expect(first.context.join('\n')).not.toContain(EVENT_TEXT('after_compaction'))
      await d.clock.settle()
      expect(deliveredReports(d, 'session.after_compaction')).toEqual([])
      delete d.world.reportReplies['GET /api/plan-sessions/me/owed-comments']
      await d.clock.advance(60 * MIN)
      expect(((await $.prompt.submit({ text: 'again' })).context ?? []).join('\n')).toContain(EVENT_TEXT('after_compaction'))
      await d.clock.settle()
      // CP-236: the role read recorded the compaction when it first answered; the retry named the same occurrence, and the plugin reports neither
      expect(deliveredReports(d, 'session.after_compaction')).toEqual([])
      expect(d.world.momentsRecorded.map(m => m.moment)).toEqual(['compaction'])
      expect(new Set(d.world.momentReads.map(m => m.moment_id)).size).toBe(1)
    })

    test('a stop never uses up the start texts a held main conversation is owed: the next prompt tells them', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.override = { status: 503, body: { error: 'dashboard_unreachable' } }
      await firstPrompt($, 'startup')
      await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
      d.world.bundle.override = undefined
      await d.clock.advance(MIN)
      await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
      const next = ((await $.prompt.submit({ text: 'again' })).context ?? []) as string[]
      expect(next.join('\n')).toContain(EVENT_TEXT('session_start'))
    })

    // a slot reads only the sources it names: a text with `agent_list` needs the engine's agent list, never the owed-comments read or `git status`
    test('a text naming agent_list reads neither the owed comments nor git status', async ($, on) => {
      const d = await started($, on)
      d.world.bundle.events['tool.after'] = bundleEvent('tool.after', ['Agents running: {{slot:agent_list}}'], { id: 410, slots: ['agent_list'], matcher: { tool_command: 'list' } })
      await firstPrompt($, 'startup')
      const reads = d.reports.length
      const runs = d.runCalls.length
      expect((((await $.tool.call({ tool: 'Bash', command: 'list' } as any)) as any).context ?? []).join('\n')).toContain('Agents running:')
      expect(d.reports.slice(reads).filter((r: any) => r.path === '/api/plan-sessions/me/owed-comments')).toEqual([])
      expect(d.runCalls.length).toBe(runs)
    })
  })
}
