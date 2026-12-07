// What one hook may tell together. Claude Code was measured to deliver the entries of one delivery whole up to `DELIVERY_MAX_CHARS` together, so the entries a hook would add are fitted to
// that bound: what does not fit is kept, in order and whole, and told by the context's next hook. Nothing is dropped and nothing is joined past the bound.
// Pure: the one place that reads and writes the kept entries is `fitContext` in register.tsx.

import { DELIVERY_MAX_CHARS } from './bundle'

// An entry a hook adds to the model's context. `role` marks an entry of the session's role or of the card's policy parts: those are the texts big enough to need a delivery of their own. `lead` marks a loading or hold line, which leads a tool result. `tryId` names the try at a moment that told it (register.tsx `withTries`).
export type Item = { text: string; role: boolean; lead?: boolean; tryId?: string }

const size = (items: readonly Item[]): number => items.reduce((n, i) => n + [...i.text].length, 0)

// The longest prefix of `items` within `limit`. The first entry is always taken, so an entry that alone passes the bound (none is: an entry is split within its mechanism's cap) never stalls the queue.
function prefixWithin(items: readonly Item[], limit: number): { taken: Item[]; left: Item[] } {
  let used = 0
  let count = 0
  for (const item of items) {
    const n = [...item.text].length
    if (count > 0 && used + n > limit) break
    used += n
    count += 1
  }
  return { taken: items.slice(0, count), left: items.slice(count) }
}

// What the hook delivers now and what it keeps for the next one. `kept` are the entries an earlier hook could not fit, `fresh` this hook's own, in the order they come.
// - Together within the bound: all of them, this hook's own first (a prompt's texts begin with its time; the loading and hold lines lead), the kept ones after.
// - Over it with no role among them: the longest prefix that fits.
// - Over it with a fresh role (never kept before): everything else that fits now and the role in the next delivery, alone in it unless the next hook's own texts still fit beside it.
// - Over it with a role already kept once: the role alone now, everything else after it. A role is deferred only once, so it is never starved by the texts of every hook.
export function fitDelivery(kept: readonly Item[], fresh: readonly Item[], limit: number = DELIVERY_MAX_CHARS): { deliver: Item[]; keep: Item[] } {
  const all = [...fresh, ...kept]
  if (size(all) <= limit) return { deliver: all, keep: [] }
  const roles = all.filter(i => i.role)
  const others = all.filter(i => !i.role)
  if (roles.length === 0) {
    const { taken, left } = prefixWithin(all, limit)
    return { deliver: taken, keep: left }
  }
  if (kept.some(i => i.role)) {
    const { taken, left } = prefixWithin(roles, limit)
    return { deliver: taken, keep: [...left, ...others] }
  }
  const { taken, left } = prefixWithin(others, limit)
  return { deliver: taken, keep: [...roles, ...left] }
}
