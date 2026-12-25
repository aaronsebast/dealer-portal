import express, { type NextFunction, type Request, type Response } from 'express'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { ActionError, applyAction, sheetIdFrom, type Action } from '../shared/actions.ts'
import { DEMO_LOGINS, DEMO_PASSWORD, demoData, demoSheet, demoTick } from '../shared/demo.ts'
import { idle, ingest, makeAgents, raise, watch, type SyncPayload } from '../shared/agents.ts'
import { DEFAULT_SETTINGS } from '../shared/metrics.ts'
import { mirrorOf } from '../shared/mirror.ts'
import type { RawSheet } from '../shared/sheet.ts'
import type { AccountInfo, Data, Person, ReaderStatus } from '../shared/types.ts'
import { evaluationsForDealer, hiddenFor, viewFor } from '../shared/views.ts'
import { BusyError, checkPassword, hashPassword, makeLimiter, makeSessions, needsNewHash, passwordProblem, safeEqual, SESSION_HOURS, type Session, tempPassword, type Account } from './auth.ts'
import { type Google, GoogleError } from './google.ts'
import { makeReader, type Reader } from './reader.ts'

export interface Config {
  demo: boolean
  sessionSecret: string
  syncToken: string
  dataFile: string
  timeZone: string
  secureCookies: boolean
  trustProxy: number
  brand: { name: string; tagline: string; logoFile?: string }
  /** First operations manager, used only when there is no data yet. */
  admin?: { id: string; name: string; password: string }
  staticDir?: string
  /** Read-only access to the dealers' Google Sheets. Without it, the Apps Script can send them instead. */
  google?: Google
  /** Seconds between looks for changed sheets. */
  readEvery?: number
  demoTickMs?: number
  /** Lets managers type in stats, evaluations, lucky points and notices. Off means everything comes from the sheets. */
  editing?: boolean
}

interface Store {
  data: Data
  accounts: Record<string, Account>
}

export function emptyData(now: number): Data {
  return {
    people: [],
    teams: [],
    results: {},
    evaluations: {},
    lucky: [],
    settings: DEFAULT_SETTINGS,
    announcements: [],
    audit: [],
    feed: [],
    sync: { lastAt: null, sheets: {}, problems: [] },
    overrides: {},
    evalEdits: {},
    access: { all: [], people: {} },
    agents: makeAgents(),
    alerts: [],
    history: {},
    brand: { logo: null },
    sample: false,
    updatedAt: now,
  }
}

/** Fills in fields that older saved files do not have yet. */
function migrate(data: Data): Data {
  const d = { ...emptyData(Date.now()), ...data }
  d.agents = { ...makeAgents(), ...(data.agents ?? {}) }
  d.announcements = (data.announcements ?? []).map((a) => ({ ...a, people: a.people ?? [], priority: a.priority ?? 'normal', readBy: a.readBy ?? {} }))
  d.evaluations = Object.fromEntries(Object.entries(data.evaluations ?? {}).map(([k, list]) => [k, list.map((e) => ({ ...e, images: e.images ?? [] }))]))
  return d
}

/** What a picture really is, from its first bytes. The name it was sent under is not trusted. */
function pictureKind(b: Buffer): 'png' | 'jpg' | 'gif' | 'webp' | null {
  if (b.subarray(0, 4).toString('hex') === '89504e47') return 'png'
  if (b.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpg'
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  return null
}
const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const IMAGE_NAME = /^[a-f0-9]{64}\.(png|jpg|gif|webp)$/

// The demo password is public, so the demo compares it directly instead of storing a hash.
function demoStore(now: number): Store {
  const data = demoData(now)
  const demoHash = 'demo'
  const logins = new Set<string>(DEMO_LOGINS.map((l) => l.id))
  const accounts = Object.fromEntries(
    data.people.map((p) => [p.id, { hash: logins.has(p.id) ? demoHash : '', mustChange: false, version: 1, lastLogin: logins.has(p.id) ? now - 86400e3 : null }]),
  )
  return { data, accounts }
}

export async function createApp(config: Config) {
  const sessions = makeSessions(config.sessionSecret)
  // Wrong passwords: five from one place for one ID, then a wider net for guesses spread over many places.
  const perPair = makeLimiter(5, 15 * 60_000)
  const perPerson = makeLimiter(30, 15 * 60_000)
  const perAddress = makeLimiter(40, 15 * 60_000)
  // Every request to the API (a whole studio can share one address), and the heavier ones on top.
  const requests = makeLimiter(1500, 60_000)
  const changes = makeLimiter(90, 60_000)
  const cookieName = config.secureCookies ? '__Host-portal' : 'portal_session'
  const now = () => Date.now()
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(new Date())
  const ctx = () => ({ now: now(), id: () => randomUUID().slice(0, 13), today: today() })

  let store: Store
  let demoBornAt = now()
  if (config.demo) {
    store = demoStore(now())
  } else if (existsSync(config.dataFile)) {
    const saved = JSON.parse(readFileSync(config.dataFile, 'utf8')) as Store
    store = { ...saved, data: migrate(saved.data) }
  } else {
    if (!config.admin) throw new Error('No saved data yet. Set ADMIN_ID, ADMIN_NAME and ADMIN_PASSWORD to create the first operations manager.')
    const { id, name, password } = config.admin
    const data = emptyData(now())
    data.people.push({ id: id.toUpperCase(), name, role: 'om', teamId: null, sheetId: null, active: true })
    store = { data, accounts: { [id.toUpperCase()]: { hash: await hashPassword(password), mustChange: true, version: 1, lastLogin: null } } }
  }
  store.data.readOnly = !config.editing
  // A logo file named in the settings is the logo, and nobody can change it from inside the portal.
  if (config.brand.logoFile) store.data.brand = { logo: '/brand-logo' }
  else if (store.data.brand.logo === '/brand-logo') store.data.brand = { logo: null }

  // Saving: a short delay groups bursts of changes into one write. The file never half-writes.
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  const saveNow = () => {
    clearTimeout(saveTimer)
    saveTimer = undefined
    if (config.demo) return
    try {
      writeFileSync(`${config.dataFile}.tmp`, JSON.stringify(store), { mode: 0o600 })
      renameSync(`${config.dataFile}.tmp`, config.dataFile)
    } catch (e) {
      console.error('Could not save data:', (e as Error).message)
    }
  }
  const save = () => {
    if (!saveTimer) saveTimer = setTimeout(saveNow, 300)
  }
  if (!config.demo) saveNow()
  /** One copy a day, for the last seven days, next to the data. */
  const backup = () => {
    if (config.demo || !existsSync(config.dataFile)) return
    const dir = join(dirname(config.dataFile), 'backups')
    const name = basename(config.dataFile).replace(/\.json$/, '')
    const file = join(dir, `${name}-${today()}.json`)
    try {
      if (existsSync(file)) return
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      copyFileSync(config.dataFile, file)
      const old = readdirSync(dir).filter((f) => f.startsWith(`${name}-`) && f.endsWith('.json')).sort().slice(0, -7)
      for (const f of old) unlinkSync(join(dir, f))
    } catch (e) {
      console.error('Could not make a backup:', (e as Error).message)
    }
  }
  backup()

  // Evaluation photos are kept as files next to the data, named by their content.
  const imageDir = join(dirname(config.dataFile), 'images')
  const keepImages = (payload: SyncPayload) => {
    for (const sheet of payload.sheets ?? []) {
      for (const tab of Object.values(sheet.tabs ?? {})) {
        if (!Array.isArray(tab?.images)) continue
        tab.images = tab.images.slice(0, 12).flatMap((img) => {
          // A photo the portal already keeps.
          if (typeof img.src === 'string' && IMAGE_NAME.test(img.src.replace('/api/image/', ''))) return [{ src: img.src, caption: String(img.caption || '').slice(0, 140) }]
          const ext = IMAGE_TYPES[String(img.mime)]
          if (!ext || typeof img.data !== 'string') return []
          const bytes = Buffer.from(img.data, 'base64')
          if (!bytes.length || bytes.length > 4_000_000 || pictureKind(bytes) !== ext) return []
          const name = `${createHash('sha256').update(bytes).digest('hex')}.${ext}`
          if (!config.demo) {
            mkdirSync(imageDir, { recursive: true, mode: 0o700 })
            const file = join(imageDir, name)
            if (!existsSync(file)) writeFileSync(file, bytes, { mode: 0o600 })
          }
          return [{ src: `/api/image/${name}`, caption: String(img.caption || img.cell || '').slice(0, 140) }]
        })
      }
    }
  }

  const accountInfo = (id: string): AccountInfo => ({ mustChange: store.accounts[id]?.mustChange ?? true, lastLogin: store.accounts[id]?.lastLogin ?? null })
  const allAccounts = () => Object.fromEntries(Object.keys(store.accounts).map((id) => [id, accountInfo(id)]))

  // Live connections. Each one gets its own filtered view whenever anything changes.
  const streams = new Map<Response, string>()
  const sessionOf = new Map<Response, Session>()
  const write = (res: Response, id: string) => {
    const view = viewFor(store.data, id, accountInfo(id), store.data.people.find((p) => p.id === id)?.role === 'om' ? allAccounts() : undefined)
    if (view && view.role === 'om' && 'people' in view) view.reader = readerStatus()
    if (view) return void res.write(`event: view\ndata: ${JSON.stringify(view)}\n\n`)
    res.write('event: signed-out\ndata: {}\n\n')
    res.end()
    streams.delete(res)
  }
  const readerStatus = (): ReaderStatus =>
    reader ? { ...reader.status } : { mode: config.demo ? 'demo' : 'script', email: null, every: 60, lastLook: store.data.sync.lastAt, reading: 0, seen: 0, error: null }
  /** Says "still live" without sending everyone's whole page again. */
  const beat = () => {
    const status = JSON.stringify({ at: store.data.sync.lastAt })
    const full = JSON.stringify({ at: store.data.sync.lastAt, reader: readerStatus(), read: Object.fromEntries(Object.entries(store.data.sync.sheets).map(([k, v]) => [k, v.at])), agents: store.data.agents })
    streams.forEach((id, res) => res.write(`event: beat\ndata: ${store.data.people.find((p) => p.id === id)?.role === 'om' ? full : status}\n\n`))
  }
  const broadcast = () => streams.forEach((id, res) => write(res, id))
  /** Closes a person's open pages without a message. They reconnect, and a stale session is then refused. */
  const drop = (id: string) =>
    streams.forEach((owner, res) => {
      if (owner !== id) return
      res.end()
      streams.delete(res)
    })
  const changed = () => {
    save()
    broadcast()
  }

  // The background reader. It opens the dealers' sheets by itself and hands over what changed.
  const reader: Reader | null =
    config.google && !config.demo
      ? makeReader({
          google: config.google,
          every: config.readEvery ?? 10,
          data: () => store.data,
          deliver: (payload, isNew) => take(payload, isNew),
          failed: () => beat(),
          alive: () => {
            const before = JSON.stringify(store.data.alerts)
            const c = ctx()
            store.data = idle(store.data, c.now, c.id)
            if (JSON.stringify(store.data.alerts) !== before) changed()
            else beat()
          },
        })
      : null
  /** Each dealer's sheet as it was last read, whole. Kept in memory only and read again after a restart. */
  const mirrors = new Map<string, { at: number; sheet: RawSheet }>()
  const openAlerts = () => store.data.alerts.filter((a) => !a.resolved).map((a) => a.key + a.text).join('|')
  let savedAt = 0
  const take = (payload: SyncPayload, isNew = true) => {
    keepImages(payload)
    const c = ctx()
    for (const sheet of payload.sheets ?? []) if (!sheet.error) mirrors.set(sheet.sheetId, { at: c.now, sheet })
    const before = openAlerts()
    store.data = ingest(store.data, payload, c.now, c.id, today())
    // The same sheet read again: checked in full, but nobody's page has to be sent again.
    if (isNew || openAlerts() !== before) return changed()
    if (c.now - savedAt > 60_000) {
      savedAt = c.now
      save()
    }
    beat()
  }
  /** Tells admins about something that looks like an attack. */
  const warn = (key: string, text: string) => {
    const c = ctx()
    store.data = raise(store.data, { key: `security:${key}`, severity: 'error', agent: 'lsk', dealerId: null, text }, c.now, c.id)
    changed()
  }

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Permitted-Cross-Domain-Policies': 'none',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'X-Robots-Tag': 'noindex, nofollow',
      ...(config.secureCookies ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
    })
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store')
    next()
  })

  // Requests from other sites are refused before anything else runs.
  const sameHost = (origin: string, host: string | undefined) => {
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }
  app.use('/api', (req, res, next) => {
    if (requests.fail(req.ip ?? 'unknown') > 1500) return void res.status(429).set('Retry-After', '60').json({ error: 'Too many requests. Wait a minute and try again.' })
    if (!['GET', 'HEAD', 'POST'].includes(req.method)) return void res.status(405).json({ error: 'Not allowed.' })
    if (req.method !== 'POST' || req.path.startsWith('/sync')) return next()
    const { origin, host } = req.headers
    const site = req.headers['sec-fetch-site']
    if ((origin && !sameHost(origin, host)) || (site && site !== 'same-origin' && site !== 'none')) return void res.status(403).json({ error: 'Request blocked.' })
    if (!req.is('application/json')) return void res.status(415).json({ error: 'Send JSON.' })
    next()
  })

  const tokenOf = (req: Request) =>
    req.headers.cookie
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${cookieName}=`))
      ?.slice(cookieName.length + 1)
  const who = (req: Request): Person | null => {
    const id = sessions.read(tokenOf(req), store.accounts)?.id
    return store.data.people.find((p) => p.id === id && p.active) ?? null
  }
  const setCookie = (res: Response, id: string) =>
    res.cookie(cookieName, sessions.issue(id, store.accounts[id]!.version), {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.secureCookies,
      maxAge: SESSION_HOURS * 3_600_000,
      path: '/',
    })

  app.get('/api/health', (_req, res) => void res.json({ ok: true }))
  // The company logo: uploaded by an operations manager, or a file named by BRAND_LOGO.
  const logoDir = dirname(config.dataFile)
  const uploadedLogo = () => {
    const m = /\?v=([a-f0-9]{8,64})$/.exec(store.data.brand?.logo ?? '')
    const file = m && ['png', 'jpg', 'webp'].map((x) => join(logoDir, `brand-logo-${m[1]}.${x}`)).find((f) => existsSync(f))
    return file || null
  }
  app.get('/brand-logo', (req, res) => {
    const file = uploadedLogo() ?? config.brand.logoFile
    if (!file) return void res.status(404).end()
    res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300').sendFile(file)
  })
  const logoUrl = () => store.data.brand?.logo ?? (config.brand.logoFile ? '/brand-logo' : null)
  app.get('/api/config', (_req, res) => void res.json({ now: Date.now(), timeZone: config.timeZone, demo: config.demo, brand: { name: config.brand.name, tagline: config.brand.tagline, logo: logoUrl() }, logins: config.demo ? DEMO_LOGINS : [], demoPassword: config.demo ? DEMO_PASSWORD : null }))

  app.post('/api/login', express.json({ limit: '2kb' }), async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    let id = typeof body.id === 'string' ? body.id.trim().toUpperCase() : ''
    let password = typeof body.password === 'string' ? body.password : ''
    if (config.demo && typeof body.demo === 'string') {
      id = DEMO_LOGINS.find((l) => l.role === body.demo)?.id ?? ''
      password = DEMO_PASSWORD
    }
    if (!id || !password) return void res.status(400).json({ error: 'Enter your ID and password.' })
    const key = id.slice(0, 20)
    const address = req.ip ?? 'unknown'
    const pair = `${key} ${address}`
    if (perPair.blocked(pair) || perPerson.blocked(key) || perAddress.blocked(address)) {
      return void res.status(429).json({ error: 'Too many attempts. Wait 15 minutes, or ask an operations manager to reset your password.' })
    }
    const person = store.data.people.find((p) => p.id === id)
    const account = Object.hasOwn(store.accounts, id) ? store.accounts[id]! : undefined
    const ok = config.demo ? account?.hash === 'demo' && password === DEMO_PASSWORD : await checkPassword(password.slice(0, 200), account?.hash)
    if (!ok || !person || !account) {
      const tries = perPair.fail(pair)
      const all = perPerson.fail(key)
      const from = perAddress.fail(address)
      if (!config.demo) {
        if (person && tries === 5) warn(`login:${id}`, `Five wrong passwords in a row for ${person.name} (${id}). Sign-in from that place is blocked for 15 minutes. If it was not them, reset their password.`)
        if (person && all === 30) warn(`spread:${id}`, `Someone is guessing the password of ${person.name} (${id}) from several places. The account is blocked for 15 minutes. Reset the password.`)
        if (from === 40) warn('address', 'One address tried 40 wrong passwords in 15 minutes. It is blocked for now.')
      }
      return void res.status(401).json({ error: 'That ID and password do not match.' })
    }
    if (!person.active) return void res.status(403).json({ error: 'This account is turned off. Speak to an operations manager.' })
    perPair.clear(pair)
    perPerson.clear(key)
    if (!config.demo && needsNewHash(account.hash)) account.hash = await hashPassword(password)
    store.accounts[id]!.lastLogin = now()
    save()
    setCookie(res, id).json({ ok: true, mustChange: store.accounts[id]!.mustChange })
  })

  app.post('/api/logout', (req, res) => {
    const session = sessions.read(tokenOf(req), store.accounts)
    if (session) {
      sessions.end(session)
      sessionOf.forEach((s, open) => s.sid === session.sid && open.end())
    }
    res.clearCookie(cookieName, { path: '/', secure: config.secureCookies, httpOnly: true, sameSite: 'strict' }).json({ ok: true })
  })

  app.post('/api/password', express.json({ limit: '2kb' }), async (req, res) => {
    const me = who(req)
    if (!me) return void res.status(401).json({ error: 'Sign in again.' })
    const { current, next } = (req.body ?? {}) as Record<string, unknown>
    if (config.demo) return void res.status(400).json({ error: 'Passwords cannot be changed in the demo.' })
    // Guessing the current password from an open session is limited like signing in.
    if (perPair.blocked(`change ${me.id}`)) return void res.status(429).json({ error: 'Too many attempts. Wait 15 minutes, or ask an operations manager to reset your password.' })
    if (typeof current !== 'string' || !(await checkPassword(current.slice(0, 200), store.accounts[me.id]?.hash))) return void perPair.fail(`change ${me.id}`), void res.status(400).json({ error: 'Your current password is not right.' })
    const problem = passwordProblem(next, me)
    if (problem) return void res.status(400).json({ error: problem })
    if (next === current) return void res.status(400).json({ error: 'Choose a password you have not used here.' })
    const account = store.accounts[me.id]!
    const hash = await hashPassword(next as string)
    store.accounts[me.id] = { ...account, hash, mustChange: false, version: account.version + 1 }
    drop(me.id)
    save()
    setCookie(res, me.id).json({ ok: true })
  })

  app.get('/api/session', (req, res) => void (who(req) ? res.json({ ok: true }) : res.status(401).json({ error: 'Sign in first.' })))

  // Photos are only shown to the dealer they belong to and to managers.
  app.get('/api/image/:name', (req, res) => {
    const me = who(req)
    const name = req.params.name
    if (!me || !IMAGE_NAME.test(name)) return void res.status(404).end()
    const src = `/api/image/${name}`
    const allowed = me.role !== 'dealer' || evaluationsForDealer(store.data, me.id).some((e) => e.images.some((i) => i.src === src))
    const file = join(imageDir, name)
    if (!allowed || !existsSync(file)) return void res.status(404).end()
    res.set('Cache-Control', 'private, max-age=86400').sendFile(file)
  })

  app.get('/api/stream', (req, res) => {
    const me = who(req)
    const session = sessions.read(tokenOf(req), store.accounts)
    if (!me || !session) return void res.status(401).json({ error: 'Sign in first.' })
    // A person can have a few pages open. More than that closes the oldest.
    const mine = [...streams].filter(([, id]) => id === me.id)
    for (const [old] of mine.slice(0, Math.max(0, mine.length - 7))) old.end()
    res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    res.write('retry: 2000\n\n')
    streams.set(res, me.id)
    sessionOf.set(res, session)
    req.on('close', () => {
      streams.delete(res)
      sessionOf.delete(res)
    })
    write(res, me.id)
  })

  // Managers can open a dealer's portal exactly as that dealer sees it. Nothing can be changed from there.
  app.get('/api/view/:id', (req, res) => {
    const me = who(req)
    const dealer = store.data.people.find((p) => p.id === req.params.id && p.role === 'dealer')
    if (!me || me.role === 'dealer' || store.accounts[me.id]?.mustChange || !dealer) return void res.status(404).json({ error: 'Not found' })
    const view = viewFor(store.data, dealer.id, { mustChange: false, lastLogin: null })
    if (!view) return void res.status(404).json({ error: 'This account is turned off, so there is nothing to show.' })
    res.json(view)
  })

  // The whole sheet as it was last read. Dealers can open only their own, without anything hidden in Google Sheets.
  app.get('/api/sheet/:id', (req, res) => {
    const me = who(req)
    const dealer = store.data.people.find((p) => p.id === req.params.id && p.role === 'dealer' && p.active)
    if (!me || store.accounts[me.id]?.mustChange || !dealer || (me.role === 'dealer' && me.id !== dealer.id)) return void res.status(404).json({ error: 'Not found' })
    const kept = config.demo ? { at: store.data.sync.sheets[dealer.id]?.at ?? now(), sheet: demoSheet(store.data, dealer.id) } : dealer.sheetId ? mirrors.get(dealer.sheetId) : undefined
    if (!kept) return void res.status(404).json({ error: dealer.sheetId ? 'The sheet has not been read yet. Try again in a minute.' : 'No sheet is linked yet.' })
    res.json(mirrorOf(kept.sheet, dealer, kept.at, { dealer: me.role === 'dealer', evaluations: me.role !== 'dealer' || !hiddenFor(store.data, dealer.id).includes('evaluations') }))
  })

  // Operations managers: read now, test a sheet, or find sheets that nobody is linked to.
  app.post('/api/sheets/:what', express.json({ limit: '4kb' }), async (req, res) => {
    const me = who(req)
    if (!me || me.role !== 'om' || store.accounts[me.id]?.mustChange) return void res.status(403).json({ error: 'Only operations managers can do that.' })
    if (changes.fail(me.id) > 90) return void res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' })
    if (!reader) return void res.status(400).json({ error: config.demo ? 'The demo does not open real sheets.' : 'The Google reader is not set up on this server yet.' })
    const body = (req.body ?? {}) as { link?: string; dealerId?: string }
    try {
      if (req.params.what === 'check') {
        const id = sheetIdFrom(body.link)
        if (!id) return void res.status(400).json({ error: 'Paste the link of a Google Sheet.' })
        return void res.json({ found: await reader.check(id) })
      }
      if (req.params.what === 'discover') return void res.json(await reader.discover())
      if (req.params.what === 'read') {
        const sheetId = body.dealerId ? store.data.people.find((p) => p.id === body.dealerId)?.sheetId : undefined
        if (body.dealerId && !sheetId) return void res.status(400).json({ error: 'This dealer has no sheet linked yet.' })
        await reader.refresh(sheetId ?? undefined)
        return void res.json({ ok: true })
      }
      res.status(404).json({ error: 'Not found' })
    } catch (e) {
      if (e instanceof ActionError || e instanceof GoogleError) return void res.status(400).json({ error: e.message })
      throw e
    }
  })

  // Only a logo is large. Everything else fits in a small request.
  const small = express.json({ limit: '200kb' })
  const large = express.json({ limit: '3mb' })
  const body = (req: Request, res: Response, next: NextFunction) => {
    const me = who(req)
    if (!me) return void res.status(401).json({ error: 'Sign in again.' })
    ;(me.role === 'om' ? large : small)(req, res, next)
  }
  app.post('/api/action', body, async (req, res) => {
    const me = who(req)
    if (!me) return void res.status(401).json({ error: 'Sign in again.' })
    if (changes.fail(me.id) > 90) return void res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' })
    if (store.accounts[me.id]?.mustChange) return void res.status(403).json({ error: 'Choose a new password first.' })
    try {
      let action = (req.body as { action?: Action } | undefined)?.action
      if (!action || typeof action !== 'object' || typeof action.type !== 'string') throw new ActionError('Nothing to do.')
      if (action.type === 'brand.logo' && (store.data.brand.logo || config.brand.logoFile)) throw new ActionError('The company logo is set and locked.')
      // A real deployment keeps the logo as a file, not inside the data.
      if (action.type === 'brand.logo' && typeof action.logo === 'string' && action.logo.startsWith('data:') && !config.demo && me.role === 'om') {
        const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(action.logo)
        const bytes = m ? Buffer.from(m[2]!, 'base64') : null
        const found = bytes && pictureKind(bytes)
        const kind = found === 'gif' ? null : found
        if (!bytes || !kind || bytes.length > 1_500_000) throw new ActionError('Use a PNG, JPG or WebP picture under 1.5 MB.')
        const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 24)
        mkdirSync(logoDir, { recursive: true })
        writeFileSync(join(logoDir, `brand-logo-${hash}.${kind}`), bytes)
        action = { type: 'brand.logo', logo: `/brand-logo?v=${hash}` }
      }
      const outcome = applyAction(store.data, me, action, ctx())
      const c = ctx()
      store.data = outcome.audit
        ? { ...outcome.data, audit: [{ id: c.id(), at: c.now, actor: me.name, actorId: me.id, text: outcome.audit }, ...outcome.data.audit].slice(0, 2000) }
        : outcome.data
      let password: string | undefined
      const { create, reset, signOut, remove } = outcome.account ?? {}
      if (remove) {
        delete store.accounts[remove]
        drop(remove)
      }
      if (create || reset) {
        password = tempPassword()
        const id = (create ?? reset)!
        const hash = await hashPassword(password)
        store.accounts[id] = { hash, mustChange: true, version: (store.accounts[id]?.version ?? 0) + 1, lastLogin: store.accounts[id]?.lastLogin ?? null }
        if (reset) drop(reset)
      }
      if (signOut) {
        store.accounts[signOut] = { ...store.accounts[signOut]!, version: store.accounts[signOut]!.version + 1 }
        drop(signOut)
      }
      changed()
      // A new sheet link is read straight away instead of waiting for the next look.
      if (action.type === 'person.create' || action.type === 'person.update' || action.type === 'settings.update') void reader?.look()
      res.json({ ok: true, password })
    } catch (e) {
      if (e instanceof ActionError) return void res.status(400).json({ error: e.message })
      throw e
    }
  })

  // The Google Sheets script uses these two. It asks which sheets to read, then sends what changed.
  const syncAuth = (req: Request, res: Response, next: NextFunction) => {
    const given = req.headers.authorization?.replace(/^Bearer /, '') ?? ''
    if (config.demo || !config.syncToken || !safeEqual(given, config.syncToken)) return void res.status(401).json({ error: 'Wrong sync token.' })
    next()
  }
  app.get('/api/sync/plan', syncAuth, (_req, res) => {
    const sheets = store.data.people
      .filter((p) => p.role === 'dealer' && p.active && p.sheetId)
      .map((p) => ({ dealerId: p.id, sheetId: p.sheetId, modified: store.data.sync.sheets[p.id]?.modified ?? null }))
    res.json({ sheets })
  })
  app.post('/api/sync', syncAuth, express.json({ limit: '25mb' }), (req, res) => {
    const payload = req.body as SyncPayload
    if (!payload || (payload.sheets !== undefined && !Array.isArray(payload.sheets))) return void res.status(400).json({ error: 'Nothing to read.' })
    for (const s of payload.sheets ?? []) {
      if (typeof s?.sheetId !== 'string' || ((typeof s.tabs !== 'object' || !s.tabs) && typeof s.error !== 'string')) return void res.status(400).json({ error: 'A sheet in the payload is malformed.' })
    }
    take(payload)
    const problems = Object.entries(store.data.sync.sheets).filter(([, s]) => s.problems.length).length + store.data.sync.problems.length
    res.json({ ok: true, read: payload.sheets?.length ?? 0, problems })
  })

  app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found' }))

  if (config.staticDir) {
    app.use(express.static(config.staticDir, { index: 'index.html', maxAge: '1h', dotfiles: 'deny' }))
    app.use((_req, res) => void res.sendFile(join(config.staticDir!, 'index.html')))
  }

  app.use((err: { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err)
    if (err instanceof BusyError) return void res.status(503).set('Retry-After', '5').json({ error: 'The portal is busy. Try again in a few seconds.' })
    if (!err.status) console.error(err)
    res.status(err.status ?? 500).json({ error: err.type === 'entity.parse.failed' ? 'The request was not valid JSON.' : 'Something went wrong. Try again.' })
  })

  const timers = [
    setInterval(() => {
      streams.forEach((_, res) => {
        // An open page ends with its session, not hours later.
        if ((sessionOf.get(res)?.exp ?? 0) < now()) res.end()
        else res.write(': keep-alive\n\n')
      })
    }, 25_000),
    setInterval(backup, 3_600_000),
  ]
  if (!config.demo) {
    // The LSK supervisor also checks every minute, so a sync that stops is noticed even when nothing arrives.
    timers.push(
      setInterval(() => {
        const before = JSON.stringify(store.data.alerts)
        const c = ctx()
        store.data = watch(store.data, c.now, c.id)
        if (JSON.stringify(store.data.alerts) !== before) changed()
      }, 60_000),
    )
  }
  if (config.demo) {
    let n = 0
    timers.push(
      setInterval(() => {
        // The demo starts fresh every hour, so anything typed into it does not stay around.
        if (now() - demoBornAt > 3_600_000) {
          store = demoStore(now())
          store.data.readOnly = !config.editing
          demoBornAt = now()
        }
        store.data = demoTick(store.data, now(), n++)
        broadcast()
      }, config.demoTickMs ?? 6000),
    )
  }

  reader?.start()

  return {
    app,
    close() {
      reader?.stop()
      timers.forEach(clearInterval)
      streams.forEach((_, res) => res.end())
      saveNow()
    },
  }
}
