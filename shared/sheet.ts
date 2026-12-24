import { DEFAULT_RULES, METRICS, METRIC_KEYS } from './score.ts'
import type { Dealer, Level, MetricKey, Mistake, Role, Rule, Snapshot } from './types.ts'

/** One tab as Apps Script sends it: raw values, and the text exactly as the sheet shows it. */
export interface RawTab {
  values: unknown[][]
  display: string[][]
}
export interface RawSheet {
  period?: string
  tabs: Record<string, RawTab | undefined>
}

/** Login rows are kept apart from the snapshot so access codes never reach a view. */
export interface Login {
  id: string
  name: string
  role: Role
  code: string
}

const HEADERS: Record<string, string[]> = {
  id: ['dealer id', 'id', 'employee id'],
  name: ['name', 'dealer', 'dealer name'],
  role: ['role'],
  code: ['access code', 'code', 'pin'],
  level: ['level'],
  hours: ['table hours', 'hours'],
  bjPod: ['blackjack pod', 'bj pod'],
  bacPod: ['baccarat pod', 'bac pod'],
  wheel: ['roulette wheel accuracy', 'wheel accuracy', 'roulette accuracy'],
  evaluation: ['evaluation', 'evaluation score'],
  mistakes: ['mistakes'],
  date: ['date'],
  game: ['game', 'table'],
  type: ['mistake', 'type'],
  comment: ['comment', 'note', 'notes'],
  metric: ['metric'],
  weight: ['weight'],
  zero: ['0 points at', 'zero points at'],
  full: ['full points at'],
  bonus: ['bonus'],
  minScore: ['score needed', 'min score', 'minimum score'],
}

const clean = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

interface Cell {
  text: string
  num: number | null
  bad: boolean
}

export function parseNumber(value: unknown, display: string): { num: number | null; bad: boolean } {
  const text = display.trim()
  if (text === '' || text === '-') return { num: null, bad: false }
  const percent = text.endsWith('%')
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { num: null, bad: true }
    // A cell formatted as a percentage holds 0.975 and shows 97.5%.
    return { num: percent ? Math.round(value * 1e6) / 1e4 : value, bad: false }
  }
  const n = Number(text.replace('%', '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? { num: n, bad: false } : { num: null, bad: true }
}

function readTab(tab: RawTab | undefined): { row: number; get: (key: string) => Cell; has: (key: string) => boolean }[] {
  const head = tab?.display[0]
  if (!tab || !head) return []
  const col = new Map<string, number>()
  for (const [key, names] of Object.entries(HEADERS)) {
    const i = head.findIndex((h) => names.includes(clean(h)))
    if (i >= 0) col.set(key, i)
  }
  return tab.display.slice(1).flatMap((cells, i) => {
    if (cells.every((c) => String(c).trim() === '')) return []
    const get = (key: string): Cell => {
      const c = col.get(key)
      if (c === undefined) return { text: '', num: null, bad: false }
      const text = String(cells[c] ?? '').trim()
      return { text, ...parseNumber(tab.values[i + 1]?.[c], text) }
    }
    return [{ row: i + 2, get, has: (key: string) => col.has(key) }]
  })
}

export function readSheet(raw: RawSheet): { snapshot: Snapshot; logins: Login[] } {
  const problems: string[] = []
  const dealers: Dealer[] = []
  const logins: Login[] = []
  const seen = new Set<string>()

  const number = (tab: string, row: number, label: string, cell: Cell) => {
    if (cell.bad) problems.push(`${tab} tab, row ${row}: ${label} is "${cell.text}", which is not a number.`)
    return cell.num
  }

  const people = readTab(raw.tabs['Dealers'])
  for (const { row, get } of people) {
    const id = get('id').text
    const name = get('name').text
    if (!id || !name) {
      problems.push(`Dealers tab, row ${row}: ${id ? 'name' : 'dealer ID'} is missing, so this row is skipped.`)
      continue
    }
    if (seen.has(clean(id))) {
      problems.push(`Dealers tab, row ${row}: dealer ID ${id} is used twice. Only the first row counts.`)
      continue
    }
    seen.add(clean(id))
    const role: Role = clean(get('role').text).replace(/\s/g, '') === 'pitboss' ? 'pitboss' : 'dealer'
    const code = get('code').text
    if (code.length < 6) problems.push(`Dealers tab, row ${row}: ${name} needs an access code of at least 6 characters to sign in.`)
    else logins.push({ id, name, role, code })
    if (role === 'pitboss') continue
    const stats = Object.fromEntries(
      METRIC_KEYS.map((key) => [key, number('Dealers', row, METRICS[key].label, get(key))]),
    ) as Dealer['stats']
    dealers.push({ id, name, level: number('Dealers', row, 'Level', get('level')), stats })
  }

  const ids = new Map(dealers.map((d) => [clean(d.id), d.id]))
  const mistakes: Mistake[] = []
  for (const { row, get } of readTab(raw.tabs['Mistakes'])) {
    const dealerId = ids.get(clean(get('id').text))
    if (!dealerId) {
      problems.push(`Mistakes tab, row ${row}: no dealer has the ID "${get('id').text}".`)
      continue
    }
    mistakes.push({
      dealerId,
      date: get('date').text,
      game: get('game').text,
      type: get('type').text || 'Mistake',
      comment: get('comment').text,
    })
  }
  // With no Mistakes column in the Dealers tab, the log itself is the count.
  if (raw.tabs['Mistakes'] && people[0] && !people[0].has('mistakes')) {
    for (const d of dealers) d.stats.mistakes = mistakes.filter((m) => m.dealerId === d.id).length
  }

  return {
    snapshot: {
      period: raw.period?.trim() || 'This month',
      dealers,
      mistakes,
      rules: readRules(raw.tabs['Scoring'], problems),
      levels: readLevels(raw.tabs['Levels'], problems),
      problems,
    },
    logins,
  }
}

function readRules(tab: RawTab | undefined, problems: string[]): Rule[] {
  const rules: Rule[] = []
  for (const { row, get } of readTab(tab)) {
    const name = clean(get('metric').text)
    const key = METRIC_KEYS.find((k: MetricKey) => HEADERS[k]!.includes(name))
    const weight = get('weight').num
    const zero = get('zero').num
    const full = get('full').num
    if (!key || weight === null || weight < 0 || zero === null || full === null) {
      problems.push(`Scoring tab, row ${row}: "${get('metric').text}" needs a known metric name, a weight, and both points columns.`)
      continue
    }
    if (rules.some((r) => r.key === key)) {
      problems.push(`Scoring tab, row ${row}: ${METRICS[key].label} is listed twice. Only the first row counts.`)
      continue
    }
    if (weight > 0) rules.push({ key, weight, zero, full })
  }
  if (rules.length) return rules
  problems.push('Scoring tab is empty or missing, so the score uses placeholder rules.')
  return DEFAULT_RULES
}

function readLevels(tab: RawTab | undefined, problems: string[]): Level[] {
  const levels: Level[] = []
  for (const { row, get } of readTab(tab)) {
    const level = get('level').num
    const minScore = get('minScore').num
    if (level === null || minScore === null) {
      problems.push(`Levels tab, row ${row}: a level number and the score needed are both required.`)
      continue
    }
    levels.push({ level, minScore, bonus: get('bonus').text })
  }
  return levels.sort((a, b) => a.level - b.level)
}
