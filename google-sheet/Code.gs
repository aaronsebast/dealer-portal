/**
 * Dealer portal sync
 *
 * Put this script in ONE central Google Sheet (for example "Portal sync"), owned by an account
 * that can open every dealer's sheet. That sheet also holds the "Lucky points" tab.
 *
 * 1. Extensions > Apps Script, paste this file, save.
 * 2. Project Settings > Script Properties: add PORTAL_URL (https://...) and SYNC_TOKEN.
 * 3. Run setUp once and allow access.
 *
 * Every minute it asks the portal which sheets to read, opens only the ones that changed,
 * and sends them. Edits to the Lucky points tab are sent straight away.
 */

const MONTH_TAB = /^[A-Za-z]+ \d{4}$/
const MAX_SECONDS = 240

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Dealer portal').addItem('Sync now', 'syncAll').addItem('Set up', 'setUp').addToUi()
}

function setUp() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t))
  const book = SpreadsheetApp.getActive()
  if (!book.getSheetByName('Lucky points')) {
    const tab = book.insertSheet('Lucky points')
    tab.getRange(1, 1, 1, 5).setValues([['Date', 'GP ID', 'Points', 'Reason', 'Added by']]).setFontWeight('bold')
    tab.getRange('A:A').setNumberFormat('yyyy-mm-dd')
    tab.getRange('B:B').setNumberFormat('@')
    tab.setFrozenRows(1)
  }
  ScriptApp.newTrigger('syncAll').timeBased().everyMinutes(1).create()
  ScriptApp.newTrigger('syncLucky').forSpreadsheet(book).onEdit().create()
  syncAll()
}

/** Runs every minute. */
function syncAll() {
  run_(true)
}

/** Runs when the Lucky points tab is edited. */
function syncLucky() {
  run_(false)
}

function run_(withSheets) {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(5000)) return
  try {
    const started = Date.now()
    const payload = { lucky: readTab_(SpreadsheetApp.getActive().getSheetByName('Lucky points')) }
    if (withSheets) {
      const plan = JSON.parse(call_('get', '/api/sync/plan').getContentText())
      payload.sheets = []
      for (const item of plan.sheets) {
        if ((Date.now() - started) / 1000 > MAX_SECONDS) break // the rest go next minute
        payload.sheets.push(readDealer_(item))
      }
      payload.sheets = payload.sheets.filter(Boolean)
    }
    call_('post', '/api/sync', payload)
  } finally {
    lock.releaseLock()
  }
}

function readDealer_(item) {
  let modified
  try {
    modified = DriveApp.getFileById(item.sheetId).getLastUpdated().getTime()
  } catch (e) {
    return { sheetId: item.sheetId, error: 'The sync account cannot open this sheet. Share it with the account that runs the sync.' }
  }
  if (item.modified && modified <= item.modified) return null
  const book = SpreadsheetApp.openById(item.sheetId)
  const thisYear = new Date().getFullYear()
  const tabs = {}
  book.getSheets().forEach((sheet) => {
    const name = sheet.getName().trim()
    const isMonth = MONTH_TAB.test(name) && Number(name.slice(-4)) >= thisYear - 1
    if (name.toLowerCase() === 'results' || isMonth) tabs[name] = readTab_(sheet, book.getSpreadsheetTimeZone())
  })
  return { sheetId: item.sheetId, modified, tabs }
}

function readTab_(sheet, timeZone) {
  if (!sheet) return undefined
  const range = sheet.getDataRange()
  const tz = timeZone || SpreadsheetApp.getActive().getSpreadsheetTimeZone()
  // Dates travel as plain text, so a date never shifts a day on its way to the portal.
  const values = range.getValues().map((row) => row.map((v) => (v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v)))
  const display = range.getDisplayValues().map((row, r) => row.map((d, c) => (values[r][c] && /^\d{4}-\d{2}-\d{2}$/.test(values[r][c]) ? values[r][c] : d)))
  return { values, display }
}

function call_(method, path, body) {
  const props = PropertiesService.getScriptProperties()
  const url = props.getProperty('PORTAL_URL')
  const token = props.getProperty('SYNC_TOKEN')
  if (!url || !token) throw new Error('Add PORTAL_URL and SYNC_TOKEN in Project Settings > Script Properties.')
  if (!/^https:\/\//.test(url)) throw new Error('PORTAL_URL must start with https://')
  const res = UrlFetchApp.fetch(url.replace(/\/$/, '') + path, {
    method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: body ? JSON.stringify(body) : undefined,
    muteHttpExceptions: true,
  })
  if (res.getResponseCode() !== 200) throw new Error('Portal said ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300))
  return res
}
