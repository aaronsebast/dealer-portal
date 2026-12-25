import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ActionError, applyAction, type Action } from '../shared/actions.ts'
import { crossRead, ingest } from '../shared/agents.ts'
import { demoData } from '../shared/demo.ts'
import { afterLucky, DEFAULT_SETTINGS, luckyFor, onTarget, rankBy } from '../shared/metrics.ts'
import type { Data, DealerView, LuckyEntry, Person, StaffView } from '../shared/types.ts'
import { viewFor } from '../shared/views.ts'
import { dealerSheet, SHEET_A } from './fixtures.ts'

const NOW = Date.parse('2026-12-24T12:00:00Z')
let n = 0
const ctx = { now: NOW, id: () => `id${n++}`, today: '2026-12-24' }
const open = { mustChange: false, lastLogin: null }
const entry = (points: number, date = '2026-12-10'): LuckyEntry => ({ id: String(points) + date, dealerId: 'GP-1', date, points, reason: 'x', by: 'x', source: 'sheet' })

test('every 24 lucky points clear one mistake: 48 points and 5 mistakes leave 3', () => {
  const s = luckyFor([entry(24), entry(24, '2026-12-11'), entry(30, '2026-11-02')], '2026-12', 24)
  assert.deepEqual([s.points, s.cleared, s.progress, s.toNext], [48, 2, 0, 24])
  assert.equal(afterLucky(5, s.cleared), 3)
  assert.equal(afterLucky(1, 4), 0, 'never below zero')
  assert.equal(luckyFor([entry(23)], '2026-12', 24).cleared, 0)
  assert.equal(luckyFor([entry(50)], '2026-12', 24).progress, 2)
})

test('the portal works out total mistakes from mistakes and lucky points', () => {
  const view = viewFor(demoData(NOW), 'GP-112', open) as DealerView
  const dec = view.profile.results.find((r) => r.month === '2026-12')!
  assert.equal(dec.mistakes, 5)
  assert.equal(luckyFor(view.profile.lucky, '2026-12', 24).points, 52)
  assert.equal(dec.totalMistakes, 3)
})

test('targets work like the sheet: strictly below or above', () => {
  assert.equal(onTarget('bjPod', 3.69, DEFAULT_SETTINGS), true)
  assert.equal(onTarget('bjPod', 3.7, DEFAULT_SETTINGS), false)
  assert.equal(onTarget('baPod', 33.49, DEFAULT_SETTINGS), true)
  assert.equal(onTarget('wheel', 0.51, DEFAULT_SETTINGS), true)
  assert.equal(onTarget('wheel', null, DEFAULT_SETTINGS), null)
})

test('ranking is by final score only; equal scores share a place', () => {
  const rows = [
    { name: 'D', s: 40 as number | null },
    { name: 'B', s: 50 },
    { name: 'C', s: 50 },
    { name: 'A', s: 60 },
    { name: 'E', s: null },
  ]
  assert.deepEqual(rankBy(rows, (r) => r.s).map((r) => [r.name, r.rank]), [['A', 1], ['B', 2], ['C', 2], ['D', 4]])
})

test('a dealer sees the top 10 with final score, PODs, wheel and mistakes only', () => {
  const data = demoData(NOW)
  const view = viewFor(data, 'GP-112', open) as DealerView
  const board = view.boards['2026-12']!
  assert.ok(board.rows.length <= 10)
  for (const row of board.rows) assert.deepEqual(Object.keys(row.stats).sort(), ['baPod', 'bjPod', 'finalScore', 'mistakes', 'totalMistakes', 'wheel'])
  assert.equal(board.mine?.id, 'GP-112')
  assert.deepEqual(view.months, ['2026-12', '2026-11', '2026-10'], 'three months only')
  assert.ok(view.profile.evaluations.every((e) => view.months.includes(e.month)))
  const other = board.rows.find((r) => r.id !== 'GP-112')!
  const text = JSON.stringify(view)
  assert.ok(!text.includes(data.evaluations[other.id]![0]!.comment), 'another dealer’s evaluation leaked')
  assert.ok(!('evaluation' in board.topAverage) && !('hours' in board.topAverage))
  for (const key of ['profiles', 'people', 'accounts', 'audit', 'sync', 'agents', 'alerts', 'history']) assert.ok(!(key in view), key)
})

test('dealers never see who else read a notice or who it was sent to', () => {
  const view = viewFor(demoData(NOW), 'GP-112', open) as DealerView
  for (const a of view.announcements) {
    assert.deepEqual(a.people, [])
    assert.ok(Object.keys(a.readBy).every((id) => id === 'GP-112'))
  }
})

test('team managers see every dealer but not the admin areas', () => {
  const view = viewFor(demoData(NOW), 'TM-02', open) as StaffView
  assert.equal(view.profiles.length, 36)
  assert.equal(view.audit, undefined)
  assert.equal(view.alerts, undefined)
  const om = viewFor(demoData(NOW), 'OM-01', open, {}) as StaffView
  assert.ok(om.audit && om.sync && om.agents && om.alerts && om.history)
})

test('a temporary password unlocks nothing until it is changed', () => {
  const view = viewFor(demoData(NOW), 'GP-112', { mustChange: true, lastLogin: null })!
  assert.deepEqual(Object.keys(view).sort(), ['me', 'mustChange', 'role'])
})

const actor = (data: Data, id: string) => data.people.find((p) => p.id === id)!
/** The demo as it will be once editing in the portal is switched on. */
const editable = (): Data => ({ ...demoData(NOW), readOnly: false })
const act = (data: Data, id: string, action: Action) => applyAction(data, actor(data, id), action, ctx)

test('dealers cannot change anything, only mark notices as read', () => {
  const data = editable()
  const me = actor(data, 'GP-112')
  const attempts: Action[] = [
    { type: 'lucky.add', dealerId: 'GP-112', points: 24, reason: 'Myself', date: '2026-12-24' },
    { type: 'stats.edit', dealerId: 'GP-112', month: '2026-12', values: { finalScore: 99 } },
    { type: 'settings.update', settings: data.settings },
    { type: 'notice.create', title: 'Hello', body: 'Hello all', audience: 'all', priority: 'urgent', pinned: false },
    { type: 'person.update', person: { ...me, role: 'om' } },
    { type: 'person.delete', id: 'GP-101' },
    { type: 'alert.resolve', id: 'all' },
  ]
  for (const a of attempts) assert.throws(() => act(data, 'GP-112', a), ActionError, a.type)
  const read = act(data, 'GP-112', { type: 'notice.read', id: 'n0' }).data
  assert.ok(read.announcements.find((x) => x.id === 'n0')!.readBy['GP-112'])
})

test('an urgent notice to selected people reaches only them, and read receipts reach the admin', () => {
  let data = editable()
  data = act(data, 'OM-01', { type: 'notice.create', title: 'Table 4 camera', body: 'Please check table 4 before your shift', audience: 'people', people: ['GP-112', 'GP-101'], priority: 'urgent', pinned: false }).data
  const sent = data.announcements[0]!
  assert.equal(sent.priority, 'urgent')
  assert.ok((viewFor(data, 'GP-112', open) as DealerView).announcements.some((a) => a.id === sent.id))
  const outsider = viewFor(data, 'GP-105', open) as DealerView
  assert.ok(!outsider.announcements.some((a) => a.id === sent.id))
  assert.ok(!outsider.feed.some((e) => e.noticeId === sent.id), 'the title must not leak through the feed')
  data = act(data, 'GP-112', { type: 'notice.read', id: sent.id }).data
  const admin = viewFor(data, 'OM-01', open, {}) as StaffView
  assert.ok(admin.announcements.find((a) => a.id === sent.id)!.readBy['GP-112'])
  assert.throws(() => act(data, 'TM-02', { type: 'notice.create', title: 'Hi all', body: 'To everyone', audience: 'all', priority: 'normal', pinned: false }), /own team/)
})

test('an admin can edit any stat; the edit shows everywhere and can be undone', () => {
  let data = editable()
  data = act(data, 'OM-01', { type: 'stats.edit', dealerId: 'GP-112', month: '2026-12', values: { finalScore: 149.5, bjPod: 3.1 } }).data
  const view = viewFor(data, 'GP-112', open) as DealerView
  assert.equal(view.profile.results[0]!.finalScore, 149.5)
  assert.deepEqual([...view.profile.edited['2026-12']!].sort(), ['bjPod', 'finalScore'])
  assert.equal(view.boards['2026-12']!.rows[0]!.id, 'GP-112', 'the ranking follows the edit')
  assert.throws(() => act(data, 'OM-01', { type: 'stats.edit', dealerId: 'GP-112', month: '2026-12', values: { wheel: 3 } }), /between/)
  data = act(data, 'OM-01', { type: 'stats.clear', dealerId: 'GP-112', month: '2026-12' }).data
  assert.notEqual((viewFor(data, 'GP-112', open) as DealerView).profile.results[0]!.finalScore, 149.5)
})

test('admin guard rails: valid input, and someone always keeps admin access', () => {
  const data = editable()
  const me = actor(data, 'OM-01')
  assert.throws(() => act(data, 'OM-01', { type: 'lucky.add', dealerId: 'GP-112', points: 6, reason: 'x', date: '2027-01-01' }), /future/)
  assert.throws(() => act(data, 'OM-01', { type: 'person.update', person: { ...me, active: false } }), /own admin/)
  assert.throws(() => act(data, 'OM-01', { type: 'person.delete', id: 'OM-01' }), /own account/)
  assert.throws(() => act(data, 'OM-01', { type: 'team.delete', id: 'team-a' }), /Move the/)
  const removed = act(data, 'OM-01', { type: 'person.delete', id: 'GP-101' })
  assert.equal(removed.account?.remove, 'GP-101')
  assert.ok(!removed.data.people.some((p) => p.id === 'GP-101') && !removed.data.results['GP-101'])
})

function withSheet(): Data {
  const base = editable()
  const p: Person = { id: 'GP-200', name: 'New Dealer', role: 'dealer', teamId: 'team-a', sheetId: SHEET_A, active: true }
  return { ...base, people: [...base.people, p] }
}

test('each agent writes its own column; a sheet linked to the wrong dealer is refused', () => {
  const data = withSheet()
  const wrong = ingest(data, { sheets: [dealerSheet(SHEET_A, 'GP-999')] }, NOW, ctx.id)
  assert.equal(wrong.results['GP-200'], undefined)
  assert.ok(wrong.alerts.some((a) => a.key === 'link:GP-200' && !a.resolved))
  const right = ingest(wrong, { sheets: [dealerSheet(SHEET_A, 'GP-200')] }, NOW, ctx.id, '2026-12-24')
  assert.equal(right.results['GP-200']![0]!.finalScore, 61.27)
  assert.equal(right.agents.bjPod.lastRun, NOW)
  assert.ok(!right.alerts.some((a) => a.key === 'link:GP-200' && !a.resolved), 'fixed problems close by themselves')
  assert.equal(right.history['2026-12-24']!['GP-200']!.finalScore, 61.27)
  const changed = ingest(right, { sheets: [dealerSheet(SHEET_A, 'GP-200', [1, 1, 44, 87.5, 3.55, 0.912, 32.4, 63])] }, NOW + 60_000, ctx.id)
  const fs = changed.feed.find((e) => e.metric === 'finalScore')!
  assert.deepEqual([fs.from, fs.to, fs.tone], [61.27, 63, 'good'])
})

test('a value outside the normal range is held back and reported to admins', () => {
  const data = ingest(withSheet(), { sheets: [dealerSheet(SHEET_A, 'GP-200')] }, NOW, ctx.id)
  const bad = ingest(data, { sheets: [dealerSheet(SHEET_A, 'GP-200', [1, 1, 44, 87.5, 37, 0.912, 32.4, 63])] }, NOW + 60_000, ctx.id)
  assert.equal(bad.results['GP-200']![0]!.bjPod, 3.61, 'last good value kept')
  assert.equal(bad.results['GP-200']![0]!.finalScore, 63, 'other agents carry on')
  assert.equal(bad.agents.bjPod.state, 'warn')
  assert.ok(bad.alerts.some((a) => a.agent === 'bjPod' && !a.resolved))
})

test('LSK reads the sheet a second way and flags any difference', () => {
  const sheet = dealerSheet(SHEET_A, 'GP-200')
  assert.deepEqual(crossRead(sheet)![0]!.values, { mistakes: 1, hours: 40.5, evaluation: 87.5, bjPod: 3.61, wheel: 0.912, baPod: 32.4, finalScore: 61.27 })
  sheet.tabs.Results!.display[2]![12] = '59.00'
  const data = ingest(withSheet(), { sheets: [sheet] }, NOW, ctx.id)
  assert.ok(data.alerts.some((a) => a.key === 'check:GP-200:2026-12:finalScore' && a.severity === 'error'))
  assert.equal(data.agents.lsk.state, 'error')
})

test('LSK notices when the sync stops', () => {
  const data = ingest(withSheet(), { sheets: [dealerSheet(SHEET_A, 'GP-200')] }, NOW, ctx.id)
  const later = applyAction(data, actor(data, 'OM-01'), { type: 'lsk.run' }, { ...ctx, now: NOW + 10 * 60_000 }).data
  assert.ok(later.alerts.some((a) => a.key === 'delay:sync' && !a.resolved))
})
