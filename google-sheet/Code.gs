/**
 * Dealer portal sync.
 *
 * In the Google Sheet: Extensions > Apps Script, paste this file, then
 *   1. Project Settings > Script Properties: add PORTAL_URL (https://...) and INGEST_TOKEN.
 *   2. Run setUp once and allow access.
 * After that every edit reaches the portal within a few seconds.
 */
const TABS = ['Dealers', 'Mistakes', 'Scoring', 'Levels']

function setUp() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t))
  const book = SpreadsheetApp.getActive()
  addMissingTabs_(book)
  ScriptApp.newTrigger('sync').forSpreadsheet(book).onEdit().create()
  // Catches values that change by formula, and refills the portal after a restart.
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create()
  sync()
}

function sync() {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(20000)) return
  try {
    const props = PropertiesService.getScriptProperties()
    const url = props.getProperty('PORTAL_URL')
    const token = props.getProperty('INGEST_TOKEN')
    if (!url || !token) throw new Error('Add PORTAL_URL and INGEST_TOKEN in Project Settings > Script Properties.')
    if (!/^https:\/\//.test(url)) throw new Error('PORTAL_URL must start with https://')

    SpreadsheetApp.flush()
    const book = SpreadsheetApp.getActive()
    const tabs = {}
    TABS.forEach((name) => {
      const tab = book.getSheetByName(name)
      if (!tab) return
      const range = tab.getDataRange()
      tabs[name] = { values: range.getValues(), display: range.getDisplayValues() }
    })
    const period = Utilities.formatDate(new Date(), book.getSpreadsheetTimeZone(), 'MMMM yyyy')
    const res = UrlFetchApp.fetch(url.replace(/\/$/, '') + '/api/ingest', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ period, tabs }),
      muteHttpExceptions: true,
    })
    if (res.getResponseCode() !== 200) throw new Error('Portal said: ' + res.getContentText().slice(0, 300))
  } finally {
    lock.releaseLock()
  }
}

/** Creates any tab the portal needs that is not there yet. Existing tabs are left alone. */
function addMissingTabs_(book) {
  const starters = {
    Dealers: [['Dealer ID', 'Name', 'Role', 'Access code', 'Level', 'Table hours', 'Blackjack POD', 'Baccarat POD', 'Wheel accuracy', 'Evaluation']],
    Mistakes: [['Date', 'Dealer ID', 'Game', 'Mistake', 'Comment']],
    Scoring: [
      ['Metric', 'Weight', '0 points at', 'Full points at'],
      ['Table hours', 20, 0, 160],
      ['Blackjack POD', 10, 40, 60],
      ['Baccarat POD', 10, 50, 75],
      ['Wheel accuracy', 20, 80, 100],
      ['Evaluation', 20, 50, 100],
      ['Mistakes', 20, 10, 0],
    ],
    Levels: [['Level', 'Bonus', 'Score needed']],
  }
  Object.keys(starters).forEach((name) => {
    if (book.getSheetByName(name)) return
    const rows = starters[name]
    const tab = book.insertSheet(name)
    // Text format keeps leading zeros in IDs and access codes.
    if (name === 'Dealers') tab.getRange('A:D').setNumberFormat('@')
    if (name === 'Mistakes') tab.getRange('B:B').setNumberFormat('@')
    tab.getRange(1, 1, rows.length, rows[0].length).setValues(rows)
    tab.setFrozenRows(1)
  })
}
