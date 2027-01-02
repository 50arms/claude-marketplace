// Resolves once the engine gives a hook up (its `next.signal` aborts), so what waits on that hook is let go.
export const stopOf = (signal: AbortSignal) => new Promise<null>(resolve => (signal.aborted ? resolve(null) : signal.addEventListener('abort', () => resolve(null), { once: true })))
