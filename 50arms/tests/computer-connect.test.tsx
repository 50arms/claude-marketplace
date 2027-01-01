import "./run-tests-with-npm-test.generated"
// `/50arms connect`: the plugin connects the computer itself. The secret it makes, the one-time code in the command 50 Arms answers and Docker's error text never leave $.state and
// the started program's arguments.
import { describe, expect } from 'claude-code/testing'

import { test, testWithOptions, DASHBOARD_URL, browserCalls, dashboard, engineClears, answerEngineClear, CLASSIFIER_REFUSAL, CLEARED_SESSION_ID, CLOCK_START, forceRefresh, holdAgent, linksOf, sha256Hex, startSession } from './plan-kit'

const MACHINE_SECRET = 'm'.repeat(64)
const CODE = 'CODE-abc123'
const COMMAND = `docker run -d --name 50arms-abcdefgh --restart always ghcr.io/50arms/client:1 https://app.example.test ${CODE}`
const secretFileOf = (address: string) => `/home/u/.config/danxbot/machine-secrets/${sha256Hex(address).slice(0, 12)}.json`
const SECRET_FILE = secretFileOf(DASHBOARD_URL)
const secretRecord = (address: string, secret: string) => JSON.stringify({ schemaVersion: 1, dashboardUrl: address, secret, createdAt: '2026-10-01T00:00:00.000Z' })
const DOCKER_VERSION = ['docker', 'version', '--format', '{{.Server.Version}}']
const ASK = '/api/computer-requests'
const CLAIM = '/api/computer-requests/claim'
const FAILURE = '/api/computer-requests/failure'
const BAND = { component: 'AbovePrompt', props: { hasSurvey: false } } as any
const MACHINE = (signedIn: boolean | null) => ({ id: 'm1', name: 'maya', url: 'https://app.example.test/settings/agents/machines/m1', client: { signed_in: signedIn } })
const SECRET_PATTERN = /^[A-Za-z0-9_-]{48}$/

const connect = async ($: any, args = 'connect') => ((await $.command.run({ command: '50arms', args })) as { text: string }).text
const texts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' ')
const posts = (d: any, path: string) => d.api.filter((a: any) => a.method === 'POST' && a.path === path)
// every call sent for the path, one that Claude Code blocked included (d.api holds only those 50 Arms got)
const sent = (d: any, path: string) => d.calls.filter((c: any) => c.args?.path === path).length
const docker = (d: any) => d.runCalls.filter((c: string[]) => /docker(\.exe)?$/.test(c[0]!))
const words = async ($: any) => texts(await band($))

async function ready($: any, on: any, options: any = {}) {
  const d = dashboard(on, { ...options, env: { DANXBOT_DASHBOARD_URL: DASHBOARD_URL, COMPUTERNAME: 'maya', ...(options.env ?? {}) } })
  d.world.files[SECRET_FILE] = secretRecord(DASHBOARD_URL, MACHINE_SECRET)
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
    const before = d.runCalls.length
    const reply = await connect($)
    expect(reply).toContain('https://app.example.test/connect/computer/abc')
    expect(docker(d)).toEqual([DOCKER_VERSION])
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
    // every program run since the command: Docker alone, so no window can open
    expect(d.runCalls.slice(before)).toEqual([DOCKER_VERSION])
    expect(browserCalls(d)).toEqual([])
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
    expect(d.world.files[SECRET_FILE]).toBeUndefined()
    const unusable = ['not json', '{"schemaVersion":2}', secretRecord('http://elsewhere.example', MACHINE_SECRET), secretRecord(DASHBOARD_URL, 'short')]
    for (const text of unusable) {
      d.world.files[SECRET_FILE] = text
      expect(await connect($)).toContain('cannot be used')
      expect(d.world.files[SECRET_FILE]).toBe(text)
    }
    expect(posts(d, ASK)).toHaveLength(0)
  })

  test('the file is named for the address the platform server was started with, not the one an answer names, a trailing slash aside', async ($, on) => {
    const address = 'http://localhost:7777'
    const d = await ready($, on, { env: { DANXBOT_DASHBOARD_URL: `${address}/` } })
    d.world.files[secretFileOf(address)] = secretRecord(address, 'o'.repeat(64))
    await connect($)
    expect(posts(d, ASK)[0].body.machine_secret).toBe('o'.repeat(64))
  })

  testWithOptions({ dashboard_url: 'http://opt.example/' })('with no address in the environment the file is named for the dashboard_url option', async ($: any, on: any) => {
    const d = await ready($, on, { env: { DANXBOT_DASHBOARD_URL: '' } })
    d.world.files[secretFileOf('http://opt.example')] = secretRecord('http://opt.example', 'p'.repeat(64))
    await connect($)
    expect(posts(d, ASK)[0].body.machine_secret).toBe('p'.repeat(64))
  })

  test('a session that stands in no repo sends repo as null', async ($, on) => {
    const d = await ready($, on)
    d.world.readyMark = null
    await connect($)
    expect(posts(d, ASK)[0].body.repo).toBeNull()
  })

  for (const [name, answer, said] of [
    ['another refusal', { status: 500, body: { error: 'boom' } }, '50 Arms refused the request'],
    ['a 403 that names no feature', { status: 403, body: { error: "only a Claude session's key may ask this" } }, "only a Claude session's key may ask this"],
    ['an answer with no request', { status: 200, body: {} }, 'bad_response'],
  ] as const) {
    test(`${name} is told in the reply and the band keeps nothing`, async ($, on) => {
      const d = await ready($, on)
      d.world.routeAnswers[`POST ${ASK}`] = answer
      const reply = await connect($)
      expect(reply).toContain(said)
      expect(reply).not.toContain('workers feature')
      expect(await (await band($)).find({ key: 'computer-words' })).toBeUndefined()
    })
  }

  test('a press that 50 Arms refuses draws where to read why, whole', async ($, on) => {
    const d = await ready($, on)
    d.world.processes.docker = { exitCode: 1, stdout: '', stderr: 'error during connect' }
    await connect($)
    d.world.processes.docker = { stdout: '29.1.1\n' }
    d.world.routeAnswers[`POST ${ASK}`] = { status: 500, body: { error: 'boom' } }
    const ui = await band($)
    await ui.press({ key: 'computer-retry' })
    expect(await texts(ui)).toContain('Not connected: type /50arms connect to see why')
  })

  for (const [name, change, said] of [
    ['is signed out', async ($: any, d: any) => { d.world.signedOut = 'lapsed'; await forceRefresh($, d) }, 'sign in first'],
    ['holds no team agent', async ($: any, d: any) => { d.world.agent = null; await forceRefresh($, d) }, 'get a team agent first'],
    ['has a team without the workers feature', async (_$: any, d: any) => { d.world.routeAnswers[`POST ${ASK}`] = { status: 403, body: { feature: 'workers' } } }, 'ask 50 Arms for the workers feature'],
  ] as const) {
    test(`a press in a session that ${name} draws the next step`, async ($, on) => {
      const d = await ready($, on)
      d.world.processes.docker = { exitCode: 1, stdout: '', stderr: 'error during connect' }
      await connect($)
      d.world.processes.docker = { stdout: '29.1.1\n' }
      await change($, d)
      const ui = await band($)
      await ui.press({ key: 'computer-retry' })
      expect(await texts(ui)).toContain(`Not connected: ${said}`)
    })
  }

  test('a press with an unusable secret file draws the short words, the command replies in full', async ($, on) => {
    const d = await ready($, on)
    d.world.processes.docker = { exitCode: 1, stdout: '', stderr: 'error during connect' }
    await connect($)
    d.world.processes.docker = { stdout: '29.1.1\n' }
    delete d.world.files[SECRET_FILE]
    const ui = await band($)
    await ui.press({ key: 'computer-retry' })
    expect(await texts(ui)).toContain('Not connected: fix the secret file, /50arms connect names it')
    expect(await connect($)).toContain(SECRET_FILE)
  })

  test('on Windows the secret is read below USERPROFILE although HOME is set', async ($, on) => {
    const d = await ready($, on, { env: { SystemDrive: 'C:', USERPROFILE: '/Users/u' } })
    d.world.files[SECRET_FILE.replace('/home/u', '/Users/u')] = d.world.files[SECRET_FILE]!.replace(MACHINE_SECRET, 'w'.repeat(64))
    await connect($)
    expect(posts(d, ASK)[0].body.machine_secret).toBe('w'.repeat(64))
  })
})

describe('the computer the ask names', () => {
  for (const [name, env, file, machine, asked] of [
    ['Linux with HOSTNAME set', { HOSTNAME: 'devbox' }, undefined, { sysname: 'Linux', release: '6.8.0' }, { computer_name: 'devbox', system: 'Linux 6.8.0' }],
    ['Linux with only /etc/hostname', {}, 'filebox\n', { sysname: 'Linux', release: '6.8.0' }, { computer_name: 'filebox', system: 'Linux 6.8.0' }],
    ['a Mac that says no name', {}, undefined, { sysname: 'Darwin', release: '24.1.0' }, { computer_name: 'Computer', system: 'macOS (Darwin 24.1.0)' }],
  ] as const) {
    test(`${name} is sent as it names itself`, async ($, on) => {
      const d = await ready($, on, { env: { COMPUTERNAME: '', ...env } })
      if (file !== undefined) d.world.files['/etc/hostname'] = file
      d.world.hostSystem = machine
      await connect($)
      expect(posts(d, ASK)[0].body).toMatchObject(asked)
    })
  }
})

describe('who may ask', () => {
  test('a session 50 Arms has not answered yet is told to wait and asks nothing', async ($, on) => {
    const d = dashboard(on, { mcp: 'flaky' })
    await startSession($, d, 'desktop')
    expect(await connect($)).toContain('has not answered yet')
    expect(docker(d)).toEqual([])
    expect(sent(d, ASK)).toBe(0)
  })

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
    d.world.routeAnswers[`POST ${ASK}`] = { status: 403, body: { feature: 'workers' } }
    const reply = await connect($)
    expect(reply).toContain('workers feature')
    expect(reply).toContain('Ask 50 Arms to turn')
    await tick(d, 9_000)
    expect(posts(d, CLAIM)).toHaveLength(0)
    expect(d.spawns).toEqual([])
    expect(await (await band($)).find({ key: 'computer-words' })).toBeUndefined()
  })
})

describe('Docker before the ask', () => {
  const CASES = [
    ['missing', { throws: "failed to start: ENOENT: Command 'docker' not found" }, 'No Docker here', 'Install it'],
    ['not running', { exitCode: 1, stdout: '', stderr: 'error during connect: the target machine actively refused it' }, 'Docker is not running', 'Start it'],
    ['refusing this user', { exitCode: 1, stdout: '', stderr: 'permission denied while trying to connect to the Docker daemon socket' }, 'Docker refused this user', 'docker group'],
  ] as const
  for (const [name, answer, words, next] of CASES) {
    test(`a Docker ${name} is drawn with Try again and stays; no request is made`, async ($, on) => {
      const d = await ready($, on)
      d.world.processes.docker = answer as any
      const reply = await connect($)
      expect(reply).toContain(next)
      const ui = await band($)
      expect((await linksOf(ui)).some(l => l.key === 'get-docker' && l.href === 'https://docs.docker.com/get-started/get-docker/')).toBe(name === 'missing')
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

  test('a Docker that does not answer in time is one that is not running', async ($, on) => {
    const d = await ready($, on)
    d.world.processes.docker = { throws: '$.process.run: docker timed out after 30000ms' } as any
    await connect($)
    expect(await words($)).toContain('Docker is not running')
  })

  for (const path of [
    '/Program Files/Docker/Docker/resources/bin/docker.exe',
    '/Users/u/AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe',
    '/Users/u/AppData/Local/Programs/Docker/Docker/resources/bin/docker.exe',
  ]) {
    test(`on Windows a Docker found only at ${path} is used`, async ($, on) => {
      const d = await ready($, on, { env: { SystemDrive: 'C:', USERPROFILE: '/Users/u', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' } })
      d.world.files[SECRET_FILE.replace('/home/u', '/Users/u')] = d.world.files[SECRET_FILE]!
      const program = `C:${path.replaceAll('/', '\\')}`
      d.world.processes.docker = { throws: "failed to start: ENOENT: Command 'docker' not found" } as any
      d.world.processes[program] = { stdout: '29.1.1\n' }
      d.world.files[path] = 'x'
      await connect($)
      d.world.computerClaim = { state: 'confirmed', command: COMMAND }
      await tick(d)
      expect(d.spawns[0]![0]).toBe(program)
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

  test('a claim with no answer is asked again', async ($, on) => {
    const d = await ready($, on)
    await connect($)
    d.world.routeThrows[`POST ${CLAIM}`] = 'socket hang up'
    await tick(d)
    await tick(d)
    expect(await words($)).toContain('Connect computer')
    delete d.world.routeThrows[`POST ${CLAIM}`]
    d.world.computerClaim = { state: 'ended' }
    await tick(d)
    expect(await words($)).toContain('Request ended')
  })

  const claimRefused = (status: number, body: object) => (d: any) => void (d.world.routeAnswers[`POST ${CLAIM}`] = { status, body })
  for (const [name, arrange, said, toasted] of [
    ['a lost workers feature', claimRefused(403, { error: 'this team does not have the workers feature', refusal: 'feature_lost' }), 'your team can no longer connect machines', null],
    ['a signed-out session', (d: any) => void (d.world.signedOut = 'lapsed'), 'signed out of 50 Arms', null],
    ['another refusal', claimRefused(409, { error: 'the claim boom' }), '50 Arms refused it', 'the claim boom'],
    ['an answer with an unknown state', (d: any) => void (d.world.computerClaim = { state: 'weird' }), 'an unreadable answer from 50 Arms', 'bad_response'],
  ] as const) {
    test(`${name} ends the request with a stated failure and no more claims`, async ($, on) => {
      const d = await ready($, on)
      await connect($)
      arrange(d)
      await tick(d)
      expect(await words($)).toContain(said)
      const told = d.toasts.filter((t: string) => t.startsWith('Connecting this computer ended'))
      expect(told).toHaveLength(toasted === null ? 0 : 1)
      if (toasted !== null) expect(told[0]).toContain(toasted)
      const count = posts(d, CLAIM).length
      await tick(d, 9_000)
      expect(posts(d, CLAIM)).toHaveLength(count)
      expect(d.spawns).toEqual([])
    })
  }

  test('a claim that auto mode blocks ends the request, with the fix in one toast and no more claims', async ($, on) => {
    const d = await ready($, on)
    await connect($)
    d.world.routeThrows[`POST ${CLAIM}`] = CLASSIFIER_REFUSAL
    await tick(d)
    expect(await words($)).toContain('Not connected: could not ask 50 Arms')
    expect(d.toasts.filter((t: string) => t.includes('Connecting this computer ended: Auto mode blocks 50 Arms'))).toHaveLength(1)
    const count = sent(d, CLAIM)
    await tick(d, 9_000)
    expect(sent(d, CLAIM)).toBe(count)
  })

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
      expect((await (await band($)).findAll({ type: 'Button' })).map((b: any) => b.text).includes('Ask again')).toBe(state === 'ended')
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

  test('a start that fails after 50 Arms saw the client connect is no failure: the claims go on', async ($, on) => {
    const d = await ready($, on)
    d.world.spawnAnswer = { code: 125 }
    d.world.computerFailure = { ok: true, state: 'connected' }
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    d.world.computerClaim = { state: 'connected', machine: MACHINE(false) }
    await tick(d)
    expect(await words($)).toContain('Computer connected')
    expect(await words($)).not.toContain('Client did not start')
  })

  test('a program that cannot be started reports start_failed', async ($, on) => {
    const d = await confirmed($, on, { code: 0, throws: 'ENOENT' })
    expect(posts(d, FAILURE)[0].body.reason).toBe('start_failed')
  })

  test('a failure report 50 Arms does not take is told, with its reason and no secret', async ($, on) => {
    const d = await ready($, on)
    d.world.spawnAnswer = { code: 125, stderr: `docker: Error: ${COMMAND}` }
    d.world.routeAnswers[`POST ${FAILURE}`] = { status: 500, body: { error: 'the report boom' } }
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    const told = d.toasts.filter((t: string) => t.includes('was not told'))
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('the report boom')
    for (const hidden of [CODE, COMMAND, posts(d, ASK)[0].body.secret]) expect(told[0]).not.toContain(hidden)
    expect(await words($)).toContain('Client did not start')
  })

  test('a confirmed answer that arrives after the start failed starts nothing again', async ($, on) => {
    let failStart!: () => void
    let answerClaim!: () => void
    const d = await ready($, on)
    d.world.spawnAnswer = { code: 125, hold: new Promise<void>(r => { failStart = r }) }
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    d.world.apiHolds.push({ method: 'POST', path: CLAIM, hold: new Promise<void>(r => { answerClaim = r }) })
    await tick(d)
    failStart()
    await d.clock.settle()
    answerClaim()
    await d.clock.settle()
    await tick(d, 9_000)
    expect(d.spawns).toHaveLength(1)
    expect(await words($)).toContain('Client did not start')
  })

  test('a command that is no docker run is not run', async ($, on) => {
    const d = await confirmed($, on, { code: 0 }, 'rm -rf /')
    expect(d.spawns).toEqual([])
    expect(posts(d, FAILURE)).toHaveLength(1)
  })

  test('a start that takes longer than ten minutes is neither cut off nor reported', async ($, on) => {
    let finish!: () => void
    const d = await ready($, on)
    d.world.spawnAnswer = { code: 0, hold: new Promise<void>(r => { finish = r }) }
    // a slower cadence: the eleven minutes are a few claims
    d.world.computerAsk = { ...(d.world.computerAsk as object), poll_ms: 120_000 }
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d, 120_000)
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

  test('the command typed again while the first request is still being made makes no second one', async ($, on) => {
    let answerAsk!: () => void
    const d = await ready($, on)
    d.world.apiHolds.push({ method: 'POST', path: ASK, hold: new Promise<void>(r => { answerAsk = r }) })
    const first = connect($)
    await d.clock.settle()
    expect(await connect($)).toContain('open already')
    answerAsk()
    await first
    expect(posts(d, ASK)).toHaveLength(1)
  })

  test('the command gives a waiting request whose timer is gone its timer back', async ($, on) => {
    const d = dashboard(on, { stateSteps: true })
    await startSession($, d, 'desktop')
    d.seedState('computerConnect', { attempt: 'idle', closed: false, step: 'confirm', secret: 't'.repeat(48), url: 'https://app.example.test/c', code: 'AAAA-11', pollMs: 3_000, expiresAt: Date.parse('2026-10-03T09:00:00.000Z'), docker: 'docker' })
    expect(await connect($)).toContain('open already')
    await tick(d)
    expect(posts(d, CLAIM).at(-1).body).toEqual({ secret: 't'.repeat(48) })
  })

  test('an older start that ends late frees nothing of the newer request: its client is not started twice', async ($, on) => {
    let endFirst!: () => void
    let endSecond!: () => void
    const d = await ready($, on)
    d.world.spawnAnswer = { code: 0, hold: new Promise<void>(r => { endFirst = r }) }
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    d.world.computerClaim = { state: 'ended' }
    await tick(d)
    d.world.spawnAnswer = { code: 0, hold: new Promise<void>(r => { endSecond = r }) }
    d.world.computerClaim = { state: 'waiting' }
    await (await band($)).press({ key: 'computer-retry' })
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    expect(d.spawns).toHaveLength(2)
    endFirst()
    await d.clock.settle()
    await tick(d)
    expect(d.spawns).toHaveLength(2)
    endSecond()
    await d.clock.settle()
  })

  test('a start that ends while a /clear has emptied the state is not made again', async ($, on) => {
    let endStart!: () => void
    answerEngineClear(on)
    const d = await ready($, on, { stateSteps: true })
    d.world.spawnAnswer = { code: 0, hold: new Promise<void>(r => { endStart = r }) }
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    // the clear reads the state (not started yet), and the start ends before the new conversation writes it back
    await $.session.end({ reason: 'clear', sessionId: d.world.sessionId } as any)
    d.wipeState()
    endStart()
    await d.clock.settle()
    d.world.sessionId = CLEARED_SESSION_ID
    await $.classic.SessionStart({ source: 'clear', cwd: '/work', session_id: CLEARED_SESSION_ID, transcript_path: '/work/cleared.jsonl' })
    await d.clock.settle()
    await tick(d)
    await tick(d)
    expect(d.spawns).toHaveLength(1)
  })

  for (const [name, late] of [
    ['the end of the old request', (d: any) => void (d.world.computerClaim = { state: 'ended' })],
    ['a connection of the old request', (d: any) => void (d.world.computerClaim = { state: 'connected', machine: MACHINE(false) })],
    ['a refusal of the old request', (d: any) => void (d.world.routeAnswers[`POST ${CLAIM}`] = { status: 409, body: { error: 'the late boom' } })],
  ] as const) {
    test(`${name} that arrives after a new request was made neither stops nor replaces it`, async ($, on) => {
      let failStart!: () => void
      let answerClaim!: () => void
      const d = await ready($, on)
      d.world.spawnAnswer = { code: 125, hold: new Promise<void>(r => { failStart = r }) }
      await connect($)
      d.world.computerClaim = { state: 'confirmed', command: COMMAND }
      await tick(d)
      d.world.apiHolds.push({ method: 'POST', path: CLAIM, hold: new Promise<void>(r => { answerClaim = r }) })
      await tick(d)
      failStart()
      await d.clock.settle()
      await (await band($)).press({ key: 'computer-retry' })
      late(d)
      answerClaim()
      await d.clock.settle()
      delete d.world.routeAnswers[`POST ${CLAIM}`]
      d.world.computerClaim = { state: 'waiting' }
      expect(d.toasts.filter((t: string) => t.includes('Connecting this computer ended'))).toEqual([])
      await tick(d)
      expect(await words($)).toContain('Connect computer')
      expect(posts(d, CLAIM).at(-1).body).toEqual({ secret: posts(d, ASK).at(-1).body.secret })
    })
  }

  test('a started client is left in the state as started, which is what a reload reads', async ($, on) => {
    const d = await ready($, on)
    await connect($)
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    const held = d.stateWrites.filter((w: any) => w.key === 'computerConnect').at(-1)!.value
    expect(held).toMatchObject({ step: 'starting', secret: posts(d, ASK)[0].body.secret, pollMs: 3_000, docker: 'docker', started: true })
  })

  test('a computer that connected with nobody signed in is looked at for an hour', async ($, on) => {
    const d = await ready($, on)
    await connect($)
    d.world.computerClaim = { state: 'connected', machine: MACHINE(false) }
    await tick(d)
    expect(d.stateWrites.filter((w: any) => w.key === 'computerConnect').at(-1)!.value).toMatchObject({ step: 'connected', until: d.clock.now() + 3_600_000 })
  })

  test('a /clear goes on with the same secret, and the client is started once, also after the confirmation', async ($, on) => {
    answerEngineClear(on)
    const d = await ready($, on, { stateSteps: true })
    await connect($)
    const secret = posts(d, ASK)[0].body.secret
    await engineClears($, d)
    await tick(d)
    expect(posts(d, CLAIM).at(-1).body).toEqual({ secret })
    d.world.computerClaim = { state: 'confirmed', command: COMMAND }
    await tick(d)
    await engineClears($, d)
    await tick(d)
    expect(d.spawns).toHaveLength(1)
    expect(posts(d, ASK)).toHaveLength(1)
  })

  test('the command finds a request whose answer a /clear lost and asks anew', async ($, on) => {
    const d = dashboard(on, { stateSteps: true, env: { DANXBOT_DASHBOARD_URL: DASHBOARD_URL, COMPUTERNAME: 'maya' } })
    d.world.files[SECRET_FILE] = secretRecord(DASHBOARD_URL, MACHINE_SECRET)
    d.world.processes.docker = { stdout: '29.1.1\n' }
    await startSession($, d, 'desktop')
    await holdAgent($, d)
    // what the carried state holds then: a request still asking that no running ask and no timer drive
    d.seedState('computerConnect', { attempt: 'lost', closed: false, step: 'asking' })
    await connect($)
    expect(posts(d, ASK)).toHaveLength(1)
    expect(await words($)).toContain('Connect computer')
  })
})

// what a reload of the plugin finds: the state Claude Code kept, and none of the module's own timers and markers
describe('a reload of the plugin', () => {
  const HELD = { attempt: 'held', closed: false, pollMs: 3_000 }
  async function reloaded($: any, on: any, state: object) {
    const d = dashboard(on, { env: { DANXBOT_DASHBOARD_URL: DASHBOARD_URL, COMPUTERNAME: 'maya' } })
    d.world.files[SECRET_FILE] = secretRecord(DASHBOARD_URL, MACHINE_SECRET)
    d.world.processes.docker = { stdout: '29.1.1\n' }
    d.seedState('computerConnect', state)
    await startSession($, d, 'desktop')
    return d
  }

  test('a waiting request is claimed again with the same secret', async ($, on) => {
    const d = await reloaded($, on, { ...HELD, step: 'confirm', secret: 's'.repeat(48), url: 'https://app.example.test/c', code: 'AAAA-11', expiresAt: Date.parse('2026-10-03T09:00:00.000Z'), docker: 'docker' })
    await tick(d)
    expect(posts(d, CLAIM).at(-1).body).toEqual({ secret: 's'.repeat(48) })
  })

  for (const [started, starts] of [[true, 0], [false, 1]] as const) {
    test(`a confirmed request whose client was ${started ? '' : 'not '}recorded as started is started ${starts} times`, async ($, on) => {
      const d = await reloaded($, on, { ...HELD, step: 'starting', secret: `${starts}`.repeat(48), docker: 'docker', started })
      d.world.computerClaim = { state: 'confirmed', command: COMMAND }
      await tick(d)
      await tick(d)
      expect(d.spawns).toHaveLength(starts)
    })
  }

  test('a connected computer nobody signs in on leaves the band once the time to look for a sign-in is over, with no more claims', async ($, on) => {
    const d = await reloaded($, on, { ...HELD, step: 'connected', secret: 'c'.repeat(48), already: false, ask: null, machine: MACHINE(false), until: CLOCK_START + 60_000, goneAt: null })
    d.world.computerClaim = { state: 'connected', machine: MACHINE(false) }
    await tick(d)
    expect(await words($)).toContain('Computer connected')
    await tick(d, 60_000)
    expect(await words($)).not.toContain('Computer connected')
    const count = posts(d, CLAIM).length
    await tick(d, 9_000)
    expect(posts(d, CLAIM)).toHaveLength(count)
  })

  test('a request cut off while asking is dropped, so the command asks anew', async ($, on) => {
    const d = await reloaded($, on, { attempt: 'cut', closed: false, step: 'asking' })
    await holdAgent($, d)
    expect(await (await band($)).find({ key: 'computer-words' })).toBeUndefined()
    await connect($)
    expect(posts(d, ASK)).toHaveLength(1)
  })
})

describe('the code and the secrets stay private', () => {
  for (const [name, spawn] of [['a successful connect', { code: 0 }], ['a failed start', { code: 125, stderr: `docker: Error: ${COMMAND}` }]] as const) {
    test(`${name} leaves none of them in a reply, a prompt, a toast, the store, a file, the band, a report or another call`, async ($, on) => {
      const d = await ready($, on)
      d.world.spawnAnswer = spawn
      const reply = await connect($)
      d.world.computerClaim = { state: 'confirmed', command: COMMAND }
      await tick(d)
      d.world.computerClaim = { state: 'connected', machine: MACHINE(true) }
      await tick(d)
      const secret = posts(d, ASK)[0].body.secret
      const { [SECRET_FILE]: _read, ...written } = d.world.files
      const seen = JSON.stringify([reply, d.relay.delivered, d.relay.attempts, d.relay.told, d.toasts, [...d.stored], written, d.reports, await words($), await linksOf(await band($)), d.api.filter((a: any) => ![ASK, CLAIM, FAILURE].includes(a.path))])
      for (const hidden of [CODE, secret, MACHINE_SECRET, COMMAND]) expect(seen).not.toContain(hidden)
    })
  }
})

describe('the machine after it connected', () => {
  async function already($: any, on: any) {
    const d = await ready($, on)
    d.world.computerAsk = { ok: true, state: 'already', machine: MACHINE(false) }
    expect(await connect($)).toContain('already connected')
    return d
  }
  const link = async ($: any, key: string) => (await linksOf(await band($))).find(l => l.key === key)

  test('an already answer is shown with a link to sign in, no claim and no start, and the sign-in is watched by asking again', async ($, on) => {
    const d = await already($, on)
    await tick(d)
    expect(posts(d, ASK).length).toBeGreaterThan(1)
    expect(posts(d, ASK).at(-1).body.secret).toBe(posts(d, ASK)[0].body.secret)
    expect(posts(d, CLAIM)).toHaveLength(0)
    expect(d.spawns).toEqual([])
    expect(await words($)).toContain('Already connected')
    expect(await link($, 'sign-in-machine')).toMatchObject({ href: MACHINE(false).url })
  })

  test('a sign-in the repeated answer reports changes the link, and the part leaves a minute later', async ($, on) => {
    const d = await already($, on)
    d.world.computerAsk = { ok: true, state: 'already', machine: MACHINE(true) }
    await tick(d)
    expect(await link($, 'open-machine')).toMatchObject({ href: MACHINE(true).url })
    await tick(d, 63_000)
    expect(await words($)).not.toContain('Already connected')
  })

  test('a repeated ask answered with a passing failure keeps the line and asks again', async ($, on) => {
    const d = await already($, on)
    d.world.routeAnswers[`POST ${ASK}`] = { status: 503, body: {} }
    await tick(d)
    expect(await words($)).toContain('Already connected')
    const count = posts(d, ASK).length
    await tick(d)
    expect(posts(d, ASK).length).toBeGreaterThan(count)
  })

  for (const [name, answer, said, toasted] of [
    ['a refusal', { status: 409, body: { error: 'the watch boom' } }, '50 Arms refused it', 'the watch boom'],
    ['an answer in no known shape', { status: 200, body: {} }, 'an unreadable answer from 50 Arms', 'bad_response'],
  ] as const) {
    test(`a repeated ask answered with ${name} ends it, with the reason in a toast`, async ($, on) => {
      const d = await already($, on)
      d.world.routeAnswers[`POST ${ASK}`] = answer
      await tick(d)
      expect(await words($)).toContain(`Not connected: ${said}`)
      expect(d.toasts.filter((t: string) => t.includes(toasted))).toHaveLength(1)
      const count = posts(d, ASK).length
      await tick(d, 9_000)
      expect(posts(d, ASK)).toHaveLength(count)
    })
  }

  test('a repeated ask refused because the team lost the workers feature says so, with no toast', async ($, on) => {
    const d = await already($, on)
    d.world.routeAnswers[`POST ${ASK}`] = { status: 403, body: { feature: 'workers' } }
    await tick(d)
    expect(await words($)).toContain('Not connected: your team can no longer connect machines')
    expect(d.toasts.filter((t: string) => t.includes('Connecting this computer ended'))).toEqual([])
  })

  test('a repeated ask that auto mode blocks ends it, with the fix in one toast and no more asks', async ($, on) => {
    const d = await already($, on)
    d.world.routeThrows[`POST ${ASK}`] = CLASSIFIER_REFUSAL
    await tick(d)
    expect(await words($)).toContain('Not connected: could not ask 50 Arms')
    expect(d.toasts.filter((t: string) => t.includes('Connecting this computer ended: Auto mode blocks 50 Arms'))).toHaveLength(1)
    const count = sent(d, ASK)
    await tick(d, 9_000)
    expect(sent(d, ASK)).toBe(count)
  })

  test('the part goes when 50 Arms no longer answers already', async ($, on) => {
    const d = await already($, on)
    d.world.computerAsk = { ok: true, state: 'asked', url: 'https://app.example.test/c', confirm_code: 'AAAA-11', poll_ms: 3_000, expires_at: '2026-10-03T09:00:00.000Z' }
    await tick(d)
    expect(await words($)).not.toContain('Already connected')
    const count = posts(d, ASK).length
    await tick(d, 9_000)
    expect(posts(d, ASK)).toHaveLength(count)
  })
})
