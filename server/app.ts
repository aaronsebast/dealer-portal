import express, { type NextFunction, type Request, type Response } from 'express'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ActionError, applyAction, sheetIdFrom, type Action } from '../shared/actions.ts'
import { DEMO_LOGINS, DEMO_PASSWORD, demoData, demoTick } from '../shared/demo.ts'
import { idle, ingest, makeAgents, watch, type SyncPayload } from '../shared/agents.ts'
import { DEFAULT_SETTINGS } from '../shared/metrics.ts'
import type { AccountInfo, Data, Person, ReaderStatus } from '../shared/types.ts'
import { evaluationsForDealer, viewFor } from '../shared/views.ts'
import { checkPassword, hashPassword, makeLimiter, makeSessions, passwordProblem, safeEqual, SESSION_HOURS, tempPassword, type Account } from './auth.ts'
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
}

interface Store {
  data: Data
  accounts: Record<string, Account>
}

const COOKIE = 'portal_session'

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

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const IMAGE_NAME = /^[a-f0-9]{64}\.(png|jpg|gif|webp)$/

function demoStore(now: number): Store {
  const data = demoData(now)
  const demoHash = hashPassword(DEMO_PASSWORD)
  const logins = new Set<string>(DEMO_LOGINS.map((l) => l.id))
  const accounts = Object.fromEntries(
    data.people.map((p) => [p.id, { hash: logins.has(p.id) ? demoHash : '', mustChange: false, version: 1, lastLogin: logins.has(p.id) ? now - 86400e3 : null }]),
  )
  return { data, accounts }
}

export function createApp(config: Config) {
  const sessions = makeSessions(config.sessionSecret)
  const perPerson = makeLimiter(5, 15 * 60_000)
  const perAddress = makeLimiter(40, 15 * 60_000)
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
    store = { data, accounts: { [id.toUpperCase()]: { hash: hashPassword(password), mustChange: true, version: 1, lastLogin: null } } }
  }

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
          if (!bytes.length || bytes.length > 4_000_000) return []
          const name = `${createHash('sha256').update(bytes).digest('hex')}.${ext}`
          if (!config.demo) {
            mkdirSync(imageDir, { recursive: true })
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
    const full = JSON.stringify({ at: store.data.sync.lastAt, reader: readerStatus() })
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
          deliver: (payload) => take(payload),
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
  const take = (payload: SyncPayload) => {
    keepImages(payload)
    const c = ctx()
    store.data = ingest(store.data, payload, c.now, c.id, today())
    changed()
  }

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      ...(config.secureCookies ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
    })
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store')
    next()
  })

  // Requests from other sites are refused before anything else runs.
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.path.startsWith('/sync')) return next()
    const origin = req.headers.origin
    if (origin && new URL(origin).host !== req.headers.host) return void res.status(403).json({ error: 'Request blocked.' })
    next()
  })

  const tokenOf = (req: Request) =>
    req.headers.cookie
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1)
  const who = (req: Request): Person | null => {
    const id = sessions.read(tokenOf(req), store.accounts)
    return store.data.people.find((p) => p.id === id && p.active) ?? null
  }
  const setCookie = (res: Response, id: string) =>
    res.cookie(COOKIE, sessions.issue(id, store.accounts[id]!.version), {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.secureCookies,
      maxAge: SESSION_HOURS * 3_600_000,
      path: '/',
    })

  app.get('/api/health', (_req, res) => void res.json({ ok: true, syncedAt: store.data.sync.lastAt }))
  // The company logo: uploaded by an operations manager, or a file named by BRAND_LOGO.
  const logoDir = dirname(config.dataFile)
  const uploadedLogo = () => {
    const m = /\?v=([a-f0-9]{8,64})$/.exec(store.data.brand?.logo ?? '')
    const file = m && ['png', 'jpg', 'webp'].map((x) => join(logoDir, `brand-logo-${m[1]}.${x}`)).find((f) => existsSync(f))
    return file || null
  }
  app.get('/brand-logo', (_req, res) => {
    const file = uploadedLogo() ?? config.brand.logoFile
    if (!file) return void res.status(404).end()
    res.set('Cache-Control', 'public, max-age=31536000, immutable').sendFile(file)
  })
  const logoUrl = () => store.data.brand?.logo ?? (config.brand.logoFile ? '/brand-logo' : null)
  app.get('/api/config', (_req, res) => void res.json({ now: Date.now(), timeZone: config.timeZone, demo: config.demo, brand: { name: config.brand.name, tagline: config.brand.tagline, logo: logoUrl() }, logins: config.demo ? DEMO_LOGINS : [], demoPassword: config.demo ? DEMO_PASSWORD : null }))

  app.post('/api/login', express.json({ limit: '2kb' }), (req, res) => {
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
    if (perPerson.blocked(key) || perAddress.blocked(address)) {
      return void res.status(429).json({ error: 'Too many attempts. Wait 15 minutes, or ask an operations manager to reset your password.' })
    }
    const person = store.data.people.find((p) => p.id === id)
    const ok = checkPassword(password, store.accounts[id]?.hash)
    if (!ok || !person) {
      perPerson.fail(key)
      perAddress.fail(address)
      return void res.status(401).json({ error: 'That ID and password do not match.' })
    }
    if (!person.active) return void res.status(403).json({ error: 'This account is turned off. Speak to an operations manager.' })
    perPerson.clear(key)
    store.accounts[id]!.lastLogin = now()
    save()
    setCookie(res, id).json({ ok: true, mustChange: store.accounts[id]!.mustChange })
  })

  app.post('/api/logout', (_req, res) => void res.clearCookie(COOKIE, { path: '/' }).json({ ok: true }))

  app.post('/api/password', express.json({ limit: '2kb' }), (req, res) => {
    const me = who(req)
    if (!me) return void res.status(401).json({ error: 'Sign in again.' })
    const { current, next } = (req.body ?? {}) as Record<string, unknown>
    if (config.demo) return void res.status(400).json({ error: 'Passwords cannot be changed in the demo.' })
    if (typeof current !== 'string' || !checkPassword(current, store.accounts[me.id]?.hash)) return void res.status(400).json({ error: 'Your current password is not right.' })
    const problem = passwordProblem(next)
    if (problem) return void res.status(400).json({ error: problem })
    if (next === current) return void res.status(400).json({ error: 'Choose a password you have not used here.' })
    const account = store.accounts[me.id]!
    store.accounts[me.id] = { ...account, hash: hashPassword(next as string), mustChange: false, version: account.version + 1 }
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
    if (!me) return void res.status(401).json({ error: 'Sign in first.' })
    res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    res.write('retry: 2000\n\n')
    streams.set(res, me.id)
    req.on('close', () => streams.delete(res))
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

  // Operations managers: read now, test a sheet, or find sheets that nobody is linked to.
  app.post('/api/sheets/:what', express.json({ limit: '4kb' }), async (req, res) => {
    const me = who(req)
    if (!me || me.role !== 'om' || store.accounts[me.id]?.mustChange) return void res.status(403).json({ error: 'Only operations managers can do that.' })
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

  app.post('/api/action', express.json({ limit: '3mb' }), (req, res) => {
    const me = who(req)
    if (!me) return void res.status(401).json({ error: 'Sign in again.' })
    if (store.accounts[me.id]?.mustChange) return void res.status(403).json({ error: 'Choose a new password first.' })
    try {
      let action = (req.body as { action: Action }).action
      // A real deployment keeps the logo as a file, not inside the data.
      if (action?.type === 'brand.logo' && typeof action.logo === 'string' && action.logo.startsWith('data:') && !config.demo && me.role === 'om') {
        const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(action.logo)
        const bytes = m ? Buffer.from(m[2]!, 'base64') : null
        const kind = bytes && (bytes.subarray(0, 4).toString('hex') === '89504e47' ? 'png' : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : bytes.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null)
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
        store.accounts[id] = { hash: hashPassword(password), mustChange: true, version: (store.accounts[id]?.version ?? 0) + 1, lastLogin: store.accounts[id]?.lastLogin ?? null }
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
    app.use(express.static(config.staticDir, { index: 'index.html', maxAge: '1h' }))
    app.use((_req, res) => void res.sendFile(join(config.staticDir!, 'index.html')))
  }

  app.use((err: { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (!err.status) console.error(err)
    res.status(err.status ?? 500).json({ error: err.type === 'entity.parse.failed' ? 'The request was not valid JSON.' : 'Something went wrong. Try again.' })
  })

  const timers = [setInterval(() => streams.forEach((_, res) => res.write(': keep-alive\n\n')), 25_000)]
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
