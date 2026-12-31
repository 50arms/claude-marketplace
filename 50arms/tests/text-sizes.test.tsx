import "./run-tests-with-npm-test.generated"
// The sizes of the repo's instruction files and of the plugin's own texts, reported once to 50 Arms at a session's start.
import { describe, expect } from 'claude-code/testing'

import { dashboard, startSession, test } from './plan-kit'
import { reports } from './behavior-bundle-kit'
import { floorLines } from '../hooks/bundle/floor'
import { SUBAGENT_CONNECT_REFUSAL } from '../hooks/plan/subagent-connect'
import { connectedRepo, instructionFileSizes, lastCommits, uncommittedFiles } from '../hooks/reports/text-sizes'

const sizes = (d: any) => reports(d).filter(r => r.kind === 'text_sizes')
const REFUSED = { status: 400, body: { error: 'plugin_report_invalid', message_values: { index: 0, why: 'kind is not delivery, hold or report_failed' } } }

// git in a checkout at /work of acme/app, with one commit that changed both files
const git = (origin: string) => (argv: string[]) => {
  if (argv.includes('get-url')) return { stdout: `${origin}\n` }
  if (argv.includes('--show-toplevel')) return { stdout: '/work\n' }
  if (argv.includes('log')) return { stdout: '@2026-10-02T10:00:00+02:00\n\nCLAUDE.md\n.claude/rules/deep/a.md\n' }
  return { stdout: '' }
}

// a session started in that checkout, a file that cannot be read among its rules
async function startedIn($: any, on: any, { origin = 'git@github.com:acme/app.git', refusal, options }: { origin?: string; refusal?: typeof REFUSED; options?: Parameters<typeof dashboard>[1] } = {}) {
  on('classic.SessionStart', () => ({}) as any)
  const d = dashboard(on, options) as any
  d.world.repos = [{ name: 'the-app', github_remote: { owner: 'acme', repo: 'app' } }]
  d.world.processes.git = git(origin)
  d.world.files['/work/CLAUDE.md'] = 'héllo SECRET'
  d.world.files['/work/.claude/rules/deep/a.md'] = 'abc'
  d.world.files['/work/.claude/rules/locked.md'] = 'locked'
  d.world.fsReadDenial = (path: string) => (path.endsWith('locked.md') ? 'EACCES' : undefined)
  if (refusal !== undefined) d.world.reportReplies['POST /api/plan-sessions/me/behavior-events'] = refusal
  await startSession($, d, 'desktop')
  await d.clock.advance(5_000)
  await d.clock.settle()
  return d
}

describe('the text sizes a session start reports', () => {
  test('a session in a connected repo reports each readable instruction file once, by its name in the repo, and no text', async ($, on) => {
    const d = await startedIn($, on)
    expect(sizes(d)).toHaveLength(1)
    expect(sizes(d)[0].repo).toBe('the-app')
    expect(sizes(d)[0].texts.filter((t: any) => t.kind === 'instruction_file')).toEqual([
      { kind: 'instruction_file', name: 'CLAUDE.md', chars: 12, changed_at: '2026-10-02T08:00:00.000Z' },
      { kind: 'instruction_file', name: '.claude/rules/deep/a.md', chars: 3, changed_at: '2026-10-02T08:00:00.000Z' },
    ])
    expect(JSON.stringify(sizes(d)[0])).not.toMatch(/SECRET|\/work/)
  })

  test('the report lists the plugin\'s own texts, the floor lines and the others, each once and dated', async ($, on) => {
    const d = await startedIn($, on)
    const own = sizes(d)[0].texts.filter((t: any) => t.kind === 'plugin_text')
    const names = own.map((t: any) => t.name)
    expect(new Set(names).size).toBe(names.length)
    expect(floorLines().filter(l => !names.includes(l.reason))).toEqual([])
    expect(own.find((t: any) => t.name === 'sub_agent_connect_refused').chars).toBe([...SUBAGENT_CONNECT_REFUSAL].length)
    expect(own.filter((t: any) => !(t.chars > 0) || new Date(t.changed_at).toISOString() !== t.changed_at)).toEqual([])
  })

  test('a 50 Arms that does not know the report refuses it with nothing shown and nothing sent again', async ($, on) => {
    const d = await startedIn($, on, { refusal: REFUSED })
    await d.clock.advance(10 * 60_000)
    expect(sizes(d)).toHaveLength(1)
    expect(reports(d).filter(r => r.kind === 'report_failed' && r.reason.includes('text_sizes'))).toEqual([])
    expect(d.toasts.filter((t: string) => /text_sizes|instruction files/.test(t))).toEqual([])
  })

  test('a session in a repo 50 Arms does not have sends no report', async ($, on) => {
    const d = await startedIn($, on, { origin: 'git@github.com:acme/other.git' })
    expect(sizes(d)).toEqual([])
  })

  test('a session that is not signed in sends no report', async ($, on) => {
    const d = await startedIn($, on, { options: { signedOut: 'signed-out' } })
    expect(sizes(d)).toEqual([])
  })
})

describe('when a file was last changed', () => {
  test('a file\'s first line in the log is its last change, whatever its older commits', () => {
    const log = '@2026-10-02T10:00:00Z\n\nCLAUDE.md\n\n@2026-01-01T10:00:00Z\n\nCLAUDE.md\n.claude/rules/a.md\n'
    expect([...lastCommits(log)]).toEqual([['CLAUDE.md', '2026-10-02T10:00:00.000Z'], ['.claude/rules/a.md', '2026-01-01T10:00:00.000Z']])
  })

  test('a file that is not committed as it stands has the time it was written', () => {
    const uncommitted = uncommittedFiles(' M CLAUDE.md\n?? ".claude/rules/my rule.md"\nR  .claude/rules/a.md -> .claude/rules/b.md\n')
    expect([...uncommitted]).toEqual(['CLAUDE.md', '.claude/rules/my rule.md', '.claude/rules/b.md'])
    const file = { name: 'CLAUDE.md', chars: 1, modifiedMs: Date.UTC(2026, 10, 1) }
    const commits = new Map([['CLAUDE.md', '2026-01-01T00:00:00.000Z']])
    expect(instructionFileSizes([file], commits, uncommitted)[0].changed_at).toBe('2026-11-01T00:00:00.000Z')
    expect(instructionFileSizes([file], commits, new Set())[0].changed_at).toBe('2026-01-01T00:00:00.000Z')
  })

  test('a checkout is of the connected repo with the same GitHub address, whatever its case', () => {
    const rows = [{ name: 'none', github_remote: null }, { name: 'app', github_remote: { owner: 'Acme', repo: 'App' } }]
    expect(connectedRepo('acme/app', rows)).toBe('app')
    expect(connectedRepo('acme/app2', rows)).toBeNull()
  })
})
