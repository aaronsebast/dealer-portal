import { emptyResult, monthIndex, TARGET_KEYS, toMonthKey } from './metrics.ts'
import type { EvalImage, EvalItem, EvalSection, Evaluation, LuckyEntry, MonthKey, MonthResult, ResultKey, TargetKey } from './types.ts'

/** One tab as Apps Script sends it: raw values, and the text exactly as the sheet shows it. */
export interface RawTab {
  values: unknown[][]
  display: string[][]
  /** Photos found in the tab. The server stores the picture and leaves only `src` here. */
  images?: { src?: string; data?: string; mime?: string; cell?: string; caption?: string }[]
  /** Photos that could not be read: too large, or not a normal picture. */
  imagesSkipped?: number
  /** Hidden in Google Sheets: the tab itself, or some of its columns and rows. */
  hidden?: boolean
  hiddenCols?: number[]
  hiddenRows?: number[]
  /** Joined cells: [row, column, rows, columns]. */
  merges?: [number, number, number, number][]
  /** "row,column" of cells filled with red. */
  red?: string[]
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
  /** What the newest evaluation leaves out, found by checking it against the template and the form itself. */
  gaps: string[]
  targets: Partial<Record<TargetKey, number>>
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
  const forms = new Map<MonthKey, { name: string; tab: RawTab }>()
  const targets: ParsedSheet['targets'] = {}

  for (const [name, tab] of Object.entries(sheet.tabs)) {
    const m = MONTH_TAB.exec(name.trim())
    const index = m ? monthIndex(m[1]!) : -1
    if (!m || index < 0) continue
    const year = Number(m[2])
    tabYears.set(index, [...(tabYears.get(index) ?? []), year])
    const evaluation = parseEvaluation(tab, toMonthKey(year, index))
    if (evaluation) {
      evaluations.push(evaluation)
      forms.set(evaluation.month, { name: name.trim(), tab })
    }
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
      // A column people can see wins over a hidden one with the same heading.
      const unseen = new Set(tab.hiddenCols ?? [])
      const order = head.map((_, i) => i).sort((a, b) => Number(unseen.has(a)) - Number(unseen.has(b)) || a - b)
      for (const i of order) {
        const key = (Object.keys(COLUMNS) as ResultKey[]).find((k) => COLUMNS[k].includes(clean(head[i])))
        if (key && !cols.has(key)) cols.set(key, i)
      }
      // Targets such as "< 3.70" stand above the column they belong to.
      for (const key of TARGET_KEYS) {
        const c = cols.get(key)
        if (c === undefined) continue
        for (const row of tab.display.slice(0, headerRow)) {
          const m = /^[<>≤≥]=?\s*(\d+(?:[.,]\d+)?)\s*(%?)$/.exec(String(row[c] ?? '').trim())
          if (!m) continue
          const n = Number(m[1]!.replace(',', '.'))
          targets[key] = key === 'wheel' && (m[2] || n > 1.5) ? n / 100 : n
        }
      }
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
  // The newest evaluation is checked twice: every criterion of the template must be there, and every filled cell must have been used.
  const gaps: string[] = []
  const latest = evaluations[0]
  const form = latest && forms.get(latest.month)
  if (latest && form && latest.month === toMonthKey(now.getFullYear(), now.getMonth())) {
    const template = Object.entries(sheet.tabs)
      .filter(([n]) => /template/i.test(n))
      .sort(([a], [b]) => b.localeCompare(a, 'en', { numeric: true }))
      .map(([, t]) => parseEvaluation(t, latest.month))
      .find((e) => e && e.sections.some((x) => x.items.length))
    gaps.push(...missingCriteria(latest, template?.sections ?? null).map((x) => `${form.name}: the criterion "${x}" is missing from the form.`))
    gaps.push(...unreadCells(form.tab, latest).map((x) => `${form.name}: "${x}" is in the sheet but could not be placed in the portal.`))
  }
  return { gpId, name, results, evaluations, problems, gaps, targets }
}

/** Every criterion on the evaluation form, used when a sheet has no template tab of its own. */
export const EVALUATION_FORM: [string, number, string[]][] = [
  ['First impression', 20, ['Hair & hairstyle', 'Make up, face & groom', 'Uniform, nails & accessories', 'Facial expression']],
  ['Your behaviour', 20, ['Energy & enthusiasm', 'Focus & involvement', 'Movement & posture', 'Reactions']],
  ['Speech & commentary', 20, ['Game commentary basics', 'Game leading', 'Speech, language, communication', 'Avoid sensitive topics']],
  ['General procedures', 20, ['Timing of procedure', 'Dealing / spinning technique', 'Card placement / spin instructions', 'Other procedures']],
  ['Internal policy & discipline', 15, ['Correct behaviour on the studio floor', 'RO approvals']],
  ['Are you an outstanding dealer', 5, ['Self presentation', 'Energy / enthusiasm', 'Great communication skills', 'Technical skills']],
]

const PCT = /^\d+(?:[.,]\d+)?\s*%$/
const pctOf = (t: string) => Number(t.replace('%', '').replace(',', '.'))
const same = (t: string) => t.toLowerCase().replace(/\band\b/g, '&').replace(/[^\p{L}\p{N}&]+/gu, ' ').trim()
const DETAIL = /^(date|time|table|game|shift|evaluated by|evaluator|team manager|manager|dealer|name|gp id|studio)\b[^\d]*$/i
const WARNING = /warn|mistake|strike|fail/i

/** One tab can hold more than one form. Each starts at its own "First impression" heading. */
function blocks(tab: RawTab): { top: number; bottom: number; left: number; right: number }[] {
  const starts: { r: number; c: number }[] = []
  tab.display.forEach((row, r) => row.forEach((x, c) => /^first impression$/i.test(String(x ?? '').trim()) && starts.push({ r, c })))
  const width = Math.max(0, ...tab.display.map((r) => r.length))
  if (!starts.length) return [{ top: 0, bottom: tab.display.length, left: 0, right: width }]
  const cols = [...new Set(starts.map((x) => x.c))].sort((a, b) => a - b)
  return cols.flatMap((c, i) => {
    const rows = starts.filter((x) => x.c === c).map((x) => x.r).sort((a, b) => a - b)
    const head = (r: number) => Math.max(0, r - 4)
    return rows.map((r, k) => ({ top: k ? head(r) : 0, bottom: k + 1 < rows.length ? head(rows[k + 1]!) : tab.display.length, left: c, right: cols[i + 1] ?? width }))
  })
}

const cut = (tab: RawTab, b: { top: number; bottom: number; left: number; right: number }) => ({
  values: tab.values.slice(b.top, b.bottom).map((r) => r.slice(b.left, b.right)),
  display: tab.display.slice(b.top, b.bottom).map((r) => r.slice(b.left, b.right).map((c) => String(c ?? '').trim())),
  red: new Set((tab.red ?? []).map((k) => k.split(',').map(Number)).map(([r, c]) => `${r! - b.top},${c! - b.left}`)),
})
type Block = ReturnType<typeof cut>

/** Reads every evaluation in a tab. The newest one is returned, with the rest under `others`. */
export function parseEvaluation(tab: RawTab, month: MonthKey): Evaluation | null {
  const images: EvalImage[] = (tab.images ?? []).filter((i) => typeof i.src === 'string' && i.src).map((i) => ({ src: i.src!, caption: (i.caption || '').slice(0, 140) }))
  const all = blocks(tab)
    .map((b) => parseBlock(cut(tab, b), month))
    .filter((e): e is Evaluation => !!e)
  // A second copy of the form that nobody filled in yet is not an evaluation.
  const filled = all.filter((e) => e.score || e.comment || e.sections.some((s) => s.items.some((i) => i.ok || i.note || i.remark)))
  const list = (filled.length ? filled : all.slice(0, 1)).sort((a, b) => `${b.date ?? ''} ${b.time ?? ''}`.localeCompare(`${a.date ?? ''} ${a.time ?? ''}`))
  const first = list[0]
  if (!first) return images.length ? { month, score: null, sections: [], comment: '', details: [], images } : null
  return { ...first, images, ...(list.length > 1 ? { others: list.slice(1) } : {}) }
}

/**
 * One form. Section rows carry a percentage, item rows carry a tick box, a note beside it and a
 * remark at the end, and everything under "Commentary" is the team manager's text.
 */
function parseBlock({ values, display, red }: Block, month: MonthKey): Evaluation | null {
  const sections: EvalSection[] = []
  const comment: string[] = []
  let score: number | null = null
  let inComment = false
  let first = display.length
  let remarks = Infinity
  let labelCol = -1

  display.forEach((row, r) => {
    const vals = values[r] ?? []
    const box = vals.find((v) => typeof v === 'boolean') as boolean | undefined
    const texts = row.map((t, i) => ({ t, i })).filter(({ t, i }) => t && typeof vals[i] !== 'boolean' && !/^(true|false)$/i.test(t))
    if (!texts.length) return
    if (inComment) return void comment.push(texts.map((x) => x.t).join(' '))
    const pct = texts.find(({ t }) => PCT.test(t))
    const words = texts.filter((x) => x !== pct && !/^remarks$/i.test(x.t))
    const label = words[0]?.t ?? ''
    if (!pct && /^(commentary|comments?)\b/i.test(label)) {
      inComment = true
      const rest = label.replace(/^[^:]*:?\s*/, '')
      if (/:/.test(label) && rest) comment.push(rest)
      return
    }
    if (pct && /evaluation/i.test(label)) return void (score = pctOf(pct.t))
    if (pct && box === undefined && label) {
      if (first > r) first = r
      labelCol = words[0]!.i
      remarks = texts.find(({ t }) => /^remarks$/i.test(t))?.i ?? Infinity
      sections.push({ name: label, weight: pctOf(pct.t), items: [] })
      return
    }
    const section = sections.at(-1)
    if (!section || !words.length) return
    const own = words[0]!.i === labelCol
    const extra = own ? words.slice(1) : words
    const note = extra.filter((x) => x.i < remarks).map((x) => x.t).join(' ')
    const remark = extra.filter((x) => x.i >= remarks).map((x) => x.t).join(' ')
    const flag = WARNING.test(remark) || row.some((_, c) => red.has(`${r},${c}`))
    if (!own) {
      // A note written on the line under its criterion.
      const last = section.items.at(-1)
      if (last) Object.assign(last, { note: [last.note, note].filter(Boolean).join(' ') }, remark ? { remark: [last.remark, remark].filter(Boolean).join(' ') } : {}, flag ? { flag } : {})
      return
    }
    // "Ro Approvals / 10 %" is a name with its own share.
    const item: EvalItem = { name: label.replace(/\s*\/\s*\d+(?:[.,]\d+)?\s*%$/, ''), ok: box ?? null, note }
    if (remark) item.remark = remark
    if (flag) item.flag = true
    section.items.push(item)
  })

  const details = readDetails(display.slice(0, first))
  if (!sections.length && score === null && !comment.length) return null
  const when = details.find((d) => /^date/i.test(d.label))?.value ?? ''
  const at = readWhen([when, details.find((d) => /^time/i.test(d.label))?.value ?? ''].join(' '), month)
  const table = details.find((d) => /^table/i.test(d.label))?.value ?? null
  return { month, score, sections, comment: comment.join('\n\n').trim(), details, images: [], ...(at.date ? { date: at.date } : {}), ...(at.time ? { time: at.time } : {}), ...(table ? { table } : {}) }
}

/** The lines above the form. A value stands to the right of its heading, or under it. */
function readDetails(rows: string[][]): Evaluation['details'] {
  const out: Evaluation['details'] = []
  const used = new Set<string>()
  rows.forEach((row, r) => {
    row.forEach((t, c) => {
      if (!t || used.has(`${r},${c}`)) return
      const known = DETAIL.test(t) || /:$/.test(t)
      const right = row.findIndex((x, i) => i > c && x)
      const under = [r + 1, r + 2].find((y) => rows[y]?.[c])
      const beside = right > 0 && !DETAIL.test(row[right]!) && !used.has(`${r},${right}`)
      if (beside && (known || row.findIndex(Boolean) === c)) {
        used.add(`${r},${right}`)
        out.push({ label: t.replace(/:$/, ''), value: row[right]! })
      } else if (known && under !== undefined) {
        used.add(`${under},${c}`)
        out.push({ label: t.replace(/:$/, ''), value: rows[under]![c]! })
      }
    })
  })
  return out
}

/** "8/12/2026; 10:34" is 8 December in the December tab, and so is "12/8/2026". */
export function readWhen(text: string, month: MonthKey): { date: string | null; time: string | null } {
  const clock = /(?:^|[^\d])([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d|[./-]\d)/.exec(text.replace(/\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/, ' '))
  const time = clock ? `${clock[1]!.padStart(2, '0')}:${clock[2]}` : null
  const iso = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text)
  if (iso) return { date: valid(+iso[1]!, +iso[2]!, +iso[3]!), time }
  const m = /(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(text)
  if (!m) return { date: null, time }
  const [a, b] = [Number(m[1]), Number(m[2])]
  const y = Number(m[3]!.length === 2 ? `20${m[3]}` : m[3])
  const wanted = Number(month.slice(5))
  return { date: b !== wanted && a === wanted ? valid(y, a, b) : valid(y, b, a), time }
}

/** Criteria the form should have and does not. */
export function missingCriteria(e: Evaluation, template: EvalSection[] | null): string[] {
  const have = new Set(e.sections.flatMap((s) => s.items.map((i) => `${same(s.name)}|${same(i.name)}`)))
  const want = template ? template.flatMap((s) => s.items.map((i) => [s.name, i.name] as const)) : EVALUATION_FORM.flatMap(([s, , items]) => items.map((i) => [s, i] as const))
  return want.filter(([s, i]) => !have.has(`${same(s)}|${same(i)}`)).map(([, i]) => i)
}

/** A second look that knows nothing about the form: every word in it must have reached the portal. */
export function unreadCells(tab: RawTab, e: Evaluation): string[] {
  const all = [e, ...(e.others ?? [])]
  const seen = same(
    all
      .flatMap((x) => [x.comment, ...x.details.flatMap((d) => [d.label, d.value]), ...x.sections.flatMap((s) => [s.name, ...s.items.flatMap((i) => [i.name, i.note, i.remark ?? ''])])])
      .join(' \n '),
  )
  const out: string[] = []
  for (const b of blocks(tab)) {
    const { display, values } = cut(tab, b)
    const start = display.findIndex((r) => r.some((t) => /^first impression$/i.test(t)))
    display.forEach((row, r) =>
      row.forEach((t, c) => {
        if (!t || r < start || typeof values[r]?.[c] === 'boolean' || PCT.test(t) || /^(true|false|remarks|evaluation per shift|commentary.*|comments?:?)$/i.test(t)) return
        const word = same(t.replace(/\s*\/\s*\d+(?:[.,]\d+)?\s*%$/, ''))
        if (word && !seen.includes(word)) out.push(t.slice(0, 80))
      }),
    )
  }
  // Tick boxes: as many in the portal as in the sheet.
  const ticks = blocks(tab).reduce((n, b) => n + cut(tab, b).values.flat().filter((v) => typeof v === 'boolean').length, 0)
  const mine = all.reduce((n, x) => n + x.sections.reduce((m, s) => m + s.items.filter((i) => i.ok !== null).length, 0), 0)
  if (all.length === blocks(tab).length && ticks !== mine) out.push(`${Math.abs(ticks - mine)} tick box(es)`)
  return out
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
