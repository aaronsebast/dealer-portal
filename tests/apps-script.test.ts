import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { demoData } from '../shared/demo.ts'
import { ingest, type SyncPayload } from '../shared/agents.ts'
import type { Data } from '../shared/types.ts'
import { resultsTab, evaluationTab, SHEET_A, SHEET_B } from './fixtures.ts'

/** Runs the real Apps Script file against stand-ins for Google's services. */
test('the sheet script reads only changed sheets and sends what the portal can read', () => {
  const photo = { getContentUrl: () => 'https://img.test/photo', getUrl: () => '', getAltTextTitle: () => 'Card outside the box' }
  const sheetOf = (name: string, rows: { values: unknown[][] }, extra: unknown[][] = []) => {
    const values = [...rows.values.map((r) => [...r]), ...extra]
    return {
      getName: () => name,
      getImages: () => [{ getUrl: () => '', getAnchorCell: () => ({ getA1Notation: () => 'G2' }), getAltTextTitle: () => '' }],
      getRange: (r: number, c: number) => ({ getA1Notation: () => `${String.fromCharCode(64 + c)}${r}` }),
      getDataRange: () => ({
        getValues: () => values,
        getFormulas: () => values.map((r) => r.map(() => '')),
        getDisplayValues: () => values.map((r) => r.map((v) => (typeof v === 'boolean' ? String(v).toUpperCase() : typeof v === 'object' ? '' : String(v)))),
      }),
    }
  }
  const dealerBook = (gp: string) => ({
    getSheets: () => [sheetOf('Results', resultsTab(gp)), sheetOf('V9 template', { values: [['x']] }), sheetOf('December 2026', evaluationTab(), [['', '', 'Photo', '', photo, '', '']]), sheetOf('March 2019', evaluationTab())],
    getSpreadsheetTimeZone: () => 'Europe/Riga',
  })
  const luckyRows = [['Date', 'GP ID', 'Points', 'Reason', 'Added by'], [new Date('2026-12-02T23:30:00Z'), 'GP-101', 24, 'Extra shift', 'Scheduling']]
  const central = {
    getSheetByName: (n: string) => (n === 'Lucky points' ? sheetOf(n, { values: luckyRows }) : null),
    getSpreadsheetTimeZone: () => 'Europe/Riga',
  }
  const calls: { method: string; url: string; body?: SyncPayload }[] = []
  const google = {
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ScriptApp: { getOAuthToken: () => 'oauth' },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => ({ PORTAL_URL: 'https://portal.test/', SYNC_TOKEN: 'tok' })[k] }) },
    Utilities: {
      formatDate: (d: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d),
      base64Encode: (bytes: number[]) => Buffer.from(bytes).toString('base64'),
    },
    SpreadsheetApp: { getActive: () => central, openById: (id: string) => dealerBook(id === SHEET_A ? 'GP-101' : 'GP-102') },
    DriveApp: {
      getFileById: (id: string) => {
        if (id === 'missing') throw new Error('No access')
        return { getLastUpdated: () => new Date(id === SHEET_A ? 5000 : 1000) }
      },
    },
    UrlFetchApp: {
      fetch(url: string, opts: { method?: string; payload?: string; headers: Record<string, string> }) {
        if (url === 'https://img.test/photo') {
          assert.equal(opts.headers.Authorization, 'Bearer oauth')
          return { getResponseCode: () => 200, getBlob: () => ({ getContentType: () => 'image/png', getBytes: () => [137, 80, 78, 71] }) }
        }
        assert.equal(opts.headers.Authorization, 'Bearer tok')
        calls.push({ method: opts.method!, url, body: opts.payload ? JSON.parse(opts.payload) : undefined })
        const plan = { sheets: [{ dealerId: 'GP-101', sheetId: SHEET_A, modified: 2000 }, { dealerId: 'GP-102', sheetId: SHEET_B, modified: 2000 }, { dealerId: 'GP-103', sheetId: 'missing', modified: null }] }
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(url.endsWith('/plan') ? plan : { ok: true }) }
      },
    },
  }
  vm.createContext(google)
  // A date made inside the script's own world, as Apps Script would hand it over.
  luckyRows[1]![0] = vm.runInContext('new Date("2026-12-02T23:30:00Z")', google)
  vm.runInContext(readFileSync('google-sheet/Code.gs', 'utf8'), google)
  vm.runInContext('syncAll()', google)

  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ['get https://portal.test/api/sync/plan', 'post https://portal.test/api/sync'])
  const payload = calls[1]!.body!
  assert.deepEqual(payload.sheets!.map((s: { sheetId: string }) => s.sheetId), [SHEET_A, 'missing'], 'the unchanged sheet is skipped')
  assert.deepEqual(Object.keys(payload.sheets![0]!.tabs), ['Results', 'December 2026'])
  assert.equal(payload.lucky!.values[1]![0], '2026-12-03', 'dates keep the studio’s day')
  const dec = payload.sheets![0]!.tabs['December 2026']!
  assert.deepEqual(dec.images, [{ mime: 'image/png', data: 'iVBORw==', cell: 'E15', caption: 'Card outside the box' }])
  assert.equal(dec.imagesSkipped, 1, 'the floating picture is counted so the portal can say so')

  const base = demoData(Date.now())
  const data: Data = {
    ...base,
    people: base.people.map((p) => (p.id === 'GP-101' ? { ...p, sheetId: SHEET_A } : p.id === 'GP-103' ? { ...p, sheetId: 'missing' } : p)),
  }
  const next = ingest(data, payload, Date.parse('2026-12-24T12:00:00Z'), () => 'x')
  assert.equal(next.results['GP-101']![0]!.finalScore, 61.27)
  assert.match(next.sync.sheets['GP-103']!.problems[0]!, /cannot open/)
  assert.deepEqual(next.lucky.filter((e: { source: string }) => e.source === 'sheet').map((e: { date: string }) => e.date), ['2026-12-03'])
})
