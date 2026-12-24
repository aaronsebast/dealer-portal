import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNumber, readSheet, type RawTab } from '../shared/sheet.ts'

const tab = (rows: unknown[][]): RawTab => ({ values: rows, display: rows.map((r) => r.map(String)) })
const HEAD = ['Dealer ID', 'Name', 'Role', 'Access code', 'Level', 'Table hours', 'Blackjack POD', 'Baccarat POD', 'Wheel accuracy', 'Evaluation']

test('reads numbers the way people type them', () => {
  assert.equal(parseNumber('97,5', '97,5').num, 97.5)
  assert.equal(parseNumber(0.975, '97.5%').num, 97.5)
  assert.equal(parseNumber('97.5%', '97.5%').num, 97.5)
  assert.equal(parseNumber('', '').num, null)
  assert.equal(parseNumber('n/a', 'n/a').bad, true)
})

test('counts mistakes from the log and keeps access codes out of the snapshot', () => {
  const { snapshot, logins } = readSheet({
    tabs: {
      Dealers: tab([HEAD, ['01', 'Ann', '', 'secret-1', 2, 100, 55, 70, 95, 90], ['P1', 'Pit', 'Pit boss', 'secret-2', '', '', '', '', '', '']]),
      Mistakes: tab([['Date', 'Dealer ID', 'Game', 'Mistake'], ['1 Dec', '01', 'Roulette', 'Late call'], ['2 Dec', '01', 'Blackjack', 'Wrong total'], ['2 Dec', '77', 'Blackjack', 'Wrong total']]),
    },
  })
  assert.equal(snapshot.dealers.length, 1)
  assert.equal(snapshot.dealers[0]!.stats.mistakes, 2)
  assert.deepEqual(logins.map((l) => l.role), ['dealer', 'pitboss'])
  assert.ok(!JSON.stringify(snapshot).includes('secret'))
  assert.ok(snapshot.problems.some((p) => p.includes('"77"')))
})

test('explains bad cells instead of failing', () => {
  const { snapshot } = readSheet({
    tabs: { Dealers: tab([HEAD, ['01', 'Ann', '', '123456', 2, 'lots', 55, 70, 95, 90], ['01', 'Copy', '', '123456', 2, 1, 1, 1, 1, 1]]) },
  })
  assert.equal(snapshot.dealers.length, 1)
  assert.equal(snapshot.dealers[0]!.stats.hours, null)
  assert.ok(snapshot.problems.some((p) => p.includes('"lots"')))
  assert.ok(snapshot.problems.some((p) => p.includes('used twice')))
})
