// The Command Hub in deep space: the 50 Arms idea redrawn as a live backdrop (not the logo file itself).
// A small navy-and-gold station hangs top right. Its twelve arms are spaced like clock hours; every second
// the next arm, clockwise, sends a pulse to its node. Agent satellites circle it on tilted orbits.
// Constellations in the 50 Arms shapes (the hub, the cube, the twelve-hour ring) sit in the corners, an
// astronaut whose visor carries the 50 Arms mark floats bottom left, and the middle stays dark for reading.

const GOLD = '#e8b23a'
const GOLD_LIGHT = '#ffd77a'
const GOLD_DEEP = '#b9831c'
const NAVY = '#1b2d6b'
const NAVY_DEEP = '#0f1a45'
const IVORY = '#f6f2e7'
const SUIT = '#e9edf6'
const SUIT_SHADE = '#a9b4cf'

type Pt = [number, number]

const r = (n: number): string => n.toFixed(1)

const polar = (rad: number, deg: number): Pt => {
  const a = (Math.PI / 180) * deg

  return [rad * Math.cos(a), rad * Math.sin(a)]
}

// A pointy-top hexagon's six corners at radius `rad`, top corner first.
const hexPoints = (rad: number): Pt[] => [0, 1, 2, 3, 4, 5].map(i => polar(rad, -90 + i * 60))

const poly = (pts: Pt[]): string => pts.map(([x, y]) => `${r(x)},${r(y)}`).join(' ')

// One arm pointing straight up from the core: a tapered petal, a rod, then the node.
// `live` arms carry the pulse and the node glow; the visor's tiny mark has neither.
function arm(i: number, live: boolean): string {
  return (
    `<g transform="rotate(${i * 30})">` +
    (live ? `<circle class="gl gl${i}" cy="-250" r="40" fill="url(#nodeGlow)"/>` : '') +
    `<path class="rod" d="M-3.2 -150L-3.2 -236L3.2 -236L3.2 -150Z"/>` +
    `<path class="petal" d="M0 -66C17 -98 19 -134 0 -172C-19 -134 -17 -98 0 -66Z"/>` +
    (live ? `<path class="pk pk${i}" d="M0 -84V-250"/>` : '') +
    `<circle class="node" cy="-250" r="19"/>` +
    (live ? `<circle class="shine" cx="-6" cy="-256" r="6"/>` : '') +
    `</g>`
  )
}

// The core: navy hexagon, white rim and spokes, gold cube in the middle.
function core(): string {
  const outer = hexPoints(86)
  const inner = hexPoints(44)
  const [t, tr, br, b, bl, tl] = hexPoints(34) as [Pt, Pt, Pt, Pt, Pt, Pt]
  const spokes = outer.map(([x, y], k) => `M${r(inner[k]![0])} ${r(inner[k]![1])}L${r(x)} ${r(y)}`).join('')

  return (
    `<polygon points="${poly(outer)}" fill="url(#navyFace)" stroke="${IVORY}" stroke-width="6" stroke-linejoin="round"/>` +
    `<polygon points="${poly(inner)}" fill="${IVORY}"/>` +
    `<path d="${spokes}" stroke="${IVORY}" stroke-width="3" fill="none"/>` +
    `<g class="cube">` +
    `<polygon points="${poly([t, tr, [0, 0], tl])}" fill="${GOLD_LIGHT}"/>` +
    `<polygon points="${poly([tl, [0, 0], b, bl])}" fill="${GOLD}"/>` +
    `<polygon points="${poly([tr, br, b, [0, 0]])}" fill="${GOLD_DEEP}"/>` +
    `</g>`
  )
}

const mark = (live: boolean): string => `<g>${Array.from({ length: 12 }, (_, i) => arm(i, live)).join('')}</g>${core()}`

// Agent satellites: each orbit is a circle squashed into a tilted ellipse; the dots ride the circle.
// The full-size ring inside each spinning group keeps its box centred on the station.
const ORBITS = [
  { radius: 360, tilt: -18, squash: 0.36, secs: 70, dots: 3 },
  { radius: 450, tilt: 24, squash: 0.3, secs: 110, dots: 4 },
  { radius: 540, tilt: -32, squash: 0.26, secs: 160, dots: 5 },
]

function orbits(): string {
  return ORBITS.map((o, k) => {
    const dots = Array.from({ length: o.dots }, (_, j) => {
      const [x, y] = polar(o.radius, (360 * j) / o.dots + k * 57)

      return `<circle class="sat" cx="${r(x)}" cy="${r(y)}" r="${k === 0 ? 7 : 5.5}"/>`
    }).join('')

    return (
      `<g transform="rotate(${o.tilt}) scale(1 ${o.squash})">` +
      `<circle class="orbit" r="${o.radius}"/>` +
      `<g class="spin" style="animation-duration:${o.secs}s"><circle r="${o.radius}" fill="none"/>${dots}</g>` +
      `</g>`
    )
  }).join('')
}

const station = (): string => `<circle r="420" fill="url(#corona)"/>${orbits()}${mark(true)}`

// A constellation: stars joined by faint gold lines, the brightest marked with a glow.
function constellation(stars: Pt[], edges: Array<[number, number]>, bright: number[]): string {
  const lines = edges.map(([a, b]) => `M${r(stars[a]![0])} ${r(stars[a]![1])}L${r(stars[b]![0])} ${r(stars[b]![1])}`).join('')
  const dots = stars
    .map(([x, y], k) => {
      const big = bright.includes(k)
      const glow = big ? `<circle cx="${r(x)}" cy="${r(y)}" r="9" fill="url(#starGlow)"/>` : ''

      return `${glow}<circle class="cs tw${k % 4}" cx="${r(x)}" cy="${r(y)}" r="${big ? 3 : 2.1}"/>`
    })
    .join('')

  return `<path class="cline" d="${lines}"/>${dots}`
}

// The hub: a hexagon of stars, a bright core, and six spokes reaching out like arms.
function hubConstellation(): string {
  const ring = hexPoints(58)
  const tips = [0, 1, 2, 3, 4, 5].map(i => polar(128, -90 + i * 60 + (i % 2 ? 8 : -6)))
  const stars: Pt[] = [[0, 0], ...ring, ...tips]
  const edges: Array<[number, number]> = [
    [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1],
    [1, 7], [2, 8], [3, 9], [4, 10], [5, 11], [6, 12],
    [0, 1], [0, 3], [0, 5],
  ]

  return constellation(stars, edges, [0, 7, 10])
}

// The cube: a hexagon outline with three edges meeting in the middle.
function cubeConstellation(): string {
  const ring = hexPoints(62)
  const stars: Pt[] = [[0, 0], ...ring]
  const edges: Array<[number, number]> = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1], [0, 2], [0, 4], [0, 6]]

  return constellation(stars, edges, [0, 1])
}

// Twelve hours: a ring of twelve stars with two hands.
function clockConstellation(): string {
  const ring = Array.from({ length: 12 }, (_, i) => polar(70, -90 + i * 30))
  const stars: Pt[] = [[0, 0], ...ring]
  const edges: Array<[number, number]> = [
    ...ring.map((_, i): [number, number] => [i + 1, ((i + 1) % 12) + 1]),
    [0, 1], [0, 5],
  ]

  return constellation(stars, edges, [0, 1, 5])
}

// Traditional, open constellations: chains and branches of uneven stars, no closed shapes.
type Sky = { cls: string; stars: Pt[]; edges: Array<[number, number]>; bright: number[] }
const OPEN_SKIES: Sky[] = [
  // A dipper whose bowl never closes.
  { cls: 'cDipper', stars: [[0, 0], [38, -12], [74, -6], [104, 10], [112, 48], [152, 44], [148, 8]], edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]], bright: [0, 3, 5] },
  // A forked branch.
  { cls: 'cBranch', stars: [[0, 0], [30, 26], [70, 34], [52, 72], [100, 14], [138, -6]], edges: [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5]], bright: [2, 5] },
  // A long, rising arc.
  { cls: 'cArc', stars: [[0, 0], [34, -22], [78, -18], [110, -46], [152, -40], [186, -64]], edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]], bright: [1, 4] },
  // A small archer-like spray.
  { cls: 'cSpray', stars: [[0, 0], [26, 40], [64, 52], [40, 92], [98, 72], [82, 22]], edges: [[0, 1], [1, 2], [2, 3], [2, 4], [2, 5]], bright: [2] },
]

const openSkies = (): string =>
  OPEN_SKIES.map(c => `<g class="${c.cls}">${constellation(c.stars, c.edges, c.bright)}</g>`).join('')

// The astronaut, facing us, one arm raised. Its gold-rimmed visor reflects the 50 Arms mark.
function astronaut(): string {
  const limb = (d: string): string =>
    `<path d="${d}" stroke="${SUIT_SHADE}" stroke-width="30" stroke-linecap="round" fill="none"/>` +
    `<path d="${d}" stroke="${SUIT}" stroke-width="24" stroke-linecap="round" fill="none"/>`

  return (
    `<path class="tether" d="M40 30C120 60 150 140 240 150S360 120 420 190"/>` +
    `<rect x="-52" y="-24" width="104" height="108" rx="20" fill="${SUIT_SHADE}"/>` +
    limb('M-36 12Q-74 28 -82 66') +
    limb('M36 12Q74 -2 88 -40') +
    limb('M-17 80Q-24 116 -32 142') +
    limb('M17 80Q30 114 42 136') +
    `<circle cx="-82" cy="70" r="13" fill="${GOLD}"/>` +
    `<circle cx="90" cy="-44" r="13" fill="${GOLD}"/>` +
    `<rect x="-46" y="138" width="30" height="16" rx="7" fill="${SUIT_SHADE}"/>` +
    `<rect x="30" y="132" width="30" height="16" rx="7" fill="${SUIT_SHADE}"/>` +
    `<rect x="-42" y="-12" width="84" height="100" rx="32" fill="${SUIT}" stroke="${SUIT_SHADE}" stroke-width="2"/>` +
    `<rect x="-20" y="16" width="40" height="28" rx="6" fill="${NAVY}"/>` +
    `<polygon points="${poly(hexPoints(8).map(([x, y]) => [x, y + 30] as Pt))}" fill="${GOLD}"/>` +
    `<circle cx="-12" cy="54" r="3" fill="${GOLD}"/><circle cx="0" cy="54" r="3" fill="#d9483b"/><circle cx="12" cy="54" r="3" fill="#3fa66a"/>` +
    `<circle cy="-58" r="54" fill="${SUIT}" stroke="${SUIT_SHADE}" stroke-width="3"/>` +
    `<circle cy="-58" r="43" fill="${NAVY_DEEP}" stroke="${GOLD}" stroke-width="5"/>` +
    `<circle cy="-58" r="40" fill="url(#visor)"/>` +
    `<g transform="translate(0 -58) scale(.125)">${mark(false)}</g>` +
    `<path d="M-30 -80A36 36 0 0 1 4 -94" stroke="#ffffff" stroke-opacity=".45" stroke-width="5" stroke-linecap="round" fill="none"/>` +
    `<circle cx="18" cy="-88" r="3" fill="#ffffff" opacity=".5"/>`
  )
}

// A small seeded random so the sky is the same every load.
function seeded(seed: number): () => number {
  let s = seed

  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296

    return s / 4294967296
  }
}

const STAR_TINTS = ['#ffffff', '#ffffff', '#dfe6ff', '#c9d6ff', '#ffe9b8']

function starfield(): string {
  const rand = seeded(50)
  let out = ''

  for (let k = 0; k < 260; k++) {
    const x = rand() * 1600
    const y = rand() * 1000
    const inReading = x > 420 && x < 1180 && y > 80 && y < 900
    // Fewer and dimmer stars under the conversation.
    const size = inReading ? 0.4 + rand() * 0.6 : 0.4 + rand() * 1.5
    const bright = inReading ? 0.25 + rand() * 0.25 : 0.35 + rand() * 0.6
    const tint = STAR_TINTS[Math.floor(rand() * STAR_TINTS.length)]!
    const twinkle = rand() < 0.22 ? ` class="tw${k % 4}"` : ''

    if (inReading && rand() < 0.45) {
      continue
    }
    out += `<circle${twinkle} cx="${r(x)}" cy="${r(y)}" r="${size.toFixed(2)}" fill="${tint}" opacity="${bright.toFixed(2)}"/>`
  }

  return out
}

function css(): string {
  // Each arm fires one second after the last, clockwise, on a 12 second clock.
  const stagger = Array.from({ length: 12 }, (_, i) => `.pk${i},.gl${i}{animation-delay:${i}s}`).join('')

  return `
.rod,.node{fill:${GOLD}}
.petal{fill:url(#petalFace)}
.shine{fill:${GOLD_LIGHT};opacity:.8}
.orbit{fill:none;stroke:${GOLD};stroke-opacity:.16;stroke-width:3;stroke-dasharray:4 18}
.sat{fill:${GOLD_LIGHT}}
.spin{transform-box:fill-box;transform-origin:center;animation:spin 90s linear infinite}
.pk{stroke:#fff6d8;stroke-width:5;stroke-linecap:round;fill:none;stroke-dasharray:16 400;stroke-dashoffset:16;opacity:0;animation:packet 12s linear infinite}
.gl{opacity:0;animation:glow 12s ease-in-out infinite}
.cube{transform-box:fill-box;transform-origin:center;animation:breathe 7s ease-in-out infinite}
.nebula{animation:drift 90s ease-in-out infinite alternate}
.cline{fill:none;stroke:${GOLD};stroke-opacity:.26;stroke-width:1.2}
.cs{fill:#fffaf0}
.tether{fill:none;stroke:${SUIT_SHADE};stroke-opacity:.45;stroke-width:3;stroke-dasharray:2 7}
.float{transform-box:fill-box;transform-origin:center;animation:float 16s ease-in-out infinite}
.tw0{animation:twinkle 7s ease-in-out infinite}
.tw1{animation:twinkle 9s ease-in-out infinite 2s}
.tw2{animation:twinkle 11s ease-in-out infinite 4s}
.tw3{animation:twinkle 13s ease-in-out infinite 6s}
.station{transform:translate(1400px,175px) scale(.5)}
.astro{transform:translate(430px,690px) scale(.82)}
.cHub{transform:translate(440px,270px)}
.cCube{transform:translate(1480px,830px) rotate(14deg)}
.cClock{transform:translate(1270px,540px) scale(.72)}
.cDipper{transform:translate(120px,470px) rotate(-8deg)}
.cBranch{transform:translate(1040px,70px) scale(.9)}
.cArc{transform:translate(1150px,960px) scale(.85)}
.cSpray{transform:translate(640px,80px) scale(.8) rotate(-20deg)}
${stagger}
@keyframes packet{0%{stroke-dashoffset:16;opacity:1}10%{stroke-dashoffset:-168;opacity:1}11%,100%{stroke-dashoffset:-168;opacity:0}}
@keyframes glow{0%,7%{opacity:0}12%{opacity:.95}28%,100%{opacity:0}}
@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes twinkle{0%,100%{opacity:.25}50%{opacity:.95}}
@keyframes drift{from{transform:translate(0,0)}to{transform:translate(-40px,18px)}}
@keyframes float{0%,100%{transform:translate(0,0) rotate(-6deg)}50%{transform:translate(10px,-16px) rotate(5deg)}}
@media (max-aspect-ratio: 1/1){
.station{transform:translate(1200px,140px) scale(.38)}
.astro{transform:translate(440px,780px) scale(.6)}
.cHub{transform:translate(470px,260px) scale(.75)}
.cCube{transform:translate(1210px,860px) scale(.75)}
.cClock{transform:translate(1230px,520px) scale(.6)}
}
@media (max-aspect-ratio: 3/4){
.station{transform:translate(1085px,130px) scale(.34)}
.astro{transform:translate(560px,800px) scale(.55)}
.cHub{transform:translate(560px,250px) scale(.65)}
.cCube{transform:translate(1080px,880px) scale(.65)}
.cClock{transform:translate(1100px,520px) scale(.5)}
}
`
}

export const SCENE_NAME = 'command-hub-space'

export const SCENE: string =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">` +
  `<style>${css()}</style>` +
  `<defs>` +
  `<radialGradient id="void" cx="50%" cy="50%" r="75%"><stop offset="0" stop-color="#03050c"/><stop offset=".7" stop-color="#050816"/><stop offset="1" stop-color="#070b1f"/></radialGradient>` +
  `<radialGradient id="nebIndigo"><stop offset="0" stop-color="#3a2a8a" stop-opacity=".30"/><stop offset=".5" stop-color="#22185a" stop-opacity=".14"/><stop offset="1" stop-color="#22185a" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="nebBlue"><stop offset="0" stop-color="#14408a" stop-opacity=".26"/><stop offset=".5" stop-color="#0c2a5c" stop-opacity=".12"/><stop offset="1" stop-color="#0c2a5c" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="nebGold"><stop offset="0" stop-color="${GOLD}" stop-opacity=".10"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="corona"><stop offset="0" stop-color="${GOLD}" stop-opacity=".20"/><stop offset=".45" stop-color="${GOLD}" stop-opacity=".05"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="nodeGlow"><stop offset="0" stop-color="#fff3c4" stop-opacity="1"/><stop offset=".45" stop-color="${GOLD_LIGHT}" stop-opacity=".55"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="starGlow"><stop offset="0" stop-color="${GOLD_LIGHT}" stop-opacity=".7"/><stop offset="1" stop-color="${GOLD_LIGHT}" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="visor" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#2a3f86"/><stop offset=".6" stop-color="${NAVY_DEEP}"/><stop offset="1" stop-color="#060a1c"/></radialGradient>` +
  `<radialGradient id="readDark" cx=".5" cy=".55" r=".5"><stop offset="0" stop-color="#020309" stop-opacity=".85"/><stop offset=".6" stop-color="#020309" stop-opacity=".55"/><stop offset="1" stop-color="#020309" stop-opacity="0"/></radialGradient>` +
  `<linearGradient id="petalFace" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${GOLD_DEEP}"/><stop offset=".45" stop-color="${GOLD_LIGHT}"/><stop offset="1" stop-color="${GOLD}"/></linearGradient>` +
  `<linearGradient id="navyFace" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2c48a8"/><stop offset=".5" stop-color="${NAVY}"/><stop offset="1" stop-color="${NAVY_DEEP}"/></linearGradient>` +
  `</defs>` +
  `<rect width="1600" height="1000" fill="url(#void)"/>` +
  `<g class="nebula">` +
  `<ellipse cx="180" cy="160" rx="520" ry="300" fill="url(#nebIndigo)"/>` +
  `<ellipse cx="1500" cy="880" rx="560" ry="320" fill="url(#nebBlue)"/>` +
  `<ellipse cx="90" cy="880" rx="380" ry="240" fill="url(#nebBlue)"/>` +
  `<ellipse cx="1380" cy="190" rx="420" ry="300" fill="url(#nebGold)"/>` +
  `</g>` +
  starfield() +
  `<rect x="-100" width="1800" height="1000" fill="url(#readDark)"/>` +
  `<g class="cHub">${hubConstellation()}</g>` +
  `<g class="cCube">${cubeConstellation()}</g>` +
  `<g class="cClock">${clockConstellation()}</g>` +
  openSkies() +
  `<g class="station">${station()}</g>` +
  `<g class="astro"><g class="float">${astronaut()}</g></g>` +
  `</svg>`
