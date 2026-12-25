import type { RawSheet } from './sheet.ts'
import type { Mirror, MirrorTab } from './types.ts'

const MAX_ROWS = 400
const MAX_COLS = 60
export const letter = (n: number): string => (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26))
const MONTH_TAB = /^[a-z]+\s+\d{4}$/i

/** Counts what was read, so managers can see that nothing was skipped. */
export function sizeOf(sheet: RawSheet): { tabs: number; cells: number } {
  const tabs = Object.values(sheet.tabs)
  return { tabs: tabs.length, cells: tabs.reduce((n, t) => n + t.display.reduce((m, r) => m + r.filter((c) => String(c ?? '').trim()).length, 0), 0) }
}

/**
 * The whole sheet as a grid, every tab and column. Dealers get only what Google shows them:
 * hidden tabs, columns and rows are taken out, and so is any list that names other dealers.
 */
export function mirrorOf(sheet: RawSheet, who: { id: string; name: string }, at: number, view: { dealer: boolean; evaluations: boolean }): Mirror {
  const tabs: MirrorTab[] = []
  for (const [name, tab] of Object.entries(sheet.tabs)) {
    if (view.dealer && (tab.hidden || /^lucky points$/i.test(name) || (!view.evaluations && (MONTH_TAB.test(name.trim()) || /template/i.test(name))))) continue
    const offCols = new Set(view.dealer ? tab.hiddenCols : [])
    const offRows = new Set(view.dealer ? tab.hiddenRows : [])
    const width = Math.min(MAX_COLS, Math.max(0, ...tab.display.map((r) => r.length)))
    // Empty columns and rows are left out, so a form that starts at column I fills the screen of a phone.
    const filled = (r: number, c: number) => typeof tab.values[r]?.[c] === 'boolean' || String(tab.display[r]?.[c] ?? '').trim() !== ''
    const rows = tab.display.slice(0, MAX_ROWS).map((_, i) => i).filter((r) => !offRows.has(r) && Array.from({ length: width }).some((_, c) => filled(r, c)))
    const cols = Array.from({ length: width }, (_, i) => i).filter((c) => !offCols.has(c) && rows.some((r) => filled(r, c)))
    const place = (kept: number[], from: number, count: number) => {
      const at = kept.findIndex((i) => i >= from && i < from + count)
      return { at, n: kept.filter((i) => i >= from && i < from + count).length }
    }
    const merges: MirrorTab['merges'] = []
    for (const [r, c, h, w] of tab.merges ?? []) {
      const y = place(rows, r, h)
      const x = place(cols, c, w)
      if (y.at >= 0 && x.at >= 0 && y.n * x.n > 1) merges.push([y.at, x.at, y.n, x.n])
    }
    // Results without evaluations also means without the evaluation column.
    const evalCol = view.dealer && !view.evaluations ? tab.display.flatMap((r) => r.map((c, i) => (/^evaluation$/i.test(String(c).trim()) ? i : -1))).find((i) => i >= 0) : undefined
    tabs.push({
      name,
      hidden: !!tab.hidden,
      cols: cols.map(letter),
      nums: rows.map((i) => i + 1),
      rows: rows.map((r) => cols.map((c) => (c === evalCol ? '' : typeof tab.values[r]?.[c] === 'boolean' ? (tab.values[r]![c] as boolean) : String(tab.display[r]?.[c] ?? '')))),
      merges,
      red: (tab.red ?? []).flatMap((k) => {
        const [r, c] = k.split(',').map(Number)
        const [y, x] = [rows.indexOf(r!), cols.indexOf(c!)]
        return y >= 0 && x >= 0 ? [`${y},${x}`] : []
      }),
    })
  }
  // Results first, then months from newest to oldest, then everything else.
  const order = (t: MirrorTab) => (/^results$/i.test(t.name) ? 0 : MONTH_TAB.test(t.name.trim()) ? 1 : 2)
  const when = (t: MirrorTab) => Date.parse(`1 ${t.name}`) || 0
  tabs.sort((a, b) => order(a) - order(b) || (order(a) === 1 ? when(b) - when(a) : 0))
  return { dealerId: who.id, name: who.name, at, tabs }
}
