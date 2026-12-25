import { emptyResult, improvement, METRICS, monthIndex, show, TARGET_KEYS } from './metrics.ts'
import { sizeOf } from './mirror.ts'
import { parseDealerSheet, parseLucky, readCell, type RawSheet, type RawTab } from './sheet.ts'
import type { AgentId, AgentStatus, Alert, Data, FeedEvent, LuckyEntry, MonthResult, Person, ResultKey } from './types.ts'

/*
  Agents: each one owns one duty and nothing else, so a problem in one never blocks the others.
  They follow fixed rules rather than guessing, because copying numbers needs to be exact.
  LSK supervises them: it reads every sheet a second time by a different route, compares,
  watches for delays, and messages operations managers when something is off.
*/

export const AGENT_IDS: AgentId[] = ['bjPod', 'baPod', 'wheel', 'lucky', 'finalScore', 'evaluation', 'lsk']

export const AGENT_INFO: Record<AgentId, { name: string; duty: string; keys: ResultKey[] }> = {
  bjPod: { name: 'BJ POD agent', duty: 'Reads every dealer’s Blackjack POD', keys: ['bjPod'] },
  baPod: { name: 'Baccarat POD agent', duty: 'Reads every dealer’s Baccarat POD', keys: ['baPod'] },
  wheel: { name: 'Wheel accuracy agent', duty: 'Reads every dealer’s wheel accuracy', keys: ['wheel'] },
  lucky: { name: 'Lucky points and mistakes agent', duty: 'Reads mistakes and lucky points, and works out total mistakes', keys: ['mistakes', 'totalMistakes'] },
  finalScore: { name: 'Final score agent', duty: 'Reads every dealer’s final score, which sets the ranking', keys: ['finalScore'] },
  evaluation: { name: 'Evaluation agent', duty: 'Reads evaluation forms, photos and table hours', keys: ['evaluation', 'hours'] },
  lsk: { name: 'LSK supervisor', duty: 'Checks every agent twice, spots delays and errors, keeps the ranking right, and tells admins', keys: [] },
}

/** Values outside these limits are held back and reported, never shown. */
const LIMITS: Partial<Record<ResultKey, [number, number]>> = {
  bjPod: [1, 10],
  baPod: [5, 90],
  wheel: [0, 1],
  finalScore: [0, 150],
  mistakes: [0, 200],
  totalMistakes: [0, 200],
  evaluation: [0, 100],
  hours: [0, 400],
}

export function makeAgents(): Record<AgentId, AgentStatus> {
  return Object.fromEntries(AGENT_IDS.map((id) => [id, { id, lastRun: null, checked: 0, changed: 0, issues: 0, state: 'idle', note: '' }])) as Record<AgentId, AgentStatus>
}

export const FEED_LIMIT = 400
const ALERT_LIMIT = 300

export const addFeed = (data: Data, events: FeedEvent[]): Data =>
  events.length ? { ...data, feed: [...events, ...data.feed].slice(0, FEED_LIMIT) } : data

/** Adds a message for admins, or refreshes the same open one instead of repeating it. */
export function raise(data: Data, a: Omit<Alert, 'id' | 'at' | 'first' | 'count' | 'resolved'>, now: number, id: () => string): Data {
  const open = data.alerts.find((x) => x.key === a.key && !x.resolved)
  if (open) return { ...data, alerts: data.alerts.map((x) => (x === open ? { ...x, at: now, count: x.count + 1, text: a.text, severity: a.severity } : x)) }
  return { ...data, alerts: [{ ...a, id: id(), at: now, first: now, count: 1, resolved: false }, ...data.alerts].slice(0, ALERT_LIMIT) }
}

/** Closes open messages in a scope whose problem was not seen again. */
function settle(data: Data, scope: (key: string) => boolean, seen: Set<string>): Data {
  return { ...data, alerts: data.alerts.map((a) => (!a.resolved && scope(a.key) && !seen.has(a.key) ? { ...a, resolved: true } : a)) }
}

export function diffResults(person: Person, before: MonthResult[], after: MonthResult[], at: number, id: () => string): FeedEvent[] {
  const next = after[0]
  if (!next) return []
  const prev = before.find((r) => r.month === next.month)
  if (!prev) return []
  const events: FeedEvent[] = []
  for (const key of ['finalScore', 'bjPod', 'baPod', 'wheel', 'evaluation', 'hours', 'mistakes'] as ResultKey[]) {
    if (prev[key] === next[key] || next[key] === null) continue
    const gain = improvement(key, prev[key], next[key])
    events.push({
      id: id(),
      at,
      dealerId: person.id,
      name: person.name,
      kind: 'stat',
      metric: key,
      from: prev[key],
      to: next[key],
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
  points: e.points,
  reason: e.reason,
  tone: e.points >= 0 ? 'good' : 'bad',
  text: `${e.points >= 0 ? '+' : ''}${e.points} lucky points: ${e.reason}`,
})

export interface SyncPayload {
  sheets?: RawSheet[]
  lucky?: RawTab
  luckyModified?: number
  /** Why the lucky points could not be read. Points already in the portal stay. */
  luckyError?: string
}

const sameId = (a: string, b: string) => a.replace(/[-\s]/g, '').toUpperCase() === b.replace(/[-\s]/g, '').toUpperCase()
type Tally = Record<AgentId, { checked: number; changed: number; issues: number }>

/**
 * One sync run. The sheet is read once; each agent then takes only its own columns,
 * checks them against sensible limits, and writes them. Values outside the limits keep
 * the last good number and become a message for admins.
 */
export function ingest(data: Data, payload: SyncPayload, now: number, id: () => string, day?: string): Data {
  let next: Data = { ...data, results: { ...data.results }, evaluations: { ...data.evaluations }, sync: { ...data.sync, sheets: { ...data.sync.sheets } } }
  const events: FeedEvent[] = []
  const tally = Object.fromEntries(AGENT_IDS.map((a) => [a, { checked: 0, changed: 0, issues: 0 }])) as Tally
  const date = new Date(now)
  const fromTotal = data.settings.mistakesColumn === 'totalMistakes'
  const pending: Omit<Alert, 'id' | 'at' | 'first' | 'count' | 'resolved'>[] = []

  for (const sheet of payload.sheets ?? []) {
    const person = next.people.find((p) => p.sheetId === sheet.sheetId)
    if (!person) continue
    if (sheet.error) {
      next.sync.sheets[person.id] = { at: now, modified: null, problems: [sheet.error] }
      pending.push({ key: `open:${person.id}`, severity: 'error', agent: 'lsk', dealerId: person.id, text: `${person.name} (${person.id}): ${sheet.error}` })
      continue
    }
    const parsed = parseDealerSheet(sheet, date)
    for (const [i, text] of parsed.gaps.entries()) pending.push({ key: `form:${person.id}:${i}`, severity: 'warn', agent: 'evaluation', dealerId: person.id, text: `${person.name} (${person.id}): ${text}` })
    tally.evaluation.issues += parsed.gaps.length
    if (fromTotal) parsed.results = parsed.results.map((r) => ({ ...r, mistakes: r.totalMistakes }))
    const problems = [...parsed.problems]
    if (parsed.gpId && !sameId(parsed.gpId, person.id)) {
      problems.unshift(`This sheet belongs to ${parsed.gpId}, but it is linked to ${person.id}. Nothing was imported. Check the sheet link.`)
      pending.push({ key: `link:${person.id}`, severity: 'error', agent: 'lsk', dealerId: person.id, text: `${person.name} (${person.id}) is linked to the sheet of ${parsed.gpId}. Nothing was imported.` })
    } else if (parsed.results.length) {
      const before = next.results[person.id] ?? []
      const months = new Set([...before.map((r) => r.month), ...parsed.results.map((r) => r.month)])
      const merged = [...months]
        .map((m) => {
          const old = before.find((r) => r.month === m) ?? emptyResult(m)
          const fresh = parsed.results.find((r) => r.month === m)
          if (!fresh) return old
          const out = { ...old }
          for (const agent of AGENT_IDS) {
            for (const key of AGENT_INFO[agent].keys) {
              const v = fresh[key]
              tally[agent].checked++
              const lim = LIMITS[key]
              if (v !== null && lim && (v < lim[0] || v > lim[1])) {
                tally[agent].issues++
                pending.push({ key: `range:${person.id}:${m}:${key}`, severity: 'warn', agent, dealerId: person.id, text: `${person.name} (${person.id}), ${m}: ${METRICS[key].label} reads ${v}, which is outside the normal range. The last good value is kept until the sheet is fixed.` })
                continue
              }
              if (out[key] !== v) tally[agent].changed++
              out[key] = v
            }
          }
          return out
        })
        .sort((a, b) => b.month.localeCompare(a.month))
      events.push(...diffResults(person, before, merged, now, id))
      next.results[person.id] = merged
      tally.evaluation.checked += parsed.evaluations.length
      next.evaluations[person.id] = parsed.evaluations
    }
    next.sync.sheets[person.id] = { at: now, modified: sheet.modified ?? null, problems, ...sizeOf(sheet), targets: parsed.targets }
  }

  next = sheetTargets(next, pending)

  if (payload.lucky) {
    const known = new Set(next.people.map((p) => p.id))
    const { entries, problems } = parseLucky(payload.lucky, known)
    const before = new Set(next.lucky.filter((e) => e.source === 'sheet').map((e) => `${e.id}|${e.dealerId}|${e.points}|${e.date}`))
    tally.lucky.checked += entries.length
    tally.lucky.issues += problems.length
    for (const e of entries) {
      if (before.has(`${e.id}|${e.dealerId}|${e.points}|${e.date}`)) continue
      tally.lucky.changed++
      if (data.sync.lastAt) events.push(luckyEvent(e, next.people.find((p) => p.id === e.dealerId)?.name ?? e.dealerId, now, id()))
    }
    next.lucky = [...next.lucky.filter((e) => e.source === 'portal'), ...entries]
    next.sync.problems = problems
    if (payload.luckyModified) next.sync.luckyModified = payload.luckyModified
  }
  if (payload.luckyError) next.sync.problems = [payload.luckyError]

  const ran = new Set<AgentId>(payload.sheets?.length ? AGENT_IDS.filter((a) => a !== 'lsk' && a !== 'lucky') : [])
  if (payload.sheets?.length || payload.lucky) ran.add('lucky')
  next.agents = { ...next.agents }
  for (const a of ran) {
    const t = tally[a]
    next.agents[a] = { id: a, lastRun: now, ...t, state: t.issues ? 'warn' : 'ok', note: t.issues ? `${t.issues} value(s) held back` : t.changed ? `${t.changed} value(s) updated` : 'Everything up to date' }
  }

  const seen = new Set<string>()
  for (const p of pending) {
    next = raise(next, p, now, id)
    seen.add(p.key)
  }
  const touched = new Set((payload.sheets ?? []).map((s) => next.people.find((p) => p.sheetId === s.sheetId)?.id).filter(Boolean) as string[])
  next = settle(next, (k) => /^(range|link|open|form|target):/.test(k) && touched.has(k.split(':')[1]!), seen)

  next.sync.lastAt = now
  next.updatedAt = now
  next = addFeed(next, events)
  next = supervise(next, payload, now, id)
  if (day) next = snapshot(next, day)
  return next
}

/**
 * While the portal is read only, the targets come from the sheets too: the line above the columns
 * of the Results tab. Most sheets agree. One that says something else is reported.
 */
function sheetTargets(data: Data, pending: Omit<Alert, 'id' | 'at' | 'first' | 'count' | 'resolved'>[]): Data {
  if (!data.readOnly) return data
  const targets = { ...data.settings.targets }
  for (const key of TARGET_KEYS) {
    const said = data.people.flatMap((p) => (p.active && data.sync.sheets[p.id]?.targets?.[key] !== undefined ? [{ p, v: data.sync.sheets[p.id]!.targets![key]! }] : []))
    if (!said.length) continue
    const votes = new Map<number, number>()
    for (const { v } of said) votes.set(v, (votes.get(v) ?? 0) + 1)
    const value = [...votes].sort((a, b) => b[1] - a[1] || Number(b[0] === targets[key].value) - Number(a[0] === targets[key].value))[0]![0]
    if (value > 0) targets[key] = { ...targets[key], value }
    for (const { p, v } of said) if (v !== value) pending.push({ key: `target:${p.id}:${key}`, severity: 'warn', agent: 'lsk', dealerId: p.id, text: `${p.name} (${p.id}): the sheet has a ${METRICS[key].label} target of ${METRICS[key].format(v)}, but most sheets have ${METRICS[key].format(value)}.` })
  }
  return { ...data, settings: { ...data.settings, targets } }
}

/** A second, independent read of every month: header text and the numbers as the sheet displays them. */
export function crossRead(sheet: RawSheet, mistakes: 'mistakes' | 'total mistakes' = 'mistakes'): { month: number; values: Partial<Record<ResultKey, number | null>> }[] | null {
  const tab = Object.entries(sheet.tabs ?? {}).find(([n]) => n.trim().toLowerCase() === 'results')?.[1]
  if (!tab) return null
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()
  const head = tab.display.findIndex((r) => r.some((c) => norm(String(c)) === 'month'))
  if (head < 0) return null
  const names: Record<string, ResultKey> = { 'bj pod': 'bjPod', 'ba pod': 'baPod', 'wheel acc': 'wheel', 'final score': 'finalScore', [mistakes]: 'mistakes', evaluation: 'evaluation', 'table hours': 'hours' }
  const cols: Partial<Record<ResultKey, number>> = {}
  const unseen = tab.hiddenCols ?? []
  tab.display[head]!.forEach((c, i) => {
    const key = names[norm(String(c))]
    if (key && (cols[key] === undefined || (unseen.includes(cols[key]!) && !unseen.includes(i)))) cols[key] = i
  })
  const monthCol = tab.display[head]!.findIndex((c) => norm(String(c)) === 'month')
  const out: { month: number; values: Partial<Record<ResultKey, number | null>> }[] = []
  for (const row of tab.display.slice(head + 1)) {
    const month = monthIndex(String(row[monthCol] ?? ''))
    if (month < 0) continue
    const values: Partial<Record<ResultKey, number | null>> = {}
    for (const [key, c] of Object.entries(cols) as [ResultKey, number][]) {
      const cell = readCell(undefined, row[c])
      let v = cell.num
      if (v !== null && key === 'wheel' && v > 1.5) v /= 100
      if (v !== null && key === 'evaluation' && (cell.percent || v <= 1.5)) v *= 100
      values[key] = v === null ? null : Math.round(v * 1e4) / 1e4
    }
    out.push({ month, values })
  }
  return out.length ? out : null
}

const agentFor = (key: ResultKey): AgentId => AGENT_IDS.find((a) => AGENT_INFO[a].keys.includes(key)) ?? 'lsk'

const STALE_SYNC = 3 * 60_000
const STALE_SHEET = 15 * 60_000

/** LSK: double check what the agents wrote, watch for delays, and keep admins informed. */
export function supervise(data: Data, payload: SyncPayload, now: number, id: () => string): Data {
  let next = data
  const seen = new Set<string>()
  let checked = 0
  let issues = 0
  const flag = (a: Omit<Alert, 'id' | 'at' | 'first' | 'count' | 'resolved'>) => {
    issues++
    seen.add(a.key)
    next = raise(next, a, now, id)
  }

  const touched = new Set<string>()
  for (const sheet of payload.sheets ?? []) {
    const person = next.people.find((p) => p.sheetId === sheet.sheetId)
    if (!person || sheet.error) continue
    touched.add(person.id)
    const second = crossRead(sheet, data.settings.mistakesColumn === 'totalMistakes' ? 'total mistakes' : 'mistakes')
    // A sheet linked to the wrong dealer was not imported, so there is nothing to compare.
    if (!second || next.alerts.some((a) => !a.resolved && a.key === `link:${person.id}`)) continue
    const left = [...(next.results[person.id] ?? [])]
    for (const { month, values } of second) {
      const i = left.findIndex((r) => Number(r.month.slice(5)) === month + 1)
      const [stored] = i >= 0 ? left.splice(i, 1) : []
      for (const [key, v] of Object.entries(values) as [ResultKey, number | null][]) {
        checked++
        const mine = stored?.[key] ?? null
        const same = v === null || mine === null ? v === mine : Math.abs(v - mine) < 0.006
        if (same || next.alerts.some((a) => !a.resolved && a.key === `range:${person.id}:${stored?.month}:${key}`)) continue
        flag({ key: `check:${person.id}:${stored?.month ?? month}:${key}`, severity: 'error', agent: agentFor(key), dealerId: person.id, text: `Double check failed for ${person.name} (${person.id})${stored ? `, ${stored.month}` : ''}: ${METRICS[key].label} shows ${v ?? 'nothing'} in the sheet but ${mine ?? 'nothing'} in the portal.` })
      }
    }
  }
  next = settle(next, (k) => k.startsWith('check:') && touched.has(k.split(':')[1]!), seen)

  for (const e of next.lucky) {
    checked++
    if (!Number.isFinite(e.points)) flag({ key: `lucky:${e.id}`, severity: 'warn', agent: 'lucky', dealerId: e.dealerId, text: `A lucky points entry for ${e.dealerId} has no valid number.` })
  }

  next = watch(next, now, id, seen)
  const status: AgentStatus = { id: 'lsk', lastRun: now, checked, changed: 0, issues, state: issues ? (next.alerts.some((a) => !a.resolved && a.severity === 'error') ? 'error' : 'warn') : 'ok', note: issues ? `${issues} problem(s) reported to admins` : 'All agents checked, nothing wrong' }
  return { ...next, agents: { ...next.agents, lsk: status } }
}

/** Runs every minute even when nothing arrives, so a stopped sync is noticed. */
export function watch(data: Data, now: number, id: () => string, seen = new Set<string>()): Data {
  let next = data
  const own = new Set<string>()
  const flag = (a: Omit<Alert, 'id' | 'at' | 'first' | 'count' | 'resolved'>) => {
    own.add(a.key)
    seen.add(a.key)
    next = raise(next, a, now, id)
  }
  const linked = next.people.filter((p) => p.role === 'dealer' && p.active && p.sheetId)
  if (linked.length && (!next.sync.lastAt || now - next.sync.lastAt > STALE_SYNC)) {
    flag({ key: 'delay:sync', severity: 'error', agent: 'lsk', dealerId: null, text: `No update has arrived from the Google Sheets for ${next.sync.lastAt ? Math.round((now - next.sync.lastAt) / 60_000) : 'over'} minutes. Open the Google Sheets page to see why.` })
  } else if (next.sync.lastAt) {
    for (const p of linked) {
      const s = next.sync.sheets[p.id]
      if (!s?.at || now - s.at > STALE_SHEET) {
        const changedSince = s?.modified && s.at ? s.modified > s.at : false
        if (!s?.at || changedSince) flag({ key: `delay:${p.id}`, severity: 'warn', agent: 'lsk', dealerId: p.id, text: `${p.name} (${p.id}): the sheet has not been read ${s?.at ? 'for 15 minutes' : 'yet'}.` })
      }
    }
  }
  next = settle(next, (k) => k.startsWith('delay:'), own)
  return next
}

/** Marks a look at Google that found nothing new: the agents ran and everything still stands. */
export function idle(data: Data, now: number, id: () => string): Data {
  const agents = Object.fromEntries(Object.entries(data.agents).map(([k, a]) => [k, { ...a, lastRun: now, changed: 0 }])) as Data['agents']
  return watch({ ...data, agents, sync: { ...data.sync, lastAt: now } }, now, id)
}

/** Keeps one value per dealer per day for weekly views. Old days drop off after 120 days. */
export function snapshot(data: Data, day: string): Data {
  const month = day.slice(0, 7)
  const snap: Data['history'][string] = {}
  for (const p of data.people) {
    if (p.role !== 'dealer' || !p.active) continue
    const r = data.results[p.id]?.find((x) => x.month === month)
    if (!r) continue
    const lucky = data.lucky.filter((e) => e.dealerId === p.id && e.date.startsWith(month)).reduce((s, e) => s + e.points, 0)
    snap[p.id] = { finalScore: r.finalScore, bjPod: r.bjPod, baPod: r.baPod, wheel: r.wheel, mistakes: r.mistakes, hours: r.hours, evaluation: r.evaluation, lucky }
  }
  const days = Object.keys({ ...data.history, [day]: snap }).sort().slice(-120)
  const history: Data['history'] = {}
  for (const d of days) history[d] = d === day ? snap : data.history[d]!
  return { ...data, history }
}
