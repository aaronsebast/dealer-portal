import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ActionError, applyAction, type Action } from '../shared/actions.ts'
import { demoData } from '../shared/demo.ts'
import { ingest } from '../shared/ingest.ts'
import { afterLucky, DEFAULT_SETTINGS, emptyResult, luckyFor, onTarget, rankResults } from '../shared/metrics.ts'
import type { Data, DealerView, LuckyEntry, Person, StaffView } from '../shared/types.ts'
import { viewFor } from '../shared/views.ts'
import { dealerSheet, SHEET_A } from './fixtures.ts'

const NOW = Date.parse('2026-12-24T12:00:00Z')
let n = 0
const ctx = { now: NOW, id: () => `id${n++}`, today: '2026-12-24' }
const open = { mustChange: false, lastLogin: null }
const entry = (points: number, date = '2026-12-10'): LuckyEntry => ({ id: String(points), dealerId: 'GP-1', date, points, reason: 'x', by: 'x', source: 'sheet' })

test('24 lucky points clear one mistake, and points count in their own month', () => {
  const s = luckyFor([entry(24), entry(12), entry(30, '2026-11-02')], '2026-12', 24)
  assert.deepEqual([s.points, s.cleared, s.toNext], [36, 1, 12])
  assert.equal(afterLucky(3, s.cleared), 2)
  assert.equal(afterLucky(0, 4), 0)
  assert.equal(luckyFor([entry(23)], '2026-12', 24).cleared, 0)
})

test('targets work like the sheet: strictly below or above', () => {
  assert.equal(onTarget('bjPod', 3.69, DEFAULT_SETTINGS), true)
  assert.equal(onTarget('bjPod', 3.7, DEFAULT_SETTINGS), false)
  assert.equal(onTarget('baPod', 33.49, DEFAULT_SETTINGS), true)
  assert.equal(onTarget('wheel', 0.51, DEFAULT_SETTINGS), true)
  assert.equal(onTarget('wheel', null, DEFAULT_SETTINGS), null)
  assert.equal(onTarget('hours', 100, DEFAULT_SETTINGS), null)
})

test('equal final scores share a rank, and dealers with no score are not ranked', () => {
  const row = (name: string, finalScore: number | null) => ({ name, result: { ...emptyResult('2026-12'), finalScore } })
  const ranked = rankResults([row('D', 40), row('B', 50), row('C', 50), row('A', 60), row('E', null)])
  assert.deepEqual(ranked.map((r) => [r.name, r.rank]), [['A', 1], ['B', 2], ['C', 2], ['D', 4]])
})

test('a dealer sees only their own details and the top 10', () => {
  const data = demoData(NOW)
  const view = viewFor(data, 'GP-112', open) as DealerView
  const board = view.boards['2026-12']!
  assert.equal(view.role, 'dealer')
  assert.ok(board.rows.length <= 10)
  assert.equal(board.mine?.id, 'GP-112')
  assert.ok(view.profile.lucky.every((e) => e.dealerId === 'GP-112'))
  assert.ok(view.feed.every((e) => e.dealerId === 'GP-112' || e.dealerId === null))
  const text = JSON.stringify(view)
  const other = board.rows.find((r) => r.id !== 'GP-112')!
  assert.ok(!text.includes(data.evaluations[other.id]![0]!.comment), 'another dealer’s evaluation comment leaked')
  for (const key of ['profiles', 'people', 'accounts', 'audit', 'sync']) assert.ok(!(key in view), key)
})

test('team managers see every dealer but not the admin areas', () => {
  const view = viewFor(demoData(NOW), 'TM-02', open) as StaffView
  assert.equal(view.profiles.length, 36)
  assert.equal(view.audit, undefined)
  assert.equal(view.accounts, undefined)
  const om = viewFor(demoData(NOW), 'OM-01', open, {}) as StaffView
  assert.ok(om.audit && om.sync)
})

test('a temporary password unlocks nothing until it is changed', () => {
  const view = viewFor(demoData(NOW), 'GP-112', { mustChange: true, lastLogin: null })!
  assert.deepEqual(Object.keys(view).sort(), ['me', 'mustChange', 'role'])
})

const actor = (data: Data, id: string) => data.people.find((p) => p.id === id)!
const act = (data: Data, id: string, action: Action) => applyAction(data, actor(data, id), action, ctx)

test('only operations managers can change things, team managers can post to their own team', () => {
  const data = demoData(NOW)
  const lucky: Action = { type: 'lucky.add', dealerId: 'GP-112', points: 6, reason: 'Covered a break', date: '2026-12-24' }
  assert.throws(() => act(data, 'GP-112', lucky), ActionError)
  assert.throws(() => act(data, 'TM-02', lucky), ActionError)
  assert.equal(act(data, 'OM-01', lucky).data.lucky.length, data.lucky.length + 1)
  const notice = (audience: string): Action => ({ type: 'notice.create', title: 'Hello', body: 'Team meeting at 10', audience, pinned: true })
  assert.throws(() => act(data, 'TM-02', notice('all')), /own team/)
  const posted = act(data, 'TM-02', notice('team-b')).data.announcements[0]!
  assert.equal(posted.pinned, false)
})

test('admin changes reach everyone at once, through the feed and the rules', () => {
  const data = demoData(NOW)
  const settings = { targets: { ...DEFAULT_SETTINGS.targets, bjPod: { value: 3.6, better: 'lower' as const } }, luckyPerMistake: 20 }
  const next = act(data, 'OM-01', { type: 'settings.update', settings }).data
  assert.equal(next.settings.luckyPerMistake, 20)
  const dealer = viewFor(next, 'GP-112', open) as DealerView
  assert.equal(dealer.settings.targets.bjPod.value, 3.6)
  assert.match(dealer.feed[0]!.text, /Rules updated/)
})

test('admin guard rails: valid input, and someone always keeps admin access', () => {
  const data = demoData(NOW)
  const me = actor(data, 'OM-01')
  assert.throws(() => act(data, 'OM-01', { type: 'lucky.add', dealerId: 'GP-112', points: 6, reason: 'x', date: '2027-01-01' }), /future/)
  assert.throws(() => act(data, 'OM-01', { type: 'person.update', person: { ...me, active: false } }), /own admin/)
  assert.throws(() => act(data, 'OM-01', { type: 'person.create', person: { id: 'gp-101', name: 'Copy', role: 'dealer', teamId: null, sheetId: null } }), /already exists/)
  assert.throws(() => act(data, 'OM-01', { type: 'team.delete', id: 'team-a' }), /Move the/)
  const created = act(data, 'OM-01', { type: 'person.create', person: { id: 'gp-200', name: 'New Dealer', role: 'dealer', teamId: 'team-a', sheetId: `https://docs.google.com/spreadsheets/d/${SHEET_A}/edit#gid=0` } })
  assert.equal(created.account?.create, 'GP-200')
  assert.equal(created.data.people.at(-1)!.sheetId, SHEET_A)
})

test('a sheet linked to the wrong dealer is refused', () => {
  const base = demoData(NOW)
  const p: Person = { id: 'GP-200', name: 'New Dealer', role: 'dealer', teamId: 'team-a', sheetId: SHEET_A, active: true }
  const data: Data = { ...base, people: [...base.people, p] }
  const wrong = ingest(data, { sheets: [dealerSheet(SHEET_A, 'GP-999')] }, NOW, ctx.id)
  assert.equal(wrong.results['GP-200'], undefined)
  assert.match(wrong.sync.sheets['GP-200']!.problems[0]!, /belongs to GP-999/)
  const right = ingest(data, { sheets: [dealerSheet(SHEET_A, 'GP-200')] }, NOW, ctx.id)
  assert.equal(right.results['GP-200']![0]!.finalScore, 61.27)
  const changed = ingest(right, { sheets: [dealerSheet(SHEET_A, 'GP-200', [1, 1, 44, 87.5, 3.55, 0.912, 32.4, 63])] }, NOW + 60_000, ctx.id)
  assert.deepEqual(changed.feed.slice(0, 3).map((e) => e.text), ['Final score 61.27 to 63.00', 'Blackjack POD 3.61 to 3.55', 'Table hours 40.5 h to 44.0 h'])
  assert.equal(changed.feed[1]!.tone, 'good')
})

test('dealers cannot change anything: no stat, evaluation, rule, notice or account', () => {
  const data = demoData(NOW)
  const me = actor(data, 'GP-112')
  const attempts: Action[] = [
    { type: 'lucky.add', dealerId: 'GP-112', points: 24, reason: 'Myself', date: '2026-12-24' },
    { type: 'lucky.remove', id: data.lucky[0]!.id },
    { type: 'settings.update', settings: data.settings },
    { type: 'notice.create', title: 'Hello', body: 'Hello all', audience: 'all', pinned: false },
    { type: 'person.update', person: { ...me, role: 'om' } },
    { type: 'person.reset', id: 'GP-112' },
    { type: 'team.save', team: { id: '', name: 'My team', managerId: null } },
  ]
  for (const a of attempts) assert.throws(() => act(data, 'GP-112', a), ActionError, a.type)
})
