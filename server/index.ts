import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp } from './app.ts'

const env = process.env
const demo = env.DEMO === '1'
const production = env.NODE_ENV === 'production'

if (!demo) {
  for (const name of ['SESSION_SECRET', 'INGEST_TOKEN'] as const) {
    if ((env[name] ?? '').length < 32) {
      console.error(`${name} must be set to at least 32 random characters. Run "openssl rand -hex 32" to make one, or set DEMO=1 to try the portal with sample data.`)
      process.exit(1)
    }
  }
}

const dist = resolve(import.meta.dirname, '../dist')
const { app, close } = createApp({
  demo,
  sessionSecret: env.SESSION_SECRET || randomBytes(32).toString('hex'),
  ingestToken: env.INGEST_TOKEN ?? '',
  dataFile: env.DATA_FILE ?? './portal-data.json',
  timeZone: env.TIME_ZONE ?? 'Europe/Riga',
  secureCookies: production && env.INSECURE_COOKIES !== '1',
  trustProxy: Number(env.TRUST_PROXY ?? 1),
  staticDir: existsSync(dist) ? dist : undefined,
})

const port = Number(env.PORT ?? 3000)
const server = app.listen(port, () => console.log(`Dealer portal on port ${port}${demo ? ' with sample data' : ''}`))
process.on('SIGTERM', () => {
  close()
  server.close()
})
