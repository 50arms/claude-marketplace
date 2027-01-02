// The sizes of the texts only this machine can see: the repo's instruction files, which Claude Code loads from the checkout, and the plugin's own texts. 50 Arms lists the size of every text agents are
// sent, and holds neither of these, so the plugin reports their names and sizes at a session's start, never a text. Pure: register.tsx asks git and sends the report.

import { floorLines } from '../bundle/floor'
import { sha256Hex } from '../bundle/sha256'
import { stamp } from '../context/stamp'

export type InstructionFile = { name: string; chars: number; last_changed_at: string }
export type PluginText = { name: string; chars: number; content_hash: string }
export type Tip = { commit: string; at: string }

// The most entries of one list and the longest name 50 Arms takes
export const MAX_ENTRIES = 500
const MAX_NAME = 300

// The files as they stand on the default branch as last fetched, never the working folder, so a card's draft is not reported as the repo's text. A checkout that names no default branch fails this question.
export const TIP_QUESTION = ['git', 'log', '-1', '--format=%H %cI', 'refs/remotes/origin/HEAD', '--']
export const filesQuestion = (commit: string): string[] => ['git', '-c', 'core.quotePath=false', 'ls-tree', '-r', '--full-tree', commit, '--', 'CLAUDE.md', '.claude/rules']
export const textQuestion = (blob: string): string[] => ['git', 'cat-file', 'blob', blob]
export const changeQuestion = (commit: string, name: string): string[] => ['git', 'log', '-1', '--format=%cI', commit, '--', `:(top,literal)${name}`]

const utc = (time: string): string => new Date(time.trim()).toISOString()

export function tipOf(answer: string): Tip {
  const [commit, at] = answer.trim().split(' ')
  return { commit, at: utc(at) }
}

// `<mode> blob <id>\t<name>` a line. A link (mode 120000) holds a path and no text, and a name git has to escape cannot be asked for again: both are left out.
export function filesOf(answer: string): { blob: string; name: string }[] {
  const files = [...answer.matchAll(/^100\d{3} blob ([0-9a-f]+)\t([^"\r\n].*)$/gm)].map(([, blob, name]) => ({ blob, name }))
  return files.filter(f => f.name.length <= MAX_NAME).slice(0, MAX_ENTRIES)
}

// characters as code points, the count 50 Arms makes of its own texts
export const charsOf = (text: string): number => [...text].length

export const instructionFile = (name: string, text: string, changedAt: string): InstructionFile => ({ name, chars: charsOf(text), last_changed_at: utc(changedAt) })

// The prompt stamp at its widest: a new day's first stamp (the full date), with hours, minutes and seconds since the one before. Its times are made up, so its hash changes only when its wording does.
const HOUR = 3_600_000
const STAMPED_AT = Date.UTC(2026, 11, 31, 12, 0, 0)
const widestStamp = (): string => stamp(STAMPED_AT, 0, { at: STAMPED_AT - (24 * HOUR - 1_000), day: '20261230' }).line

// The texts of the plugin's own: the stamp and the floor lines, each with its slots unfilled. A floor line is listed once however many events it is told on.
export function pluginTexts(): PluginText[] {
  const texts = new Map([['prompt_stamp', widestStamp()], ...floorLines().map((l): [string, string] => [l.reason, l.text])])
  return [...texts].map(([name, text]) => ({ name, chars: charsOf(text), content_hash: sha256Hex(text) }))
}

// Whether one of the team's repos has the checkout's GitHub origin (`owner/name`; GitHub compares both without regard to case).
export const isConnected = (origin: string, repos: readonly { github_remote?: { owner: string; repo: string } | null }[]): boolean =>
  repos.some(r => r.github_remote != null && `${r.github_remote.owner}/${r.github_remote.repo}`.toLowerCase() === origin.toLowerCase())

export const textSizesItem = (repo: string, asOf: string, pluginVersion: string, files: readonly InstructionFile[]) => ({
  kind: 'text_sizes',
  repo,
  as_of: asOf,
  plugin_version: pluginVersion,
  instruction_files: files,
  plugin_texts: pluginTexts(),
})
