import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { readSheet, type RawSheet } from '../shared/sheet.ts'

/** Runs the real Apps Script file against stand-ins for Google's services. */
test('the sheet script builds the tabs and sends a payload the portal can read', () => {
  const book: Record<string, unknown[][]> = {}
  const tab = (name: string) => ({
    getRange: () => ({ setNumberFormat: () => {}, setValues: (v: unknown[][]) => void (book[name] = v) }),
    setFrozenRows: () => {},
    getDataRange: () => ({ getValues: () => book[name], getDisplayValues: () => book[name]!.map((r) => r.map(String)) }),
  })
  const sent: { url: string; options: { headers: Record<string, string>; payload: string } }[] = []
  const trigger = { forSpreadsheet: () => trigger, onEdit: () => trigger, timeBased: () => trigger, everyMinutes: () => trigger, create: () => {} }
  const google = {
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger: () => {}, newTrigger: () => trigger },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => ({ PORTAL_URL: 'https://portal.test/', INGEST_TOKEN: 'tok' })[k] }) },
    Utilities: { formatDate: () => 'December 2026' },
    UrlFetchApp: { fetch: (url: string, options: (typeof sent)[0]['options']) => (sent.push({ url, options }), { getResponseCode: () => 200 }) },
    SpreadsheetApp: {
      flush: () => {},
      getActive: () => ({
        getSheetByName: (n: string) => (book[n] ? tab(n) : null),
        insertSheet: tab,
        getSpreadsheetTimeZone: () => 'Europe/Riga',
      }),
    },
  }
  vm.createContext(google)
  vm.runInContext(readFileSync('google-sheet/Code.gs', 'utf8'), google)
  vm.runInContext('setUp()', google)
  book['Dealers']!.push(['01', 'Ann', '', 'ann-code', 2, 100, 55, 70, 95, 90])
  book['Levels']!.push([1, 'No bonus', 0], [2, '€50', 60])
  vm.runInContext('sync()', google)

  const last = sent.at(-1)!
  assert.equal(last.url, 'https://portal.test/api/ingest')
  assert.equal(last.options.headers['Authorization'], 'Bearer tok')
  const { snapshot } = readSheet(JSON.parse(last.options.payload) as RawSheet)
  assert.deepEqual(snapshot.problems, [])
  assert.equal(snapshot.dealers[0]!.stats.mistakes, 0)
  assert.equal(snapshot.rules.length, 6)
  assert.equal(snapshot.levels.length, 2)
})
