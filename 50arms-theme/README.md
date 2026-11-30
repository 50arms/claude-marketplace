# 50 Arms: Command Hub

A theme for the Claude desktop app in the 50 Arms brand. It sets the app's look when a session starts:

- **Deep space, dark only:** near-black blue-tinted panels, a starfield with drifting nebulae, and a darker centre so the conversation stays easy to read.
- **The 50 Arms station** in the top-right corner: a navy hexagon core with twelve gold arms spaced like clock hours. Each second the next arm, clockwise, sends a pulse to its node, and agent satellites circle it on tilted orbits.
- **Constellations:** three in 50 Arms shapes (the hub, the cube, a twelve-hour ring) and four open, traditional ones.
- **An astronaut** floating on the left, with the 50 Arms mark reflected in its visor.
- **Messages:** your messages are deep navy bubbles, Claude's replies are near-black cards with clipped corners, and tool rows use the code font.
- **Sound:** a low hum with occasional chimes, plus short cues when you send, a tool runs, Claude finishes, asks or errors. It plays only after you press the speaker button in the session's title bar.

Themes draw in the Claude desktop and mobile apps only; the terminal and editor integrations are unchanged.

## Install

At the prompt of a terminal Claude Code session:

```
/plugin install 50arms-theme@50arms
```

If you have not added the 50 Arms marketplace yet:

```
/plugin install 50arms-theme --marketplace 50arms/claude-marketplace
```

From a shell instead:

```
claude plugin install 50arms-theme --marketplace 50arms/claude-marketplace
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, add the marketplace `50arms/claude-marketplace` if it is not there, then add `50arms-theme`.

Installed at the user scope, it loads in every new desktop session.

## Change it

- `hooks/register.tsx`: the palette, message styles, panel glass and sound.
- `hooks/scene.ts`: the animated background, an SVG built in code.
- `hooks/make-colors.js` and `hooks/make-colors.d.ts`: Claude Code's theme color helper, copied unchanged from its plugin-authoring skill. Copy it again when Claude Code updates.

Check a change with `claude plugin validate 50arms-theme`.
