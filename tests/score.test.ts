import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_RULES, rankDealers, scoreDealer } from '../shared/score.ts'
import type { Dealer } from '../shared/types.ts'

const dealer = (name: string, stats: Partial<Dealer['stats']> = {}): Dealer => ({
  id: name,
  name,
  level: 1,
  stats: { hours: 80, bjPod: 50, bacPod: 62.5, wheel: 90, evaluation: 75, mistakes: 5, ...stats },
})

test('halfway on everything scores 50', () => {
  assert.equal(scoreDealer(dealer('A'), DEFAULT_RULES).score, 50)
})

test('scores stay between 0 and 100', () => {
  const best = dealer('A', { hours: 999, bjPod: 999, bacPod: 999, wheel: 100, evaluation: 100, mistakes: 0 })
  const worst = dealer('B', { hours: 0, bjPod: 0, bacPod: 0, wheel: 0, evaluation: 0, mistakes: 99 })
  assert.equal(scoreDealer(best, DEFAULT_RULES).score, 100)
  assert.equal(scoreDealer(worst, DEFAULT_RULES).score, 0)
})

test('more mistakes lower the score', () => {
  const few = scoreDealer(dealer('A', { mistakes: 1 }), DEFAULT_RULES).score
  const many = scoreDealer(dealer('A', { mistakes: 4 }), DEFAULT_RULES).score
  assert.ok(few > many)
})

test('a game the dealer never deals is left out, not scored as zero', () => {
  assert.equal(scoreDealer(dealer('A', { bacPod: null }), DEFAULT_RULES).score, 50)
})

test('a dealer with no data at all scores 0 and does not crash', () => {
  const none = { hours: null, bjPod: null, bacPod: null, wheel: null, evaluation: null, mistakes: null }
  assert.equal(scoreDealer(dealer('A', none), DEFAULT_RULES).score, 0)
})

test('equal scores share a rank', () => {
  const ranked = rankDealers([dealer('D', { mistakes: 9 }), dealer('B'), dealer('C'), dealer('A', { mistakes: 0 })], DEFAULT_RULES)
  assert.deepEqual(ranked.map((r) => [r.dealer.name, r.rank]), [['A', 1], ['B', 2], ['C', 2], ['D', 4]])
})
