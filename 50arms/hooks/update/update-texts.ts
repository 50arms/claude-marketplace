// What the session's agent is told of an update of the session in place that did not finish.

const ERROR_MARKER = '[50 ARMS] Update error:'
const NOT_APPLIED_MARKER = '[50 ARMS] Update not applied yet:'

// What tries the update again: a session that waits for a compaction makes no try of its own, so only the next compaction does
const TRIED_BY = { session: 'The session tries again by itself.', compaction: 'Its next compaction through 50 Arms tries the update again.' } as const

export const updateNotAppliedLine = (reason: string, triedBy: keyof typeof TRIED_BY): string => `${NOT_APPLIED_MARKER} ${reason}. ${TRIED_BY[triedBy]}`

export const updateRowUnreadLine = (cause: string): string =>
  updateNotAppliedLine(`no step of it was tried at this compaction, because the session's own record at 50 Arms could not be read: ${cause}`, 'compaction')

export const updateErrorLine = (reason: string): string =>
  `${ERROR_MARKER} this session's update could not be finished: ${reason}. No try of the session is left, and its next compaction through 50 Arms tries the update again. 50 Arms got only a code of this failure, so tell your person what it says.`

export const updateUnreachableLine = (reason: string, fix: string): string =>
  `${ERROR_MARKER} this session's update could not be finished, and 50 Arms does not answer through its server: ${reason}. No try of the session is left. Fix: ${fix}.`
