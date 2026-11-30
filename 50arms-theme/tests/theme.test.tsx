import "./run-tests-with-npm-test.generated"
// CP-188: the theme draws its deep-space scene behind the conversation where the app draws a backdrop. The look it sets at
// session start is not tested here: the test CLI this repo pins predates `$.theme`, so a test cannot observe the set.
import { expect, test } from 'claude-code/testing'

const SCENE = 'command-hub-space'

test('the scene is drawn behind the conversation on desktop and mobile', async ($) => {
  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: '50arms-theme',
      surface,
      component: 'Backdrop',
      requestId: 'look',
      props: { scene: SCENE, plugin: '50arms-theme', glass: { blur: 6, tint: '#04060e', opacity: 0.82 }, overrideColorScheme: 'dark' },
    } as any)

    const svg = await ui.find({ type: 'Svg' })
    expect(svg).toBeTruthy()
    await ui.unmount()
  }
})
