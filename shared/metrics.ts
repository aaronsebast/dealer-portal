import type { LuckyEntry, MonthKey, MonthResult, Overrides, ResultKey, Settings, TargetKey } from './types.ts'

export interface MetricInfo {
  label: string
  short: string
  better: 'lower' | 'higher' | null
  /** Turns a stored value into display text. */
  format: (n: number) => string
}

const fixed = (digits: number) => (n: number) => n.toFixed(digits)
const trim = (digits: number) => (n: number) => String(Number(n.toFixed(digits)))

export const METRICS: Record<ResultKey, MetricInfo> = {
  finalScore: { label: 'Final score', short: 'Score', better: 'higher', format: fixed(2) },
  bjPod: { label: 'Blackjack POD', short: 'BJ POD', better: 'lower', format: fixed(2) },
  baPod: { label: 'Baccarat POD', short: 'BA POD', better: 'lower', format: fixed(2) },
  wheel: { label: 'Wheel accuracy', short: 'Wheel', better: 'higher', format: (n) => `${(n * 100).toFixed(1)}%` },
  evaluation: { label: 'Evaluation', short: 'Eval.', better: 'higher', format: trim(2) },
  hours: { label: 'Table hours', short: 'Hours', better: 'higher', format: (n) => `${n.toFixed(1)} h` },
  mistakes: { label: 'Mistakes', short: 'Mistakes', better: 'lower', format: trim(0) },
  totalMistakes: { label: 'Total mistakes', short: 'Total', better: 'lower', format: trim(0) },
}

export const RESULT_KEYS = Object.keys(METRICS) as ResultKey[]
export const TARGET_KEYS: TargetKey[] = ['bjPod', 'baPod', 'wheel']
/** The only stats anyone may see about another dealer, and only in the top 10. */
export const PUBLIC_KEYS = ['finalScore', 'bjPod', 'baPod', 'wheel', 'mistakes', 'totalMistakes'] as const

export const DEFAULT_SETTINGS: Settings = {
  targets: {
    bjPod: { value: 3.7, better: 'lower' },
    baPod: { value: 33.5, better: 'lower' },
    wheel: { value: 0.5, better: 'higher' },
  },
  luckyPerMistake: 24,
}

export const show = (key: ResultKey, value: number | null | undefined) =>
  value === null || value === undefined ? '–' : METRICS[key].format(value)

/** The same test the sheet uses: strictly below or above the target. */
export function onTarget(key: ResultKey, value: number | null | undefined, settings: Settings): boolean | null {
  if (value === null || value === undefined || !(key in settings.targets)) return null
  const t = settings.targets[key as TargetKey]
  return t.better === 'lower' ? value < t.value : value > t.value
}

/** Positive when the change is an improvement. */
export function improvement(key: ResultKey, before: number | null | undefined, after: number | null | undefined): number | null {
  if (before === null || before === undefined || after === null || after === undefined) return null
  const better = METRICS[key].better
  if (!better) return null
  return better === 'lower' ? before - after : after - before
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const LOCALES: Record<string, string> = { en: 'en-GB', lv: 'lv-LV', ru: 'ru-RU' }

export const monthName = (key: MonthKey, short = false, lang = 'en') => {
  const [y, m] = key.split('-').map(Number)
  if (!y || !m) return key
  const date = new Date(Date.UTC(y, m - 1, 15))
  const fmt = new Intl.DateTimeFormat(LOCALES[lang] ?? 'en-GB', short ? { month: 'short', timeZone: 'UTC' } : { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const text = fmt.format(date).replace('.', '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const monthIndex = (name: string): number => {
  const n = name.trim().toLowerCase()
  if (n.length < 3) return -1
  return MONTHS.findIndex((m) => m.toLowerCase().startsWith(n.slice(0, 3)))
}

export const toMonthKey = (year: number, index: number): MonthKey => `${year}-${String(index + 1).padStart(2, '0')}`

export const previousMonth = (months: MonthKey[], month: MonthKey): MonthKey | null => {
  const sorted = [...months].sort()
  const i = sorted.indexOf(month)
  return i > 0 ? sorted[i - 1]! : null
}

export interface LuckyStatus {
  points: number
  /** Mistakes cleared: one for every full block of points. */
  cleared: number
  /** Points already counted towards the next block. */
  progress: number
  /** Points still needed to clear the next mistake. */
  toNext: number
  entries: LuckyEntry[]
}

/** Lucky points earned in a month. Every full block (24 by default) clears one mistake. */
export function luckyFor(entries: LuckyEntry[], month: MonthKey, per: number): LuckyStatus {
  const mine = entries.filter((e) => e.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date))
  const points = Math.max(0, mine.reduce((s, e) => s + e.points, 0))
  const cleared = Math.floor(points / per)
  const progress = points % per
  return { points, cleared, progress, toNext: per - progress, entries: mine }
}

/** Mistakes left after lucky points. Never below zero: unused blocks do not go negative. */
export const afterLucky = (mistakes: number | null, cleared: number) => (mistakes === null ? null : Math.max(0, mistakes - cleared))

/** Lays admin edits over the sheet's numbers. */
export function withOverrides(results: MonthResult[], edits: Overrides[string] | undefined): MonthResult[] {
  if (!edits) return results
  const months = new Set([...results.map((r) => r.month), ...Object.keys(edits)])
  return [...months]
    .map((m) => ({ ...(results.find((r) => r.month === m) ?? emptyResult(m)), ...(edits[m] ?? {}) }))
    .sort((a, b) => b.month.localeCompare(a.month))
}

/** Total mistakes = mistakes minus one for every block of lucky points, unless an admin set it by hand. */
export function withLucky(results: MonthResult[], entries: LuckyEntry[], per: number, edits?: Overrides[string]): MonthResult[] {
  return results.map((r) => (edits?.[r.month]?.totalMistakes !== undefined ? r : { ...r, totalMistakes: afterLucky(r.mistakes, luckyFor(entries, r.month, per).cleared) }))
}

export function average<K extends string>(rows: Partial<Record<K, number | null>>[], keys: readonly K[]): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {}
  for (const key of keys) {
    const vals = rows.map((r) => r[key]).filter((v): v is number => v !== null && v !== undefined)
    if (vals.length) out[key] = vals.reduce((a, b) => a + b, 0) / vals.length
  }
  return out
}

export function total(results: MonthResult[], key: ResultKey): number {
  return results.reduce((s, r) => s + (r[key] ?? 0), 0)
}

/** Highest score first. Equal scores share a rank (1, 2, 2, 4). Rows with no score are left out. */
export function rankBy<T extends { name: string }>(rows: T[], score: (r: T) => number | null): (T & { rank: number })[] {
  const ranked = rows
    .filter((r) => score(r) !== null)
    .sort((a, b) => score(b)! - score(a)! || a.name.localeCompare(b.name))
    .map((r) => ({ ...r, rank: 0 }))
  ranked.forEach((r, i) => {
    const prev = ranked[i - 1]
    r.rank = prev && score(prev) === score(r) ? prev.rank : i + 1
  })
  return ranked
}

export const emptyResult = (month: MonthKey): MonthResult => ({
  month,
  finalScore: null,
  bjPod: null,
  baPod: null,
  wheel: null,
  evaluation: null,
  hours: null,
  mistakes: null,
  totalMistakes: null,
})

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
