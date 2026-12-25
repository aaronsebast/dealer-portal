import { emptyResult, monthIndex, toMonthKey } from './metrics.ts'
import type { EvalImage, EvalSection, Evaluation, LuckyEntry, MonthKey, MonthResult, ResultKey } from './types.ts'

/** One tab as Apps Script sends it: raw values, and the text exactly as the sheet shows it. */
export interface RawTab {
  values: unknown[][]
  display: string[][]
  /** Photos found in the tab. The server stores the picture and leaves only `src` here. */
  images?: { src?: string; data?: string; mime?: string; cell?: string; caption?: string }[]
  /** Photos that could not be read: too large, or not a normal picture. */
  imagesSkipped?: number
}

export interface RawSheet {
  sheetId: string
  /** Drive's last-modified time, in milliseconds. */
  modified?: number
  tabs: Record<string, RawTab>
  /** Set by the script when the sheet could not be opened. */
  error?: string
}

export interface ParsedSheet {
  gpId: string | null
  name: string | null
  results: MonthResult[]
  evaluations: Evaluation[]
  problems: string[]
}

const clean = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/[:%]/g, '').replace(/\s+/g, ' ').trim()

const COLUMNS: Record<ResultKey, string[]> = {
  mistakes: ['mistakes'],
  totalMistakes: ['total mistakes'],
  hours: ['table hours', 'hours'],
  evaluation: ['evaluation'],
  bjPod: ['bj pod', 'blackjack pod'],
  wheel: ['wheel acc', 'wheel accuracy', 'wheel'],
  baPod: ['ba pod', 'baccarat pod', 'bac pod'],
  finalScore: ['final score', 'score'],
}

const GP_ID = /^[a-z]{1,4}[- ]?\d{1,5}$/i
const MONTH_TAB = /^([a-z]+)\s+(\d{4})$/i

interface Cell {
  num: number | null
  percent: boolean
  bad: boolean
  text: string
}

/** Reads a cell the way people type it: 97,5 or 97.5% or 0.975 formatted as a percentage. */
export function readCell(value: unknown, display: unknown): Cell {
  const text = String(display ?? '').trim()
  const percent = text.endsWith('%')
  if (text === '' || text === '-' || text === '–') return { num: null, percent, bad: false, text }
  if (typeof value === 'number') return Number.isFinite(value) ? { num: value, percent, bad: false, text } : { num: null, percent, bad: true, text }
  const n = Number(text.replace('%', '').replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(n)) return { num: null, percent, bad: true, text }
  return { num: percent ? n / 100 : n, percent, bad: false, text }
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

function normalise(key: ResultKey, cell: Cell): number | null {
  if (cell.num === null) return null
  if (key === 'wheel') return round(cell.num > 1.5 ? cell.num / 100 : cell.num, 4)
  if (key === 'evaluation') return round(cell.percent || cell.num <= 1.5 ? cell.num * 100 : cell.num, 2)
  return round(cell.num, 4)
}

const findTab = (tabs: Record<string, RawTab>, name: string) =>
  Object.entries(tabs).find(([n]) => clean(n) === name)?.[1]

export function parseDealerSheet(sheet: RawSheet, now: Date): ParsedSheet {
  const problems: string[] = []
  const tabYears = new Map<number, number[]>()
  const evaluations: Evaluation[] = []

  for (const [name, tab] of Object.entries(sheet.tabs)) {
    const m = MONTH_TAB.exec(name.trim())
    const index = m ? monthIndex(m[1]!) : -1
    if (!m || index < 0) continue
    const year = Number(m[2])
    tabYears.set(index, [...(tabYears.get(index) ?? []), year])
    const evaluation = parseEvaluation(tab, toMonthKey(year, index))
    if (evaluation) evaluations.push(evaluation)
    if (tab.imagesSkipped) problems.push(`${name.trim()}: ${tab.imagesSkipped} photo(s) could not be read. Use PNG or JPG pictures under 4 MB, added with Insert > Image > Image in cell.`)
  }

  const results: MonthResult[] = []
  let gpId: string | null = null
  let name: string | null = null
  const tab = findTab(sheet.tabs, 'results')
  if (!tab) {
    problems.push('The Results tab is missing.')
  } else {
    const headerRow = tab.display.findIndex((row) => row.some((c) => clean(c) === 'month'))
    if (headerRow < 0) {
      problems.push('Results tab: no "MONTH" heading was found.')
    } else {
      for (const row of tab.display.slice(0, headerRow)) {
        for (const c of row) {
          const t = String(c ?? '').trim()
          if (!t) continue
          if (!gpId && GP_ID.test(t)) gpId = t.toUpperCase().replace(' ', '-')
          else if (!name && /^[\p{L}][\p{L} .'-]+$/u.test(t) && !/target/i.test(t)) name = t.replace(/\s+/g, ' ')
        }
      }
      const head = tab.display[headerRow]!
      const monthCol = head.findIndex((c) => clean(c) === 'month')
      const cols = new Map<ResultKey, number>()
      head.forEach((h, i) => {
        const key = (Object.keys(COLUMNS) as ResultKey[]).find((k) => COLUMNS[k].includes(clean(h)))
        if (key && !cols.has(key)) cols.set(key, i)
      })
      if (!cols.has('finalScore')) problems.push('Results tab: no "Final Score" column was found.')

      let prevIndex = -1
      let year = now.getFullYear()
      tab.display.slice(headerRow + 1).forEach((row, i) => {
        const label = String(row[monthCol] ?? '').trim()
        const index = monthIndex(label)
        if (index < 0) return
        const fromTabs = tabYears.get(index)
        if (fromTabs?.length === 1) year = fromTabs[0]!
        else if (prevIndex < 0) year = index > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear()
        else if (index >= prevIndex) year -= 1
        prevIndex = index
        const result = emptyResult(toMonthKey(year, index))
        for (const [key, c] of cols) {
          const cell = readCell(tab.values[headerRow + 1 + i]?.[c], row[c])
          if (cell.bad) problems.push(`Results tab, ${label}: "${cell.text}" under ${head[c]} is not a number.`)
          result[key] = normalise(key, cell)
        }
        if (results.some((r) => r.month === result.month)) return
        results.push(result)
      })
      if (!results.length) problems.push('Results tab: no month rows were found under the heading.')
    }
  }

  results.sort((a, b) => b.month.localeCompare(a.month))
  evaluations.sort((a, b) => b.month.localeCompare(a.month))
  return { gpId, name, results, evaluations, problems }
}

/**
 * Reads an evaluation form. Section rows carry a percentage, item rows carry a checkbox,
 * and everything under "Commentary" is the team manager's note.
 */
export function parseEvaluation(tab: RawTab, month: MonthKey): Evaluation | null {
  const sections: EvalSection[] = []
  const details: { label: string; value: string }[] = []
  const comment: string[] = []
  let score: number | null = null
  let inComment = false

  tab.display.forEach((row, r) => {
    const values = tab.values[r] ?? []
    const box = values.find((v) => typeof v === 'boolean') as boolean | undefined
    const texts = row
      .map((c, i) => ({ t: String(c ?? '').trim(), i }))
      .filter(({ t, i }) => t && typeof values[i] !== 'boolean' && !/^(true|false|remarks)$/i.test(t))
    if (!texts.length) return
    if (inComment) {
      comment.push(texts.map((x) => x.t).join(' '))
      return
    }
    const pct = texts.find(({ t }) => /^\d+(?:[.,]\d+)?\s*%$/.test(t))
    const words = texts.filter((x) => x !== pct)
    const label = words[0]?.t ?? ''
    if (!pct && /^(commentary|comments?)\b/i.test(label)) {
      inComment = true
      return
    }
    if (pct && /evaluation/i.test(label)) {
      score = Number(pct.t.replace('%', '').replace(',', '.'))
      return
    }
    if (pct && box === undefined && label) {
      sections.push({ name: label, weight: Number(pct.t.replace('%', '').replace(',', '.')), items: [] })
      return
    }
    const section = sections.at(-1)
    if (box !== undefined && section && label) {
      section.items.push({ name: label, ok: box, note: words.slice(1).map((x) => x.t).join(' ') })
      return
    }
    if (!sections.length && words.length >= 2) details.push({ label: label.replace(/:$/, ''), value: words.slice(1).map((x) => x.t).join(', ') })
  })

  const images: EvalImage[] = (tab.images ?? []).filter((i) => typeof i.src === 'string' && i.src).map((i) => ({ src: i.src!, caption: (i.caption || '').slice(0, 140) }))
  if (!sections.length && score === null && !comment.length && !images.length) return null
  return { month, score, sections, comment: comment.join('\n\n').trim(), details, images }
}

/** The "Lucky points" tab: Date, GP ID, Points, Reason, Added by. */
export function parseLucky(tab: RawTab | undefined, known: Set<string>): { entries: LuckyEntry[]; problems: string[] } {
  const entries: LuckyEntry[] = []
  const problems: string[] = []
  const head = tab?.display[0]?.map(clean)
  if (!tab || !head) return { entries, problems }
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h))
  const c = { date: col('date'), id: col('gp id', 'dealer id', 'id'), points: col('points', 'lucky points'), reason: col('reason', 'for'), by: col('added by', 'by') }
  if (c.id < 0 || c.points < 0) return { entries, problems: ['Lucky points tab needs "GP ID" and "Points" columns.'] }
  tab.display.slice(1).forEach((row, i) => {
    const r = i + 2
    if (row.every((x) => !String(x ?? '').trim())) return
    const id = String(row[c.id] ?? '').trim().toUpperCase().replace(' ', '-')
    const points = readCell(tab.values[i + 1]?.[c.points], row[c.points]).num
    const date = toIsoDate(String(row[c.date] ?? ''))
    if (!known.has(id)) return void problems.push(`Lucky points tab, row ${r}: no dealer has the ID "${id}".`)
    if (points === null || !Number.isFinite(points)) return void problems.push(`Lucky points tab, row ${r}: points must be a number.`)
    if (!date) return void problems.push(`Lucky points tab, row ${r}: the date must look like 2026-12-24 or 24.12.2026.`)
    entries.push({
      id: `sheet-${r}`,
      dealerId: id,
      date,
      points: Math.round(points),
      reason: String(row[c.reason] ?? '').trim() || 'Lucky points',
      by: String(row[c.by] ?? '').trim() || 'Sheet',
      source: 'sheet',
    })
  })
  return { entries, problems }
}

export function toIsoDate(text: string): string | null {
  const t = text.trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t)
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!)
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t)
  if (m) return valid(+m[3]!, +m[2]!, +m[1]!)
  return null
}

function valid(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
