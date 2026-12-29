import "./run-tests-with-npm-test.generated"
// `/50arms connect`: the plugin connects the computer itself. The secret it makes, the one-time code in the command 50 Arms answers and Docker's error text never leave $.state and
// the started program's arguments.
import { describe, expect } from 'claude-code/testing'

import { test, DASHBOARD_URL, dashboard, engineClears, answerEngineClear, holdAgent, sha256Hex, startSession } from './plan-kit'

const MACHINE_SECRET = 'm'.repeat(64)
const CODE = 'CODE-abc123'
const COMMAND = `docker run -d --name 50arms-abcdefgh --restart always ghcr.io/50arms/client:1 https://app.example.test ${CODE}`
const SECRET_FILE = `/home/u/.config/danxbot/machine-secrets/${sha256Hex(DASHBOARD_URL).slice(0, 12)}.json`
const ASK = '/api/computer-requests'
const CLAIM = '/api/computer-requests/claim'
const FAILURE = '/api/computer-requests/failure'
const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const MACHINE = (signedIn: boolean | null) => ({ id: 'm1', name: 'maya', url: 'https://app.example.test/settings/agents/machines/m1', client: { signed_in: signedIn } })
const SECRET_PATTERN = /^[A-Za-z0-9_-]{48}$/

const connect = async ($: any, args = 'connect') => ((await $.command.run({ command: '50arms', args })) as { text: string }).text
const texts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' ')
const posts = (d: any, path: string) => d.api.filter((a: any) => a.method === 'POST' && a.path === path)
const docker = (d: any) => d.runCalls.filter((c: string[]) => /docker(\.exe)?$/.test(c[0]!))

async function ready($: any, on: any, options: any = {}) {
  const d = dashboard(on, { ...options, env: { DANXBOT_DASHBOARD_URL: DASHBOARD_URL, COMPUTERNAME: 'maya', ...(options.env ?? {}) } })
  d.world.files[SECRET_FILE] = JSON.stringify({ schemaVersion: 1, dashboardUrl: DASHBOARD_URL, secret: MACHINE_SECRET, createdAt: '2026-10-01T00:00:00.000Z' })
  d.world.processes.docker = { stdout: '29.1.1\n' }
  d.world.readyMark = 'danxbot'
  await startSession($, d, 'desktop')
  await holdAgent($, d)
  return d
}
const band = ($: any) => $.ui.mount({ plugin: '50arms', surface: 'desktop', ...BAND })
const tick = async (d: any, ms = 3_000) => {
  await d.clock.advance(ms)
  await d.clock.settle()
}

describe('the request and the start', () => {
  test('connect asks once with Docker looked at first, claims with the secret alone and runs the confirmed command once, with no shell', async ($, on) => {
    const d = await ready($, on)
    const reply = await connect($)
    expect(reply).toContain('https://app.example.test/connect/computer/abc')
    expect(docker(d)).toEqual([['docker', 'version', '--format', '{{.Server.Version}}']])
    expect(posts(d, ASK)).toHaveLength(1)
    const ask = posts(d, ASK)[0].body
    expect(ask.secret).toMatch(SECRET_PATTERN)
    expect(ask).toMatchObject({ machine_secret: MACHINE_SECRET, computer_name: 'maya', docker_version: '29.1.1', repo: 'danxbot' })
    expect(ask.system.length).toBeGreaterThan(0)
    await tick(d)
    expect(posts(d, CLAIM).at(-1).body).toEqual({ secret: ask.secret })
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    await tick(d)
    expect(d.spawns).toEqual([COMMAND.split(' ')])
    expect(d.calls.filter((c: any) => c.server === 'Claude_Browser')).toEqual([])
  })

  test('any other argument, or none, answers how to use it and asks nothing', async ($, on) => {
    const d = await ready($, on)
    for (const args of ['', 'disconnect']) expect(await connect($, args)).toContain('/50arms connect')
    expect(posts(d, ASK)).toHaveLength(0)
    expect(docker(d)).toEqual([])
  })

  test('a missing or unusable machine secret file is told, asks nothing and writes no file', async ($, on) => {
    const d = await ready($, on)
    delete d.world.files[SECRET_FILE]
    expect(await connect($)).toContain('cannot be used')
    d.world.files[SECRET_FILE] = '{"schemaVersion":2}'
    expect(await connect($)).toContain('cannot be used')
    expect(posts(d, ASK)).toHaveLength(0)
    expect(d.world.files[SECRET_FILE]).toBe('{"schemaVersion":2}')
  })

  test('on Windows the secret is read below USERPROFILE although HOME is set', async ($, on) => {
    const d = await ready($, on, { env: { SystemDrive: 'C:', USERPROFILE: '/Users/u' } })
    d.world.files[SECRET_FILE.replace('/home/u', '/Users/u')] = d.world.files[SECRET_FILE]!.replace(MACHINE_SECRET, 'w'.repeat(64))
    await connect($)
    expect(posts(d, ASK)[0].body.machine_secret).toBe('w'.repeat(64))
  })
})

describe('who may ask', () => {
  test('a signed-out session is told why; no docker look, no request, nothing in the band', async ($, on) => {
    const d = dashboard(on, { signedOut: 'signed-out' })
    await startSession($, d, 'desktop')
    expect(await connect($)).toContain('not signed in')
    expect(docker(d)).toEqual([])
    expect(posts(d, ASK)).toHaveLength(0)
    expect(await (await band($)).find({ key: 'computer-words' })).toBeUndefined()
  })

  test('a session with no team agent is told why and asks nothing', async ($, on) => {
    const d = dashboard(on)
    await startSession($, d, 'desktop')
    expect(await connect($)).toContain('no team agent')
    expect(docker(d)).toEqual([])
    expect(posts(d, ASK)).toHaveLength(0)
  })

  test('a team without the workers feature is told so: no claim, no start, nothing in the band', async ($, on) => {
    const d = await ready($, on)
    d.world.routeAnswers[`POST ${ASK}`] = { status: 403, body: {} }
    expect(await connect($)).toContain('workers feature')
    await tick(d, 9_000)
    expect(posts(d, CLAIM)).toHaveLength(0)
    expect(d.spawns).toEqual([])
    expect(await (await band($)).find({ key: 'computer-words' })).toBeUndefined()
  })
})

describe('Docker before the ask', () => {
  const CASES = [
    ['missing', { throws: "failed to start: ENOENT: Command 'docker' not found" }, 'No Docker here'],
    ['not running', { exitCode: 1, stdout: '', stderr: 'error during connect: the target machine actively refused it' }, 'Docker is not running'],
    ['refusing this user', { exitCode: 1, stdout: '', stderr: 'permission denied while trying to connect to the Docker daemon socket' }, 'Docker refused this user'],
  ] as const
  for (const [name, answer, words] of CASES) {
    test(`a Docker ${name} is drawn with Try again and stays; no request is made`, async ($, on) => {
      const d = await ready($, on)
      d.world.processes.docker = answer as any
      await connect($)
      const ui = await band($)
      expect(await texts(ui)).toContain(words)
      expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.text)).toContain('Try again')
      await tick(d, 300_000)
      expect(await texts(ui)).toContain(words)
      expect(posts(d, ASK)).toHaveLength(0)
      d.world.processes.docker = { stdout: '29.1.1\n' }
      await ui.press({ key: 'computer-retry' })
      expect(posts(d, ASK)).toHaveLength(1)
    })
  }

  test('a Docker found only at a usual install place is used for the version and the start', async ($, on) => {
    const d = await ready($, on)
    d.world.processes.docker = { throws: "failed to start: ENOENT: Command 'docker' not found" } as any
    d.world.processes['/usr/local/bin/docker'] = { stdout: '29.1.1\n' }
    d.world.files['/usr/local/bin/docker'] = 'x'
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    expect(d.spawns[0]![0]).toBe('/usr/local/bin/docker')
  })
})

describe('waiting for the answer', () => {
  for (const status of [429, 503]) {
    test(`a claim answered ${status} is asked again`, async ($, on) => {
      const d = await ready($, on)
      await connect($)
      d.world.routeAnswers[`POST ${CLAIM}`] = { status, body: {} }
      await tick(d)
      await tick(d)
      expect(posts(d, CLAIM).length).toBeGreaterThanOrEqual(2)
      expect(await texts(await band($))).toContain('Connect computer')
    })
  }

  test('a request 50 Arms no longer has ends with a stated failure and no more claims', async ($, on) => {
    const d = await ready($, on)
    await connect($)
    d.world.routeAnswers[`POST ${CLAIM}`] = { status: 404, body: {} }
    await tick(d)
    expect(await texts(await band($))).toContain('no longer has this request')
    const count = posts(d, CLAIM).length
    await tick(d, 9_000)
    expect(posts(d, CLAIM)).toHaveLength(count)
  })

  for (const [state, words] of [['denied', 'Not connected'], ['ended', 'Request ended'], ['failed', 'Client did not start']] as const) {
    test(`${state} draws its state, stops the claims and starts nothing`, async ($, on) => {
      const d = await ready($, on)
      await connect($)
      d.world.computerClaim = { state }
      await tick(d)
      const count = posts(d, CLAIM).length
      await tick(d, 9_000)
      expect(await texts(await band($))).toContain(words)
      expect(posts(d, CLAIM)).toHaveLength(count)
      expect(d.spawns).toEqual([])
    })
  }

  test('past the expiry with no confirmation the request ends', async ($, on) => {
    const d = await ready($, on)
    d.world.computerAsk = { ...(d.world.computerAsk as object), expires_at: '2026-10-03T08:01:00.000Z' }
    await connect($)
    await tick(d, 63_000)
    expect(await texts(await band($))).toContain('Request ended')
  })

  test('after the confirmation the expiry ends nothing: the claims go on until 50 Arms says ended', async ($, on) => {
    const d = await ready($, on)
    d.world.computerAsk = { ...(d.world.computerAsk as object), expires_at: '2026-10-03T08:01:00.000Z' }
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d, 90_000)
    expect(await texts(await band($))).toContain('Starting the client')
    d.world.computerClaim = { state: 'ended' }
    await tick(d)
    expect(await texts(await band($))).toContain('Request ended')
  })
})

describe('the start', () => {
  async function confirmed($: any, on: any, spawn: any, command = COMMAND) {
    const d = await ready($, on)
    d.world.spawnAnswer = spawn
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command }
    await tick(d)
    return d
  }

  test('a start that fails is reported once with the secret and start_failed only, and Try again asks anew', async ($, on) => {
    const d = await confirmed($, on, { code: 125, stderr: `docker: Error: ${COMMAND}` })
    expect(posts(d, FAILURE)).toHaveLength(1)
    expect(posts(d, FAILURE)[0].body).toEqual({ secret: posts(d, ASK)[0].body.secret, reason: 'start_failed' })
    const ui = await band($)
    expect(await texts(ui)).toContain('Client did not start')
    await ui.press({ key: 'computer-retry' })
    expect(posts(d, ASK)).toHaveLength(2)
  })

  test('a container name already in use is a start: no failure, the claims go on', async ($, on) => {
    const d = await confirmed($, on, { code: 125, stderr: 'docker: Error response from daemon: Conflict. The container name "/50arms-abcdefgh" is already in use by container "x".' })
    const count = posts(d, CLAIM).length
    await tick(d)
    expect(posts(d, FAILURE)).toHaveLength(0)
    expect(posts(d, CLAIM).length).toBeGreaterThan(count)
    expect(d.spawns).toHaveLength(1)
  })

  test('a command that is no docker run is not run', async ($, on) => {
    const d = await confirmed($, on, { code: 0 }, 'rm -rf /')
    expect(d.spawns).toEqual([])
    expect(posts(d, FAILURE)).toHaveLength(1)
  })

  test('a start that takes longer than ten minutes is neither cut off nor reported', async ($, on) => {
    let finish!: () => void
    const d = await confirmed($, on, { code: 0, hold: new Promise<void>(r => { finish = r }) })
    await tick(d, 11 * 60_000)
    expect(posts(d, FAILURE)).toHaveLength(0)
    expect(d.spawns).toHaveLength(1)
    finish()
    await d.clock.settle()
  })
})

describe('one request', () => {
  test('the command typed again shows the open request and asks nothing', async ($, on) => {
    const d = await ready($, on)
    await connect($)
    expect(await connect($)).toContain('open already')
    expect(posts(d, ASK)).toHaveLength(1)
  })

  test('a /clear and a reload go on with the same secret, and the client is started once, also after the confirmation', async ($, on) => {
    answerEngineClear(on)
    const d = await ready($, on, { stateSteps: true })
    await connect($)
    const secret = posts(d, ASK)[0].body.secret
    await engineClears($, d)
    await tick(d)
    expect(posts(d, CLAIM).at(-1).body).toEqual({ secret })
    await startSession($, d, 'desktop')
    await tick(d)
    expect(await texts(await band($))).toContain('code 7KQ2-M9')
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    await engineClears($, d)
    await tick(d)
    await startSession($, d, 'desktop')
    await tick(d)
    expect(d.spawns).toHaveLength(1)
    expect(posts(d, ASK)).toHaveLength(1)
  })
})

describe('the code and the secrets stay private', () => {
  test('a connect and a failed start leave none of them in a reply, a prompt, a toast, the store, the band or another call', async ($, on) => {
    const d = await ready($, on)
    d.world.spawnAnswer = { code: 125, stderr: `docker: Error: ${COMMAND}` }
    const reply = await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    const secret = posts(d, ASK)[0].body.secret
    const seen = JSON.stringify([reply, d.relay.delivered, d.relay.told, d.toasts, [...d.stored], await texts(await band($)), d.api.filter((a: any) => ![ASK, CLAIM, FAILURE].includes(a.path))])
    for (const hidden of [CODE, secret, MACHINE_SECRET, COMMAND]) expect(seen).not.toContain(hidden)
  })
})

describe('the machine after it connected', () => {
  test('an already answer is shown with no claim and no start, and the sign-in is watched by asking again', async ($, on) => {
    const d = await ready($, on)
    d.world.computerAsk = { ok: true, state: 'already', machine: MACHINE(false) }
    expect(await connect($)).toContain('already connected')
    await tick(d)
    expect(posts(d, ASK).length).toBeGreaterThan(1)
    expect(posts(d, ASK).at(-1).body.secret).toBe(posts(d, ASK)[0].body.secret)
    expect(posts(d, CLAIM)).toHaveLength(0)
    expect(d.spawns).toEqual([])
    expect(await texts(await band($))).toContain('Already connected')
  })
})
