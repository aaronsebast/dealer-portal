import { createSign } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type { RawSheet, RawTab } from '../shared/sheet.ts'

/**
 * Reads Google Sheets and nothing else. The only permission ever asked for is
 * drive.readonly, so Google itself refuses any attempt to change a sheet.
 */
export const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const SHEET_TYPE = 'application/vnd.google-apps.spreadsheet'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const MONTH_TAB = /^[a-z]+\s+\d{4}$/i

export interface GoogleKey {
  client_email: string
  private_key: string
  token_uri?: string
}

export interface DriveFile {
  id: string
  name: string
  modified: number
}

export class GoogleError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

/** The service account key: a path to the JSON file, the JSON itself, or the JSON in base64. */
export function loadKey(value: string | undefined): GoogleKey | null {
  const v = value?.trim()
  if (!v) return null
  if (/\.json$/i.test(v) && !existsSync(v)) return null
  const text = v.startsWith('{') ? v : existsSync(v) ? readFileSync(v, 'utf8') : Buffer.from(v, 'base64').toString('utf8')
  let key: GoogleKey
  try {
    key = JSON.parse(text) as GoogleKey
  } catch {
    throw new Error('GOOGLE_KEY must be the path to the service account JSON file, or the JSON itself.')
  }
  if (!key.client_email || !key.private_key) throw new Error('GOOGLE_KEY is not a service account key: client_email or private_key is missing.')
  return key
}

/** Lets through at most `max` calls in any minute, and makes the rest wait their turn. */
export function makePacer(max: number, windowMs = 60_000) {
  const times: number[] = []
  let line: Promise<void> = Promise.resolve()
  return () => {
    line = line.then(async () => {
      while (times.length && times[0]! <= Date.now() - windowMs) times.shift()
      if (times.length >= max) {
        await new Promise((r) => setTimeout(r, times[0]! + windowMs - Date.now() + 5))
        times.shift()
      }
      times.push(Date.now())
    })
    return line
  }
}

interface GridCell {
  effectiveValue?: { numberValue?: number; stringValue?: string; boolValue?: boolean }
  formattedValue?: string
  effectiveFormat?: { numberFormat?: { type?: string }; backgroundColor?: { red?: number; green?: number; blue?: number } }
}
interface Grid {
  sheets?: {
    properties?: { title?: string; hidden?: boolean }
    merges?: { startRowIndex?: number; endRowIndex?: number; startColumnIndex?: number; endColumnIndex?: number }[]
    data?: { startRow?: number; startColumn?: number; rowData?: { values?: GridCell[] }[]; rowMetadata?: { hiddenByUser?: boolean; hiddenByFilter?: boolean }[]; columnMetadata?: { hiddenByUser?: boolean }[] }[]
  }[]
}

/** Google counts days from 30 December 1899. */
export const serialToIso = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10)

/** A time of day from the part of the number after the point. */
const serialToTime = (n: number) => {
  const minutes = Math.round((n - Math.floor(n)) * 1440) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
/** The red people use to mark a warning, not the dark tones of headings. */
const isRed = (c?: { red?: number; green?: number; blue?: number }) => !!c && (c.red ?? 0) > 0.72 && (c.green ?? 0) < 0.5 && (c.blue ?? 0) < 0.55

/** Turns Google's cells into the rows the parser reads. Empty rows and columns at the end are dropped. */
export function toTab(data: NonNullable<Grid['sheets']>[number]['data'], sheet?: NonNullable<Grid['sheets']>[number]): RawTab {
  const red: string[] = []
  const hiddenRows: number[] = []
  const hiddenCols: number[] = []
  const values: unknown[][] = []
  const display: string[][] = []
  for (const block of data ?? []) {
    block.rowMetadata?.forEach((m, i) => (m.hiddenByUser || m.hiddenByFilter) && hiddenRows.push((block.startRow ?? 0) + i))
    block.columnMetadata?.forEach((m, i) => m.hiddenByUser && hiddenCols.push((block.startColumn ?? 0) + i))
    block.rowData?.forEach((row, r) => {
      const y = (block.startRow ?? 0) + r
      row.values?.forEach((cell, c) => {
        const x = (block.startColumn ?? 0) + c
        const v = cell.effectiveValue
        if (isRed(cell.effectiveFormat?.backgroundColor)) red.push(`${y},${x}`)
        if (!v && !cell.formattedValue) return
        while (values.length <= y) {
          values.push([])
          display.push([])
        }
        const type = cell.effectiveFormat?.numberFormat?.type
        const date = v?.numberValue !== undefined && (type === 'DATE' || type === 'DATE_TIME') ? serialToIso(v.numberValue) + (type === 'DATE_TIME' && v.numberValue % 1 ? ` ${serialToTime(v.numberValue)}` : '') : null
        values[y]![x] = date ?? v?.boolValue ?? v?.numberValue ?? v?.stringValue ?? ''
        display[y]![x] = date ?? cell.formattedValue ?? String(values[y]![x])
      })
    })
  }
  const width = Math.max(0, ...values.map((r) => r.length))
  const fill = <T,>(rows: T[][]) => rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ('' as T)))
  const merges = (sheet?.merges ?? []).map((m) => [m.startRowIndex ?? 0, m.startColumnIndex ?? 0, (m.endRowIndex ?? 0) - (m.startRowIndex ?? 0), (m.endColumnIndex ?? 0) - (m.startColumnIndex ?? 0)] as [number, number, number, number])
  return {
    values: fill(values),
    display: fill(display),
    ...(sheet?.properties?.hidden ? { hidden: true } : {}),
    ...(hiddenRows.length ? { hiddenRows } : {}),
    ...(hiddenCols.length ? { hiddenCols } : {}),
    ...(merges.length ? { merges } : {}),
    ...(red.length ? { red } : {}),
  }
}

export const isMonthTab = (name: string) => MONTH_TAB.test(name.trim())

export interface GoogleOptions {
  key: GoogleKey
  fetch?: typeof fetch
  /** Sheet reads per minute. Google allows 60 for one account; a little is left spare. */
  perMinute?: number
  /** First wait before trying again after "slow down" or a server fault. */
  backoffMs?: number
}

export function makeGoogle({ key, fetch: get = fetch, perMinute = 50, backoffMs = 1000 }: GoogleOptions) {
  const pace = makePacer(perMinute)
  /** One sheet from top to bottom: every tab, column, row, tick and joined cell. */
  const FIELDS = 'sheets(properties(title,hidden),merges,data(startRow,startColumn,rowMetadata(hiddenByUser,hiddenByFilter),columnMetadata(hiddenByUser),rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat(type),backgroundColor)))))'
  let token: { value: string; until: number } | null = null

  async function signIn(): Promise<string> {
    if (token && token.until > Date.now()) return token.value
    const url = key.token_uri ?? 'https://oauth2.googleapis.com/token'
    const now = Math.floor(Date.now() / 1000)
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const body = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: key.client_email, scope: SCOPE, aud: url, iat: now, exp: now + 3600 })}`
    const signature = createSign('RSA-SHA256').update(body).sign(key.private_key).toString('base64url')
    const res = await get(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${signature}` }),
      signal: AbortSignal.timeout(20_000),
    })
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string }
    if (!res.ok || !data.access_token) throw new GoogleError(`Google did not accept the reader account${data.error_description ? `: ${data.error_description}` : ''}.`, res.status)
    token = { value: data.access_token, until: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000 }
    return token.value
  }

  /** Every call is a GET. There is deliberately no way to send a change. */
  async function read(url: string, paced: boolean): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      if (paced) await pace()
      let res: Response
      try {
        res = await get(url, { headers: { Authorization: `Bearer ${await signIn()}` }, signal: AbortSignal.timeout(45_000) })
      } catch (e) {
        if (e instanceof GoogleError) throw e
        if (attempt >= 3) throw new GoogleError('Google could not be reached.')
        await new Promise((r) => setTimeout(r, backoffMs * 2 ** attempt))
        continue
      }
      if (res.ok) return res
      const why = (await res.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } }
      const reason = why.error?.errors?.[0]?.reason ?? ''
      const slow = res.status === 429 || res.status >= 500 || /rateLimit/i.test(reason)
      if (res.status === 401 && attempt === 0) {
        token = null
        continue
      }
      if (slow && attempt < 4) {
        await new Promise((r) => setTimeout(r, backoffMs * 2 ** attempt + Math.random() * (backoffMs / 4)))
        continue
      }
      throw new GoogleError(why.error?.message ?? `Google answered ${res.status}.`, res.status)
    }
  }

  return {
    email: key.client_email,
    perMinute,

    /** Every sheet shared with the reader account, with when each one last changed. One call covers up to 1,000. */
    async list(): Promise<DriveFile[]> {
      const files: DriveFile[] = []
      let page = ''
      do {
        const q = new URLSearchParams({
          q: `mimeType='${SHEET_TYPE}' and trashed=false`,
          fields: 'nextPageToken,files(id,name,modifiedTime)',
          pageSize: '1000',
          supportsAllDrives: 'true',
          includeItemsFromAllDrives: 'true',
          corpora: 'user',
          ...(page ? { pageToken: page } : {}),
        })
        const data = (await (await read(`https://www.googleapis.com/drive/v3/files?${q}`, false)).json()) as { nextPageToken?: string; files?: { id: string; name: string; modifiedTime: string }[] }
        for (const f of data.files ?? []) files.push({ id: f.id, name: f.name, modified: Date.parse(f.modifiedTime) })
        page = data.nextPageToken ?? ''
      } while (page)
      return files
    },

    /** One file, for sheets that Google leaves out of the list (some shared drives). Null when it is not shared with us. */
    async file(id: string): Promise<DriveFile | null> {
      try {
        const f = (await (await read(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?${new URLSearchParams({ fields: 'id,name,modifiedTime', supportsAllDrives: 'true' })}`, false)).json()) as { id: string; name: string; modifiedTime: string }
        return { id: f.id, name: f.name, modified: Date.parse(f.modifiedTime) }
      } catch (e) {
        if (e instanceof GoogleError && (e.status === 403 || e.status === 404)) return null
        throw e
      }
    },

    async sheet(id: string, modified?: number): Promise<RawSheet> {
      try {
        const grid = (await (await read(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?${new URLSearchParams({ fields: FIELDS })}`, true)).json()) as Grid
        const tabs: RawSheet['tabs'] = {}
        for (const s of grid.sheets ?? []) {
          const title = s.properties?.title?.trim() ?? ''
          if (title && title !== '__proto__') tabs[title] = toTab(s.data, s)
        }
        return { sheetId: id, modified, tabs }
      } catch (e) {
        const status = e instanceof GoogleError ? e.status : 0
        if (status === 403 || status === 404) return { sheetId: id, tabs: {}, error: 'The portal cannot open this sheet. Share it with the reader account as Viewer.' }
        throw e
      }
    },

    /** The whole workbook as a file, used only to find photos. */
    async workbook(id: string): Promise<Buffer> {
      const res = await read(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?${new URLSearchParams({ mimeType: XLSX })}`, false)
      return Buffer.from(await res.arrayBuffer())
    },
  }
}

export type Google = ReturnType<typeof makeGoogle>
