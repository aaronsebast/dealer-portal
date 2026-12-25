import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDealerSheet, parseEvaluation, parseLucky, readCell, readWhen, toIsoDate, unreadCells } from '../shared/sheet.ts'
import { dealerSheet, resultsTab, studioForm, tab } from './fixtures.ts'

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

test('reads the studio form exactly as it is laid out: date, time, table, ticks, notes, remarks and warnings', () => {
  const e = parseEvaluation(studioForm(), '2026-12')!
  assert.deepEqual([e.date, e.time, e.table, e.score], ['2026-12-09', '11:20', 'Baccarat 7', 100])
  assert.deepEqual(e.details, [{ label: 'Date & Time', value: '9/12/2026; 11:20' }, { label: 'Table', value: 'Baccarat 7' }])
  assert.deepEqual(e.sections.map((s) => [s.weight, s.items.length]), [[20, 4], [20, 4], [20, 4], [20, 4], [15, 2], [5, 4]])
  assert.deepEqual(e.sections[1]!.items[2], { name: 'Movement & posture', ok: true, note: 'Invented note', remark: 'WARNING', flag: true })
  assert.equal(e.sections[4]!.items[1]!.name, 'Ro Approvals')
  assert.deepEqual(e.sections[5]!.items.map((i) => i.ok), [false, true, false, false])
  assert.equal(e.comment, 'First invented paragraph.\n\nSecond invented paragraph.')
  assert.deepEqual(unreadCells(studioForm(), e), [])
})

test('knows day from month by the tab, whichever way round it is written', () => {
  assert.deepEqual(readWhen('8/12/2026; 10:34', '2026-12'), { date: '2026-12-08', time: '10:34' })
  assert.deepEqual(readWhen('12/8/2026 9.05', '2026-12'), { date: '2026-12-08', time: '09:05' })
  assert.deepEqual(readWhen('2026-12-08 10:34', '2026-12'), { date: '2026-12-08', time: '10:34' })
  assert.deepEqual(readWhen('soon', '2026-12'), { date: null, time: null })
})

test('a criterion that disappears, or text that fits nowhere, is reported', () => {
  const sheet = dealerSheet('x')
  sheet.tabs = { Results: sheet.tabs.Results!, 'V9 template': studioForm({ empty: true, score: '0%' }), 'December 2026': studioForm({ drop: 'Reactions' }) }
  assert.deepEqual(parseDealerSheet(sheet, NOW).gaps, ['December 2026: the criterion "Reactions" is missing from the form.'])
  sheet.tabs['December 2026'] = studioForm()
  assert.deepEqual(parseDealerSheet(sheet, NOW).gaps, [])
})

test('two forms in one tab are both read, the newest first', () => {
  const a = studioForm({ when: '3/12/2026; 09:00', score: '90%' })
  const b = studioForm({ when: '20/12/2026; 18:00', score: '95%' })
  const both = { values: a.values.map((r, i) => [...r, '', ...(b.values[i] ?? [])]), display: a.display.map((r, i) => [...r, '', ...(b.display[i] ?? [])]) }
  const e = parseEvaluation(both, '2026-12')!
  assert.deepEqual([e.score, e.date, e.others!.length, e.others![0]!.score], [95, '2026-12-20', 1, 90])
})

test('takes the targets from the line above the columns', () => {
  assert.deepEqual(parseDealerSheet(dealerSheet('x'), NOW).targets, { bjPod: 3.7, baPod: 33.5, wheel: 0.5 })
})
