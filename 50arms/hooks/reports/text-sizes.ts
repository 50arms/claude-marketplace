// The sizes of the texts only this machine can see: the repo's instruction files, which Claude Code loads from the checkout, and the plugin's own texts. 50 Arms lists the size of every text agents are
// sent, and holds neither of these, so the plugin reports their names and sizes at a session's start, never a text. Pure: register.tsx reads the files and asks git.

export type TextSize = { kind: 'instruction_file' | 'plugin_text'; name: string; chars: number; changed_at: string }

export const ROOT_FILE = 'CLAUDE.md'
export const RULES_FOLDER = '.claude/rules'

const PATHS = ['--', ROOT_FILE, RULES_FOLDER]
// git answers a name with other than ASCII letters as an escaped one unless told not to
const GIT = ['git', '-c', 'core.quotePath=false']
export const CHANGES_QUESTION = [...GIT, 'log', '--format=@%cI', '--name-only', ...PATHS]
export const UNCOMMITTED_QUESTION = [...GIT, 'status', '--porcelain=v1', '--untracked-files=all', ...PATHS]

// characters as a reader counts them, the count 50 Arms' own texts carry
export const charsOf = (text: string): number => [...text].length

// When each file last changed in a commit, from `CHANGES_QUESTION`'s answer: newest commit first, so a file's first line is its last change.
export function lastCommits(log: string): Map<string, string> {
  const changed = new Map<string, string>()
  let at = ''
  for (const line of log.split(/\r?\n/)) {
    if (line.startsWith('@')) at = new Date(line.slice(1)).toISOString()
    else if (line !== '' && !changed.has(line)) changed.set(line, at)
  }
  return changed
}

// The files whose text on disk is not the committed one, from `UNCOMMITTED_QUESTION`'s answer (`XY name`, or `XY old -> name`; a name with a space is quoted).
export function uncommittedFiles(status: string): Set<string> {
  const names = status.split(/\r?\n/).filter(line => line !== '').map(line => line.slice(3).split(' -> ').at(-1) as string)
  return new Set(names.map(name => name.replace(/^"(.*)"$/, '$1')))
}

export type MeasuredFile = { name: string; chars: number; modifiedMs: number }

// A file's last change is its last commit; one that is not committed as it stands has only the time it was written. A fresh worktree writes every file anew, so that time alone would call each one new.
export function instructionFileSizes(files: readonly MeasuredFile[], commits: ReadonlyMap<string, string>, uncommitted: ReadonlySet<string>): TextSize[] {
  return files.map(({ name, chars, modifiedMs }) => ({
    kind: 'instruction_file',
    name,
    chars,
    changed_at: (uncommitted.has(name) ? undefined : commits.get(name)) ?? new Date(modifiedMs).toISOString(),
  }))
}

export type RepoRow = { name: string; github_remote?: { owner: string; repo: string } | null }

// The repo 50 Arms has for a checkout's GitHub origin (`owner/repo`; GitHub compares both without regard to case), or null: the checkout is of no connected repo.
export function connectedRepo(origin: string, rows: readonly RepoRow[]): string | null {
  const same = (r: RepoRow): boolean => r.github_remote != null && `${r.github_remote.owner}/${r.github_remote.repo}`.toLowerCase() === origin.toLowerCase()
  return rows.find(same)?.name ?? null
}

export const textSizesItem = (repo: string, pluginVersion: string, measuredAt: string, texts: readonly TextSize[]) => ({ kind: 'text_sizes', repo, plugin_version: pluginVersion, measured_at: measuredAt, texts })
