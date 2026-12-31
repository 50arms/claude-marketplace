import type { HostKind } from './disk'

// Windows can leak security tokens: kernel memory (pool tag `Toke`) it takes when a program starts a child process shortly after real keyboard or
// mouse input, and gives back only at a restart. It mostly stops while the live ForegroundLockTimeout is 0, which Windows resets at every sign-in. The
// plugin looks at how much the tokens hold and tells the person once; it never changes the setting. Everything here is pure: `register.tsx` runs the process and keeps the record.

const GIB = 1024 ** 3
// about 80 times what a healthy machine holds (13 MB); a badly leaking machine passes it within about a day
export const TOKEN_LEAK_LIMIT_BYTES = GIB
// the worst leak adds about 0.3 GB in this time, so a more frequent look would learn little
export const TOKEN_LEAK_LOOK_EVERY_MS = 6 * 60 * 60_000
export const TOKEN_LEAK_READ_TIMEOUT_MS = 20_000
export const TOKEN_LEAK_KEY = 'tokenLeak'

const FAULT_MAX = 300

// `lookedAt`: when a session last began a look; `toldAt`: when a session took the message, null until one has
export type TokenLeakRecord = { lookedAt: number; toldAt: number | null }

export type TokenLeakReading = { ok: true; tokenBytes: number; lockTimeout: number } | { ok: false; reason: string }

// The one PowerShell program. It only reads: the bytes of the `Toke` entry in the kernel's pool tag list (NtQuerySystemInformation class 22: a count, then
// 40-byte entries from offset 8, with the paged bytes at 16 and the nonpaged ones at 32 of each) and the live ForegroundLockTimeout. It prints
// `tokenBytes=<n> lockTimeout=<n>` and exits 0, or throws (exit 1). It contains no double quote, so no argv quoting rule can change it.
const READ_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "if ([IntPtr]::Size -ne 8) { throw 'this PowerShell is not 64-bit' }",
  '$q = [char]34',
  "$sig = '[DllImport(' + $q + 'ntdll.dll' + $q + ')] public static extern int NtQuerySystemInformation(int c, IntPtr b, int l, ref int n); [DllImport(' + $q + 'user32.dll' + $q + ', SetLastError=true)] public static extern bool SystemParametersInfo(uint a, uint b, ref uint c, uint d);'",
  'Add-Type -Name TokenLeak -Namespace W -MemberDefinition $sig',
  '$size = 1MB; $need = 0; $status = -1073741820',
  // the list grows while it is read: -1073741820 (0xC0000004) says the buffer was too small
  'for ($try = 0; $try -lt 6 -and $status -eq -1073741820; $try++) { $buf = [Runtime.InteropServices.Marshal]::AllocHGlobal([int]$size); $status = [W.TokenLeak]::NtQuerySystemInformation(22, $buf, $size, [ref]$need); $size = [Math]::Max($size * 2, $need * 2) }',
  "if ($status -ne 0) { throw ('reading the pool tags failed with status ' + $status) }",
  '$count = [Runtime.InteropServices.Marshal]::ReadInt32($buf, 0); $bytes = $null',
  "$tag = [BitConverter]::ToInt32([Text.Encoding]::ASCII.GetBytes('Toke'), 0)",
  'for ($i = 0; $i -lt $count; $i++) { $at = 8 + 40 * $i; if ([Runtime.InteropServices.Marshal]::ReadInt32($buf, $at) -eq $tag) { $bytes = [Runtime.InteropServices.Marshal]::ReadInt64($buf, $at + 16) + [Runtime.InteropServices.Marshal]::ReadInt64($buf, $at + 32); break } }',
  "if ($null -eq $bytes) { throw 'the pool tags hold no Toke entry' }",
  '$timeout = [uint32]0',
  "if (-not [W.TokenLeak]::SystemParametersInfo(0x2000, 0, [ref]$timeout, 0)) { throw ('reading ForegroundLockTimeout failed with Win32 error ' + [Runtime.InteropServices.Marshal]::GetLastWin32Error()) }",
  "'tokenBytes=' + $bytes + ' lockTimeout=' + $timeout",
].join('; ')

// What the person can paste into a PowerShell window; a registry edit would not do, since Windows overwrites the value at sign-in. 3 is SPIF_UPDATEINIFILE | SPIF_SENDCHANGE.
export const LOCK_TIMEOUT_COMMAND = `Add-Type -Name Fg -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);'; [W.Fg]::SystemParametersInfo(0x2001, 0, [IntPtr]::Zero, 3)`

// Only a Windows host has the leak: a WSL session's processes are not the leaking ones.
export function tokenLeakArgv(kind: HostKind | null): string[] | null {
  if (kind !== 'windows') return null
  return ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', READ_SCRIPT]
}

// An answer that is not both figures is a failure with its reason, never "no leak".
export function parseTokenLeakAnswer(exitCode: number, stdout: string, stderr: string): TokenLeakReading {
  const out = stdout.trim()
  if (exitCode !== 0) return { ok: false, reason: stderr.trim() || out || `powershell.exe exited ${exitCode}` }
  const found = /^tokenBytes=(\d+) lockTimeout=(\d+)$/.exec(out)
  if (found === null) return { ok: false, reason: `unexpected answer ${JSON.stringify(out.slice(0, 100))}` }
  return { ok: true, tokenBytes: Number(found[1]), lockTimeout: Number(found[2]) }
}

// The stored record, or null when there is none (or it is of no known shape).
export function tokenLeakRecordOf(stored: unknown): TokenLeakRecord | null {
  const { lookedAt, toldAt } = (stored ?? {}) as Partial<TokenLeakRecord>
  if (typeof lookedAt !== 'number') return null
  return { lookedAt, toldAt: typeof toldAt === 'number' ? toldAt : null }
}

// Whether a person can read this session's conversation: it is drawn somewhere, or the desktop app hosts it (nobody need be viewing it now). A headless run
// has no surface, but one started from a desktop session's shell inherits the desktop's marker, and CLAUDE_CODE_CHILD_SESSION (`isChild`) tells it apart.
export const sessionHasReader = (s: { surfaces: readonly string[]; isDesktopHosted: boolean; isChild: boolean }): boolean =>
  s.surfaces.length > 0 || (s.isDesktopHosted && !s.isChild)

export const tokenLeakLookDue = (record: TokenLeakRecord | null, now: number): boolean =>
  record === null || (record.toldAt === null && now - record.lookedAt >= TOKEN_LEAK_LOOK_EVERY_MS)

// What the session's agent is to tell the person.
export function tokenLeakNotice(tokenBytes: number, lockTimeout: number): string {
  const lines = [
    `Windows on this computer is leaking memory. Its kernel holds ${(tokenBytes / GIB).toFixed(1)} GB of security tokens that it does not free; a healthy computer holds about 13 MB. This is a bug in Windows, and the computer slows down as it grows.`,
    'Tell the person this now, in your reply and in plain words, with what they can do: 50 Arms says it only this once. Run no command and change no setting for it yourself; the person decides.',
    '- A restart of the computer frees the memory.',
  ]
  if (lockTimeout === 0) return [...lines, "- Windows' ForegroundLockTimeout, the setting that mostly stops this leak, is already 0, so the restart is all there is to do."].join('\n')
  return [
    ...lines,
    `- Setting Windows' ForegroundLockTimeout to 0 mostly stops the leak. They can paste this into a PowerShell window; it prints True when it worked:\n\n${LOCK_TIMEOUT_COMMAND}\n`,
    '- Windows resets that setting at every sign-in, so the command has to be run again after each one.',
    '- The side effect: while it is 0, any app can take the keyboard while they type.',
  ].join('\n')
}

// The agent's one line for a look that failed.
export function tokenLeakFault(reason: string): string {
  const why = reason.replace(/\s+/g, ' ').trim().slice(0, FAULT_MAX)
  return `50 Arms could not check this Windows computer for the security-token memory leak (${why || 'no error text'}), so whether it leaks is unknown. It looks again at a session start in 6 hours or more. Tell the person once; do not retry.`
}
