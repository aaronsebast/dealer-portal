import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Login } from '../shared/sheet.ts'
import type { Role } from '../shared/types.ts'

export interface Account {
  id: string
  name: string
  role: Role
  /** Keyed hash of the access code. The code itself is dropped as soon as the sheet is read. */
  codeHash: string
}

const SESSION_HOURS = 12
const norm = (id: string) => id.trim().toLowerCase()

export function safeEqual(a: string, b: string): boolean {
  const x = createHmac('sha256', 'cmp').update(a).digest()
  const y = createHmac('sha256', 'cmp').update(b).digest()
  return timingSafeEqual(x, y)
}

export function makeAuth(secret: string) {
  const mac = (purpose: string, text: string) =>
    createHmac('sha256', secret).update(`${purpose}\0${text}`).digest('base64url')

  const hashCode = (id: string, code: string) => mac('code', `${norm(id)}\0${code.trim()}`)

  return {
    /** Stable public handle for a dealer, so login IDs are never shown to colleagues. */
    publicKey: (id: string) => mac('key', id).slice(0, 12),

    accounts: (logins: Login[]): Account[] =>
      logins.map(({ id, name, role, code }) => ({ id, name, role, codeHash: hashCode(id, code) })),

    check(accounts: Account[], id: string, code: string): Account | null {
      const account = accounts.find((a) => norm(a.id) === norm(id))
      const ok = safeEqual(account?.codeHash ?? 'none', hashCode(id, code))
      return account && ok ? account : null
    },

    issue(account: Account, now = Date.now()): string {
      const body = Buffer.from(
        JSON.stringify({ id: account.id, v: account.codeHash.slice(0, 10), exp: now + SESSION_HOURS * 3_600_000 }),
      ).toString('base64url')
      return `${body}.${mac('session', body)}`
    },

    /** Re-checked against the sheet every time: a new code, or a deleted row, signs the person out. */
    read(accounts: Account[], token: string | undefined, now = Date.now()): Account | null {
      const [body, sig] = (token ?? '').split('.')
      if (!body || !sig || !safeEqual(sig, mac('session', body))) return null
      const { id, v, exp } = JSON.parse(Buffer.from(body, 'base64url').toString()) as { id: string; v: string; exp: number }
      if (exp < now) return null
      return accounts.find((a) => a.id === id && a.codeHash.slice(0, 10) === v) ?? null
    },

    maxAgeSeconds: SESSION_HOURS * 3600,
  }
}

/** Counts failed sign-ins per key inside a sliding window. */
export function makeLimiter(max: number, windowMs: number) {
  const fails = new Map<string, number[]>()
  const recent = (key: string, now: number) => (fails.get(key) ?? []).filter((t) => t > now - windowMs)
  return {
    blocked: (key: string, now = Date.now()) => recent(key, now).length >= max,
    fail(key: string, now = Date.now()) {
      if (fails.size > 10_000) for (const k of fails.keys()) if (!recent(k, now).length) fails.delete(k)
      fails.set(key, [...recent(key, now), now])
    },
    clear: (key: string) => fails.delete(key),
  }
}
