import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDealerSheet, parseLucky, readCell, toIsoDate } from '../shared/sheet.ts'
import { dealerSheet, resultsTab, tab } from './fixtures.ts'

const NOW = new Date('2026-12-24T12:00:00Z')

test('reads the Results tab, hidden columns and all', () => {
  const parsed = parseDealerSheet(dealerSheet('x'), NOW)
  assert.equal(parsed.gpId, 'GP-50')
  assert.equal(parsed.name, 'Test Dealer')
  assert.deepEqual(parsed.problems, [])
  assert.deepEqual(parsed.results.map((r) => r.month), ['2026-12', '2026-11', '2026-10'])
  assert.deepEqual(parsed.results[0], {
    month: '2026-12', mistakes: 1, totalMistakes: 1, hours: 40.5, evaluation: 87.5, bjPod: 3.61, wheel: 0.912, baPod: 32.4, finalScore: 61.27,
  })
  assert.equal(parsed.results[2]!.wheel, null)
})

test('finds the year from the monthly tab names, and across New Year without them', () => {
  const sheet = dealerSheet('x')
  sheet.tabs = { Results: sheet.tabs.Results! }
  const january = new Date('2027-01-05T12:00:00Z')
  const rows = resultsTab().values
  rows.splice(2, 0, ['January', '', '', 0, 0, 10, 90, 3.5, '', 0.9, '', 31, 70])
  sheet.tabs.Results = tab(rows)
  const months = parseDealerSheet(sheet, january).results.map((r) => r.month)
  assert.deepEqual(months, ['2027-01', '2026-12', '2026-11', '2026-10'])
})

test('reads percentages typed in different ways', () => {
  const rows = resultsTab('GP-50', 'Test Dealer', [0, 0, 10, '90%', '3,61', '85.3%', 32, 50]).values
  const sheet = { sheetId: 'x', tabs: { Results: { values: rows, display: rows.map((r) => r.map(String)) } } }
  const dec = parseDealerSheet(sheet, NOW).results[0]!
  assert.equal(dec.evaluation, 90)
  assert.equal(dec.bjPod, 3.61)
  assert.equal(dec.wheel, 0.853)
  assert.equal(readCell(0.853, '85.3%').num, 0.853)
})

test('explains a bad cell and keeps going', () => {
  const sheet = dealerSheet('x', 'GP-50', [0, 0, 10, 90, 'n/a', 0.9, 32, 50])
  const parsed = parseDealerSheet(sheet, NOW)
  assert.equal(parsed.results[0]!.bjPod, null)
  assert.match(parsed.problems[0]!, /"n\/a" under BJ POD/)
})

test('reads the evaluation form: sections, ticks, remarks, score and comment', () => {
  const ev = parseDealerSheet(dealerSheet('x'), NOW).evaluations[0]!
  assert.equal(ev.month, '2026-12')
  assert.equal(ev.score, 85)
  assert.deepEqual(ev.sections.map((s) => [s.name, s.weight, s.items.length]), [
    ['First impression', 20, 2],
    ['Speech & commentary', 20, 2],
    ['Are you an outstanding dealer', 5, 1],
  ])
  assert.deepEqual(ev.sections[1]!.items[0], { name: 'Game leading', ok: false, note: 'Few statistics used' })
  assert.equal(ev.comment, 'Good pace all session.\n\nUse more statistics when leading the game.')
  assert.deepEqual(ev.details, [{ label: 'Date', value: '12.12.2026' }])
})

test('reads the lucky points tab and flags unknown IDs', () => {
  const lucky = tab([
    ['Date', 'GP ID', 'Points', 'Reason', 'Added by'],
    ['2026-12-03', 'GP-50', 24, 'Extra shift', 'Scheduling'],
    ['24.12.2026', 'gp 50', 8, '', ''],
    ['2026-12-05', 'GP-99', 6, 'Cover', 'Pit boss'],
  ])
  const { entries, problems } = parseLucky(lucky, new Set(['GP-50']))
  assert.deepEqual(entries.map((e) => [e.dealerId, e.date, e.points, e.reason]), [
    ['GP-50', '2026-12-03', 24, 'Extra shift'],
    ['GP-50', '2026-12-24', 8, 'Lucky points'],
  ])
  assert.match(problems[0]!, /GP-99/)
  assert.equal(toIsoDate('31.02.2026'), null)
})
