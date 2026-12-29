// `/50arms connect`: the plugin connects the computer the session runs on. Every step is the plugin's own code, never the agent's, because the start command holds a
// one-time code: the secret behind it is kept in $.state only, and neither it, the code, the command nor Docker's error text is ever shown, prompted, logged or
// reported. Pure: the shapes, the words and the rules; every call is made in register.tsx.

import type { ComputerConnect, ComputerMachine, ComputerProblem } from '../../types'

export const CONNECT_COMMAND = '50arms'
export const CONNECT_ARGUMENT = 'connect'
export const COMPUTER_USAGE = 'Usage: /50arms connect connects the computer you are on to 50 Arms.'

export const COMPUTER_REQUESTS_PATH = '/api/computer-requests'
export const COMPUTER_CLAIM_PATH = '/api/computer-requests/claim'
export const COMPUTER_FAILURE_PATH = '/api/computer-requests/failure'

// how long the good end stays in the band once the computer takes work
export const COMPUTER_DONE_SHOWN_MS = 60_000
// how long a confirmed request's one-time code works, and so how long a sign-in on the machine is looked for and the connected computer stays in the band without one
export const COMPUTER_REQUEST_WORKS_MS = 3_600_000
export const COMPUTER_SECRET_BYTES = 36
export const DOCKER_VERSION_ARGS = ['version', '--format', '{{.Server.Version}}']
export const DOCKER_VERSION_TIMEOUT_MS = 30_000
export const DOCKER_INSTALL_URL = 'https://docs.docker.com/get-started/get-docker/'
export const MAX_COMPUTER_TEXT = 200
export const MACHINE_SECRET_SCHEMA_VERSION = 1
const MACHINE_SECRET_MIN_LENGTH = 32

/** 36 random bytes as base64url: the secret half of the code to be. */
export const secretOf = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const signedInOn = (machine: ComputerMachine | null): boolean => machine?.client?.signed_in === true

/** Whether the request is still being made or watched at `now`: typing the command again shows it, and makes no second one. */
export function isWatched(s: ComputerConnect, now: number): boolean {
  if (s.step === 'problem') return false
  if (s.step !== 'connected') return true
  return s.goneAt !== null || now < s.until
}

// ── Docker ──

export type DockerProblem = Extract<ComputerProblem, 'no-docker' | 'docker-stopped' | 'docker-refused'>

/** Where Docker installs itself: a Docker installed while Claude Code is open is not on the running process's PATH. */
export function dockerCandidates(windows: boolean, env: { ProgramFiles?: string; LOCALAPPDATA?: string; HOME?: string }): string[] {
  if (windows) {
    return [
      ...(env.ProgramFiles ? [`${env.ProgramFiles}\\Docker\\Docker\\resources\\bin\\docker.exe`] : []),
      ...(env.LOCALAPPDATA ? [`${env.LOCALAPPDATA}\\Programs\\DockerDesktop\\resources\\bin\\docker.exe`, `${env.LOCALAPPDATA}\\Programs\\Docker\\Docker\\resources\\bin\\docker.exe`] : []),
    ]
  }
  return [
    '/usr/bin/docker',
    '/usr/local/bin/docker',
    '/opt/homebrew/bin/docker',
    '/snap/bin/docker',
    '/Applications/Docker.app/Contents/Resources/bin/docker',
    ...(env.HOME ? [`${env.HOME}/.docker/bin/docker`] : []),
  ]
}

/** A program that could not be started because it is not there (any other rejection, a timeout for one, is a Docker that does not answer). */
export const isMissingProgram = (message: string): boolean => /ENOENT|not found/i.test(message)

export const dockerFailureOf = (stderr: string): DockerProblem => (/permission denied|access is denied/i.test(stderr) ? 'docker-refused' : 'docker-stopped')

/** The container of this very request is there already: a start cut off before it was recorded had made it. */
export const isNameInUse = (stderr: string): boolean => /is already in use by container/i.test(stderr)

export const DOCKER_REPLY: Record<DockerProblem, string> = {
  'no-docker': `This computer has no Docker. Install it (${DOCKER_INSTALL_URL}), then type /50arms connect again.`,
  'docker-stopped': 'Docker is not running. Start it, then type /50arms connect again.',
  'docker-refused': 'Docker refused this user. Give your user access to Docker (on Linux, add it to the docker group), then restart Claude Code and type /50arms connect again.',
}

/** The claimed command as arguments of the found Docker program, or null when it is no `docker run`. No shell runs it: each part is safe without quoting. */
export function startArgvOf(command: string, docker: string): string[] | null {
  const parts = command.split(' ').filter(p => p !== '')
  return parts[0] === 'docker' && parts[1] === 'run' ? [docker, ...parts.slice(1)] : null
}

// ── The computer ──

export function systemWords(sysname: string, release: string): string {
  if (sysname === 'Windows_NT') return `Windows ${release}`
  return sysname === 'Darwin' ? `macOS (Darwin ${release})` : `${sysname} ${release}`
}

/** The machine secret of the file's text for the dashboard `address`; throws, naming what is wrong. The file is never written here: a new secret would be a second identity for the computer. */
export function machineSecretOf(text: string, address: string): string {
  let record: any
  try {
    record = JSON.parse(text)
  } catch {
    throw new Error('it is not JSON')
  }
  const same = (url: unknown): boolean => typeof url === 'string' && url.replace(/\/+$/, '') === address.replace(/\/+$/, '')
  if (record?.schemaVersion !== MACHINE_SECRET_SCHEMA_VERSION) throw new Error(`its schemaVersion is not ${MACHINE_SECRET_SCHEMA_VERSION}`)
  if (typeof record.secret !== 'string' || record.secret.length < MACHINE_SECRET_MIN_LENGTH) throw new Error('it holds no usable secret')
  if (!same(record.dashboardUrl)) throw new Error('it names another dashboard')
  return record.secret
}

// ── The answers of 50 Arms ──

export type Asked =
  | { state: 'asked'; url: string; code: string; pollMs: number; expiresAt: number }
  | { state: 'already'; machine: ComputerMachine }

export function askedOf(body: any): Asked {
  if (body?.state === 'already' && typeof body.machine?.url === 'string') return { state: 'already', machine: body.machine }
  const expiresAt = Date.parse(body?.expires_at)
  if (body?.state !== 'asked' || typeof body.url !== 'string' || !/^https?:\/\//.test(body.url) || typeof body.confirm_code !== 'string' || !(body.poll_ms > 0) || Number.isNaN(expiresAt)) {
    throw new Error(`bad_response: POST ${COMPUTER_REQUESTS_PATH} answered no request`)
  }
  return { state: 'asked', url: body.url, code: body.confirm_code, pollMs: body.poll_ms, expiresAt }
}

export type Claim =
  | { state: 'waiting' | 'denied' | 'ended' | 'failed' }
  | { state: 'confirmed'; command: string }
  | { state: 'connected' | 'already'; machine: ComputerMachine | null }

export function claimOf(body: any): Claim | null {
  switch (body?.state) {
    case 'waiting':
    case 'denied':
    case 'ended':
    case 'failed':
      return { state: body.state }
    case 'confirmed':
      return typeof body.command === 'string' ? { state: 'confirmed', command: body.command } : null
    case 'connected':
    case 'already':
      return { state: body.state, machine: body.machine ?? null }
    default:
      return null
  }
}

/** A claim that got no answer, or a passing one, is asked again; any other refusal ends the request. */
export const isPassing = (status: number): boolean => status === 0 || status === 429 || status >= 500

// ── The words ──

export const OPEN_REPLY = 'A request to connect this computer is open already. The band shows it.'

/** Why nothing could be asked: the command's reply in full, and the band's few words for a press, which has no reply. Both name the next step. */
export type CannotAsk = { reply: string; words: string }

export const NOT_SIGNED_IN: CannotAsk = { reply: 'This session is not signed in to 50 Arms. Sign in from the band, then type /50arms connect again.', words: 'sign in first' }
export const NO_TEAM_AGENT: CannotAsk = { reply: 'This session holds no team agent. Call session_connect (or sign in from the band), then type /50arms connect again.', words: 'get a team agent first' }
export const NOT_ANSWERED: CannotAsk = { reply: '50 Arms has not answered yet. Wait until the band shows it, then type /50arms connect again.', words: 'wait for 50 Arms, then try again' }
export const NO_FEATURE: CannotAsk = { reply: 'Your team cannot connect machines: it does not hold the workers feature. Ask 50 Arms to turn the workers feature on for your team.', words: 'ask 50 Arms for the workers feature' }

// a reason only the command's reply can tell in full
export const SEE_WHY_WORDS = 'type /50arms connect to see why'

export const secretFileFault = (path: string, why: string): CannotAsk => ({
  reply: `The computer's secret file ${path} cannot be used: ${why}. Fix or delete that file, call session_connect, then type /50arms connect again.`,
  words: 'fix the secret file, /50arms connect names it',
})

/** A reason thrown on the way to the ask. */
export class AskFault extends Error {
  readonly words: string
  constructor(fault: CannotAsk) {
    super(fault.reply)
    this.words = fault.words
  }
}

export const askedReply = (url: string, code: string) => `Open ${url}, check that it shows code ${code} and confirm. The band shows how far it is.`
export const alreadyReply = (name: string) => `This computer is already connected to 50 Arms as ${name}.`

export type ComputerPart = {
  tone: 'quiet' | 'good' | 'warn' | 'bad'
  words: string
  links: { key: string; label: string; url: string }[]
  code: string | null
  // the label of the button that asks again
  retry: string | null
}

const part = (tone: ComputerPart['tone'], words: string, more: Partial<ComputerPart> = {}): ComputerPart => ({ tone, words, links: [], code: null, retry: null, ...more })

const PROBLEM_PARTS: Record<Exclude<ComputerProblem, 'error'>, ComputerPart> = {
  'no-docker': part('bad', 'No Docker here', { links: [{ key: 'get-docker', label: 'Get Docker ↗', url: DOCKER_INSTALL_URL }], retry: 'Try again' }),
  'docker-stopped': part('bad', 'Docker is not running', { retry: 'Try again' }),
  'docker-refused': part('bad', 'Docker refused this user', { retry: 'Try again' }),
  ended: part('warn', 'Request ended', { retry: 'Ask again' }),
  denied: part('quiet', 'Not connected'),
  failed: part('bad', 'Client did not start', { retry: 'Try again' }),
}

/** What the band shows of the request; null with none, or once the person closed the band. */
export function computerPart(s: ComputerConnect | null): ComputerPart | null {
  if (s === null || s.closed) return null
  switch (s.step) {
    case 'asking':
      return part('quiet', 'Asking 50 Arms')
    case 'confirm':
      return part('warn', 'Connect computer', { links: [{ key: 'confirm-computer', label: 'Confirm in 50 Arms ↗', url: s.url }], code: `code ${s.code}` })
    case 'starting':
      return part('quiet', 'Starting the client')
    case 'connected': {
      const signedIn = signedInOn(s.machine)
      const links = s.machine === null ? [] : [{ key: signedIn ? 'open-machine' : 'sign-in-machine', label: signedIn ? 'Open machine ↗' : 'Sign in on the machine ↗', url: s.machine.url }]
      return part(signedIn || s.machine === null ? 'good' : 'warn', s.already ? 'Already connected' : 'Computer connected', { links })
    }
    case 'problem':
      return s.problem === 'error' ? part('bad', `Not connected: ${s.why ?? ''}`, { retry: 'Try again' }) : PROBLEM_PARTS[s.problem]
  }
}
