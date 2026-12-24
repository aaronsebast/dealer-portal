import express, { type Request, type Response } from 'express'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEMO_ME, demoState, demoTick } from '../shared/demo.ts'
import { readSheet, type RawSheet } from '../shared/sheet.ts'
import type { View } from '../shared/types.ts'
import { applySnapshot, dealerView, pitView, ranksOf, type LiveState } from '../shared/views.ts'
import { makeAuth, makeLimiter, safeEqual, type Account } from './auth.ts'

export interface Config {
  demo: boolean
  sessionSecret: string
  ingestToken: string
  dataFile: string
  timeZone: string
  secureCookies: boolean
  trustProxy: number
  staticDir?: string
}

interface Saved {
  state: LiveState
  accounts: Account[]
  day: string
}

const COOKIE = 'dealer_session'

export function createApp(config: Config) {
  const auth = makeAuth(config.sessionSecret)
  const perPerson = makeLimiter(5, 15 * 60_000)
  const perAddress = makeLimiter(30, 15 * 60_000)
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(new Date())

  let saved: Saved | null = null
  if (config.demo) {
    saved = {
      state: demoState(Date.now()),
      day: today(),
      accounts: [
        { id: DEMO_ME, name: 'Marta O.', role: 'dealer', codeHash: 'demo-dealer' },
        { id: 'PIT', name: 'Demo pit boss', role: 'pitboss', codeHash: 'demo-pitboss' },
      ],
    }
  } else if (existsSync(config.dataFile)) {
    try {
      saved = JSON.parse(readFileSync(config.dataFile, 'utf8')) as Saved
    } catch {
      console.error('Saved data could not be read. Waiting for the sheet to send a new copy.')
    }
  }

  const streams = new Map<Response, string | undefined>()

  const viewFor = (token: string | undefined): View | null => {
    const account = saved && auth.read(saved.accounts, token)
    if (!saved || !account) return null
    return account.role === 'pitboss'
      ? pitView(saved.state, account.name, auth.publicKey)
      : dealerView(saved.state, account.id, auth.publicKey)
  }

  const send = (res: Response, token: string | undefined) => {
    const view = viewFor(token)
    if (view) return void res.write(`event: view\ndata: ${JSON.stringify(view)}\n\n`)
    res.write('event: signed-out\ndata: {}\n\n')
    res.end()
    streams.delete(res)
  }
  const broadcast = () => streams.forEach((token, res) => send(res, token))

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...(config.secureCookies ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
    })
    next()
  })
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  const tokenOf = (req: Request) =>
    req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)

  const signIn = (res: Response, account: Account) =>
    res
      .cookie(COOKIE, auth.issue(account), {
        httpOnly: true,
        sameSite: 'strict',
        secure: config.secureCookies,
        maxAge: auth.maxAgeSeconds * 1000,
      })
      .json({ ok: true })

  app.get('/api/health', (_req, res) => void res.json({ ok: true, hasData: saved !== null }))
  app.get('/api/config', (_req, res) => void res.json({ demo: config.demo }))

  app.post('/api/login', express.json({ limit: '2kb' }), (req, res) => {
    const { id, code, demo } = (req.body ?? {}) as Record<string, unknown>
    if (config.demo) {
      const account = saved!.accounts.find((a) => a.role === demo)
      return void (account ? signIn(res, account) : res.status(400).json({ error: 'Pick a demo view.' }))
    }
    if (typeof id !== 'string' || typeof code !== 'string' || !id.trim() || !code.trim()) {
      return void res.status(400).json({ error: 'Enter your dealer ID and access code.' })
    }
    const person = id.trim().toLowerCase().slice(0, 64)
    const address = req.ip ?? 'unknown'
    if (perPerson.blocked(person) || perAddress.blocked(address)) {
      return void res.status(429).json({ error: 'Too many wrong tries. Wait 15 minutes, or ask your pit boss for a new code.' })
    }
    if (!saved) return void res.status(503).json({ error: 'The sheet has not sent any data yet. Ask your pit boss to run the sync.' })
    const account = auth.check(saved.accounts, id, code)
    if (!account) {
      perPerson.fail(person)
      perAddress.fail(address)
      return void res.status(401).json({ error: 'That ID and code do not match. Check both and try again.' })
    }
    perPerson.clear(person)
    signIn(res, account)
  })

  app.post('/api/logout', (_req, res) => void res.clearCookie(COOKIE).json({ ok: true }))

  app.get('/api/stream', (req, res) => {
    const token = tokenOf(req)
    if (!viewFor(token)) return void res.status(401).json({ error: 'Sign in first.' })
    res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    streams.set(res, token)
    req.on('close', () => streams.delete(res))
    send(res, token)
  })

  /** The Google Sheet posts its whole content here each time it is edited. */
  app.post(
    '/api/ingest',
    (req, res, next) => {
      const given = req.headers.authorization?.replace(/^Bearer /, '') ?? ''
      if (config.demo || !config.ingestToken || !safeEqual(given, config.ingestToken)) {
        return void res.status(401).json({ error: 'Wrong sync token.' })
      }
      next()
    },
    express.json({ limit: '5mb' }),
    (req, res) => {
      const raw = req.body as RawSheet | undefined
      if (!Array.isArray(raw?.tabs?.['Dealers']?.display) || !Array.isArray(raw.tabs['Dealers'].values)) {
        return void res.status(400).json({ error: 'The Dealers tab is missing.' })
      }
      const { snapshot, logins } = readSheet(raw)
      // A half-cleared sheet should not sign everyone out and wipe the board.
      if (!snapshot.dealers.length) return void res.status(400).json({ error: 'No dealers found. Keeping the last good copy.' })
      const now = Date.now()
      const day = today()
      const state: LiveState = saved
        ? applySnapshot(saved.state, snapshot, now, saved.day !== day)
        : { snapshot, events: [], dayRanks: ranksOf(snapshot), updatedAt: now, sample: false }
      saved = { state, accounts: auth.accounts(logins), day }
      try {
        writeFileSync(`${config.dataFile}.tmp`, JSON.stringify(saved), { mode: 0o600 })
        renameSync(`${config.dataFile}.tmp`, config.dataFile)
      } catch (e) {
        console.error('Could not save a copy to disk:', (e as Error).message)
      }
      broadcast()
      res.json({ ok: true, dealers: snapshot.dealers.length, problems: snapshot.problems })
    },
  )

  app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found' }))

  if (config.staticDir) {
    app.use(express.static(config.staticDir, { index: 'index.html' }))
    app.use((_req, res) => void res.sendFile(join(config.staticDir!, 'index.html')))
  }

  app.use((err: { status?: number }, _req: Request, res: Response, _next: express.NextFunction) => {
    if (!err.status) console.error(err)
    res.status(err.status ?? 500).json({ error: 'That request could not be handled.' })
  })

  const timers = [setInterval(() => streams.forEach((_, res) => res.write(': keep-alive\n\n')), 25_000)]
  if (config.demo) {
    let n = 0
    timers.push(
      setInterval(() => {
        saved!.state = demoTick(saved!.state, Date.now(), n++)
        broadcast()
      }, 5000),
    )
  }

  return {
    app,
    close() {
      timers.forEach(clearInterval)
      streams.forEach((_, res) => res.end())
    },
  }
}
