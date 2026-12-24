import { improvement, METRICS, show } from './metrics.ts'
import { parseDealerSheet, parseLucky, type RawSheet, type RawTab } from './sheet.ts'
import type { Data, FeedEvent, LuckyEntry, MonthResult, Person, ResultKey } from './types.ts'

export const FEED_LIMIT = 400
const WATCH: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'evaluation', 'hours', 'mistakes']

export const addFeed = (data: Data, events: FeedEvent[]): Data =>
  events.length ? { ...data, feed: [...events, ...data.feed].slice(0, FEED_LIMIT) } : data

/** What changed in the newest month of a dealer's results. */
export function diffResults(person: Person, before: MonthResult[], after: MonthResult[], at: number, id: () => string): FeedEvent[] {
  const next = after[0]
  if (!next) return []
  const prev = before.find((r) => r.month === next.month)
  if (!prev) return []
  const events: FeedEvent[] = []
  for (const key of WATCH) {
    if (prev[key] === next[key] || next[key] === null) continue
    const gain = improvement(key, prev[key], next[key])
    events.push({
      id: id(),
      at,
      dealerId: person.id,
      name: person.name,
      kind: 'stat',
      tone: gain === null || gain === 0 ? 'neutral' : gain > 0 ? 'good' : 'bad',
      text: `${METRICS[key].label} ${prev[key] === null ? 'is now' : `${show(key, prev[key])} to`} ${show(key, next[key])}`,
    })
  }
  return events
}

export const luckyEvent = (e: LuckyEntry, name: string, at: number, id: string): FeedEvent => ({
  id,
  at,
  dealerId: e.dealerId,
  name,
  kind: 'lucky',
  tone: e.points >= 0 ? 'good' : 'bad',
  text: `${e.points >= 0 ? '+' : ''}${e.points} lucky points: ${e.reason}`,
})

export interface SyncPayload {
  sheets?: RawSheet[]
  lucky?: RawTab
}

const sameId = (a: string, b: string) => a.replace(/[-\s]/g, '').toUpperCase() === b.replace(/[-\s]/g, '').toUpperCase()

/** Applies whatever the sheets sent. Sheets that were not sent keep their last good copy. */
export function ingest(data: Data, payload: SyncPayload, now: number, id: () => string): Data {
  let next: Data = { ...data, results: { ...data.results }, evaluations: { ...data.evaluations }, sync: { ...data.sync, sheets: { ...data.sync.sheets } } }
  const events: FeedEvent[] = []
  const date = new Date(now)

  for (const sheet of payload.sheets ?? []) {
    const person = next.people.find((p) => p.sheetId === sheet.sheetId)
    if (!person) continue
    if (sheet.error) {
      next.sync.sheets[person.id] = { at: now, modified: null, problems: [sheet.error] }
      continue
    }
    const parsed = parseDealerSheet(sheet, date)
    const problems = [...parsed.problems]
    if (parsed.gpId && !sameId(parsed.gpId, person.id)) {
      problems.unshift(`This sheet belongs to ${parsed.gpId}, but it is linked to ${person.id}. Nothing was imported. Check the sheet link.`)
    } else if (parsed.results.length) {
      events.push(...diffResults(person, next.results[person.id] ?? [], parsed.results, now, id))
      next.results[person.id] = parsed.results
      next.evaluations[person.id] = parsed.evaluations
    }
    next.sync.sheets[person.id] = { at: now, modified: sheet.modified ?? null, problems }
  }

  if (payload.lucky) {
    const known = new Set(next.people.map((p) => p.id))
    const { entries, problems } = parseLucky(payload.lucky, known)
    const before = new Set(next.lucky.filter((e) => e.source === 'sheet').map((e) => `${e.id}|${e.dealerId}|${e.points}|${e.date}`))
    for (const e of entries) {
      if (before.has(`${e.id}|${e.dealerId}|${e.points}|${e.date}`) || !data.sync.lastAt) continue
      events.push(luckyEvent(e, next.people.find((p) => p.id === e.dealerId)?.name ?? e.dealerId, now, id()))
    }
    next.lucky = [...next.lucky.filter((e) => e.source === 'portal'), ...entries]
    next.sync.problems = problems
  }

  next.sync.lastAt = now
  next.updatedAt = now
  next = addFeed(next, events)
  return next
}
