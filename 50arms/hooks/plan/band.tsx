import type { PlanView } from '../../types'
import { APPROVE_SIGN_IN_LABEL, codeLabel } from './approval'
import type { ComputerPart } from './computer'
import type { ApprovalRequest } from './approval'
import { BLOCKED_LINE, DANGER, DISCONNECTING_LABEL, DISCONNECT_GLYPH, DONUT_BAND_PX, REVOKE_GLYPH, REVOKING_LABEL, SIGNING_IN_LABEL, boardCardUrl, SIGN_IN_LABEL, SUCCESS, WARNING, busyKey, needsYouUrl, planUrl } from './config'
import { REGISTER_MACHINE_LABEL } from './registration'
import type { MachineRegistration } from './registration'
import { donutMark } from './donut'
import type { Handlers } from './handlers'
import { approvalsDrawn, bandHold, holdsAnything, holdsPlanOrCard } from './hold'
import { mdLink } from './links'
import { permissionBadge } from './permission'
import { STARTUP_FAILURE_LINE, type StartupStatus } from './startup'
import { bandContent, bandLabelCols, bandNameText, needsYouBadge, signInOffered, viewPercent } from './words'

// The controls' labels the width budget counts.
const CLOSE_LABEL = '×'
// The cells the plan's side starts from while the connection shares the line.
const PLAN_SIDE_START_COLS = 16

// Where the band's id link goes: the plan's page, else the held card's page; null with neither, or while no dashboard origin is known.
function idUrl(plan: PlanView['connected'], card: PlanView['card'], dashboardUrl: string | null): string | null {
  if (plan !== null) return planUrl(plan)
  return card !== null && dashboardUrl !== null ? boardCardUrl({ dashboardUrl }, card.id) : null
}

// The band above the prompt: the plan line (indicator, label, then the count of cards that need you / the permission
// request / Disconnect, Revoke and a close control hugging the right edge, the label truncating first). Every control that
// opens a page is a Markdown link (links.tsx), so the app opens it in the in-app browser the way it opens a link in the thread.
// The held plan's `PLAN-NN` (or a card-only session's card id) in the label is that link: there is no separate Open control.
// `hasSvg`: the surface draws an Svg (the desktop; the terminal shows the glyph as text).
// While this computer is being connected (`/50arms connect`), a part of the plan's line says how far it is.
export function renderBand(
  E: any,
  hd: Handlers,
  v: PlanView,
  hasSvg: boolean,
  busy: string[],
  // the model's permission requests still open: how many, and the newest (its approval link and code are drawn); null when none.
  permission: { count: number; newest: ApprovalRequest } | null,
  // the sign-in request waiting for the person: its link and confirm code are drawn at once.
  shownSignIn: ApprovalRequest | null,
  // The band's width in columns (`bodyColumns`); undefined in a test mount or a surface that does not say it, then only the
  // layout's `truncate-end` on the label applies.
  columns: number | undefined,
  // the plan's events held by a Stop until the person sends a message (a relay `held` on this plan): the call to action, drawn on its own line; null otherwise.
  held: string | null = null,
  // the machine's registration while it is open: its link and claim code are drawn, and Sign in is not offered until the person accepts; null otherwise.
  shownRegistration: MachineRegistration | null = null,
  // what the start-up says (startup.ts `shownStatus`): a step the band waits for, or one down at its deadline; null once every step is up.
  start: StartupStatus | null = null,
  // how far connecting this computer is (computer.ts `computerPart`); null outside it.
  computer: ComputerPart | null = null,
): any {
  const { Box, Text, Button } = E
  const close = (
    <Button key="band-close" role="dismiss" onPress={() => hd.dismissBand()}>
      {CLOSE_LABEL}
    </Button>
  )
  // a connected view draws neither prompt, whatever the atoms still carry
  // the sign-in request's link and code show in any phase of a view that holds no connection, until the request is approved, denied or expires (it is then cleared)
  const { signIn, registration } = approvalsDrawn(v, shownSignIn, shownRegistration)
  const plan = v.connected
  // a failed load draws no (stale) needs-you count beside it.
  const loadFailed = v.phase === 'load-failed'
  const startFailed = start?.state === 'failed'
  const badge = v.phase === 'unreachable' || startFailed || start?.state === 'waiting' || loadFailed || v.phase === 'blocked' ? '' : needsYouBadge(v)
  const permissionLabel = permission === null ? '' : permissionBadge(permission.count)
  // the label takes the columns the controls leave (`columns`: the band's width, absent where the surface does not
  // say, then the layout's truncation alone applies), so the full plan name shows and only an overflowing one is cut.
  const showBadge = plan !== null && badge !== ''
  // a Sign in button leads the controls whenever the session holds no working connection (signInOffered): signed out, a failed load, an agent block, a revoked key.
  const offerSignIn = signInOffered(v, start) && registration === null
  const signedOut = v.phase === 'signed-out'
  // a revoked key is red too, and keeps its text beside Sign in
  const revoked = v.phase === 'key-revoked'
  const linkUrl = idUrl(plan, v.card, v.dashboardUrl)
  // Disconnect is the only way off a plan or a card from the UI (connecting or switching a plan is the model's `session_connect`); it shows while the session holds one, and leaves it signed in.
  // Revoke signs the session out (ends its key, frees its team agent); it shows whenever the session holds an agent, a plan or a card.
  const hold = bandHold(v)
  const disconnectOffered = holdsPlanOrCard(hold)
  const revokeOffered = holdsAnything(hold)
  // The band draws no events
  // status: the band is sign-in, the plan and Disconnect; a relay fault reaches the person as its toast. The two exceptions
  // are events held until the person sends a message (the person's step, so it stays on the band until done), and connecting
  // this computer, drawn only while it is being connected.
  const disconnecting = busyKey.isDisconnecting(busy)
  // Disconnect is the glyph in the theme's error color. A Button's `label`, when set, is what the desktop draws (ButtonProps.label), so it carries
  // none: the `Text` child is its text (children of strings and Text are drawn in the label's place) and the Button is keyed instead.
  const disconnectShown = disconnecting ? DISCONNECTING_LABEL : DISCONNECT_GLYPH
  const revoking = busyKey.isRevoking(busy)
  const revokeShown = revoking ? REVOKING_LABEL : REVOKE_GLYPH
  const controls = [
    ...(offerSignIn ? [{ label: SIGN_IN_LABEL, isButton: true }] : []),
    ...(registration !== null ? [{ label: REGISTER_MACHINE_LABEL, isButton: false }, { label: codeLabel(registration), isButton: false }] : []),
    ...(signIn !== null ? [{ label: APPROVE_SIGN_IN_LABEL, isButton: false }, { label: codeLabel(signIn), isButton: false }] : []),
    ...(showBadge ? [{ label: badge, isButton: false }] : []),
    ...(permission !== null ? [{ label: permissionLabel, isButton: false }] : []),
    ...(permission !== null ? [{ label: codeLabel(permission.newest), isButton: false }] : []),
    ...(computer === null ? [] : [{ label: `● ${computer.words}`, isButton: false }, ...computer.links.map(l => ({ label: l.label, isButton: false })), ...(computer.code === null ? [] : [{ label: computer.code, isButton: false }]), ...(computer.retry === null ? [] : [{ label: computer.retry, isButton: true }])]),
    ...(disconnectOffered ? [{ label: disconnectShown, isButton: true }] : []),
    ...(revokeOffered ? [{ label: revokeShown, isButton: true }] : []),
    { label: CLOSE_LABEL, isButton: true },
  ]
  // the column model is the terminal's (a cell per character, `[ label ]` button chrome). The desktop draws proportional text
  // and native buttons, so the model over-counted and cut the name far short of the real space (`PLAN-NN · 50 …` beside a wide empty gap).
  // The desktop therefore passes the full name and lets the layout cut it: the label box shrinks (the controls never do) and its
  // `truncate-end` puts the … exactly where the name would run into them.
  const labelCols = columns === undefined || hasSvg ? undefined : bandLabelCols(columns, controls)
  const percent = viewPercent(v)
  // a lost connection is red (the label says Disconnected); a failed load and no plan are yellow; a loaded plan is green.
  // a step not up yet is yellow, never red (an unreachable view is then only waiting for the MCP tools); the one still down at its deadline is red and its second line says the fix
  const waiting = start?.state === 'waiting'
  const failed = (v.phase === 'unreachable' && !waiting) || startFailed || signedOut || revoked
  const failureLine = start?.state === 'failed' && start.step !== 'sign-in' ? STARTUP_FAILURE_LINE[start.step] : null
  // auto mode blocking the plugin's calls is not a failure of the plan: yellow, with the sentence and fix on a line of its own (full width, wrapped)
  const blocked = v.phase === 'blocked'
  const failedColor = failed ? DANGER : blocked || loadFailed || waiting ? WARNING : undefined
  const indicator =
    percent === null ? (
      <Text color={failedColor ?? (plan === null ? WARNING : SUCCESS)}>●</Text>
    ) : (
      donutMark(E, percent, hasSvg, DONUT_BAND_PX)
    )
  const content = bandContent(v, labelCols, start)
  const parts = 'parts' in content ? content.parts : null
  // the plan's side of the line: the status mark, the Needs You card count and the name
  const indicatorBox = <Box flexShrink={0}>{indicator}</Box>
  // the Needs You card count leads the plan link: a call to action that opens the plan's Needs You tab.
  const needsYouBox = showBadge && plan !== null && <Box flexShrink={0}>{mdLink(E, 'needs-you', badge, needsYouUrl(plan))}</Box>
  // a flex item never shrinks below its content's width unless its min width is 0, so without minWidth={0} and the
  // clip the full name pushed the controls off the band's edge instead of being cut by `truncate-end`.
  const nameBox = (
    <Box flexShrink={1} minWidth={0} overflow="hidden" flexDirection="row">
      {/* a held plan or card reads `<id> · <name>`, the id the link that opens the plan (or the card of a plan-less session). */}
      {parts !== null && linkUrl !== null && mdLink(E, plan !== null ? 'open-plan' : 'open-card', parts.ref, linkUrl)}
      {parts !== null && linkUrl === null && <Text dimColor wrap="truncate-end">{parts.ref}</Text>}
      {/* a failed load is full-strength red, not dimmed: dim red washes out and reads as decoration. */}
      <Text color={failedColor} dimColor={!failed && !loadFailed} wrap="truncate-end">
        {'parts' in content ? bandNameText(content.parts) : content.state}
      </Text>
    </Box>
  )
  const controlsBox = (
    <Box flexDirection="row" gap={1} flexShrink={0}>
      {offerSignIn && (
        <Button key="sign-in" variant="primary" onPress={() => hd.signIn()}>
          {busyKey.isSigningIn(busy) ? SIGNING_IN_LABEL : SIGN_IN_LABEL}
        </Button>
      )}
      {registration !== null && mdLink(E, 'register-machine', REGISTER_MACHINE_LABEL, registration.url)}
      {registration !== null && <Text key="registration-code">{codeLabel(registration)}</Text>}
      {signIn !== null && mdLink(E, 'approve-sign-in', APPROVE_SIGN_IN_LABEL, signIn.url)}
      {signIn !== null && <Text key="sign-in-code">{codeLabel(signIn)}</Text>}
      {/* the newest open permission request: its approval page, with the code to check against the page. */}
      {permission !== null && mdLink(E, 'open-permission', permissionLabel, permission.newest.url)}
      {permission !== null && <Text key="permission-code">{codeLabel(permission.newest)}</Text>}
      {/* Disconnect and Revoke sit together with no gap on a graphical surface, whose native buttons carry their own padding (the
          person asked for less space between the two icons); the terminal keeps its one-cell gap, which the column model counts. */}
      {(disconnectOffered || revokeOffered) && (
        <Box key="session-controls" flexDirection="row" gap={hasSvg ? 0 : 1}>
          {disconnectOffered && (
            <Button key="disconnect" plain dimColor={disconnecting} onPress={() => hd.disconnect(hold)}>
              <Text color="error">{disconnectShown}</Text>
            </Button>
          )}
          {revokeOffered && (
            <Button key="revoke" plain dimColor={revoking} onPress={() => hd.revoke(hold)}>
              <Text color="error">{revokeShown}</Text>
            </Button>
          )}
        </Box>
      )}
      {close}
    </Box>
  )
  const toneColor = computer === null || computer.tone === 'quiet' ? undefined : computer.tone === 'good' ? SUCCESS : computer.tone === 'warn' ? WARNING : DANGER
  // With a connection to show, the line itself never wraps: the plan's side and the connection wrap inside a box of their own, and the controls stand beside it, top
  // aligned, so the close mark keeps the top right corner. The plan's side starts narrow and grows, so a long name is cut before the connection moves down.
  const line =
    computer === null ? (
      <Box key="band-line" flexDirection="row" gap={1} minWidth={0}>
        {indicatorBox}
        {needsYouBox}
        {nameBox}
        <Box flexGrow={1} />
        {controlsBox}
      </Box>
    ) : (
      <Box key="band-line" flexDirection="row" alignItems="flex-start" gap={1} minWidth={0}>
        <Box key="band-wrap" flexDirection="row" flexWrap="wrap" flexGrow={1} flexShrink={1} minWidth={0} gap={1}>
          <Box key="band-plan" flexDirection="row" flexGrow={1} flexShrink={1} width={PLAN_SIDE_START_COLS} minWidth={0} gap={1}>
            {indicatorBox}
            {needsYouBox}
            {nameBox}
          </Box>
          <Box key="computer" flexDirection="row" flexWrap="wrap" flexShrink={1} minWidth={0} gap={1}>
            <Text key="computer-words" color={toneColor} dimColor={computer.tone === 'quiet'}>{`● ${computer.words}`}</Text>
            {computer.links.map(l => mdLink(E, l.key, l.label, l.url))}
            {computer.code !== null && <Text key="computer-code">{computer.code}</Text>}
            {computer.retry !== null && (
              <Button key="computer-retry" variant="primary" onPress={() => hd.connectComputer()}>
                {computer.retry}
              </Button>
            )}
          </Box>
        </Box>
        {controlsBox}
      </Box>
    )
  if (!blocked && held === null && failureLine === null) return line
  return (
    <Box key="band-blocked" flexDirection="column" minWidth={0}>
      {line}
      {blocked && <Text color={WARNING}>{BLOCKED_LINE}</Text>}
      {failureLine !== null && <Text key="band-start-failure" color={DANGER}>{failureLine}</Text>}
      {held !== null && <Text key="band-held" color={WARNING}>{held}</Text>}
    </Box>
  )
}
