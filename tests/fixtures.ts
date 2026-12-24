import type { RawSheet, RawTab } from '../shared/sheet.ts'

/** Builds a tab from rows of values, with display text the way Google Sheets shows it. */
export function tab(rows: unknown[][], show: (v: unknown) => string = (v) => (typeof v === 'boolean' ? String(v).toUpperCase() : String(v ?? ''))): RawTab {
  return { values: rows, display: rows.map((r) => r.map(show)) }
}

/**
 * Same shape as a real Results tab: name and GP ID on top, targets on the right,
 * hidden columns B, C, I and K, newest month first. Numbers are invented.
 */
export function resultsTab(gpId = 'GP-50', name = 'Test Dealer', december: unknown[] = [1, 1, 40.5, 87.5, 3.61, 0.912, 32.4, 61.27]) {
  return tab([
    [name, '', '', gpId, '', '', 'POD Targets:', '< 3.70', '', '>0.5', '', '< 33.5', ''],
    ['MONTH:', '', '', 'Mistakes', 'Total Mistakes', 'Table hours', 'Evaluation', 'BJ POD', '', 'Wheel Acc%', '', 'BA POD', 'Final Score:'],
    ['December', '', '', december[0], december[1], december[2], december[3], december[4], '', december[5], '', december[6], december[7]],
    ['November', '', '', 0, 3, 121, 80, 3.9, '', 0.7, '', 34.1, 44.02],
    ['October', '', '', 2, 2, 133.5, 75, 4.02, '', '', '', 35.2, 30.5],
    ['', '', '', '', '', '', '', '', '', '', '', '', ''],
  ])
}

/** Same shape as a monthly evaluation tab. */
export function evaluationTab(score = '85%') {
  return tab([
    ['', '', 'Date', '', '12.12.2026', '', ''],
    ['', '', '', '', '', '', ''],
    ['', '', 'First impression', '', '20%', '', 'Remarks'],
    ['', '', 'Hair & hairstyle', true, '', '', ''],
    ['', '', 'Uniform, nails & accessories', true, '', '', ''],
    ['', '', 'Speech & commentary', '', '20%', '', 'Remarks'],
    ['', '', 'Game leading', false, 'Few statistics used', '', ''],
    ['', '', 'Avoid sensitive topics', true, '', '', ''],
    ['', '', 'Are you an outstanding dealer', '', '', '', '5%'],
    ['', '', 'Self presentation', '', '', '', false],
    ['', '', 'EVALUATION PER SHIFT', '', '', score, ''],
    ['', '', 'Commentary from Team Manager:', '', '', '', ''],
    ['', '', 'Good pace all session.', '', '', '', ''],
    ['', '', 'Use more statistics when leading the game.', '', '', '', ''],
  ])
}

export function dealerSheet(sheetId: string, gpId = 'GP-50', december?: unknown[]): RawSheet {
  return {
    sheetId,
    modified: 1000,
    tabs: { Results: resultsTab(gpId, 'Test Dealer', december), 'V9 template': tab([['x']]), 'December 2026': evaluationTab(), 'November 2026': evaluationTab('80%') },
  }
}

export const SHEET_A = 'a'.repeat(30)
export const SHEET_B = 'b'.repeat(30)
