import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto'

export interface Account {
  /** scrypt$<salt>$<hash>, both base64url. */
  hash: string
  mustChange: boolean
  /** Bumped on every password change, reset, role change or deactivation. Old sessions stop working. */
  version: number
  lastLogin: number | null
}

const KEYLEN = 32
const PARAMS = { N: 16384, r: 8, p: 1 }

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64url')}$${scryptSync(password, salt, KEYLEN, PARAMS).toString('base64url')}`
}

export function checkPassword(password: string, stored: string | undefined): boolean {
  const [kind, salt, hash] = (stored ?? '').split('$')
  // Same work for unknown IDs, so response time does not reveal which IDs exist.
  const s = kind === 'scrypt' && salt ? Buffer.from(salt, 'base64url') : Buffer.alloc(16)
  const actual = scryptSync(password, s, KEYLEN, PARAMS)
  const expected = kind === 'scrypt' && hash ? Buffer.from(hash, 'base64url') : Buffer.alloc(KEYLEN, 1)
  return expected.length === KEYLEN && timingSafeEqual(actual, expected) && kind === 'scrypt'
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
/** Easy to read out loud: no 0/O or 1/I/L. */
export function tempPassword(): string {
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 10) return 'Use at least 10 characters.'
  if (password.length > 128) return 'Use 128 characters or fewer.'
  if (!/[a-zA-Z]/.test(password) || !/[^a-zA-Z]/.test(password)) return 'Mix letters with numbers or symbols.'
  return null
}

export function safeEqual(a: string, b: string): boolean {
  const x = createHmac('sha256', 'cmp').update(a).digest()
  const y = createHmac('sha256', 'cmp').update(b).digest()
  return timingSafeEqual(x, y)
}

export const SESSION_HOURS = 12

export function makeSessions(secret: string) {
  const sign = (body: string) => createHmac('sha256', secret).update(body).digest('base64url')
  return {
    issue(id: string, version: number, now = Date.now()): string {
      const body = Buffer.from(JSON.stringify({ id, v: version, exp: now + SESSION_HOURS * 3_600_000 })).toString('base64url')
      return `${body}.${sign(body)}`
    },
    read(token: string | undefined, accounts: Record<string, Account>, now = Date.now()): string | null {
      const [body, sig] = (token ?? '').split('.')
      if (!body || !sig || !safeEqual(sig, sign(body))) return null
      try {
        const { id, v, exp } = JSON.parse(Buffer.from(body, 'base64url').toString()) as { id: string; v: number; exp: number }
        return exp > now && accounts[id]?.version === v ? id : null
      } catch {
        return null
      }
    },
  }
}

/** Counts failures per key inside a sliding window. */
export function makeLimiter(max: number, windowMs: number) {
  const fails = new Map<string, number[]>()
  const recent = (key: string, now: number) => (fails.get(key) ?? []).filter((t) => t > now - windowMs)
  return {
    blocked: (key: string, now = Date.now()) => recent(key, now).length >= max,
    fail(key: string, now = Date.now()) {
      if (fails.size > 10_000) for (const k of fails.keys()) if (!recent(k, now).length) fails.delete(k)
      fails.set(key, [...recent(key, now), now])
    },
    clear: (key: string) => void fails.delete(key),
  }
}
