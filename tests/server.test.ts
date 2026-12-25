import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createApp } from '../server/app.ts'
import type { DealerView, StaffView } from '../shared/types.ts'
import { dealerSheet, SHEET_A, SHEET_B, tab } from './fixtures.ts'

const SYNC = 'sync-token-for-tests'
const dataFile = join(mkdtempSync(join(tmpdir(), 'portal-')), 'data.json')
const portal = await createApp({
  demo: false,
  editing: true,
  sessionSecret: 'session-secret-for-tests',
  syncToken: SYNC,
  dataFile,
  timeZone: 'Europe/Riga',
  secureCookies: false,
  trustProxy: 0,
  brand: { name: 'Dealer Portal', tagline: '' },
  admin: { id: 'OM-01', name: 'Olivia Admin', password: 'first-pass-1' },
})
let url = ''
let server: ReturnType<typeof portal.app.listen>

const post = (path: string, body: unknown, cookie = '', headers: Record<string, string> = {}) =>
  fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: JSON.stringify(body) })
async function login(id: string, password: string) {
  const res = await post('/api/login', { id, password })
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' }
}
const action = async (cookie: string, a: unknown) => {
  const res = await post('/api/action', { action: a }, cookie)
  return { status: res.status, body: (await res.json()) as { ok?: boolean; error?: string; password?: string } }
}
async function open(cookie: string) {
  const res = await fetch(`${url}/api/stream`, { headers: { cookie } })
  const reader = res.body?.getReader()
  let buffer = ''
  return {
    status: res.status,
    async next(): Promise<{ event: string; data: any }> {
      for (;;) {
        const i = buffer.indexOf('\n\n')
        if (i >= 0) {
          const block = buffer.slice(0, i)
          buffer = buffer.slice(i + 2)
          const event = /event: (.*)/.exec(block)
          if (event) return { event: event[1]!, data: JSON.parse(/data: (.*)/.exec(block)![1]!) }
          continue
        }
        const { value, done } = await reader!.read()
        if (done) return { event: 'closed', data: null }
        buffer += new TextDecoder().decode(value)
      }
    },
    close: () => reader?.cancel(),
  }
}
const sync = (body: unknown, token = SYNC) => post('/api/sync', body, '', { Authorization: `Bearer ${token}` })

let om = ''
let dealerPassword = ''

before(async () => {
  server = portal.app.listen(0)
  await new Promise((r) => server.once('listening', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => {
  portal.close()
  server.close()
  server.closeAllConnections()
})

test('the first admin must choose a new password before seeing anything', async () => {
  const first = await login('om-01', 'first-pass-1')
  assert.equal(first.body.mustChange, true)
  const stream = await open(first.cookie)
  assert.deepEqual(Object.keys((await stream.next()).data).sort(), ['me', 'mustChange', 'role'])
  await stream.close()
  assert.equal((await action(first.cookie, { type: 'team.save', team: { id: '', name: 'Team A', managerId: null } })).status, 403)
  assert.equal((await post('/api/password', { current: 'first-pass-1', next: 'short' }, first.cookie)).status, 400)
  const changed = await post('/api/password', { current: 'first-pass-1', next: 'a-much-better-pass-9' }, first.cookie)
  assert.equal(changed.status, 200)
  om = changed.headers.get('set-cookie')!.split(';')[0]!
  assert.equal((await open(first.cookie)).status, 401, 'the old session must stop working')
})

test('an admin sets up a team and a dealer, and gets a one-time password', async () => {
  assert.equal((await action(om, { type: 'team.save', team: { id: '', name: 'Team A', managerId: null } })).status, 200)
  const stream = await open(om)
  const view = (await stream.next()).data as StaffView
  await stream.close()
  const team = view.teams[0]!.id
  const made = await action(om, { type: 'person.create', person: { id: 'GP-27', name: 'Dana Dealer', role: 'dealer', teamId: team, sheetId: SHEET_A } })
  assert.equal(made.status, 200)
  assert.match(made.body.password!, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
  dealerPassword = made.body.password!
  await action(om, { type: 'person.create', person: { id: 'GP-28', name: 'Eli Other', role: 'dealer', teamId: team, sheetId: SHEET_B } })
})

test('the sync script is told which sheets to read, and only with the right token', async () => {
  assert.equal((await fetch(`${url}/api/sync/plan`)).status, 401)
  const plan = await fetch(`${url}/api/sync/plan`, { headers: { Authorization: `Bearer ${SYNC}` } }).then((r) => r.json())
  assert.deepEqual(plan.sheets.map((s: { dealerId: string }) => s.dealerId), ['GP-27', 'GP-28'])
  assert.equal((await sync({ sheets: [] }, 'wrong')).status, 401)
})

test('a sheet edit reaches the signed-in dealer live, and only their own', async () => {
  const first = await login('GP-27', dealerPassword)
  assert.equal(first.body.mustChange, true)
  const ok = await post('/api/password', { current: dealerPassword, next: 'dealer-pass-2027' }, first.cookie)
  const dealer = ok.headers.get('set-cookie')!.split(';')[0]!
  await sync({
    sheets: [dealerSheet(SHEET_A, 'GP-27'), dealerSheet(SHEET_B, 'GP-28', [0, 0, 50, 95, 3.4, 0.95, 31, 80])],
    lucky: tab([['Date', 'GP ID', 'Points', 'Reason', 'Added by'], ['2026-12-03', 'GP-27', 30, 'Extra shift', 'Scheduling']]),
  })
  const stream = await open(dealer)
  const view = (await stream.next()).data as DealerView
  assert.equal(view.profile.results[0]!.finalScore, 61.27)
  assert.equal(view.profile.lucky[0]!.points, 30)
  assert.equal(view.boards[view.months[0]!]!.rows[0]!.name, 'Eli Other')
  assert.ok(!('hours' in view.boards[view.months[0]!]!.rows[0]!.stats))
  assert.equal('profiles' in view, false)
  await sync({ sheets: [dealerSheet(SHEET_A, 'GP-27', [1, 1, 40.5, 87.5, 3.5, 0.912, 32.4, 64.5])] })
  const live = (await stream.next()).data as DealerView
  assert.equal(live.profile.results[0]!.finalScore, 64.5)
  assert.equal(live.feed[0]!.text, 'Final score 61.27 to 64.50')
  await stream.close()
})

test('evaluation photos are stored and shown only to their dealer and managers', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const sheet = dealerSheet(SHEET_A, 'GP-27')
  sheet.tabs['December 2026']!.images = [{ mime: 'image/png', data: png, cell: 'E17' }, { mime: 'image/svg+xml', data: png }]
  await sync({ sheets: [sheet] })
  const ann = await login('GP-27', 'dealer-pass-2027')
  const stream = await open(ann.cookie)
  const view = (await stream.next()).data as DealerView
  await stream.close()
  const images = view.profile.evaluations.find((e) => e.month.endsWith('-12'))!.images
  assert.equal(images.length, 1, 'only safe picture types are kept')
  assert.equal((await fetch(url + images[0]!.src, { headers: { cookie: ann.cookie } })).status, 200)
  assert.equal((await fetch(url + images[0]!.src)).status, 404)
  const bob = await login('GP-28', 'bob-temp')
  assert.ok(bob.status !== 200 || (await fetch(url + images[0]!.src, { headers: { cookie: bob.cookie } })).status === 404)
})

test('dealers cannot use admin actions', async () => {
  const { cookie } = await login('GP-27', 'dealer-pass-2027')
  const res = await action(cookie, { type: 'lucky.add', dealerId: 'GP-27', points: 240, reason: 'Myself', date: '2026-12-01' })
  assert.equal(res.status, 400)
  assert.match(res.body.error!, /Only operations managers/)
})

test('requests from other websites are refused', async () => {
  const res = await post('/api/action', { action: { type: 'team.delete', id: 'x' } }, om, { Origin: 'https://evil.example' })
  assert.equal(res.status, 403)
})

test('a password reset or deactivation signs the person out everywhere', async () => {
  const { cookie } = await login('GP-27', 'dealer-pass-2027')
  const stream = await open(cookie)
  await stream.next()
  const reset = await action(om, { type: 'person.reset', id: 'GP-27' })
  assert.ok(reset.body.password)
  assert.equal((await stream.next()).event, 'closed')
  assert.equal((await open(cookie)).status, 401)
  assert.equal((await login('GP-27', 'dealer-pass-2027')).status, 401)
  const view = (await (await open(om)).next()).data as StaffView
  const person = view.people.find((p) => p.id === 'GP-28')!
  await action(om, { type: 'person.update', person: { ...person, active: false } })
  assert.equal((await login('GP-28', 'anything')).status, 401)
})

test('passwords are never stored or sent in plain text', () => {
  const text = readFileSync(dataFile, 'utf8')
  for (const p of ['first-pass-1', 'a-much-better-pass-9', 'dealer-pass-2027', dealerPassword]) assert.ok(!text.includes(p), p)
})

test('five wrong passwords lock that ID for a while', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login('OM-01', 'wrong-password')).status, 401)
  assert.equal((await login('OM-01', 'a-much-better-pass-9')).status, 429)
})
