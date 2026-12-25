import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { passwordProblem } from './auth.ts'
import { createApp } from './app.ts'
import { loadKey, makeGoogle, type Google } from './google.ts'

const env = process.env
const demo = env.DEMO === '1'
const production = env.NODE_ENV !== 'development'

function stop(message: string): never {
  console.error(message)
  process.exit(1)
}

let google: Google | undefined
if (!demo) {
  if ((env.SESSION_SECRET ?? '').length < 32) stop('SESSION_SECRET must be at least 32 random characters. Run "npm run setup" to make a settings file, or "npm run demo" for sample data.')
  if (env.SYNC_TOKEN && env.SYNC_TOKEN.length < 32) stop('SYNC_TOKEN must be at least 32 random characters.')
  try {
    const key = loadKey(env.GOOGLE_KEY)
    if (key) google = makeGoogle({ key })
  } catch (e) {
    stop((e as Error).message)
  }
  if (env.ADMIN_PASSWORD && passwordProblem(env.ADMIN_PASSWORD)) stop(`ADMIN_PASSWORD: ${passwordProblem(env.ADMIN_PASSWORD)}`)
}

const dist = resolve(import.meta.dirname, '../dist')
let portal: Awaited<ReturnType<typeof createApp>>
try {
  portal = await createApp({
    demo,
    sessionSecret: env.SESSION_SECRET || randomBytes(32).toString('hex'),
    syncToken: env.SYNC_TOKEN ?? '',
    dataFile: env.DATA_FILE ?? './portal-data.json',
    timeZone: env.TIME_ZONE ?? 'Europe/Riga',
    secureCookies: production && env.INSECURE_COOKIES !== '1',
    trustProxy: Number(env.TRUST_PROXY ?? 1),
    brand: { name: env.BRAND_NAME || 'Dealer Portal', tagline: env.BRAND_TAGLINE || 'Studio performance', logoFile: env.BRAND_LOGO && existsSync(env.BRAND_LOGO) ? resolve(env.BRAND_LOGO) : undefined },
    admin: env.ADMIN_ID && env.ADMIN_PASSWORD ? { id: env.ADMIN_ID, name: env.ADMIN_NAME || 'Operations manager', password: env.ADMIN_PASSWORD } : undefined,
    google,
    readEvery: Math.max(3, Number(env.READ_EVERY) || 5),
    editing: env.PORTAL_EDITING === 'on',
    staticDir: existsSync(dist) ? dist : undefined,
  })
} catch (e) {
  stop((e as Error).message)
}
if (google) console.log(`Reading Google Sheets as ${google.email} (read only)`)
else if (!demo) console.log(`${env.GOOGLE_KEY ? `There is no key file at ${env.GOOGLE_KEY}` : 'GOOGLE_KEY is not set'}, so no sheets are read yet. See README, Connect the sheets.`)

const port = Number(env.PORT ?? 3000)
const server = portal.app.listen(port, () => console.log(`Dealer portal on port ${port}${demo ? ', demo mode' : ''}`))
// A request that dawdles is dropped, so slow connections cannot use the server up. Live pages are answers, not requests, and stay open.
server.headersTimeout = 15_000
server.requestTimeout = 60_000
server.maxHeadersCount = 60
server.maxConnections = 2000
const shutdown = () => {
  portal.close()
  server.close()
}
// Something unexpected: save, stop, and let the host start the portal again. Agents then pick up where they were.
process.on('uncaughtException', (e) => {
  console.error(e)
  portal.close()
  process.exit(1)
})
process.on('unhandledRejection', (e) => console.error(e))
process.on('SIGTERM', shutdown)
process.on('SIGINT', () => {
  shutdown()
  process.exit(0)
})
