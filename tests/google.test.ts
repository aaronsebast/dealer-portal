import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createApp } from '../server/app.ts'
import { makeGoogle, makePacer, SCOPE, serialToIso, toTab } from '../server/google.ts'
import { photosFrom } from '../server/xlsx-photos.ts'
import type { DealerView, FoundSheet, Mirror, StaffView } from '../shared/types.ts'
import { dealerSheet, evaluationTab, resultsTab, SHEET_A, SHEET_B, tab } from './fixtures.ts'
import { fakeGoogle, KEY, workbook } from './fake-google.ts'

test('photos are found floating over the cells and inside cells, with their tab and place', () => {
  const { photos, skipped } = photosFrom(workbook(), (t) => /\d{4}$/.test(t))
  assert.deepEqual(photos.map((p) => [p.tab, p.cell, p.mime, p.caption]), [['December 2026', 'E9', 'image/png', ''], ['December 2026', 'G12', 'image/png', 'Card & box']])
  assert.deepEqual(skipped, {})
})

test('dates, tick boxes and percentages keep their meaning', () => {
  assert.equal(serialToIso(46380), '2026-12-24')
  const t = toTab([{ startRow: 1, rowData: [{ values: [{}, { effectiveValue: { numberValue: 46380.5 }, formattedValue: '24.12.', effectiveFormat: { numberFormat: { type: 'DATE' } } }, { effectiveValue: { boolValue: true }, formattedValue: 'TRUE' }] }, { values: [{ effectiveValue: { numberValue: 0.2 }, formattedValue: '20%' }] }, {}] }])
  assert.deepEqual(t.display, [['', '', ''], ['', '2026-12-24', 'TRUE'], ['20%', '', '']])
  assert.deepEqual(t.values[1], ['', '2026-12-24', true])
})

test('reads wait their turn instead of going over Google’s limit', async () => {
  const pace = makePacer(3, 120)
  const started = Date.now()
  await Promise.all(Array.from({ length: 5 }, () => pace()))
  assert.ok(Date.now() - started >= 115)
})

test('the reader waits and tries again when Google says slow down, and never writes', async () => {
  const g = fakeGoogle()
  g.sheets.set(SHEET_A, { name: 'Ann', modified: 1, tabs: dealerSheet(SHEET_A).tabs })
  const google = makeGoogle({ key: KEY, fetch: g.fetch, backoffMs: 5 })
  g.state.busy = 2
  assert.equal((await google.list()).length, 1)
  assert.ok((await google.sheet(SHEET_A)).tabs.Results)
  assert.match((await google.sheet('c'.repeat(30))).error!, /Viewer/)
  const other = g.calls.filter((c) => c.method !== 'GET')
  assert.deepEqual(other.map((c) => c.url.host), ['oauth2.googleapis.com'], 'the only POST is the sign-in')
  assert.ok(SCOPE.endsWith('.readonly'))
})

// The whole way: a sheet changes at Google, and the dealer's open page changes.

const g = fakeGoogle()
let server: Server
let close: () => void
let url = ''
let admin = ''

async function post(path: string, body: unknown, cookie = '') {
  const res = await fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) })
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '', data: (await res.json()) as Record<string, unknown> & { error?: string; password?: string } }
}
async function signIn(id: string, temp: string, next: string) {
  const first = await post('/api/login', { id, password: temp })
  return (await post('/api/password', { current: temp, next }, first.cookie)).cookie
}
/** Waits for a live view that fits, on an open page. */
async function until<T>(cookie: string, fits: (v: T) => boolean, ms = 8000): Promise<T> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), ms)
  const res = await fetch(`${url}/api/stream`, { headers: { cookie }, signal: stop.signal })
  let text = ''
  try {
    for await (const chunk of res.body!) {
      text += Buffer.from(chunk as Uint8Array).toString()
      for (let i = text.indexOf('\n\n'); i >= 0; i = text.indexOf('\n\n')) {
        const block = text.slice(0, i)
        text = text.slice(i + 2)
        if (!block.startsWith('event: view')) continue
        const view = JSON.parse(block.slice(block.indexOf('data: ') + 6)) as T
        if (fits(view)) return view
      }
    }
  } finally {
    clearTimeout(timer)
    stop.abort()
  }
  throw new Error('The page never showed it')
}

before(async () => {
  const portal = await createApp({
    demo: false,
    editing: true,
    sessionSecret: 's'.repeat(40),
    syncToken: '',
    dataFile: join(mkdtempSync(join(tmpdir(), 'portal-')), 'data.json'),
    timeZone: 'Europe/Riga',
    secureCookies: false,
    trustProxy: 0,
    brand: { name: 'Test', tagline: '' },
    admin: { id: 'OM-01', name: 'Boss', password: 'first-pass-2026' },
    google: makeGoogle({ key: KEY, fetch: g.fetch, backoffMs: 5, perMinute: 1000 }),
    readEvery: 0.15,
  })
  close = portal.close
  server = await new Promise<Server>((r) => {
    const s = portal.app.listen(0, () => r(s))
  })
  url = `http://localhost:${(server.address() as { port: number }).port}`
  admin = await signIn('OM-01', 'first-pass-2026', 'second-pass-2026')
})
after(() => {
  close()
  server.close()
})

let ann = ''

test('an admin can test a sheet and find shared sheets before linking anything', async () => {
  g.sheets.set(SHEET_A, { name: 'GP-50 Ann', modified: Date.now(), tabs: dealerSheet(SHEET_A, 'GP-50').tabs })
  g.sheets.set('d'.repeat(30), { name: 'Shopping list', modified: Date.now(), tabs: {} })
  const check = await post('/api/sheets/check', { link: `https://docs.google.com/spreadsheets/d/${SHEET_A}/edit#gid=0` }, admin)
  const found = check.data.found as FoundSheet
  assert.deepEqual([found.gpId, found.name, found.latest?.finalScore, found.linkedTo], ['GP-50', 'Test Dealer', 61.27, null])
  assert.match(((await post('/api/sheets/check', { link: SHEET_B }, admin)).data.found as FoundSheet).problems[0]!, /Viewer/)
  const all = (await post('/api/sheets/discover', {}, admin)).data.found as FoundSheet[]
  assert.deepEqual(all.map((f) => f.gpId), ['GP-50'], 'sheets that are not dealer sheets are left out')
})

test('a linked sheet is read by itself, and later changes reach the open page', async () => {
  const made = await post('/api/action', { action: { type: 'person.create', person: { id: 'GP-50', name: 'Ann', role: 'dealer', teamId: null, sheetId: SHEET_A } } }, admin)
  ann = await signIn('GP-50', made.data.password!, 'ann-pass-2027')
  const first = await until<DealerView>(ann, (v) => v.profile?.results.length > 0)
  assert.equal(first.profile.results[0]!.finalScore, 61.27)
  const wait = until<DealerView>(ann, (v) => v.profile.results[0]?.finalScore === 70.5)
  g.sheets.set(SHEET_A, { name: 'GP-50 Ann', modified: Date.now() + 5000, tabs: { Results: resultsTab('GP-50', 'Ann', [2, 2, 44, 90, 3.5, 0.93, 32, 70.5]), 'December 2026': evaluationTab('90%') } })
  const live = await wait
  assert.equal(live.feed.find((e) => e.metric === 'finalScore')?.to, 70.5)
})

test('sheets are read again and again without rest, and a silent change is caught', async () => {
  const before = g.reads()
  await new Promise((r) => setTimeout(r, 700))
  assert.ok(g.reads() > before, 'the reader keeps going')
  // A formula changed a number, and Google did not mark the sheet as changed.
  const s = g.sheets.get(SHEET_A)!
  const wait = until<DealerView>(ann, (v) => v.profile.results[0]?.finalScore === 70.75)
  g.sheets.set(SHEET_A, { ...s, tabs: { ...s.tabs, Results: resultsTab('GP-50', 'Ann', [2, 2, 44, 90, 3.5, 0.93, 32, 70.75]) } })
  await wait
})

test('the whole sheet can be opened as a grid, by its own dealer and by managers only', async () => {
  const s = g.sheets.get(SHEET_A)!
  g.sheets.set(SHEET_A, { ...s, modified: s.modified + 2000, tabs: { ...s.tabs, Extra: tab([['A new tab', 'with a new column']]), Secret: { ...tab([['For managers']]), hidden: true } } })
  let mine: Mirror
  do {
    await new Promise((r) => setTimeout(r, 100))
    mine = (await (await fetch(`${url}/api/sheet/GP-50`, { headers: { cookie: ann } })).json()) as Mirror
  } while (!mine.tabs?.some((t) => t.name === 'Extra'))
  assert.deepEqual(mine.tabs.map((t) => t.name), ['Results', 'December 2026', 'Extra'], 'hidden tabs stay with managers')
  assert.ok(mine.tabs[1]!.rows.flat().includes(true))
  assert.equal(mine.tabs[1]!.cols[0], 'C', 'empty columns are left out, and the letters stay true')
  const all = (await (await fetch(`${url}/api/sheet/GP-50`, { headers: { cookie: admin } })).json()) as Mirror
  assert.ok(all.tabs.some((t) => t.name === 'Secret'))
  assert.equal((await fetch(`${url}/api/sheet/GP-50`)).status, 404)
  assert.equal((await fetch(`${url}/api/sheet/OM-01`, { headers: { cookie: ann } })).status, 404)
})

test('photos arrive by themselves and stay when only numbers change', async () => {
  g.sheets.get(SHEET_A)!.photos = true
  const wait = until<DealerView>(ann, (v) => v.profile.evaluations[0]?.images.length === 2)
  await post('/api/sheets/read', { dealerId: 'GP-50' }, admin)
  const src = (await wait).profile.evaluations[0]!.images[0]!.src
  assert.equal((await fetch(url + src, { headers: { cookie: ann } })).status, 200)
  const s = g.sheets.get(SHEET_A)!
  g.sheets.set(SHEET_A, { ...s, modified: s.modified + 5000, tabs: { ...s.tabs, Results: resultsTab('GP-50', 'Ann', [2, 2, 44, 90, 3.5, 0.93, 32, 71]) } })
  const next = await until<DealerView>(ann, (v) => v.profile.results[0]?.finalScore === 71)
  assert.equal(next.profile.evaluations[0]!.images.length, 2)
})

test('an admin can hide a photo, correct an evaluation and switch a page off for one dealer', async () => {
  const view = await until<StaffView>(admin, (v) => v.role === 'om')
  assert.equal(view.reader?.mode, 'google')
  const e = view.profiles[0]!.evaluations[0]!
  await post('/api/action', { action: { type: 'evaluation.edit', dealerId: 'GP-50', month: e.month, edit: { score: 95, comment: 'Corrected', hiddenPhotos: [e.images[0]!.src], items: { 'Speech & commentary|Game leading': true } } } }, admin)
  const seen = (await until<DealerView>(ann, (v) => v.profile.evaluations[0]?.score === 95)).profile.evaluations[0]!
  assert.equal(seen.comment, 'Corrected')
  assert.equal(seen.sections.find((s) => s.name === 'Speech & commentary')!.items[0]!.ok, true)
  await post('/api/action', { action: { type: 'access.set', dealerId: 'GP-50', hidden: ['evaluations', 'ranking'] } }, admin)
  const less = await until<DealerView>(ann, (v) => v.hidden.includes('ranking'))
  assert.deepEqual(less.profile.evaluations, [])
  assert.ok(Object.values(less.boards).every((b) => !b.rows.length && !b.mine))
  assert.equal((await fetch(url + e.images[0]!.src, { headers: { cookie: ann } })).status, 404, 'hidden photos cannot be opened by address either')
  await post('/api/action', { action: { type: 'access.set', dealerId: 'GP-50', hidden: [] } }, admin)
})

test('managers open a dealer’s portal exactly as the dealer sees it; dealers cannot open anyone’s', async () => {
  const res = await fetch(`${url}/api/view/GP-50`, { headers: { cookie: admin } })
  const view = (await res.json()) as DealerView
  assert.deepEqual([view.role, view.me.id], ['dealer', 'GP-50'])
  assert.ok(!('luckySheetId' in view.settings))
  assert.equal((await fetch(`${url}/api/view/GP-50`, { headers: { cookie: ann } })).status, 404)
  assert.equal((await post('/api/sheets/discover', {}, ann)).status, 403)
})

test('lucky points come from their own sheet, and a broken one never wipes them', async () => {
  const sheet = (rows: unknown[][]) => ({ 'Lucky points': tab([['Date', 'GP ID', 'Points', 'Reason', 'Added by'], ...rows]) })
  g.sheets.set(SHEET_B, { name: 'Lucky', modified: Date.now(), tabs: sheet([['2026-12-10', 'GP-50', 24, 'Extra shift', 'PB']]) })
  const view = await until<StaffView>(admin, (v) => v.role === 'om')
  await post('/api/action', { action: { type: 'settings.update', settings: { ...view.settings, luckySheetId: SHEET_B } } }, admin)
  await until<DealerView>(ann, (v) => v.profile.lucky.length === 1)
  g.sheets.set(SHEET_B, { name: 'Lucky', modified: Date.now() + 9000, tabs: {} })
  const after = await until<StaffView>(admin, (v) => !!v.sync?.problems.length)
  assert.match(after.sync!.problems[0]!, /no tab called/)
  assert.equal(after.profiles[0]!.lucky.length, 1)
})

test('when Google is away the last numbers stay and the admin is told', async () => {
  g.state.down = true
  await new Promise((r) => setTimeout(r, 900))
  const view = await until<DealerView>(ann, () => true)
  assert.equal(view.profile.results[0]!.finalScore, 71)
  const om = await until<StaffView>(admin, () => true)
  assert.ok(om.reader?.error)
  g.state.down = false
})
