import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'

export interface Account {
  /** scrypt$<salt>$<hash>, both base64url. */
  hash: string
  mustChange: boolean
  /** Bumped on every password change, reset, role change or deactivation. Old sessions stop working. */
  version: number
  lastLogin: number | null
}

const KEYLEN = 32
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
/** Passwords stored before the cost went up still work, and are stored again at the next sign-in. */
const OLD = { N: 16384, r: 8, p: 1 }

const derive = (password: string, salt: Buffer, params: typeof OLD) =>
  new Promise<Buffer>((ok, no) => scrypt(password, salt, KEYLEN, params, (e, key) => (e ? no(e) : ok(key))))

// Checking a password is slow on purpose. Only a few run at once, so a flood of sign-ins cannot freeze the portal.
let running = 0
const waiting: (() => void)[] = []
const MAX_AT_ONCE = 3
const MAX_WAITING = 60
export class BusyError extends Error {}
async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_AT_ONCE) {
    if (waiting.length >= MAX_WAITING) throw new BusyError()
    await new Promise<void>((r) => waiting.push(r))
  } else running++
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `scrypt2$${salt.toString('base64url')}$${(await turn(() => derive(password, salt, PARAMS))).toString('base64url')}`
}
export const needsNewHash = (stored: string) => !stored.startsWith('scrypt2$')

export async function checkPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [kind, salt, hash] = (stored ?? '').split('$')
  const known = (kind === 'scrypt2' || kind === 'scrypt') && !!salt && !!hash
  // Same work for unknown IDs, so response time does not reveal which IDs exist.
  const s = known ? Buffer.from(salt, 'base64url') : Buffer.alloc(16)
  const actual = await turn(() => derive(password, s, kind === 'scrypt' ? OLD : PARAMS))
  const expected = known ? Buffer.from(hash, 'base64url') : Buffer.alloc(KEYLEN, 1)
  return expected.length === KEYLEN && timingSafeEqual(actual, expected) && known
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
/** Easy to read out loud: no 0/O or 1/I/L. */
export function tempPassword(): string {
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')
}

const COMMON = ['password', 'qwerty', 'letmein', 'welcome', 'iloveyou', '12345', 'abc123', 'admin', 'luckystreak', 'dealer', 'casino', 'blackjack', 'roulette', 'baccarat']
export function passwordProblem(password: unknown, person?: { id: string; name: string }): string | null {
  if (typeof password !== 'string' || password.length < 10) return 'Use at least 10 characters.'
  if (password.length > 128) return 'Use 128 characters or fewer.'
  if (!/[a-zA-Z]/.test(password) || !/[^a-zA-Z]/.test(password)) return 'Mix letters with numbers or symbols.'
  const plain = password.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (/^(.)\1+$/.test(plain) || new Set(plain).size < 5) return 'Use more different characters.'
  // A common word with a few digits after it is the first thing an attacker tries.
  if (COMMON.some((w) => plain.includes(w) && plain.length - w.length < 6)) return 'That password is too easy to guess.'
  const own = person ? [person.id, ...person.name.split(/\s+/)].map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')).filter((w) => w.length >= 4) : []
  if (own.some((w) => plain.includes(w) && plain.length - w.length < 6)) return 'Do not build it from your name or ID.'
  return null
}

export function safeEqual(a: string, b: string): boolean {
  const x = createHmac('sha256', 'cmp').update(a).digest()
  const y = createHmac('sha256', 'cmp').update(b).digest()
  return timingSafeEqual(x, y)
}

export const SESSION_HOURS = 12

export interface Session {
  id: string
  /** Names this one sign-in, so signing out ends it even if the cookie was copied. */
  sid: string
  exp: number
}

export function makeSessions(secret: string) {
  const sign = (body: string) => createHmac('sha256', secret).update(body).digest('base64url')
  const ended = new Map<string, number>()
  return {
    issue(id: string, version: number, now = Date.now()): string {
      const body = Buffer.from(JSON.stringify({ id, v: version, sid: randomBytes(9).toString('base64url'), exp: now + SESSION_HOURS * 3_600_000 })).toString('base64url')
      return `${body}.${sign(body)}`
    },
    read(token: string | undefined, accounts: Record<string, Account>, now = Date.now()): Session | null {
      if (!token || token.length > 600) return null
      const [body, sig] = token.split('.')
      if (!body || !sig || !safeEqual(sig, sign(body))) return null
      try {
        const { id, v, sid, exp } = JSON.parse(Buffer.from(body, 'base64url').toString()) as { id: string; v: number; sid: string; exp: number }
        return exp > now && !ended.has(sid) && Object.hasOwn(accounts, id) && accounts[id]!.version === v ? { id, sid, exp } : null
      } catch {
        return null
      }
    },
    end(session: Session, now = Date.now()) {
      for (const [sid, exp] of ended) if (exp < now) ended.delete(sid)
      ended.set(session.sid, session.exp)
    },
  }
}

/** Counts events per key inside a sliding window. */
export function makeLimiter(max: number, windowMs: number) {
  const events = new Map<string, number[]>()
  const recent = (key: string, now: number) => (events.get(key) ?? []).filter((t) => t > now - windowMs)
  return {
    blocked: (key: string, now = Date.now()) => recent(key, now).length >= max,
    /** Returns how many there are now, this one included. */
    fail(key: string, now = Date.now()): number {
      if (events.size > 10_000) {
        for (const k of events.keys()) if (!recent(k, now).length) events.delete(k)
        // Still full: an attack from many addresses. The oldest keys make room.
        for (const k of events.keys()) if (events.size > 10_000) events.delete(k)
      }
      const list = [...recent(key, now), now].slice(-max - 1)
      events.set(key, list)
      return list.length
    },
    clear: (key: string) => void events.delete(key),
  }
}
