import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActionError, applyAction, type Action } from '../shared/actions.ts'
import { DEMO_LOGINS, DEMO_PASSWORD, demoData, demoSheet, demoTick } from '../shared/demo.ts'
import { setServerClock } from './clock.ts'
import type { Data, DealerView, FoundSheet, LockedView, Mirror, ReaderStatus, Role, StaffView, View } from '../shared/types.ts'
import { mirrorOf } from '../shared/mirror.ts'
import { hiddenFor, viewFor } from '../shared/views.ts'

export type Status = 'loading' | 'signed-out' | 'live' | 'reconnecting'

export interface PortalConfig {
  demo: boolean
  /** logo is an address the company sets on its own deployment; empty means the portal's own icon. */
  brand: { name: string; tagline: string; logo?: string | null }
  logins: readonly { role: Role; id: string; label: string }[]
  demoPassword: string | null
}

export interface Portal {
  status: Status
  view: View | LockedView | null
  config: PortalConfig
  /** Demo page only: adds the company logo in this browser. It is locked afterwards. */
  demoLogo?: (logo: string) => void
  signIn: (id: string, password: string) => Promise<string | null>
  signInDemo: (role: Role) => Promise<string | null>
  signOut: () => void
  act: (action: Action) => Promise<{ error?: string; password?: string }>
  changePassword: (current: string, next: string) => Promise<string | null>
  /** A dealer's portal exactly as that dealer sees it. Managers only. */
  viewAs: (dealerId: string) => Promise<{ view?: DealerView; error?: string }>
  /** A dealer's whole Google Sheet as it was last read. */
  mirror: (dealerId: string) => Promise<{ sheet?: Mirror; error?: string }>
  sheets: {
    /** Reads one dealer's sheet, or all of them, right now. */
    read: (dealerId?: string) => Promise<{ error?: string }>
    /** Opens a sheet and says what it holds. Saves nothing. */
    check: (link: string) => Promise<{ found?: FoundSheet; error?: string }>
    /** Sheets shared with the reader that nobody is linked to yet. */
    discover: () => Promise<{ found?: FoundSheet[]; more?: number; error?: string }>
  }
}

const OFFLINE = 'The portal could not be reached. Check your connection and try again.'
const DEFAULT_CONFIG: PortalConfig = { demo: false, brand: { name: 'Dealer Portal', tagline: 'Studio performance' }, logins: [], demoPassword: null }

async function post<T>(path: string, body: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = (await res.json().catch(() => ({}))) as T & { error?: string }
    return { ok: res.ok, data: res.ok ? data : { ...data, error: data.error ?? OFFLINE } }
  } catch {
    return { ok: false, data: { error: OFFLINE } as T & { error?: string } }
  }
}

function useServerPortal(): Portal {
  const [status, setStatus] = useState<Status>('loading')
  const [view, setView] = useState<View | LockedView | null>(null)
  const [config, setConfig] = useState<PortalConfig>(DEFAULT_CONFIG)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const asked = Date.now()
    fetch('/api/config')
      .then((r) => r.json())
      .then((c: PortalConfig & { now?: number; timeZone?: string }) => {
        // Half the trip is the best guess for how old the answer is.
        if (c.now) setServerClock(c.now + (Date.now() - asked) / 2, c.timeZone)
        setConfig(c)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined
    const stream = new EventSource('/api/stream')
    const signedOut = () => {
      stream.close()
      setView(null)
      setStatus('signed-out')
    }
    stream.addEventListener('view', (e) => {
      setView(JSON.parse((e as MessageEvent<string>).data) as View)
      setStatus('live')
    })
    // Sent when a look at Google found nothing new, so "synced" stays true to the second.
    stream.addEventListener('beat', (e) => {
      const b = JSON.parse((e as MessageEvent<string>).data) as { at: number | null; reader?: ReaderStatus; read?: Record<string, number | null>; agents?: StaffView['agents'] }
      setView((v) => {
        if (!v || !('syncedAt' in v)) return v
        const next = { ...v, syncedAt: b.at, ...(b.reader ? { reader: b.reader } : {}), ...(b.agents ? { agents: b.agents } : {}) } as StaffView
        if (b.read && next.sync) next.sync = { ...next.sync, sheets: Object.fromEntries(Object.entries(next.sync.sheets).map(([k, x]) => [k, { ...x, at: b.read![k] ?? x.at }])) }
        return next as View
      })
    })
    stream.addEventListener('signed-out', signedOut)
    stream.onerror = () => {
      // A dropped connection retries by itself. A refused one is checked once: signed out, or server away?
      if (stream.readyState !== EventSource.CLOSED) return setStatus((s) => (s === 'live' ? 'reconnecting' : s))
      fetch('/api/session')
        .then((r) => {
          if (r.status === 401) return signedOut()
          setStatus((s) => (s === 'loading' ? 'loading' : 'reconnecting'))
          retry = setTimeout(() => setAttempt((n) => n + 1), 3000)
        })
        .catch(() => {
          setStatus((s) => (s === 'loading' ? 'loading' : 'reconnecting'))
          retry = setTimeout(() => setAttempt((n) => n + 1), 5000)
        })
    }
    return () => {
      stream.close()
      clearTimeout(retry)
    }
  }, [attempt])

  const reconnect = () => setAttempt((n) => n + 1)
  return {
    status,
    view,
    config,
    async signIn(id, password) {
      const r = await post('/api/login', { id, password })
      if (r.ok) reconnect()
      return r.data.error ?? null
    },
    async signInDemo(role) {
      const r = await post('/api/login', { demo: role })
      if (r.ok) reconnect()
      return r.data.error ?? null
    },
    signOut: () => void post('/api/logout', {}).then(() => {
      setView(null)
      setStatus('signed-out')
      reconnect()
    }),
    async act(action) {
      const r = await post<{ password?: string }>('/api/action', { action })
      return { error: r.data.error, password: r.data.password }
    },
    async viewAs(id) {
      try {
        const res = await fetch(`/api/view/${encodeURIComponent(id)}`)
        const data = (await res.json()) as DealerView & { error?: string }
        return res.ok ? { view: data } : { error: data.error ?? OFFLINE }
      } catch {
        return { error: OFFLINE }
      }
    },
    async mirror(id) {
      try {
        const res = await fetch(`/api/sheet/${encodeURIComponent(id)}`)
        const data = (await res.json()) as Mirror & { error?: string }
        return res.ok ? { sheet: data } : { error: data.error ?? OFFLINE }
      } catch {
        return { error: OFFLINE }
      }
    },
    sheets: {
      read: async (dealerId) => ({ error: (await post('/api/sheets/read', { dealerId })).data.error }),
      check: async (link) => (await post<{ found?: FoundSheet }>('/api/sheets/check', { link })).data,
      discover: async () => (await post<{ found?: FoundSheet[]; more?: number }>('/api/sheets/discover', {})).data,
    },
    async changePassword(current, next) {
      const r = await post('/api/password', { current, next })
      if (r.ok) reconnect()
      return r.data.error ?? null
    },
  }
}

/** The same screens and rules, running in the page with sample data and no server. */
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sampleSheets = (data: Data): FoundSheet[] =>
  (
    [
      ['GP-137', 'Elina Vanaga', 58.42, 3.61, 32.9, 0.81, 2],
      ['GP-138', 'Marko Petrov', 49.07, 3.78, 33.8, 0.74, 4],
    ] as const
  ).map(([gpId, name, finalScore, bjPod, baPod, wheel, mistakes]) => {
    const sheetId = `demo-shared-sheet-${gpId.toLowerCase()}-0000`
    const month = Object.values(data.results)[0]?.[0]?.month ?? '2026-12'
    return {
      sheetId,
      title: `${gpId} ${name}`,
      gpId,
      name,
      months: [month],
      latest: { month, finalScore, bjPod, baPod, wheel, mistakes, totalMistakes: mistakes, evaluation: 85, hours: 96 },
      evaluations: [{ month, score: 85 }],
      problems: [],
      match: data.people.find((p) => p.id === gpId)?.id ?? null,
      linkedTo: data.people.find((p) => p.sheetId === sheetId)?.id ?? null,
    }
  })

const LOGO_KEY = 'portal-demo-logo'
const savedLogo = () => {
  try {
    return localStorage.getItem(LOGO_KEY)
  } catch {
    return null
  }
}

function usePreviewPortal(): Portal {
  // A logo uploaded in the demo stays in this browser only.
  const [data, setData] = useState(() => ({ ...demoData(Date.now()), brand: { logo: savedLogo() } }))
  useEffect(() => {
    try {
      if (data.brand.logo) localStorage.setItem(LOGO_KEY, data.brand.logo)
      else localStorage.removeItem(LOGO_KEY)
    } catch {
      // Storage full or blocked: the logo lasts until the page reloads.
    }
  }, [data.brand.logo])
  const [me, setMe] = useState<string | null>(null)
  const count = useRef(0)
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setData((d) => demoTick(d, Date.now(), count.current++))
    }, 6000)
    return () => clearInterval(timer)
  }, [])
  const view = useMemo(() => {
    if (!me) return null
    const accounts = Object.fromEntries(data.people.map((p) => [p.id, { mustChange: false, lastLogin: DEMO_LOGINS.some((l) => l.id === p.id) ? Date.now() - 864e5 : null }]))
    const v = viewFor(data, me, { mustChange: false, lastLogin: null }, accounts)
    if (v && v.role === 'om' && 'people' in v) v.reader = { mode: 'demo', email: 'portal-reader@example.com', every: 5, oldest: Math.min(...Object.values(data.sync.sheets).map((s) => s.at ?? Date.now())), lastLook: data.sync.lastAt, reading: 0, seen: Object.keys(data.sync.sheets).length + 2, error: null }
    return v
  }, [data, me])
  const dataRef = useRef(data)
  dataRef.current = data
  const signInAs = useCallback(async (id: string) => {
    setMe(id)
    return null
  }, [])
  return {
    status: me ? 'live' : 'signed-out',
    view,
    config: { demo: true, brand: { ...DEFAULT_CONFIG.brand, logo: data.brand.logo }, logins: DEMO_LOGINS, demoPassword: DEMO_PASSWORD },
    demoLogo: (logo) => setData((d) => (d.brand.logo ? d : { ...d, brand: { logo } })),
    async signIn(id, password) {
      const login = DEMO_LOGINS.find((l) => l.id === id.trim().toUpperCase())
      if (!login || password !== DEMO_PASSWORD) return 'That ID and password do not match.'
      return signInAs(login.id)
    },
    signInDemo: async (role) => signInAs(DEMO_LOGINS.find((l) => l.role === role)!.id),
    signOut: () => setMe(null),
    async act(action) {
      const actor = dataRef.current.people.find((p) => p.id === me)
      if (!actor) return { error: 'Sign in again.' }
      try {
        let n = 0
        const ctx = { now: Date.now(), id: () => `p${Date.now().toString(36)}${n++}`, today: new Date().toLocaleDateString('en-CA') }
        const out = applyAction(dataRef.current, actor, action, ctx)
        setData({ ...out.data, audit: !out.audit ? out.data.audit : [{ id: ctx.id(), at: ctx.now, actor: actor.name, actorId: actor.id, text: out.audit }, ...out.data.audit] })
        const code = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('')
        return { password: out.account?.create || out.account?.reset ? `${code()}-${code()}-${code()}` : undefined }
      } catch (e) {
        if (e instanceof ActionError) return { error: e.message }
        throw e
      }
    },
    async viewAs(id) {
      const v = viewFor(dataRef.current, id, { mustChange: false, lastLogin: null })
      return v && 'profile' in v ? { view: v } : { error: 'This account is turned off, so there is nothing to show.' }
    },
    async mirror(id) {
      const d = dataRef.current
      const who = d.people.find((p) => p.id === id && p.role === 'dealer')
      const dealer = d.people.find((p) => p.id === me)?.role === 'dealer'
      if (!who || (dealer && id !== me)) return { error: 'Not found' }
      return { sheet: mirrorOf(demoSheet(d, id), who, d.sync.sheets[id]?.at ?? Date.now(), { dealer, evaluations: !dealer || !hiddenFor(d, id).includes('evaluations') }) }
    },
    // The demo has no server, so these answer with made-up sheets.
    sheets: {
      read: async () => (await wait(900), {}),
      check: async () => (await wait(900), { found: sampleSheets(dataRef.current)[0]! }),
      discover: async () => (await wait(1200), { found: sampleSheets(dataRef.current).filter((s) => !s.linkedTo), more: 0 }),
    },
    changePassword: async () => 'Passwords cannot be changed in the demo.',
  }
}

export const usePortal = __PREVIEW__ ? usePreviewPortal : useServerPortal
