// CP-249 (DEC-5448 v2): which repos a session on this machine may move into, and where each one's checkout is. The desktop app moves a session into a folder with no person asked only when the person has trusted that
// folder (EV-827): the trust is the folder's own `hasTrustDialogAccepted` in the Claude config file (`~/.claude.json`, under `$CLAUDE_CONFIG_DIR` when that is set), checked again when the move is applied and in every permission
// mode. So the list is never written by hand: the plugin builds it from that trust record and the git checkouts it names, and writes it to `~/.config/danxbot/session-repos.json` as its output, for the dashboard to show
// read-only. The plugin itself never reads the file back: each check builds the list again. The pure part is here; the reads, the git calls and the write are in the hooks module.

import { sameFolder } from '../builder/worktree'

// The generated list, on the machine. Its shape (`SessionReposFile`) is what the dashboard reads: change it only with a new `schema`.
export const SESSION_REPOS_FILE = 'session-repos.json'
export const sessionReposPath = (home: string): string => `${home}/.config/danxbot/${SESSION_REPOS_FILE}`
export const SESSION_REPOS_SCHEMA = 1

// One repo a session may move into: its GitHub `owner/repo` (as the repo's checkout names it in its `origin`) and the absolute folder of that checkout, as the trust record spells it.
export type SessionRepo = { remote: string; folder: string }
// `generated_at`: when the plugin built it (ISO 8601). `trust_file`: the trust record it was built from. `repos`: sorted by remote, then folder; a remote may appear more than once when several trusted checkouts of it exist.
export type SessionReposFile = { schema: typeof SESSION_REPOS_SCHEMA; generated_at: string; trust_file: string; repos: SessionRepo[] }

// The Claude config file that holds the trust record: the one the desktop app reads (`$CLAUDE_CONFIG_DIR/.claude.json` when that is set, else `~/.claude.json`).
export const trustFilePath = (home: string, configDir: string | null | undefined): string => (typeof configDir === 'string' && configDir !== '' ? `${configDir}/.claude.json` : `${home}/.claude.json`)

// A local absolute folder a session can stand in: a drive path or a POSIX path. A network share (the app refuses one as a working folder) and a WSL or SSH key (`wsl:...`, `ssh:...`, another host's) are never one.
const isLocalFolder = (key: string) => /^[A-Za-z]:[\\/]/.test(key) || (key.startsWith('/') && !key.startsWith('//'))

// The folders the trust record trusts by their own entry. The app reads a folder's entry under the key as written and under its forward-slash form, trusted when either is, so the two spellings of one folder are one folder
// here too, kept as the first trusted spelling. An ancestor's trust is never counted: a repo checkout has its own `.claude` settings, and for such a folder the app asks for the folder's own entry (EV-827 · B2).
// No file (null) trusts nothing; a file that is not the record's JSON object fails loud, naming the file, never an empty list.
export function trustedFoldersOf(text: string | null, file: string): string[] {
  if (text === null) return []
  const bad = (why: string) => new Error(`bad_config: ${file} ${why}`)
  let parsed: any
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  } catch {
    throw bad('is not JSON')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw bad('is not an object')
  const projects = parsed.projects ?? {}
  if (projects === null || typeof projects !== 'object' || Array.isArray(projects)) throw bad('has a `projects` that is not an object')
  const trusted = new Map<string, string>()
  for (const [key, entry] of Object.entries(projects)) {
    if (!isLocalFolder(key) || (entry as any)?.hasTrustDialogAccepted !== true) continue
    const spelling = key.replace(/\\/g, '/')
    if (!trusted.has(spelling)) trusted.set(spelling, key)
  }
  return [...trusted.values()]
}

// The list from the checked folders: each trusted folder that is the main checkout of a GitHub repo. One entry per folder, sorted, so the same machine always writes the same list.
export function sessionReposOf(checked: readonly SessionRepo[]): SessionRepo[] {
  const repos: SessionRepo[] = []
  for (const repo of checked) if (!repos.some(r => sameFolder(r.folder, repo.folder))) repos.push(repo)
  return repos.sort((a, b) => a.remote.toLowerCase().localeCompare(b.remote.toLowerCase()) || a.folder.localeCompare(b.folder))
}

export const sessionReposText = (repos: readonly SessionRepo[], generatedAt: string, trustFile: string): string =>
  `${JSON.stringify({ schema: SESSION_REPOS_SCHEMA, generated_at: generatedAt, trust_file: trustFile, repos } satisfies SessionReposFile, null, 2)}\n`

// The trusted checkouts of a GitHub remote, matched as git hosts match a repo name: by letter, whatever the case
export const checkoutsOf = (repos: readonly SessionRepo[], remote: string): string[] => repos.filter(r => r.remote.toLowerCase() === remote.toLowerCase()).map(r => r.folder)
