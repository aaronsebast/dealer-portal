import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createApp } from '../server/app.ts'
import type { DealerView, PitView } from '../shared/types.ts'

const TOKEN = 'test-ingest-token'
const dataFile = join(mkdtempSync(join(tmpdir(), 'portal-')), 'data.json')
const portal = createApp({
  demo: false, sessionSecret: 'test-session-secret', ingestToken: TOKEN, dataFile,
  timeZone: 'Europe/Riga', secureCookies: false, trustProxy: 0,
})
let url = ''
let server: ReturnType<typeof portal.app.listen>

const HEAD = ['Dealer ID', 'Name', 'Role', 'Access code', 'Level', 'Table hours', 'Blackjack POD', 'Baccarat POD', 'Wheel accuracy', 'Evaluation', 'Mistakes']
const sheet = (annEvaluation: number, annCode = 'ann-code') => {
  const rows = [
    HEAD,
    ['D-ANN', 'Ann', '', annCode, 2, 100, 55, 70, 95, annEvaluation, 1],
    ['D-BOB', 'Bob', '', 'bob-code', 3, 120, 56, 71, 96, 80, 2],
    ['P1', 'Pit', 'Pit boss', 'pit-code', '', '', '', '', '', '', ''],
  ]
  return { period: 'December 2026', tabs: { Dealers: { values: rows, display: rows.map((r) => r.map(String)) } } }
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
const ingest = (body: unknown, token = TOKEN) => post('/api/ingest', body, { Authorization: `Bearer ${token}` })
const login = async (id: string, code: string) => {
  const res = await post('/api/login', { id, code })
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' }
}
async function open(cookie: string) {
  const res = await fetch(`${url}/api/stream`, { headers: { cookie } })
  const reader = res.body!.getReader()
  let buffer = ''
  return {
    status: res.status,
    async next(): Promise<{ event: string; data: any }> {
      while (!buffer.includes('\n\n')) {
        const { value, done } = await reader.read()
        if (done) throw new Error('stream ended')
        buffer += new TextDecoder().decode(value)
      }
      const i = buffer.indexOf('\n\n')
      const block = buffer.slice(0, i)
      buffer = buffer.slice(i + 2)
      return { event: /event: (.*)/.exec(block)![1]!, data: JSON.parse(/data: (.*)/.exec(block)![1]!) }
    },
    close: () => reader.cancel(),
  }
}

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

test('refuses a sync with the wrong token', async () => {
  assert.equal((await ingest(sheet(90), 'wrong')).status, 401)
})

test('a sheet edit reaches a signed-in dealer live', async () => {
  assert.equal((await ingest(sheet(80))).status, 200)
  const { cookie } = await login('d-ann', 'ann-code')
  const stream = await open(cookie)
  const first = (await stream.next()).data as DealerView
  await ingest(sheet(90))
  const second = (await stream.next()).data as DealerView
  assert.ok(second.me.score > first.me.score)
  assert.equal(second.events[0]!.text, 'Evaluation: 80 to 90')
  await stream.close()
})

test('a dealer sees only their own details', async () => {
  const { cookie } = await login('D-ANN', 'ann-code')
  const stream = await open(cookie)
  const view = (await stream.next()).data
  await stream.close()
  assert.equal(view.role, 'dealer')
  assert.equal('dealers' in view, false)
  assert.deepEqual(Object.keys(view.board[0]).sort(), ['isMe', 'key', 'level', 'move', 'name', 'rank', 'score'])
  const text = JSON.stringify(view)
  for (const secret of ['D-BOB', 'D-ANN', 'code']) assert.ok(!text.includes(secret), secret)
})

test('a pit boss sees every dealer', async () => {
  const { cookie } = await login('P1', 'pit-code')
  const stream = await open(cookie)
  assert.equal(((await stream.next()).data as PitView).dealers.length, 2)
  await stream.close()
})

test('changing an access code signs that dealer out', async () => {
  const { cookie } = await login('D-ANN', 'ann-code')
  const stream = await open(cookie)
  await stream.next()
  await ingest(sheet(90, 'new-code'))
  assert.equal((await stream.next()).event, 'signed-out')
  assert.equal((await fetch(`${url}/api/stream`, { headers: { cookie } })).status, 401)
  await ingest(sheet(90))
})

test('an emptied sheet keeps the last good copy', async () => {
  assert.equal((await ingest({ tabs: { Dealers: { values: [HEAD], display: [HEAD] } } })).status, 400)
  assert.equal((await login('D-BOB', 'bob-code')).status, 200)
})

test('forged and missing sessions are refused', async () => {
  const { cookie } = await login('D-BOB', 'bob-code')
  for (const c of ['', 'dealer_session=x.y', `${cookie}x`]) {
    assert.equal((await fetch(`${url}/api/stream`, { headers: { cookie: c } })).status, 401)
  }
})

test('access codes are never written to disk', () => {
  const text = readFileSync(dataFile, 'utf8')
  for (const code of ['ann-code', 'bob-code', 'pit-code']) assert.ok(!text.includes(code))
})

test('five wrong codes lock the account for a while', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login('D-BOB', 'nope')).status, 401)
  assert.equal((await login('D-BOB', 'bob-code')).status, 429)
})
