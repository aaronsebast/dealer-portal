import { addFeed, diffResults, luckyEvent, makeAgents, snapshot } from './agents.ts'
import { DEFAULT_SETTINGS, emptyResult } from './metrics.ts'
import { EVALUATION_FORM, type RawSheet, type RawTab } from './sheet.ts'
import type { Alert, Announcement, AuditEntry, Data, EvalImage, EvalSection, Evaluation, LuckyEntry, MonthResult, Person, Team } from './types.ts'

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
const TODAY = '2026-12-25'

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

const SECTIONS = EVALUATION_FORM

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
    2.2 * (r.mistakes ?? 0)
  return r2(Math.max(5, score))
}

/** Drawn stand-ins for the photos a team manager sometimes adds to an evaluation. */
function photo(kind: 'card' | 'spin'): string {
  const svg =
    kind === 'card'
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#16261f"/><path d="M40 60h560v40c0 150-125 260-280 260S40 250 40 100z" fill="#1f5a43"/><path d="M90 110h460" stroke="#d9c58a" stroke-width="3" stroke-dasharray="10 8" fill="none"/>${[150, 245, 340, 435].map((x) => `<rect x="${x}" y="190" width="56" height="78" rx="6" fill="none" stroke="#d9c58a" stroke-width="2" opacity=".6"/>`).join('')}<rect x="252" y="200" width="56" height="78" rx="6" fill="#f4f1ea"/><rect x="455" y="226" width="56" height="78" rx="6" fill="#f4f1ea" transform="rotate(14 483 265)"/><circle cx="486" cy="262" r="62" fill="none" stroke="#ff4d5e" stroke-width="5"/></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#1b1424"/><circle cx="320" cy="200" r="160" fill="#3a2a1a"/><circle cx="320" cy="200" r="132" fill="#1d1d1d" stroke="#c8a24a" stroke-width="4"/>${Array.from({ length: 37 }, (_, i) => `<path d="M320 200 L${(320 + 132 * Math.cos((i * 2 * Math.PI) / 37)).toFixed(1)} ${(200 + 132 * Math.sin((i * 2 * Math.PI) / 37)).toFixed(1)} A132 132 0 0 1 ${(320 + 132 * Math.cos(((i + 1) * 2 * Math.PI) / 37)).toFixed(1)} ${(200 + 132 * Math.sin(((i + 1) * 2 * Math.PI) / 37)).toFixed(1)}Z" fill="${i === 0 ? '#1f8a4c' : i % 2 ? '#b3202f' : '#121212'}"/>`).join('')}<circle cx="320" cy="200" r="70" fill="#5a3c20"/><circle cx="430" cy="128" r="9" fill="#fff"/><path d="M180 330 C 250 360, 390 360, 460 320" stroke="#ff4d5e" stroke-width="5" fill="none" stroke-dasharray="14 10"/></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

function evaluation(month: string, skill: number, rand: () => number): Evaluation {
  const failed: string[] = []
  const sections: EvalSection[] = SECTIONS.map(([name, weight, items]) => ({
    name,
    weight,
    items: items.map((item) => {
      const outstanding = weight === 5
      const ok = outstanding ? rand() < skill * 0.6 : rand() < 0.62 + skill * 0.36
      if (!ok && !outstanding && NOTES[item]) failed.push(item)
      return { name: item, ok, note: !ok && NOTES[item] ? NOTES[item]![0] : '', ...(!ok && NOTES[item] && item === 'Card placement / spin instructions' ? { remark: 'WARNING', flag: true } : {}) }
    }),
  }))
  const score = sections.reduce((s, sec) => s + (sec.weight ?? 0) * (sec.items.filter((i) => i.ok).length / sec.items.length), 0)
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)]!
  const advice = failed.slice(0, 2).map((f) => NOTES[f]![1])
  const comment = [pick(OPENERS), ...advice, pick(CLOSERS)].join('\n\n')
  const day = 3 + Math.floor(rand() * 20)
  const table = pick(['Roulette 2', 'Blackjack 4', 'Baccarat 1'])
  const time = `${String(8 + Math.floor(rand() * 14)).padStart(2, '0')}:${String(Math.floor(rand() * 60)).padStart(2, '0')}`
  const images: EvalImage[] = []
  if (failed.includes('Card placement / spin instructions')) images.push({ src: photo('card'), caption: 'Card placed outside the marked area' })
  if (failed.includes('Dealing / spinning technique')) images.push({ src: photo('spin'), caption: 'Spin from the right side, under the required revolutions' })
  return {
    month,
    score: Math.round(score / 2.5) * 2.5,
    sections,
    comment,
    images,
    date: `${month}-${String(day).padStart(2, '0')}`,
    time,
    table,
    details: [
      { label: 'Date & Time', value: `${day}/${Number(month.slice(5))}/${month.slice(0, 4)}; ${time}` },
      { label: 'Table', value: table },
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
    const skill = id === 'GP-112' ? 0.58 : 0.15 + rand() * 0.8
    const noWheel = rand() < 0.08
    const joined = i % 9 === 8 ? 3 : 0
    const growth = (rand() - 0.35) * 0.05
    results[id] = []
    evaluations[id] = []
    MONTHS.forEach((month, m) => {
      if (m < joined) return
      const s = clamp01(skill + growth * m + (rand() - 0.5) * 0.12)
      const ev = evaluation(month, s, rand)
      const partial = month === CURRENT ? 0.76 : 1
      const mistakes = id === 'GP-112' && month === CURRENT ? 5 : Math.max(0, Math.round((1 - s) * 4.4 * rand() - 0.3))
      if (id === 'GP-112' && month === CURRENT) {
        // Shows a warning in the demo: a tick, a note and a red remark, as team managers write them.
        const item = ev.sections[3]!.items[2]!
        Object.assign(item, { ok: true, note: 'Card placed outside the marked area', remark: 'WARNING', flag: true })
      }
      const r: MonthResult = {
        ...emptyResult(month),
        bjPod: r2(3.32 + (1 - s) * 0.78 + (rand() - 0.5) * 0.22),
        baPod: r2(30.6 + (1 - s) * 5 + (rand() - 0.5) * 1.4),
        wheel: noWheel || rand() < 0.04 ? null : Math.round((0.6 + s * 0.33 + (rand() - 0.5) * 0.08) * 1000) / 1000,
        evaluation: ev.score,
        hours: Math.round((88 + rand() * 72) * partial * 2) / 2,
        mistakes,
        totalMistakes: null,
      }
      if (id === 'GP-112' && month === CURRENT) r.baPod = 34.62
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
  // The demo dealer matches the worked example: 5 mistakes and 52 lucky points, so 2 are cleared and 3 remain.
  for (let i = lucky.length - 1; i >= 0; i--) if (lucky[i]!.dealerId === 'GP-112' && lucky[i]!.date.startsWith(CURRENT)) lucky.splice(i, 1)
  lucky.push(
    { id: 'seed-demo-1', dealerId: 'GP-112', date: '2026-12-06', points: 24, reason: 'Extra shift', by: 'Scheduling', source: 'sheet' },
    { id: 'seed-demo-2', dealerId: 'GP-112', date: '2026-12-11', points: 12, reason: 'Took an emergency table', by: 'Pit boss', source: 'sheet' },
    { id: 'seed-demo-3', dealerId: 'GP-112', date: '2026-12-15', points: 8, reason: 'Covered a break at short notice', by: 'Pit boss', source: 'sheet' },
    { id: 'seed-demo-4', dealerId: 'GP-112', date: '2026-12-19', points: 8, reason: 'Covered a break at short notice', by: 'Pit boss', source: 'sheet' },
  )

  const notices: Announcement[] = [
    { id: 'n0', title: 'Studio 2 closes at 18:00 on 31 December', body: 'All tables in Studio 2 close at 18:00 on New Year’s Eve. If your shift is affected, check the updated schedule today and confirm with Scheduling.', at: now - 40 * 60e3, by: 'Laura Kalniņa', byId: 'OM-01', audience: 'all', people: [], priority: 'urgent', pinned: false, readBy: {} },
    { id: 'n1', title: 'Holiday schedule is published', body: 'The schedule for 27 December to 8 January is in the usual place. Swap requests go to Scheduling by 26 December. Extra shifts over the holidays earn 24 lucky points each.', at: now - 3 * 3600e3, by: 'Laura Kalniņa', byId: 'OM-01', audience: 'all', people: [], priority: 'normal', pinned: true, readBy: {} },
    { id: 'n2', title: 'Roulette spin refresher', body: 'A short refresher on spins from the right side, run by the team leads on 28 December at 10:00 in the training room. Fifteen minutes, no booking needed.', at: now - 26 * 3600e3, by: 'Rahul Menon', byId: 'TM-02', audience: 'team-b', people: [], priority: 'normal', pinned: false, readBy: {} },
    { id: 'n3', title: 'Evaluations for December', body: 'December evaluations are being added to your sheet this week. Each one appears here as soon as your team manager saves it.', at: now - 50 * 3600e3, by: 'Martins Pauls', byId: 'OM-02', audience: 'all', people: [], priority: 'normal', pinned: false, readBy: {} },
  ]
  const audit: AuditEntry[] = [
    { id: 'a1', at: now - 3 * 3600e3, actor: 'Laura Kalniņa', actorId: 'OM-01', text: 'Posted "Holiday schedule is published" to everyone' },
    { id: 'a2', at: now - 30 * 3600e3, actor: 'Martins Pauls', actorId: 'OM-02', text: 'Updated Lukas Becker (GP-136): team to Team D' },
    { id: 'a3', at: now - 52 * 3600e3, actor: 'Laura Kalniņa', actorId: 'OM-01', text: 'Added Lukas Becker (GP-136) as dealer' },
  ]
  // Some dealers have already read the notices.
  for (const n of notices) for (const p of people) if (p.role === 'dealer' && (p.id !== 'GP-112' || n.priority === 'urgent') && rand() < (n.priority === 'urgent' ? (p.id === 'GP-112' ? 2 : 0.45) : 0.7)) n.readBy[p.id] = n.at + Math.floor(rand() * 3600e3)
  const sheets: Data['sync']['sheets'] = {}
  for (const p of people) if (p.role === 'dealer') sheets[p.id] = { at: now - Math.floor(rand() * 40_000), modified: now - 3600e3, problems: [], tabs: 8, cells: 430 + Math.floor(rand() * 40) }
  sheets['GP-119'] = { at: now - 20_000, modified: now - 7200e3, tabs: 8, cells: 441, problems: ['Results tab, December: "n/a" under Wheel Acc% is not a number.'] }

  const agents = makeAgents()
  for (const a of Object.values(agents)) Object.assign(a, { lastRun: now - 20_000, checked: a.id === 'lsk' ? 1728 : a.id === 'evaluation' ? 828 : 216, changed: 0, issues: 0, state: 'ok', note: a.id === 'lsk' ? 'All agents checked, nothing wrong' : 'Everything up to date' })
  agents.wheel = { ...agents.wheel, issues: 1, state: 'warn', note: '1 value(s) held back' }
  agents.lsk = { ...agents.lsk, issues: 1, state: 'warn', note: '1 problem(s) reported to admins' }
  const alerts: Alert[] = [
    { id: 'al1', key: 'range:GP-119:2026-12:wheel', at: now - 40_000, first: now - 5 * 3600e3, count: 41, severity: 'warn', agent: 'wheel', dealerId: 'GP-119', text: 'Roberts Lapiņš (GP-119), 2026-12: Wheel accuracy reads "n/a", which is not a number. The last good value is kept until the sheet is fixed.', resolved: false },
    { id: 'al2', key: 'delay:sync', at: now - 26 * 3600e3, first: now - 26 * 3600e3 - 9 * 60e3, count: 9, severity: 'error', agent: 'lsk', dealerId: null, text: 'No update arrived from the Google Sheets for 9 minutes. It started again on its own.', resolved: true },
  ]

  let data: Data = {
    people,
    teams: TEAMS,
    results,
    evaluations,
    lucky,
    overrides: {},
    evalEdits: {},
    access: { all: [], people: {} },
    settings: DEFAULT_SETTINGS,
    announcements: notices,
    audit,
    feed: [],
    sync: { lastAt: now - 20_000, sheets, problems: [] },
    agents,
    alerts,
    history: {},
    brand: { logo: null },
    sample: true,
    readOnly: true,
    updatedAt: now,
  }
  // Daily snapshots for December, so the weekly view has something to show.
  for (let d = 1; d <= 24; d++) {
    const day = `2026-12-${String(d).padStart(2, '0')}`
    const share = d / 24
    const snap: Data['history'][string] = {}
    for (const p of people) {
      if (p.role !== 'dealer') continue
      const [dec, nov] = [results[p.id]?.[0], results[p.id]?.[1]]
      if (!dec || dec.month !== CURRENT) continue
      const mix = (k: 'finalScore' | 'bjPod' | 'baPod' | 'wheel') => (dec[k] === null ? null : nov?.[k] == null ? dec[k] : Math.round((nov[k]! + (dec[k]! - nov[k]!) * share) * 1000) / 1000)
      snap[p.id] = { finalScore: mix('finalScore'), bjPod: mix('bjPod'), baPod: mix('baPod'), wheel: mix('wheel'), mistakes: Math.round((dec.mistakes ?? 0) * share), hours: Math.round((dec.hours ?? 0) * share * 2) / 2, evaluation: dec.evaluation, lucky: lucky.filter((e) => e.dealerId === p.id && e.date >= '2026-12-01' && e.date <= day).reduce((s, e) => s + e.points, 0) }
    }
    data.history[day] = snap
  }
  for (let i = 0; i < 18; i++) data = demoTick(data, now - (18 - i) * 9 * 60_000, i, seeded(i + 7))
  const fresh = Object.fromEntries(Object.entries(data.sync.sheets).map(([k, s], i) => [k, { ...s, at: now - 3000 - i * 1100 }]))
  return { ...data, sync: { ...data.sync, sheets: fresh, lastAt: now - 4000 } }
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
  if (roll < 0.1 && target.id !== 'GP-112') {
    const [reason, points] = LUCKY_REASONS[Math.floor(rand() * LUCKY_REASONS.length)]!
    const entry: LuckyEntry = { id: nextId(), dealerId: target.id, date: TODAY, points, reason, by: 'Pit boss', source: 'sheet' }
    lucky = [...lucky, entry]
    events.push(luckyEvent(entry, target.name, now, nextId()))
  } else if (roll < 0.15 && target.id !== 'GP-112') {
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
  // The sheets that have waited longest are read again, like the real reader does.
  const old = Object.entries(data.sync.sheets).sort((a, b) => (a[1].at ?? 0) - (b[1].at ?? 0)).slice(0, 5)
  const next: Data = {
    ...data,
    lucky,
    results: { ...data.results, [target.id]: after },
    sync: { ...data.sync, lastAt: now, sheets: { ...data.sync.sheets, ...Object.fromEntries(old.map(([k, s]) => [k, { ...s, at: now }])), [target.id]: { ...data.sync.sheets[target.id], at: now, modified: now, problems: data.sync.sheets[target.id]?.problems ?? [] } } },
    agents: Object.fromEntries(Object.entries(data.agents).map(([k, a]) => [k, { ...a, lastRun: now, changed: k === 'lsk' ? 0 : events.length ? 1 : 0 }])) as Data['agents'],
    updatedAt: now,
  }
  return snapshot(addFeed(next, events), TODAY)
}

/** The demo dealer's Google Sheet, laid out like the studio's: a Results tab, the form template and one tab per month. */
export function demoSheet(data: Data, id: string): RawSheet {
  const who = data.people.find((p) => p.id === id)
  const name = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`))
  const make = (rows: unknown[][]): RawTab => {
    const width = Math.max(...rows.map((r) => r.length))
    const values = rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
    return { values, display: values.map((r) => r.map((v) => (typeof v === 'boolean' ? String(v).toUpperCase() : String(v)))) }
  }
  const n = (v: number | null, digits: number, unit = '') => (v === null ? '' : `${v.toFixed(digits)}${unit}`)
  const results = make([
    [who?.name ?? '', id, '', '', 'POD targets:', '< 3.70', '> 50%', '< 33.5', ''],
    ['MONTH:', 'Mistakes', 'Total Mistakes', 'Table hours', 'Evaluation', 'BJ POD', 'Wheel Acc%', 'BA POD', 'Final Score:'],
    ...(data.results[id] ?? []).map((r) => {
      const points = data.lucky.filter((e) => e.dealerId === id && e.date.startsWith(r.month)).reduce((s, e) => s + e.points, 0)
      return [name(r.month), r.mistakes ?? '', r.mistakes === null ? '' : Math.max(0, r.mistakes - Math.floor(points / data.settings.luckyPerMistake)), n(r.hours, 1), n(r.evaluation, 1, '%'), n(r.bjPod, 2), n(r.wheel === null ? null : r.wheel * 100, 1, '%'), n(r.baPod, 2), n(r.finalScore, 2)]
    }),
  ])
  const form = (e: Evaluation | null): RawTab => {
    const rows: unknown[][] = [['', '', 'Date & Time', '', 'Table'], ['', '', e?.details[0]?.value ?? '', '', e?.table ?? '']]
    const merges: RawTab['merges'] = [[0, 0, 2, 2], [0, 2, 1, 2], [1, 2, 1, 2]]
    const red: string[] = []
    for (const s of e?.sections ?? SECTIONS.map(([title, weight, items]) => ({ name: title, weight, items: items.map((i) => ({ name: i, ok: false, note: '', remark: '', flag: false })) }))) {
      const last = s.weight === 5
      merges.push([rows.length, last ? 0 : 2, 1, last ? 4 : 2])
      rows.push(last ? [s.name, '', '', '', '5%'] : [s.name, '', `${s.weight}%`, '', 'Remarks'])
      for (const i of s.items) {
        if (last) merges.push([rows.length, 0, 1, 4])
        else merges.push([rows.length, 2, 1, 2])
        if (i.flag) red.push(`${rows.length},4`)
        rows.push(last ? [i.name, '', '', '', !!i.ok] : [i.name, !!i.ok, i.note, '', i.remark ?? ''])
      }
    }
    merges.push([rows.length, 0, 1, 3], [rows.length, 3, 1, 2], [rows.length + 1, 0, 1, 5], [rows.length + 2, 0, 1, 5])
    rows.push(['EVALUATION PER SHIFT', '', '', e ? `${e.score}%` : '0%', ''], ['Commentary from Team Manager:'], [e?.comment ?? ''])
    return { ...make(rows), merges, red }
  }
  return {
    sheetId: who?.sheetId ?? id,
    tabs: { Results: results, 'V9 template': form(null), ...Object.fromEntries((data.evaluations[id] ?? []).map((e) => [`${name(e.month)} ${e.month.slice(0, 4)}`, form(e)])) },
  }
}
