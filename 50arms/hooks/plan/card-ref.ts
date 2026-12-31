// The plugin's one pattern for a card ref: `<PREFIX>-<n>` (a board's prefix, then the card's number), or a Job card's
// `JOB-<PREFIX>-<n>`, read whole as one ref, never as the `<PREFIX>-<n>` inside it. Unanchored; each reader adds its own anchor or flags.
export const CARD_REF = /(?:JOB-)?[A-Z][A-Z0-9]*-\d+\b/u

// A whole card id as 50 Arms accepts one: a card ref, which an imported card may carry with `-IMPORT` or `-IMPORTED` and a number after it (`ABC-12-IMPORTED-2`). Unanchored, for a reader that anchors both ends.
export const CARD_ID = new RegExp(`${CARD_REF.source}(?:-IMPORT(?:ED)?(?:-\\d+)?)?`, 'u')
