import type { Dealer, MetricKey, MetricScore, Rule, Scored } from './types.ts'

export const METRICS: Record<MetricKey, { label: string; unit: string; digits: number }> = {
  hours: { label: 'Table hours', unit: 'h', digits: 1 },
  bjPod: { label: 'Blackjack POD', unit: '', digits: 1 },
  bacPod: { label: 'Baccarat POD', unit: '', digits: 1 },
  wheel: { label: 'Roulette wheel accuracy', unit: '%', digits: 1 },
  evaluation: { label: 'Evaluation', unit: '', digits: 0 },
  mistakes: { label: 'Mistakes', unit: '', digits: 0 },
}

export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[]

/** Placeholder rules, used until the sheet has a Scoring tab. Agree the real ones with management. */
export const DEFAULT_RULES: Rule[] = [
  { key: 'hours', weight: 20, zero: 0, full: 160 },
  { key: 'bjPod', weight: 10, zero: 40, full: 60 },
  { key: 'bacPod', weight: 10, zero: 50, full: 75 },
  { key: 'wheel', weight: 20, zero: 80, full: 100 },
  { key: 'evaluation', weight: 20, zero: 50, full: 100 },
  { key: 'mistakes', weight: 20, zero: 10, full: 0 },
]

const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10

export function formatValue(key: MetricKey, value: number | null): string {
  if (value === null) return 'No data'
  const { unit, digits } = METRICS[key]
  const n = Number(value.toFixed(digits)).toString()
  return unit === '%' ? `${n}%` : unit ? `${n} ${unit}` : n
}

function fraction(value: number, rule: Rule): number {
  if (rule.full === rule.zero) return value === rule.full ? 1 : 0
  return Math.min(1, Math.max(0, (value - rule.zero) / (rule.full - rule.zero)))
}

/**
 * Final score out of 100. A metric with no value (a dealer who never deals baccarat, say)
 * is left out and its weight is shared across the others, so nobody is marked down for it.
 */
export function scoreDealer(dealer: Dealer, rules: Rule[]): { score: number; metrics: MetricScore[] } {
  const usable = rules.filter((r) => dealer.stats[r.key] !== null)
  const total = usable.reduce((sum, r) => sum + r.weight, 0)
  let raw = 0
  const metrics = rules.map((rule): MetricScore => {
    const value = dealer.stats[rule.key]
    const max = value === null || total === 0 ? 0 : (rule.weight / total) * 100
    const points = value === null ? 0 : fraction(value, rule) * max
    raw += points
    return { key: rule.key, value, zero: rule.zero, full: rule.full, points: round1(points), max: round1(max) }
  })
  return { score: round1(raw), metrics }
}

/** Best score first. Equal scores share a rank (1, 2, 2, 4). */
export function rankDealers(dealers: Dealer[], rules: Rule[]): Scored[] {
  const scored = dealers
    .map((dealer) => ({ dealer, rank: 0, ...scoreDealer(dealer, rules) }))
    .sort((a, b) => b.score - a.score || a.dealer.name.localeCompare(b.dealer.name))
  scored.forEach((s, i) => {
    const prev = scored[i - 1]
    s.rank = prev && prev.score === s.score ? prev.rank : i + 1
  })
  return scored
}
