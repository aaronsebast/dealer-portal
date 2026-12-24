import { DEFAULT_RULES } from './score.ts'
import { applySnapshot, ranksOf, type LiveState } from './views.ts'
import type { Dealer, MetricKey, Mistake, Snapshot } from './types.ts'

/** Invented people and numbers. Nothing here describes a real dealer or a real bonus. */
const PEOPLE: [string, string, number, number, number | null, number | null, number, number][] = [
  // id, name, level, hours, blackjack POD, baccarat POD, wheel accuracy, evaluation
  ['D101', 'Elza K.', 5, 142, 57.2, 70.4, 97.1, 93],
  ['D102', 'Rihards B.', 4, 150, 55.8, 71.6, 95.8, 91],
  ['D103', 'Priya N.', 4, 138, 58.1, 69.2, 96.4, 94],
  ['D104', 'Marta O.', 3, 139, 55.6, 69.4, 96.5, 91],
  ['D105', 'Daniils V.', 3, 148, 55.2, 69.0, 95.7, 90],
  ['D106', 'Sofija L.', 3, 128, 55.1, 68.1, 95.2, 89],
  ['D107', 'Arjun M.', 3, 146, 52.4, 66.0, 93.8, 86],
  ['D108', 'Anete S.', 2, 120, 53.0, null, 94.6, 87],
  ['D109', 'Timurs G.', 2, 132, 50.7, 64.9, 92.7, 82],
  ['D110', 'Laura P.', 2, 112, 51.9, 65.3, 93.1, 84],
  ['D111', 'Viktors Z.', 2, 124, 49.8, 63.2, 91.5, 80],
  ['D112', 'Beatrise R.', 1, 96, 50.2, 62.7, 92.0, 81],
  ['D113', 'Jonas T.', 1, 104, 47.6, 60.8, 90.3, 76],
  ['D114', 'Nora E.', 1, 88, 48.3, 61.5, 89.9, 78],
]
const COUNTS = [1, 1, 2, 2, 2, 3, 3, 2, 4, 3, 5, 4, 6, 5]
const KINDS: [string, string][] = [
  ['Blackjack', 'Card exposed too early'],
  ['Roulette', 'Late "no more bets" call'],
  ['Baccarat', 'Third card drawn out of order'],
  ['Roulette', 'Invalid spin, fewer than three turns'],
  ['Blackjack', 'Wrong total announced'],
  ['Baccarat', 'Result announced before the reveal'],
]

/** The dealer you become when you try the demo. */
export const DEMO_ME = 'D104'

const kind = (i: number) => KINDS[i % KINDS.length]!

export function demoState(now: number): LiveState {
  const mistakes: Mistake[] = []
  const dealers = PEOPLE.map(([id, name, level, hours, bjPod, bacPod, wheel, evaluation], i): Dealer => {
    for (let n = 0; n < COUNTS[i]!; n++) {
      const [game, type] = kind(i + n * 2)
      mistakes.push({ dealerId: id, date: `${3 + n * 4} Dec`, game, type, comment: '' })
    }
    return { id, name, level, stats: { hours, bjPod, bacPod, wheel, evaluation, mistakes: COUNTS[i]! } }
  })
  const snapshot: Snapshot = {
    period: 'December 2026',
    dealers,
    mistakes,
    rules: DEFAULT_RULES,
    levels: [
      { level: 1, minScore: 0, bonus: 'No bonus' },
      { level: 2, minScore: 60, bonus: '€50' },
      { level: 3, minScore: 72, bonus: '€100' },
      { level: 4, minScore: 82, bonus: '€175' },
      { level: 5, minScore: 86, bonus: '€300' },
    ],
    problems: [],
  }
  const state: LiveState = { snapshot, events: [], dayRanks: ranksOf(snapshot), updatedAt: now, sample: true }
  // A little history, so the first screen is not empty.
  let s = state
  for (let i = 0; i < 24; i++) s = demoTick(s, now - (24 - i) * 7 * 60_000, i)
  return s
}

const STEP: Record<Exclude<MetricKey, 'mistakes'>, { by: number; min: number; max: number }> = {
  hours: { by: 1, min: 0, max: 172 },
  bjPod: { by: 1.2, min: 44, max: 62 },
  bacPod: { by: 1.5, min: 56, max: 77 },
  wheel: { by: 0.7, min: 86, max: 99.6 },
  evaluation: { by: 2, min: 70, max: 99 },
}

/** Pretends a pit boss just changed one cell. Every third change is for the demo dealer. */
export function demoTick(state: LiveState, now: number, n: number, rand: () => number = Math.random): LiveState {
  const { snapshot } = state
  const index = n % 3 === 0
    ? snapshot.dealers.findIndex((d) => d.id === DEMO_ME)
    : Math.floor(rand() * snapshot.dealers.length)
  const target = snapshot.dealers[index]!
  const start = PEOPLE.find((p) => p[0] === target.id)!
  const stats = { ...target.stats }
  let mistakes = snapshot.mistakes
  if (rand() < 0.08 && stats.mistakes! < 8) {
    const [game, type] = kind(Math.floor(rand() * KINDS.length))
    stats.mistakes = stats.mistakes! + 1
    mistakes = [...mistakes, { dealerId: target.id, date: '24 Dec', game, type, comment: '' }]
  } else {
    const keys = (Object.keys(STEP) as (keyof typeof STEP)[]).filter((k) => stats[k] !== null)
    const key = keys[Math.floor(rand() * keys.length)]!
    const { by, min, max } = STEP[key]
    const origin = { hours: start[3], bjPod: start[4], bacPod: start[5], wheel: start[6], evaluation: start[7] }[key]!
    const value = stats[key]!
    // Drift, but lean back towards where this dealer started. Hours only go up.
    const up = key === 'hours' || rand() < (value > origin ? 0.4 : 0.65)
    const size = by * (0.5 + rand())
    const next = Math.min(max, Math.max(min, value + (up ? size : -size)))
    stats[key] = key === 'evaluation' ? Math.round(next) : key === 'hours' ? Math.round(next * 2) / 2 : Math.round(next * 10) / 10
  }
  const dealers = snapshot.dealers.map((d, i) => (i === index ? { ...d, stats } : d))
  return applySnapshot(state, { ...snapshot, dealers, mistakes }, now, false)
}
