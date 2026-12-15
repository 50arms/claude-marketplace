import "./run-tests-with-npm-test.generated"
// CP-336: the desktop app never applies a folder move a plugin asks for, so the queue offers a ready session only the cards of the repo it stands in. A ready session that takes a queue card works it where it stands:
// the plugin asks the app for no folder change, gives nothing back and clears nothing, even on a machine where another checkout of the card's repo is trusted.
import { describe, expect } from 'claude-code/testing'

import { test, dashboard, startSession, HOME_DIR, SESSION_ID } from './plan-kit'

const CARD = 'PL-3'
const APP = '/work/app'
const PLUGINS = '/work/plugins'
const ORIGINS: Record<string, string> = { [APP]: 'git@github.com:acme/app.git', [PLUGINS]: 'git@github.com:acme/plugins.git' }
const CONNECT = 'mcp__plugin_50arms_platform__session_connect'
// the desktop app's own folder-change tool
const CHANGE_DIRECTORY = 'mcp__ccd_directory__change_directory'
const AGENT = { id: 6, name: 'Tendai', avatar_url: null }
const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'completed' }

describe('a ready session takes a queue card', () => {
  test('a queue card of another repo is worked where the session stands: no folder change is asked, nothing is given back or cleared, and no list of movable repos is written', async ($, on) => {
    on('turn.complete', () => ({ text: 'done' }) as any)
    on('classic.SessionStart', () => ({}) as any)
    const d = dashboard(on, { connected: false, stateSteps: true })
    on('tool.call', { tool: CONNECT }, (_$: any, e: any) => {
      const text = JSON.stringify({ ok: true, status: 200, body: { session: { cardId: e.target }, card: { id: e.target, title: 'The whole card text' } } })
      return { result: [{ type: 'text', text }], text } as any
    })
    const moves: string[] = []
    on('tool.call', { tool: CHANGE_DIRECTORY }, (_$: any, e: any) => {
      moves.push(e.path)
      d.world.cwd = e.path
      d.world.root = e.path
      return { result: {}, text: `Moving the session to ${e.path}` } as any
    })
    // the session stands in the app's checkout, and the machine trusts a checkout of the card's repo as well
    d.world.agent = AGENT
    d.world.readyMark = 'app'
    d.world.cwd = APP
    d.world.root = APP
    d.world.boards = { 9: { repo_name: 'plugins' }, 8: { repo_name: 'app' } }
    d.world.cardBoards = { [CARD]: 9 }
    d.world.repos = [
      { name: 'plugins', github_remote: { owner: 'acme', repo: 'plugins' } },
      { name: 'app', github_remote: { owner: 'acme', repo: 'app' } },
    ]
    d.world.processes['git'] = (argv: string[], cwd = '') => {
      const folder = Object.keys(ORIGINS).find(f => cwd === f || cwd.startsWith(`${f}/`)) ?? APP
      if (argv[1] === 'rev-parse') return { stdout: `${folder}/.git\n${folder}/.git\n${folder}\nmain\n` }
      return { stdout: `${ORIGINS[folder]}\n` }
    }
    d.world.files[`${HOME_DIR}/.claude.json`] = JSON.stringify({ projects: { [APP]: { hasTrustDialogAccepted: true }, [PLUGINS]: { hasTrustDialogAccepted: true } } })
    for (const folder of [APP, PLUGINS]) d.world.files[`${folder}/.claude/settings.json`] = '{}'
    d.setEnv('CLAUDE_CODE_HOST_SESSION_ID', 'local_queue-card-test')
    await startSession($, d, 'desktop')
    await $.classic.SessionStart({ source: 'startup', cwd: '/work', session_id: SESSION_ID, transcript_path: '/work/main.jsonl' } as any)
    await d.clock.settle()

    // the queue hands the session the card, and the model takes it with its own connect
    d.world.readyMark = null
    d.world.card = { id: CARD, title: 'The card' }
    d.world.cards.push({ id: CARD, title: 'The card', problems: [] } as any)
    d.world.cardStatus[CARD] = 'In Progress'
    d.world.readyLoop = { repo: 'app', job: { kind: 'card', id: CARD }, ended: false }
    const answer: any = await $.tool.call({ tool: CONNECT, target: CARD } as any)
    expect(JSON.parse(answer.text).body.card.title).toBe('The whole card text')
    await $.turn.complete(TURN)
    await d.clock.settle()
    await d.clock.advance(120_000)

    expect(moves).toEqual([])
    expect(d.api.filter((a: any) => a.method === 'DELETE' && a.path === '/api/plan-sessions/me/connect')).toEqual([])
    expect(d.clearRuns).toEqual([])
    expect(d.world.files[`${HOME_DIR}/.config/danxbot/session-repos.json`]).toBeUndefined()
  })
})
