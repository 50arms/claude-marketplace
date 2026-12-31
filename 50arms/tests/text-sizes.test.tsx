import "./run-tests-with-npm-test.generated"
// The sizes of the repo's instruction files and of the plugin's own texts, reported to 50 Arms once at a session's start in the shape both sides agreed.
import { describe, expect } from 'claude-code/testing'

import { dashboard, startSession, test } from './plan-kit'
import { reports } from './behavior-bundle-kit'
import { floorLines } from '../hooks/bundle/floor'
import { sha256Hex } from '../hooks/bundle/sha256'
import { filesOf, isConnected } from '../hooks/reports/text-sizes'

const sizes = (d: any) => reports(d).filter(r => r.kind === 'text_sizes')
const ROUTE = 'POST /api/plan-sessions/me/behavior-events'

const FILES = [
  '100644 blob aaa1\t.claude/rules/deep/a.md',
  '100644 blob bbb2\t.claude/rules/broken.md',
  '120000 blob ccc3\t.claude/rules/link.md',
  '100644 blob ddd4\tCLAUDE.md',
].join('\n')
const TEXTS: Record<string, string> = { aaa1: 'abc', ddd4: 'h\u{1F600}llo SECRET' }

// git in a checkout whose default branch, as last fetched, stands at `c0ffee`
const git = (origin: string, hasDefaultBranch: boolean) => (argv: string[]) => {
  const last = argv.at(-1) as string
  if (argv.includes('get-url')) return { stdout: `${origin}\n` }
  if (argv.includes('refs/remotes/origin/HEAD')) return hasDefaultBranch ? { stdout: 'c0ffee 2026-12-30T22:00:00-07:00\n' } : { stdout: '', exitCode: 128 }
  if (argv.includes('ls-tree') && argv.includes('c0ffee')) return { stdout: `${FILES}\n` }
  if (argv.includes('cat-file')) return TEXTS[last] === undefined ? { stdout: '', exitCode: 128 } : { stdout: TEXTS[last] }
  if (argv.includes('log') && argv.includes('c0ffee')) return { stdout: last.endsWith('CLAUDE.md') ? '2026-10-02T10:00:00+02:00\n' : '2026-01-05T10:00:00Z\n' }
  return { stdout: '' }
}

type Case = { origin?: string; hasDefaultBranch?: boolean; refusal?: unknown; options?: Parameters<typeof dashboard>[1] }

async function startedIn($: any, on: any, { origin = 'git@github.com:acme/app.git', hasDefaultBranch = true, refusal, options }: Case = {}) {
  on('classic.SessionStart', () => ({}) as any)
  const d = dashboard(on, options) as any
  d.world.repos = [{ name: 'the-app', github_remote: { owner: 'acme', repo: 'app' } }]
  d.world.processes.git = git(origin, hasDefaultBranch)
  if (refusal !== undefined) d.world.reportReplies[ROUTE] = refusal
  await startSession($, d, 'desktop')
  await d.clock.advance(5_000)
  await d.clock.settle()
  return d
}

describe('the text sizes a session start reports', () => {
  test('a session in a connected repo reports, once, the readable instruction files of the default branch and no text of them', async ($, on) => {
    const d = await startedIn($, on)
    expect(sizes(d)).toHaveLength(1)
    const { plugin_texts, plugin_version, ...rest } = sizes(d)[0]
    expect(rest).toEqual({
      kind: 'text_sizes',
      repo: 'acme/app',
      as_of: '2026-12-31T05:00:00.000Z',
      instruction_files: [
        { name: '.claude/rules/deep/a.md', chars: 3, last_changed_at: '2026-01-05T10:00:00.000Z' },
        { name: 'CLAUDE.md', chars: 12, last_changed_at: '2026-10-02T08:00:00.000Z' },
      ],
    })
    expect(JSON.stringify(sizes(d))).not.toContain('SECRET')
  })

  test('the report lists the prompt stamp and each floor line once, with the hash of its words', async ($, on) => {
    const texts = sizes(await startedIn($, on))[0].plugin_texts
    const reasons = new Set(floorLines().map(l => l.reason))
    expect(texts.map((t: any) => t.name).sort()).toEqual(['prompt_stamp', ...reasons].sort())
    expect(texts.find((t: any) => t.name === 'prompt_stamp')).toEqual({ name: 'prompt_stamp', chars: 39, content_hash: sha256Hex('12/31/2026 12:00:00 +00:00 +23h 59m 59s') })
    const line = floorLines()[0]
    expect(texts.find((t: any) => t.name === line.reason).content_hash).toBe(sha256Hex(line.text))
  })

  test('a refused report is sent once and shown to nobody', async ($, on) => {
    const d = await startedIn($, on, { refusal: { status: 400, body: { error: 'plugin_report_invalid' } } })
    await d.clock.advance(10 * 60_000)
    expect(sizes(d)).toHaveLength(1)
    expect(reports(d).filter(r => r.kind === 'report_failed' && r.reason.includes('text_sizes'))).toEqual([])
    expect(d.toasts.filter((t: string) => t.includes('text_sizes') || t.includes('text sizes'))).toEqual([])
  })

  for (const [what, options] of [
    ['in a repo the team has not connected', { origin: 'git@github.com:acme/other.git' }],
    ['in a checkout that names no default branch', { hasDefaultBranch: false }],
    ['that is not signed in', { options: { signedOut: 'signed-out' } }],
  ] as [string, Case][]) {
    test(`a session ${what} sends no report`, async ($, on) => {
      expect(sizes(await startedIn($, on, options))).toEqual([])
    })
  }
})

describe('reading git\'s answers', () => {
  test('a name longer than 50 Arms takes is left out, and at most 500 files are listed', () => {
    const many = Array.from({ length: 501 }, (_, i) => `100644 blob a${i}\t.claude/rules/${i}.md`)
    expect(filesOf([`100644 blob ff\t.claude/rules/${'x'.repeat(300)}`, ...many].join('\n')).map(f => f.name)).toEqual(many.slice(0, 500).map(l => l.split('\t')[1]))
  })

  test('a checkout is of a connected repo by its GitHub address, whatever the case', () => {
    const repos = [{ github_remote: null }, { github_remote: { owner: 'Acme', repo: 'App' } }]
    expect(isConnected('acme/app', repos)).toBe(true)
    expect(isConnected('acme/app2', repos)).toBe(false)
  })
})
