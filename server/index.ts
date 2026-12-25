import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { passwordProblem } from './auth.ts'
import { createApp } from './app.ts'

const env = process.env
const demo = env.DEMO === '1'
const production = env.NODE_ENV === 'production'

function stop(message: string): never {
  console.error(message)
  process.exit(1)
}

if (!demo) {
  for (const name of ['SESSION_SECRET', 'SYNC_TOKEN'] as const) {
    if ((env[name] ?? '').length < 32) stop(`${name} must be at least 32 random characters. Make one with: openssl rand -hex 32. Or set DEMO=1 to run with sample data.`)
  }
  if (env.ADMIN_PASSWORD && passwordProblem(env.ADMIN_PASSWORD)) stop(`ADMIN_PASSWORD: ${passwordProblem(env.ADMIN_PASSWORD)}`)
}

const dist = resolve(import.meta.dirname, '../dist')
let portal: ReturnType<typeof createApp>
try {
  portal = createApp({
    demo,
    sessionSecret: env.SESSION_SECRET || randomBytes(32).toString('hex'),
    syncToken: env.SYNC_TOKEN ?? '',
    dataFile: env.DATA_FILE ?? './portal-data.json',
    timeZone: env.TIME_ZONE ?? 'Europe/Riga',
    secureCookies: production && env.INSECURE_COOKIES !== '1',
    trustProxy: Number(env.TRUST_PROXY ?? 1),
    brand: { name: env.BRAND_NAME || 'Dealer Portal', tagline: env.BRAND_TAGLINE || 'Studio performance', logoFile: env.BRAND_LOGO && existsSync(env.BRAND_LOGO) ? resolve(env.BRAND_LOGO) : undefined },
    admin: env.ADMIN_ID && env.ADMIN_PASSWORD ? { id: env.ADMIN_ID, name: env.ADMIN_NAME || 'Operations manager', password: env.ADMIN_PASSWORD } : undefined,
    staticDir: existsSync(dist) ? dist : undefined,
  })
} catch (e) {
  stop((e as Error).message)
}

const port = Number(env.PORT ?? 3000)
const server = portal.app.listen(port, () => console.log(`Dealer portal on port ${port}${demo ? ', demo mode' : ''}`))
const shutdown = () => {
  portal.close()
  server.close()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', () => {
  shutdown()
  process.exit(0)
})
