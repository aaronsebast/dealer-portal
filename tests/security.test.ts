import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createApp } from '../server/app.ts'
import { hashPassword, checkPassword, needsNewHash, passwordProblem } from '../server/auth.ts'
import type { StaffView } from '../shared/types.ts'
import { dealerSheet, SHEET_A } from './fixtures.ts'

const TOKEN = 't'.repeat(40)
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
let url = ''
let server: Server
let close: () => void
let admin = ''

const post = (path: string, body: unknown, cookie = '', headers: Record<string, string> = {}) =>
  fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
const cookieOf = (r: Response) => r.headers.get('set-cookie')?.split(';')[0] ?? ''
const act = async (action: unknown, cookie = admin) => {
  const r = await post('/api/action', { action }, cookie)
  return { status: r.status, ...((await r.json()) as { error?: string; password?: string }) }
}
async function view(cookie: string): Promise<StaffView> {
  const res = await fetch(`${url}/api/stream`, { headers: { cookie } })
  let text = ''
  for await (const chunk of res.body!) {
    text += Buffer.from(chunk as Uint8Array).toString()
    const m = /event: view\ndata: (.*)\n\n/.exec(text)
    if (m) return JSON.parse(m[1]!) as StaffView
  }
  throw new Error('no view')
}

before(async () => {
  const portal = await createApp({
    demo: false, sessionSecret: 's'.repeat(40), syncToken: TOKEN, dataFile: join(mkdtempSync(join(tmpdir(), 'portal-')), 'data.json'), timeZone: 'Europe/Riga', secureCookies: false, trustProxy: 0,
    brand: { name: 'Test', tagline: '' }, admin: { id: 'OM-01', name: 'Olga Boss', password: 'first-pass-2026' },
  })
  close = portal.close
  server = await new Promise<Server>((r) => {
    const s = portal.app.listen(0, () => r(s))
  })
  url = `http://localhost:${(server.address() as { port: number }).port}`
  const first = cookieOf(await post('/api/login', { id: 'OM-01', password: 'first-pass-2026' }))
  admin = cookieOf(await post('/api/password', { current: 'first-pass-2026', next: 'quiet-harbour-41' }, first))
})
after(() => {
  close()
  server.close()
  server.closeAllConnections()
})

test('read only: nobody can add or change a number, an evaluation, lucky points, targets or a notice', async () => {
  await act({ type: 'person.create', person: { id: 'GP-50', name: 'Ann Test', role: 'dealer', teamId: null, sheetId: SHEET_A } })
  await post('/api/sync', { sheets: [dealerSheet(SHEET_A)] }, '', { Authorization: `Bearer ${TOKEN}` })
  const v = await view(admin)
  assert.equal(v.readOnly, true)
  assert.equal(v.profiles[0]!.results[0]!.finalScore, 61.27)
  const month = v.months[0]!
  for (const a of [
    { type: 'lucky.add', dealerId: 'GP-50', points: 24, date: '2026-12-01' },
    { type: 'stats.edit', dealerId: 'GP-50', month, values: { finalScore: 99 } },
    { type: 'evaluation.edit', dealerId: 'GP-50', month, edit: { score: 100 } },
    { type: 'notice.create', title: 'Hello', body: 'Hello all', audience: 'all', priority: 'urgent', pinned: false },
    { type: 'settings.update', settings: { ...v.settings, luckyPerMistake: 12 } },
  ]) assert.match((await act(a)).error ?? '', /read only/, a.type)
  assert.equal((await view(admin)).profiles[0]!.results[0]!.finalScore, 61.27)
  // Where to read stays adjustable.
  assert.equal((await act({ type: 'settings.update', settings: { ...v.settings, mistakesColumn: 'totalMistakes' } })).status, 200)
})

test('the first logo is the final one', async () => {
  assert.equal((await act({ type: 'brand.logo', logo: 'data:image/png;base64,aGVsbG8=' })).status, 400, 'text dressed up as a picture is refused')
  assert.equal((await act({ type: 'brand.logo', logo: PNG })).status, 200)
  assert.match((await act({ type: 'brand.logo', logo: PNG })).error!, /locked/)
  assert.match((await act({ type: 'brand.logo', logo: null })).error!, /locked/)
})

test('signing out ends the session itself, not only the cookie', async () => {
  const cookie = cookieOf(await post('/api/login', { id: 'OM-01', password: 'quiet-harbour-41' }))
  assert.equal((await fetch(`${url}/api/session`, { headers: { cookie } })).status, 200)
  await post('/api/logout', {}, cookie)
  assert.equal((await fetch(`${url}/api/session`, { headers: { cookie } })).status, 401, 'a copied cookie is worth nothing')
})

test('forged and foreign requests are refused, and odd ones never break the server', async () => {
  const [body, sig] = admin.split('=')[1]!.split('.')
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, 'base64url').toString()), exp: 9e15 })).toString('base64url')
  assert.equal((await fetch(`${url}/api/session`, { headers: { cookie: `portal_session=${forged}.${sig}` } })).status, 401)
  assert.equal((await post('/api/action', { action: { type: 'lsk.run' } }, admin, { Origin: 'https://evil.example' })).status, 403)
  assert.equal((await post('/api/action', { action: { type: 'lsk.run' } }, admin, { Origin: 'null' })).status, 403)
  assert.equal((await post('/api/action', { action: { type: 'lsk.run' } }, admin, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await post('/api/action', 'action=1', admin, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post('/api/action', '{broken', admin)).status, 400)
  assert.equal((await post('/api/action', {}, admin)).status, 400)
  assert.equal((await post('/api/action', { action: { type: 'constructor' } }, admin)).status >= 400, true)
  assert.equal((await fetch(`${url}/api/config`, { method: 'DELETE' })).status, 405)
  assert.equal((await fetch(`${url}/api/image/..%2f..%2fdata.json`, { headers: { cookie: admin } })).status, 404)
})

test('every answer carries the protective headers', async () => {
  const h = (await fetch(`${url}/api/config`)).headers
  assert.match(h.get('content-security-policy')!, /default-src 'none'; script-src 'self'; style-src 'self'/)
  assert.equal(h.get('x-frame-options'), 'DENY')
  assert.equal(h.get('x-content-type-options'), 'nosniff')
  assert.equal(h.get('cache-control'), 'no-store')
  assert.equal(h.get('x-powered-by'), null)
})

test('password guessing is blocked and admins are told', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/login', { id: 'GP-50', password: `guess-number-${i}` })).status, 401)
  assert.equal((await post('/api/login', { id: 'GP-50', password: 'guess-again-1' })).status, 429)
  assert.ok((await view(admin)).alerts!.some((a) => a.key === 'security:login:GP-50' && !a.resolved))
})

test('weak passwords are refused, and older stored ones still open', async () => {
  const p = { id: 'GP-50', name: 'Annabel Test' }
  assert.match(passwordProblem('password123')!, /easy/)
  assert.match(passwordProblem('annabel2026', p)!, /name/)
  assert.match(passwordProblem('1111111111a')!, /different/)
  assert.equal(passwordProblem('quiet-harbour-41', p), null)
  const { scryptSync, randomBytes } = await import('node:crypto')
  const salt = randomBytes(16)
  const old = `scrypt$${salt.toString('base64url')}$${scryptSync('old-pass-2026', salt, 32, { N: 16384, r: 8, p: 1 }).toString('base64url')}`
  assert.equal(await checkPassword('old-pass-2026', old), true)
  assert.equal(needsNewHash(old), true)
  assert.equal(await checkPassword('old-pass-2026', await hashPassword('old-pass-2026')), true)
  assert.equal(await checkPassword('wrong', undefined), false)
})
