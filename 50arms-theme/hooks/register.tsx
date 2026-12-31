import type { Register, ThemeColors, ThemeSetArgs, ThemeSound, ThemeStyle } from 'claude-code'

import { makeColors } from './make-colors.js'
import { SCENE, SCENE_NAME } from './scene'

// 50 Arms "Command Hub" in deep space: dark only. Near-black blue-tinted surfaces, gold signal light.
const GOLD = '#e8b23a'

const { theme, problems } = makeColors({
  label: '50 Arms: Command Hub',
  only: 'dark',
  roles: { accent: GOLD, danger: '#d9483b', success: '#3fa66a', warning: '#ec7f2c', pro: '#6f7ff0' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#04060e',
        'surface-1': '#070a16',
        'surface-2': '#0a0e1d',
        'surface-3': '#0e1324',
        'text-primary': '#eceff8',
        'text-secondary': '#bfc7de',
        'text-muted': '#959fbd',
      },
    },
  },
})

// The four message colors sit beside the palette.
const colors: ThemeColors = {
  ...theme,
  inputs: {
    ...theme.inputs,
    dark: {
      ...theme.inputs?.dark,
      'bg-user-message': '#111b40',
      'text-user-message': '#f4f6fd',
      'bg-assistant-message': '#05070f',
      'text-assistant-message': '#eceff8',
    },
  },
} as ThemeColors

// Replies are near-black cards that sit flush with space, chamfered like the hex core. No border, no glow, no lift.
const style: ThemeStyle = {
  Text: { fontSize: 15, lineHeight: 24 },
  Heading: { fontWeight: 'bold', letterSpacing: 0.3 },
  UserMessage: {
    color: 'text-user-message',
    backgroundColor: 'bg-user-message',
    radius: [16, 16, 4, 16],
    paddingX: 16,
    paddingY: 11,
    shadow: 'none',
  },
  AssistantMessage: {
    color: 'text-assistant-message',
    backgroundColor: 'bg-assistant-message',
    padding: 16,
    shadow: 'none',
    fill: {
      vector: {
        viewBox: 96,
        slice: 16,
        paths: [
          { d: 'M10 0H86L96 10V86L86 96H10L0 86V10Z', color: 'bg-assistant-message' },
        ],
      },
    },
  },
  ToolUse: {
    fontFamily: ['code'],
    backgroundColor: 'surface-1',
    radius: 8,
    paddingX: 10,
  },
}

// A low station hum, with an agent somewhere chiming in now and then.
const PENTA = ['A4', 'B4', 'C#5', 'E5', 'F#5', 'A5']
const sound: ThemeSound = {
  ambience: {
    reverb: 0.5,
    layers: [
      { wave: 'sine', drone: true, notes: ['A1', 'E2'], gain: 0.22, filter: { type: 'lowpass', hz: 260, to: 520 }, tremolo: { hz: 0.08, depth: 0.35 } },
      { wave: 'brown', drone: true, gain: 0.06, filter: { type: 'lowpass', hz: 700 } },
      { wave: 'bell', notes: PENTA, scatter: 0.07, gain: 0.07, attack: 0.01, release: 2.5, pan: 0.4 },
      { wave: 'bell', notes: PENTA, scatter: 0.05, gain: 0.05, attack: 0.01, release: 2.5, pan: -0.4 },
    ],
  },
  cues: {
    send: { layers: [{ wave: 'triangle', notes: ['E5', 'A5'], step: 0.07, gain: 0.25, release: 0.25 }] },
    tool: { layers: [{ wave: 'sine', notes: ['E6'], gain: 0.12, attack: 0.002, release: 0.06 }] },
    done: { reverb: 0.3, layers: [{ wave: 'bell', notes: ['A5', 'C#6', 'E6'], step: 0.09, gain: 0.3, release: 1 }] },
    ask: { layers: [{ wave: 'bell', notes: ['E5', 'A5'], step: 0.14, gain: 0.3, release: 0.8 }] },
    error: { layers: [{ wave: 'triangle', notes: ['E3', 'C3'], step: 0.16, glide: -1, gain: 0.3, release: 0.5 }] },
    compact: { layers: [{ wave: 'pink', gain: 0.18, attack: 0.15, release: 0.6, filter: { type: 'bandpass', hz: 300, to: 3200 } }] },
    // Six notes across the window, left to right. (Twelve with a long ring was over the app's 32 s render budget.)
    click: { layers: [{ wave: 'bell', notes: ['A4', 'B4', 'C#5', 'E5', 'F#5', 'A5'], gain: 0.25, release: 0.7 }] },
  },
}

const BASE: ThemeSetArgs = {
  colors,
  overrideColorScheme: 'dark',
  // Panels over space stay near-black and barely frosted, so nothing glows behind the words.
  backdrop: { scene: SCENE_NAME, glass: { blur: 6, tint: '#04060e', opacity: 0.82 } },
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))

    if (unpainted !== undefined) {
      $.ui.toast(unpainted)
    }

    try {
      await $.theme.set({ ...BASE, style, sound })
    } catch (error) {
      $.ui.log(`fifty-arms-theme: style or sound refused, setting the look without them: ${String(error)}`)
      await $.theme.set(BASE)
    }
    // No status line: session.start runs before the desktop attaches, so "not drawn" there is stale.
    $.ui.status(undefined)

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== SCENE_NAME) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)

    return (
      <Svg
        source={SCENE}
        alt="Deep space: a navy and gold station with twelve pulsing arms, orbiting satellites, 50 Arms constellations and a floating astronaut"
        isInteractive
      />
    )
  })
}
