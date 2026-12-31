// The shown reports: a relayed record can name a dashboard path to POST once the main agent was shown the record. 50 Arms holds a sub-agent slot for the session until then, so a report lost keeps a slot
// from every other session of the account. Each is owed from the moment the record was shown until 50 Arms takes it. Pure: register.tsx decides when a record was shown and makes the call.

// A try with no answer within this has failed, and the next one is due.
export const SHOWN_REPORT_DEADLINE_MS = 10_000

// A report is owed once however often its record is found shown.
export const shownOwed = (owed: string[], paths: readonly string[]): string[] => {
  const added = [...new Set(paths)].filter(path => !owed.includes(path))
  return added.length === 0 ? owed : [...owed, ...added]
}

export const shownSettled = (owed: string[], path: string): string[] => owed.filter(p => p !== path)
