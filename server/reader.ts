import { createHash } from 'node:crypto'
import type { SyncPayload } from '../shared/agents.ts'
import { monthIndex, toMonthKey } from '../shared/metrics.ts'
import { parseDealerSheet, type RawSheet } from '../shared/sheet.ts'
import type { Data, FoundSheet, ReaderStatus } from '../shared/types.ts'
import { type DriveFile, type Google, isMonthTab } from './google.ts'
import { photosFrom } from './xlsx-photos.ts'

export interface ReaderOptions {
  google: Google
  /** Seconds between looks. */
  every: number
  data: () => Data
  /** Hands over sheets that were just read. */
  deliver: (payload: SyncPayload, changed: boolean) => void
  /** Called after a look that found nothing new, so screens can show that the reader is alive. */
  alive: (at: number) => void
  /** Called when Google could not be asked. */
  failed: () => void
}

const SHARE = 'The portal cannot open this sheet. Share it with the reader account as Viewer.'
const RETRY = 60_000
const PHOTO_GAP = 2 * 60_000

const monthOf = (tab: string) => {
  const [word, year] = tab.trim().split(/\s+/)
  return toMonthKey(Number(year), monthIndex(word ?? ''))
}

/**
 * The background reader. Every few seconds it asks Google which sheets changed (one request for
 * all of them) and reads those first. What is left of Google's allowance goes to reading the other
 * sheets again from top to bottom, oldest first, round and round, because a formula can change a
 * number without Google marking the sheet as changed. It never stops and it never writes.
 */
export function makeReader({ google, every, data, deliver, alive, failed }: ReaderOptions) {
  const readAt = new Map<string, number>()
  const failedAt = new Map<string, number>()
  /** A fingerprint of what each sheet said, to tell a real change from a repeat. */
  const prints = new Map<string, string>()
  const readModified = new Map<string, number | undefined>()
  const photosAt = new Map<string, number>()
  const photoQueue = new Set<string>()
  /** What each sheet said last, until its photos have been looked at. */
  const raw = new Map<string, RawSheet>()
  const singles = new Map<string, { at: number; file: DriveFile | null }>()
  let files = new Map<string, DriveFile>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let running: Promise<void> | null = null
  const status: ReaderStatus = { mode: 'google', email: google.email, every, lastLook: null, reading: 0, seen: 0, error: null, oldest: null }

  const linked = () => data().people.filter((p) => p.role === 'dealer' && p.active && p.sheetId)
  const luckyId = () => data().settings.luckySheetId ?? null

  /** Photos already stored stay in place until the photo check says otherwise. */
  const keepPhotos = (sheet: RawSheet) => {
    const person = data().people.find((p) => p.sheetId === sheet.sheetId)
    const known = person ? (data().evaluations[person.id] ?? []) : []
    for (const [name, tab] of Object.entries(sheet.tabs)) {
      if (!isMonthTab(name)) continue
      const images = known.find((e) => e.month === monthOf(name))?.images
      if (images?.length) tab.images = images.map((i) => ({ ...i }))
    }
  }

  async function readOne(id: string, modified: number | undefined) {
    try {
      const sheet = await google.sheet(id, modified)
      readAt.set(id, Date.now())
      let changed = true
      if (sheet.error) failedAt.set(id, Date.now())
      else {
        failedAt.delete(id)
        const print = createHash('sha256').update(JSON.stringify(sheet.tabs)).digest('base64')
        changed = prints.get(id) !== print
        prints.set(id, print)
        keepPhotos(sheet)
        // A new photo changes the sheet without changing any cell.
        const touched = changed || readModified.get(id) !== modified
        readModified.set(id, modified)
        if (touched && Object.keys(sheet.tabs).some(isMonthTab)) {
          photoQueue.add(id)
          raw.set(id, sheet)
        }
      }
      const lucky = id === luckyId() ? Object.entries(sheet.tabs).find(([n]) => /^lucky points$/i.test(n))?.[1] : undefined
      const luckyError = id === luckyId() && !lucky ? (sheet.error ?? 'The lucky points sheet has no tab called "Lucky points".') : undefined
      const owner = data().people.some((p) => p.sheetId === id)
      deliver({ ...(owner ? { sheets: [sheet] } : {}), ...(lucky ? { lucky, luckyModified: modified } : {}), ...(luckyError ? { luckyError } : {}) }, changed)
      if (luckyError) failedAt.set(id, Date.now())
    } catch (e) {
      failedAt.set(id, Date.now())
      status.error = (e as Error).message
    }
  }

  /** Looks for photos in one sheet at a time, so numbers are never held up by pictures. */
  let looking = false
  async function photos() {
    if (looking) return
    looking = true
    try {
      await eachPhoto()
    } finally {
      looking = false
    }
  }
  async function eachPhoto() {
    for (const id of [...photoQueue]) {
      if (stopped) return
      if (Date.now() - (photosAt.get(id) ?? 0) < PHOTO_GAP) continue
      photoQueue.delete(id)
      photosAt.set(id, Date.now())
      const person = data().people.find((p) => p.sheetId === id)
      if (!person) continue
      try {
        const found = photosFrom(await google.workbook(id), isMonthTab)
        const before = data().evaluations[person.id] ?? []
        const had = before.reduce((n, e) => n + e.images.length, 0)
        const sheet = raw.get(id)
        raw.delete(id)
        if (!sheet || (!found.photos.length && !Object.keys(found.skipped).length && !had)) continue
        for (const [name, tab] of Object.entries(sheet.tabs)) {
          if (!isMonthTab(name)) continue
          tab.images = found.photos.filter((p) => p.tab === name).map(({ mime, data: d, cell, caption }) => ({ mime, data: d, cell, caption }))
          tab.imagesSkipped = found.skipped[name]
        }
        deliver({ sheets: [sheet] }, true)
      } catch {
        // Photos are an extra. Numbers are already in, and the next change tries again.
        photoQueue.add(id)
      }
    }
  }

  async function look() {
    const now = Date.now()
    try {
      const list = await google.list()
      files = new Map(list.map((f) => [f.id, f]))
      status.error = null
    } catch (e) {
      status.error = (e as Error).message
      failed()
      return
    }
    status.lastLook = now
    status.seen = files.size

    const due: { id: string; modified: number }[] = []
    const rest: { id: string; modified: number; at: number }[] = []
    const errors: RawSheet[] = []
    const consider = async (id: string, stored: number | null, broken: boolean) => {
      let file = files.get(id) ?? null
      if (!file) {
        const last = singles.get(id)
        if (!last || now - last.at > (last.file ? RETRY / 2 : RETRY)) singles.set(id, { at: now, file: await google.file(id).catch(() => last?.file ?? null) })
        file = singles.get(id)!.file
      }
      if (!file) {
        if (!broken) errors.push({ sheetId: id, tabs: {}, error: SHARE })
        return
      }
      if (now - (failedAt.get(id) ?? 0) < RETRY) return
      if (file.modified !== stored || readAt.get(id) === 0) due.push({ id, modified: file.modified })
      else rest.push({ id, modified: file.modified, at: readAt.get(id) ?? 0 })
    }
    for (const p of linked()) {
      const s = data().sync.sheets[p.id]
      await consider(p.sheetId!, s?.modified ?? null, s?.problems[0] === SHARE)
    }
    const lucky = luckyId()
    if (lucky && !linked().some((p) => p.sheetId === lucky)) await consider(lucky, data().sync.luckyModified ?? null, false)
    if (errors.length) deliver({ sheets: errors }, true)

    // Newest changes first, a few at a time. Each one shows on screen as soon as it is read.
    due.sort((a, b) => b.modified - a.modified)
    // The rest of the allowance: sheets that have waited longest are read again in full.
    const spare = Math.max(1, Math.floor((google.perMinute * every) / 60) - due.length - 1)
    due.push(...rest.sort((a, b) => a.at - b.at).slice(0, spare))
    status.reading = due.length - Math.min(rest.length, spare)
    const next = async () => {
      for (let d = due.shift(); d && !stopped; d = due.shift()) {
        await readOne(d.id, d.modified)
        status.reading = Math.min(status.reading, due.length)
      }
    }
    await Promise.all([next(), next(), next(), next()])
    status.reading = 0
    const ages = linked().map((p) => readAt.get(p.sheetId!) ?? 0)
    status.oldest = ages.length ? Math.min(...ages) || null : null
    alive(Date.now())
    void photos()
  }

  const once = () => (running ??= look().finally(() => (running = null)))
  const loop = async () => {
    await once().catch((e) => (status.error = (e as Error).message))
    if (!stopped) timer = setTimeout(loop, every * 1000)
  }

  const describe = (file: { id: string; name: string }, sheet: RawSheet): FoundSheet => {
    const parsed = parseDealerSheet(sheet, new Date())
    const people = data().people
    const same = (a: string, b: string) => a.replace(/[-\s]/g, '').toUpperCase() === b.replace(/[-\s]/g, '').toUpperCase()
    return {
      sheetId: file.id,
      title: file.name,
      gpId: parsed.gpId,
      name: parsed.name,
      months: parsed.results.map((r) => r.month),
      latest: parsed.results[0] ?? null,
      evaluations: parsed.evaluations.map((e) => ({ month: e.month, score: e.score })),
      problems: sheet.error ? [sheet.error] : parsed.problems,
      match: (parsed.gpId && people.find((p) => p.role === 'dealer' && same(p.id, parsed.gpId!))?.id) || null,
      linkedTo: people.find((p) => p.sheetId === file.id)?.id ?? null,
    }
  }

  return {
    status,
    start: () => void loop(),
    look: once,
    /** Forgets what was read, so the next look reads this sheet (or every sheet) again. */
    refresh(id?: string) {
      for (const p of linked()) {
        if (id && p.sheetId !== id) continue
        failedAt.delete(p.sheetId!)
        photosAt.delete(p.sheetId!)
        readAt.set(p.sheetId!, 0)
        prints.delete(p.sheetId!)
        readModified.delete(p.sheetId!)
      }
      return running ? running.then(once) : once()
    },
    /** Opens one sheet and says what the portal would take from it. Saves nothing. */
    async check(id: string): Promise<FoundSheet> {
      const file = files.get(id) ?? (await google.file(id))
      if (!file) return describe({ id, name: '' }, { sheetId: id, tabs: {}, error: SHARE })
      return describe(file, await google.sheet(id))
    },
    /** Sheets shared with the reader that no dealer is linked to yet. */
    async discover(): Promise<{ found: FoundSheet[]; more: number }> {
      const used = new Set(data().people.map((p) => p.sheetId).filter(Boolean))
      const free = (await google.list()).filter((f) => !used.has(f.id) && f.id !== luckyId())
      const found = await Promise.all(free.slice(0, 40).map(async (f) => describe(f, await google.sheet(f.id))))
      return { found: found.filter((f) => f.gpId || f.months.length), more: Math.max(0, free.length - 40) }
    },
    stop() {
      stopped = true
      clearTimeout(timer)
    },
  }
}

export type Reader = ReturnType<typeof makeReader>
