import "./run-tests-with-npm-test.generated"
// CP-445: a session start on Windows looks for the security-token memory leak through one PowerShell read (hooks/context/token-leak.ts) and tells the person once.
// The kit fakes the process: its answer by program, every run in `runCalls`, every prompt that woke the session in `woken`, every appended row in `relay.told`.
import { describe, expect } from 'claude-code/testing'

import { TOKEN_LEAK_CLAIM_SETTLES_MS, parseTokenLeakAnswer } from '../hooks/context/token-leak'
import { test, SURFACES, dashboard, startSession, woken, type ProcessAnswer } from './plan-kit'

const GIB = 1024 ** 3
const HOUR = 60 * 60_000
const WINDOWS = { SystemDrive: 'C:', USERPROFILE: 'C:\\Users\\dev' }
const DEFAULT_TIMEOUT = 2147483647
const answer = (tokenBytes: number, lockTimeout = DEFAULT_TIMEOUT): ProcessAnswer => ({ stdout: `tokenBytes=${tokenBytes} lockTimeout=${lockTimeout}\r\n` })

const reads = (d: any): string[][] => d.runCalls.filter((argv: string[]) => argv[0] === 'powershell.exe' && argv.join(' ').includes('NtQuerySystemInformation'))
const leakPrompts = (d: any): string[] => woken(d).filter(text => text.includes('security tokens'))
const faults = (d: any): string[] => d.relay.told.filter((text: string) => text.includes('security-token memory leak'))

function windowsHost(on: any, given: ProcessAnswer | (() => Promise<ProcessAnswer>), options: Record<string, unknown> = {}) {
  on('classic.SessionStart', () => ({}) as any)
  const d = dashboard(on, { connected: false, env: WINDOWS, ...options })
  d.world.processes['powershell.exe'] = given
  return d
}

// the session start's look, past the wait for the claims of sessions that started with it
const looked = (d: any) => d.clock.advance(TOKEN_LEAK_CLAIM_SETTLES_MS)

// another session start on the same store, `ms` later
async function startLater($: any, d: any, surface: string, ms: number) {
  d.suspend(ms)
  await startSession($, d, surface)
  await looked(d)
}

async function startHeadless($: any, d: any) {
  await $.session.start({ cwd: '/work', surface: null, isInteractive: false })
  await looked(d)
}

describe('the token leak read, pure part', () => {
  test('a complete answer gives the token bytes and the timeout', () => {
    expect(parseTokenLeakAnswer(0, 'tokenBytes=12535040 lockTimeout=0\r\n', '')).toEqual({ ok: true, tokenBytes: 12535040, lockTimeout: 0 })
  })

  test('a non-zero exit is a failure that names its error', () => {
    expect(parseTokenLeakAnswer(1, '', 'the pool tags hold no Toke entry')).toEqual({ ok: false, reason: 'the pool tags hold no Toke entry' })
    expect(parseTokenLeakAnswer(1, '', '')).toEqual({ ok: false, reason: 'powershell.exe exited 1' })
  })

  test('an answer without both figures as numbers is a failure, never zero bytes', () => {
    for (const out of ['', 'hello', 'tokenBytes=5', 'lockTimeout=0', 'tokenBytes= lockTimeout=0', 'tokenBytes=many lockTimeout=0']) {
      expect(parseTokenLeakAnswer(0, out, '')).toEqual({ ok: false, reason: `unexpected answer ${JSON.stringify(out)}` })
    }
  })
})

for (const surface of SURFACES) {
  describe(`the token leak look on ${surface}`, () => {
    async function started($: any, on: any, given: ProcessAnswer) {
      const d = windowsHost(on, given)
      await startSession($, d, surface)
      await looked(d)
      return d
    }

    test('over the limit, one prompt gives the memory held, the restart, the command, its repeat and its side effect', async ($, on) => {
      const d = await started($, on, answer(2 * GIB))
      const prompts = leakPrompts(d)
      expect(prompts).toHaveLength(1)
      expect(prompts[0]).toContain('2.0 GB')
      expect(prompts[0]).toMatch(/restart/i)
      expect(prompts[0]).toContain('ForegroundLockTimeout')
      expect(prompts[0]).toContain('SystemParametersInfo(0x2001, 0,')
      expect(prompts[0]).toMatch(/every sign-in/)
      expect(prompts[0]).toMatch(/any app can take the keyboard/)
    })

    test('with the setting already 0, the prompt suggests the restart and no command', async ($, on) => {
      const d = await started($, on, answer(2 * GIB, 0))
      const prompts = leakPrompts(d)
      expect(prompts).toHaveLength(1)
      expect(prompts[0]).toContain('2.0 GB')
      expect(prompts[0]).toMatch(/restart/i)
      expect(prompts[0]).not.toContain('0x2001')
    })

    test('under the limit nothing is said, and a later look over it still tells', async ($, on) => {
      const d = await started($, on, answer(13_000_000))
      d.world.processes['powershell.exe'] = answer(900_000_000)
      await startLater($, d, surface, 7 * HOUR)
      expect(reads(d)).toHaveLength(2)
      expect(leakPrompts(d)).toEqual([])
      d.world.processes['powershell.exe'] = answer(1_200_000_000)
      await startLater($, d, surface, 7 * HOUR)
      expect(leakPrompts(d)).toHaveLength(1)
    })

    test('once the session took the prompt, no later session start looks or tells again', async ($, on) => {
      const d = await started($, on, answer(2 * GIB))
      await startLater($, d, surface, 7 * HOUR)
      expect(reads(d)).toHaveLength(1)
      expect(leakPrompts(d)).toHaveLength(1)
    })

    test('a prompt the session refused is a toast, and the next look tells it again', async ($, on) => {
      const d = windowsHost(on, answer(2 * GIB))
      d.relay.dropPrompts('refused by a hook')
      await startSession($, d, surface)
      await looked(d)
      expect(leakPrompts(d)).toEqual([])
      expect(d.toasts.filter((t: string) => t.includes('Could not tell the model') && t.includes('2.0 GB'))).toHaveLength(1)
      d.relay.acceptPrompts()
      await startLater($, d, surface, 7 * HOUR)
      expect(reads(d)).toHaveLength(2)
      expect(leakPrompts(d)).toHaveLength(1)
    })

    test('one look every 6 hours over all sessions', async ($, on) => {
      const d = await started($, on, answer(13_000_000))
      await startLater($, d, surface, 5 * HOUR)
      expect(reads(d)).toHaveLength(1)
      await startLater($, d, surface, 2 * HOUR)
      expect(reads(d)).toHaveLength(2)
    })

    test('of two sessions that both find the look due while the store file is locked, one looks and tells', async ($, on) => {
      const d = windowsHost(on, answer(2 * GIB))
      const unlock = d.relay.lockStore()
      await startSession($, d, surface)
      d.world.sessionId = 'sess-second'
      await startSession($, d, surface)
      unlock()
      await looked(d)
      await looked(d)
      expect(reads(d)).toHaveLength(1)
      expect(leakPrompts(d)).toHaveLength(1)
      await startLater($, d, surface, 7 * HOUR)
      expect(reads(d)).toHaveLength(1)
    })

    // a session whose first read waits for `release`
    async function readHeld($: any, on: any) {
      let release!: (a: ProcessAnswer) => void
      const held = new Promise<ProcessAnswer>(resolve => (release = resolve))
      const d = windowsHost(on, () => held)
      await startSession($, d, surface)
      await looked(d)
      expect(reads(d)).toHaveLength(1)
      return { d, finish: async () => { release(answer(13_000_000)); await d.clock.settle() } }
    }

    test('a started session takes a prompt while the read is unanswered', async ($, on) => {
      const { finish } = await readHeld($, on)
      expect((await $.prompt.submit({ text: 'hello' })).text).toBe('hello')
      await finish()
    })

    test('a second session start while the first read is unanswered starts no second read', async ($, on) => {
      const { d, finish } = await readHeld($, on)
      await startSession($, d, surface)
      await looked(d)
      expect(reads(d)).toHaveLength(1)
      await finish()
    })

    const FAILED_READS: [string, ProcessAnswer, string][] = [
      ['a read the host refuses', { stdout: '', throws: 'timed out after 20000 ms' }, 'timed out after 20000 ms'],
      ['a read that exits non-zero', { exitCode: 1, stdout: '', stderr: 'no Toke entry' }, 'no Toke entry'],
    ]
    for (const [what, given, reason] of FAILED_READS) {
      test(`${what} is told to the session agent once, with its reason`, async ($, on) => {
        const d = await started($, on, given)
        expect(faults(d)).toHaveLength(1)
        expect(faults(d)[0]).toContain(reason)
      })

      test(`${what} sends 50 Arms none of its error text`, async ($, on) => {
        const d = await started($, on, given)
        expect(faults(d)).toHaveLength(1)
        expect(JSON.stringify(d.calls)).not.toContain(reason)
      })
    }

    test('a failed read is neither tried nor told again within 6 hours', async ($, on) => {
      const d = await started($, on, FAILED_READS[1][1])
      await startLater($, d, surface, 1 * HOUR)
      expect(reads(d)).toHaveLength(1)
      expect(faults(d)).toHaveLength(1)
    })

    test('a failed read does not count as told: a later read over the limit tells', async ($, on) => {
      const d = await started($, on, FAILED_READS[1][1])
      expect(leakPrompts(d)).toEqual([])
      d.world.processes['powershell.exe'] = answer(2 * GIB)
      await startLater($, d, surface, 7 * HOUR)
      expect(leakPrompts(d)).toHaveLength(1)
    })

    test('no process the plugin starts sets the timeout, writes the registry or asks for elevation', async ($, on) => {
      const d = await started($, on, answer(2 * GIB))
      expect(leakPrompts(d)).toHaveLength(1)
      for (const argv of d.runCalls) expect(argv.join(' ')).not.toMatch(/0x2001|Set-ItemProperty|reg(\.exe)? add|RunAs/i)
    })

    for (const [host, env] of [['WSL', { WSL_DISTRO_NAME: 'Ubuntu', SystemDrive: 'C:' }], ['macOS or Linux', {}]] as const) {
      test(`on ${host} no read runs`, async ($, on) => {
        const d = windowsHost(on, answer(2 * GIB), { env })
        await startSession($, d, surface)
        await looked(d)
        expect(reads(d)).toEqual([])
      })
    }
  })
}

describe('which sessions look for the token leak', () => {
  test('a headless run does not look and leaves the look to the next session a person can read', async ($, on) => {
    const d = windowsHost(on, answer(2 * GIB), { entrypoint: 'sdk-cli' })
    await startHeadless($, d)
    expect(reads(d)).toEqual([])
    await startSession($, d, 'terminal')
    await looked(d)
    expect(reads(d)).toHaveLength(1)
  })

  test('a headless run started from a desktop session does not look, though it inherits the desktop entrypoint', async ($, on) => {
    const d = windowsHost(on, answer(2 * GIB), { entrypoint: 'claude-desktop', env: { ...WINDOWS, CLAUDE_CODE_CHILD_SESSION: '1' } })
    await startHeadless($, d)
    expect(reads(d)).toEqual([])
  })

  test('a desktop session nobody is viewing looks', async ($, on) => {
    const d = windowsHost(on, answer(2 * GIB), { entrypoint: 'claude-desktop' })
    await startHeadless($, d)
    expect(reads(d)).toHaveLength(1)
  })
})
