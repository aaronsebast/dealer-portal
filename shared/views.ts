import { rankDealers, formatValue, METRICS, METRIC_KEYS } from './score.ts'
import type { BoardRow, DealerDetail, DealerView, LiveEvent, PitView, Scored, Snapshot } from './types.ts'

export interface LiveState {
  snapshot: Snapshot
  events: LiveEvent[]
  /** Rank of each dealer at the start of the day, for the up/down arrows. */
  dayRanks: Record<string, number>
  updatedAt: number
  sample: boolean
}

const MAX_EVENTS = 300

export const ranksOf = (snapshot: Snapshot): Record<string, number> =>
  Object.fromEntries(rankDealers(snapshot.dealers, snapshot.rules).map((s) => [s.dealer.id, s.rank]))

/** What changed between two versions of the sheet, newest first. */
export function diffSnapshots(before: Snapshot, after: Snapshot, at: number): LiveEvent[] {
  if (before.period !== after.period) return []
  const old = new Map(before.dealers.map((d) => [d.id, d]))
  const rules = new Map(after.rules.map((r) => [r.key, r]))
  const events: LiveEvent[] = []
  for (const d of after.dealers) {
    const prev = old.get(d.id)
    if (!prev) continue
    const push = (kind: LiveEvent['kind'], text: string, tone: LiveEvent['tone']) =>
      events.push({ id: `${at}-${events.length}`, dealerId: d.id, name: d.name, at, kind, text, tone })
    for (const key of METRIC_KEYS) {
      const a = prev.stats[key]
      const b = d.stats[key]
      if (a === b || b === null) continue
      const rule = rules.get(key)
      const lowerIsBetter = rule ? rule.full < rule.zero : key === 'mistakes'
      const tone = a === null ? 'neutral' : b > a !== lowerIsBetter ? 'good' : 'bad'
      const from = a === null ? '' : `${formatValue(key, a)} to `
      push(key, `${METRICS[key].label}: ${from}${formatValue(key, b)}`, tone)
    }
    if (prev.level !== d.level && d.level !== null) {
      push('level', `Level ${d.level}`, prev.level === null ? 'neutral' : d.level > prev.level ? 'good' : 'bad')
    }
  }
  return events
}

export function applySnapshot(state: LiveState, next: Snapshot, at: number, newDay: boolean): LiveState {
  const samePeriod = state.snapshot.period === next.period
  return {
    ...state,
    snapshot: next,
    updatedAt: at,
    dayRanks: newDay || !samePeriod ? ranksOf(samePeriod ? state.snapshot : next) : state.dayRanks,
    events: [...diffSnapshots(state.snapshot, next, at), ...(samePeriod ? state.events : [])].slice(0, MAX_EVENTS),
  }
}

type KeyOf = (dealerId: string) => string

const strip = ({ dealerId: _, ...rest }: LiveEvent) => rest

function detail(s: Scored, snapshot: Snapshot, keyOf: KeyOf): DealerDetail {
  return {
    key: keyOf(s.dealer.id),
    name: s.dealer.name,
    level: s.dealer.level,
    score: s.score,
    rank: s.rank,
    metrics: s.metrics,
    mistakes: snapshot.mistakes
      .filter((m) => m.dealerId === s.dealer.id)
      .map(({ dealerId: _, ...m }) => m)
      .reverse(),
  }
}

/** The ranking everyone sees: name, level, score and place. Nothing about how the score was made. */
function board(state: LiveState, ranked: Scored[], keyOf: KeyOf, meId?: string): BoardRow[] {
  return ranked.map((s) => ({
    key: keyOf(s.dealer.id),
    name: s.dealer.name,
    level: s.dealer.level,
    score: s.score,
    rank: s.rank,
    move: (state.dayRanks[s.dealer.id] ?? s.rank) - s.rank,
    isMe: s.dealer.id === meId,
  }))
}

const base = (state: LiveState) => ({
  period: state.snapshot.period,
  updatedAt: state.updatedAt,
  sample: state.sample,
  rules: state.snapshot.rules,
  levels: state.snapshot.levels,
})

export function dealerView(state: LiveState, dealerId: string, keyOf: KeyOf): DealerView | null {
  const ranked = rankDealers(state.snapshot.dealers, state.snapshot.rules)
  const mine = ranked.find((s) => s.dealer.id === dealerId)
  if (!mine) return null
  return {
    role: 'dealer',
    ...base(state),
    me: detail(mine, state.snapshot, keyOf),
    board: board(state, ranked, keyOf, dealerId),
    events: state.events.filter((e) => e.dealerId === dealerId).slice(0, 12).map(strip),
  }
}

export function pitView(state: LiveState, name: string, keyOf: KeyOf): PitView {
  const ranked = rankDealers(state.snapshot.dealers, state.snapshot.rules)
  return {
    role: 'pitboss',
    name,
    ...base(state),
    dealers: ranked.map((s) => detail(s, state.snapshot, keyOf)),
    board: board(state, ranked, keyOf),
    events: state.events.slice(0, 30).map(strip),
    problems: state.snapshot.problems,
  }
}
