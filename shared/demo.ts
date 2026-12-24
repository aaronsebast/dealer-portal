import { addFeed, diffResults, luckyEvent } from './ingest.ts'
import { DEFAULT_SETTINGS, emptyResult } from './metrics.ts'
import type { Announcement, AuditEntry, Data, EvalSection, Evaluation, LuckyEntry, MonthResult, Person, Team } from './types.ts'

/*
  Made-up studio for demos. Every person, number and comment here is invented.
  The evaluation form follows the structure of the real one; the content does not come from it.
*/

export const DEMO_PASSWORD = 'demo1234'
export const DEMO_LOGINS = [
  { role: 'dealer', id: 'GP-112', label: 'Dealer' },
  { role: 'tm', id: 'TM-02', label: 'Team manager' },
  { role: 'om', id: 'OM-01', label: 'Operations manager' },
] as const

const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
const CURRENT = '2026-12'
const TODAY = '2026-12-24'

const TEAMS: Team[] = [
  { id: 'team-a', name: 'Team A', managerId: 'TM-01' },
  { id: 'team-b', name: 'Team B', managerId: 'TM-02' },
  { id: 'team-c', name: 'Team C', managerId: 'TM-03' },
  { id: 'team-d', name: 'Team D', managerId: 'TM-04' },
]

const DEALERS = [
  'Elza Bērziņa', 'Rihards Ozols', 'Priya Nair', 'Marta Ozoliņa', 'Daniils Volkovs', 'Sofija Lāce', 'Arjun Mehta', 'Anete Siliņa', 'Timurs Gromovs',
  'Agate Pētersone', 'Viktors Zariņš', 'Beatrise Rozīte', 'Jonas Tamm', 'Nora Eglīte', 'Kristaps Krūmiņš', 'Alina Popova', 'Mateo Silva', 'Ieva Kalēja',
  'Roberts Lapiņš', 'Nikita Smirnovs', 'Dace Vītola', 'Karan Shah', 'Liene Meiere', 'Emīls Strods', 'Maria Kowalska', 'Aigars Krēsliņš', 'Evelīna Zvaigzne',
  'Sanjay Pillai', 'Kate Murphy', 'Edgars Freimanis', 'Olga Ivanova', 'Raivis Sproģis', 'Megija Lūse', 'Tomass Brencis', 'Zane Upīte', 'Lukas Becker',
]

const SECTIONS: [string, number, string[]][] = [
  ['First impression', 20, ['Hair & hairstyle', 'Make up, face & groom', 'Uniform, nails & accessories', 'Facial expression']],
  ['Your behaviour', 20, ['Energy & enthusiasm', 'Focus & involvement', 'Movement & posture', 'Reactions']],
  ['Speech & commentary', 20, ['Game commentary basics', 'Game leading', 'Speech, language, communication', 'Avoid sensitive topics']],
  ['General procedures', 20, ['Timing of procedure', 'Dealing / spinning technique', 'Card placement / spin instructions', 'Other procedures']],
  ['Internal policy & discipline', 15, ['Correct behaviour on the studio floor', 'RO approvals']],
  ['Are you an outstanding dealer', 5, ['Self presentation', 'Energy / enthusiasm', 'Great communication skills', 'Technical skills']],
]

const NOTES: Record<string, [string, string]> = {
  'Game leading': ['Few statistics in the commentary', 'Use the hot and cold numbers on screen more often, and link them to the bets and payouts on offer, without suggesting past results affect the next one.'],
  'Dealing / spinning technique': ['Short spins from the right side', 'Put more power into spins from the right side so every spin reaches the required number of revolutions.'],
  'Timing of procedure': ['Late result announcements', 'Keep the result announcement and the next betting round on time, especially at busy tables.'],
  'Energy & enthusiasm': ['Energy dropped late in the shift', 'Keep the same energy in the last hour as in the first.'],
  'Card placement / spin instructions': ['Cards placed outside the marked area', 'Place each card fully inside its marked area so the camera reads it first time.'],
  'Game commentary basics': ['Bet options explained too briefly', 'Explain the main bet options and payouts at least once every few rounds.'],
  'Movement & posture': ['Leaning on the table', 'Keep an upright posture between rounds.'],
  'Reactions': ['Few reactions to player chat', 'React to player messages by name where it fits the game.'],
}

const OPENERS = [
  'Good energy at the table and a calm, confident pace throughout.',
  'A steady session with clear announcements and good table control.',
  'Professional presence for the whole shift, and players responded well to you.',
  'Nice work this month. Your announcements were clear and well timed.',
]
const CLOSERS = ['Keep it up.', 'Thank you for the effort this month.', 'Looking forward to the next evaluation.', 'Well done overall.']
const LUCKY_REASONS: [string, number][] = [
  ['Extra shift', 24],
  ['Covered a break at short notice', 8],
  ['Took an emergency table', 12],
  ['Stayed late to cover a table', 6],
  ['Swapped shifts to help the schedule', 6],
]

function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const r2 = (n: number) => Math.round(n * 100) / 100

/** Demo only. The real final score comes straight from each dealer's sheet. */
export function demoScore(r: MonthResult): number {
  const score =
    0.42 * (r.evaluation ?? 70) +
    12 * clamp01((3.95 - (r.bjPod ?? 3.95)) / 0.6) +
    12 * clamp01((36 - (r.baPod ?? 36)) / 5) +
    (r.wheel === null ? 6 : 10 * clamp01((r.wheel - 0.5) / 0.45)) +
    (r.hours ?? 0) / 40 -
    4.5 * (r.mistakes ?? 0)
  return r2(Math.max(5, score))
}

function evaluation(month: string, skill: number, rand: () => number, tm: string): Evaluation {
  const failed: string[] = []
  const sections: EvalSection[] = SECTIONS.map(([name, weight, items]) => ({
    name,
    weight,
    items: items.map((item) => {
      const outstanding = weight === 5
      const ok = outstanding ? rand() < skill * 0.6 : rand() < 0.62 + skill * 0.36
      if (!ok && !outstanding && NOTES[item]) failed.push(item)
      return { name: item, ok, note: !ok && NOTES[item] ? NOTES[item]![0] : '' }
    }),
  }))
  const score = sections.reduce((s, sec) => s + (sec.weight ?? 0) * (sec.items.filter((i) => i.ok).length / sec.items.length), 0)
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)]!
  const advice = failed.slice(0, 2).map((f) => NOTES[f]![1])
  const comment = [pick(OPENERS), ...advice, pick(CLOSERS)].join('\n\n')
  const day = 3 + Math.floor(rand() * 20)
  return {
    month,
    score: Math.round(score / 2.5) * 2.5,
    sections,
    comment,
    details: [
      { label: 'Date', value: `${String(day).padStart(2, '0')}.${month.slice(5)}.${month.slice(0, 4)}` },
      { label: 'Game', value: pick(['Roulette', 'Blackjack', 'Baccarat']) },
      { label: 'Evaluated by', value: tm },
    ],
  }
}

function person(id: string, name: string, role: Person['role'], teamId: string | null): Person {
  return { id, name, role, teamId, sheetId: role === 'dealer' ? `demo-sheet-${id}` : null, active: true }
}

export function demoData(now: number): Data {
  const rand = seeded(2026)
  const people: Person[] = [
    person('OM-01', 'Laura Kalniņa', 'om', null),
    person('OM-02', 'Martins Pauls', 'om', null),
    person('TM-01', 'Ilze Ozola', 'tm', 'team-a'),
    person('TM-02', 'Rahul Menon', 'tm', 'team-b'),
    person('TM-03', 'Katrīna Bite', 'tm', 'team-c'),
    person('TM-04', 'Oleg Sokolov', 'tm', 'team-d'),
  ]
  const results: Data['results'] = {}
  const evaluations: Data['evaluations'] = {}
  const lucky: LuckyEntry[] = []
  DEALERS.forEach((name, i) => {
    const id = `GP-${101 + i}`
    const teamId = TEAMS[i % 4]!.id
    people.push(person(id, name, 'dealer', teamId))
    const tm = people.find((p) => p.role === 'tm' && p.teamId === teamId)!.name
    const skill = id === 'GP-112' ? 0.58 : 0.15 + rand() * 0.8
    const noWheel = rand() < 0.08
    const joined = i % 9 === 8 ? 3 : 0
    const growth = (rand() - 0.35) * 0.05
    results[id] = []
    evaluations[id] = []
    MONTHS.forEach((month, m) => {
      if (m < joined) return
      const s = clamp01(skill + growth * m + (rand() - 0.5) * 0.12)
      const ev = evaluation(month, s, rand, tm)
      const partial = month === CURRENT ? 0.76 : 1
      const mistakes = Math.max(0, Math.round((1 - s) * 3.2 * rand() - 0.4))
      const r: MonthResult = {
        ...emptyResult(month),
        bjPod: r2(3.32 + (1 - s) * 0.78 + (rand() - 0.5) * 0.22),
        baPod: r2(30.6 + (1 - s) * 5 + (rand() - 0.5) * 1.4),
        wheel: noWheel || rand() < 0.04 ? null : Math.round((0.6 + s * 0.33 + (rand() - 0.5) * 0.08) * 1000) / 1000,
        evaluation: ev.score,
        hours: Math.round((88 + rand() * 72) * partial * 2) / 2,
        mistakes,
        totalMistakes: mistakes + Math.floor(rand() * 3),
      }
      r.finalScore = demoScore(r)
      results[id]!.unshift(r)
      evaluations[id]!.unshift(ev)
      const count = Math.floor(rand() * 3.2)
      for (let k = 0; k < count; k++) {
        const [reason, points] = LUCKY_REASONS[Math.floor(rand() * LUCKY_REASONS.length)]!
        const day = month === CURRENT ? 1 + Math.floor(rand() * 22) : 1 + Math.floor(rand() * 27)
        lucky.push({ id: `seed-${id}-${m}-${k}`, dealerId: id, date: `${month}-${String(day).padStart(2, '0')}`, points, reason, by: rand() < 0.5 ? 'Pit boss' : 'Scheduling', source: 'sheet' })
      }
    })
  })
  // The demo dealer sits a few points short of the next lucky block, so the progress ring has something to show.
  lucky.push({ id: 'seed-demo-1', dealerId: 'GP-112', date: '2026-12-06', points: 24, reason: 'Extra shift', by: 'Scheduling', source: 'sheet' })
  lucky.push({ id: 'seed-demo-2', dealerId: 'GP-112', date: '2026-12-15', points: 12, reason: 'Took an emergency table', by: 'Pit boss', source: 'sheet' })

  const notices: Announcement[] = [
    { id: 'n1', title: 'Holiday schedule is published', body: 'The schedule for 27 December to 8 January is in the usual place. Swap requests go to Scheduling by 26 December. Extra shifts over the holidays earn 24 lucky points each.', at: now - 3 * 3600e3, by: 'Laura Kalniņa', byId: 'OM-01', audience: 'all', pinned: true },
    { id: 'n2', title: 'Roulette spin refresher', body: 'A short refresher on spins from the right side, run by the team leads on 28 December at 10:00 in the training room. Fifteen minutes, no booking needed.', at: now - 26 * 3600e3, by: 'Rahul Menon', byId: 'TM-02', audience: 'team-b', pinned: false },
    { id: 'n3', title: 'Evaluations for December', body: 'December evaluations are being added to your sheet this week. Each one appears here as soon as your team manager saves it.', at: now - 50 * 3600e3, by: 'Martins Pauls', byId: 'OM-02', audience: 'all', pinned: false },
  ]
  const audit: AuditEntry[] = [
    { id: 'a1', at: now - 3 * 3600e3, actor: 'Laura Kalniņa', actorId: 'OM-01', text: 'Posted "Holiday schedule is published" to everyone' },
    { id: 'a2', at: now - 30 * 3600e3, actor: 'Martins Pauls', actorId: 'OM-02', text: 'Updated Lukas Becker (GP-136): team to Team D' },
    { id: 'a3', at: now - 52 * 3600e3, actor: 'Laura Kalniņa', actorId: 'OM-01', text: 'Added Lukas Becker (GP-136) as dealer' },
  ]
  const sheets: Data['sync']['sheets'] = {}
  for (const p of people) if (p.role === 'dealer') sheets[p.id] = { at: now - Math.floor(rand() * 50_000), modified: now - 3600e3, problems: [] }
  sheets['GP-119'] = { at: now - 40_000, modified: now - 7200e3, problems: ['Results tab, December: "n/a" under Wheel Acc% is not a number.'] }

  let data: Data = {
    people,
    teams: TEAMS,
    results,
    evaluations,
    lucky,
    settings: DEFAULT_SETTINGS,
    announcements: notices,
    audit,
    feed: [],
    sync: { lastAt: now - 20_000, sheets, problems: [] },
    sample: true,
    updatedAt: now,
  }
  for (let i = 0; i < 18; i++) data = demoTick(data, now - (18 - i) * 9 * 60_000, i, seeded(i + 7))
  return data
}

let counter = 0
const nextId = () => `d${Date.now().toString(36)}${(counter++).toString(36)}`

/** Pretends a sheet changed and the minute sync picked it up. Every third change is for the demo dealer. */
export function demoTick(data: Data, now: number, n: number, rand: () => number = Math.random): Data {
  const pool = data.people.filter((p) => p.role === 'dealer' && p.active && data.results[p.id]?.[0]?.month === CURRENT)
  const target = n % 3 === 0 ? pool.find((p) => p.id === 'GP-112') ?? pool[0]! : pool[Math.floor(rand() * pool.length)]!
  if (!target) return data
  const before = data.results[target.id]!
  const r = { ...before[0]! }
  let lucky = data.lucky
  const events = []
  const roll = rand()
  if (roll < 0.1) {
    const [reason, points] = LUCKY_REASONS[Math.floor(rand() * LUCKY_REASONS.length)]!
    const entry: LuckyEntry = { id: nextId(), dealerId: target.id, date: TODAY, points, reason, by: 'Pit boss', source: 'sheet' }
    lucky = [...lucky, entry]
    events.push(luckyEvent(entry, target.name, now, nextId()))
  } else if (roll < 0.15) {
    r.mistakes = (r.mistakes ?? 0) + 1
    r.totalMistakes = (r.totalMistakes ?? 0) + 1
  } else {
    r.hours = Math.round(((r.hours ?? 0) + 1 + rand() * 3) * 2) / 2
    const key = (['bjPod', 'baPod', 'wheel'] as const)[Math.floor(rand() * 3)]!
    const step = { bjPod: 0.06, baPod: 0.5, wheel: 0.012 }[key]
    const range = { bjPod: [3.2, 4.3], baPod: [30, 37], wheel: [0.55, 0.97] }[key]
    if (r[key] !== null) {
      const better = key === 'wheel' ? 1 : -1
      const v = r[key]! + (rand() < 0.55 ? better : -better) * step * (0.4 + rand())
      r[key] = key === 'wheel' ? Math.round(Math.min(range[1]!, Math.max(range[0]!, v)) * 1000) / 1000 : r2(Math.min(range[1]!, Math.max(range[0]!, v)))
    }
  }
  r.finalScore = demoScore(r)
  const after = [r, ...before.slice(1)]
  events.push(...diffResults(target, before, after, now, nextId))
  const next: Data = {
    ...data,
    lucky,
    results: { ...data.results, [target.id]: after },
    sync: { ...data.sync, lastAt: now, sheets: { ...data.sync.sheets, [target.id]: { at: now, modified: now, problems: data.sync.sheets[target.id]?.problems ?? [] } } },
    updatedAt: now,
  }
  return addFeed(next, events)
}
