import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActionError, applyAction, type Action } from '../shared/actions.ts'
import { DEMO_LOGINS, DEMO_PASSWORD, demoData, demoTick } from '../shared/demo.ts'
import type { LockedView, Role, View } from '../shared/types.ts'
import { viewFor } from '../shared/views.ts'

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
  signIn: (id: string, password: string) => Promise<string | null>
  signInDemo: (role: Role) => Promise<string | null>
  signOut: () => void
  act: (action: Action) => Promise<{ error?: string; password?: string }>
  changePassword: (current: string, next: string) => Promise<string | null>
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
    fetch('/api/config')
      .then((r) => r.json())
      .then((c: PortalConfig) => setConfig(c))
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
    async changePassword(current, next) {
      const r = await post('/api/password', { current, next })
      if (r.ok) reconnect()
      return r.data.error ?? null
    },
  }
}

/** The same screens and rules, running in the page with sample data and no server. */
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
    return viewFor(data, me, { mustChange: false, lastLogin: null }, accounts)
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
    changePassword: async () => 'Passwords cannot be changed in the demo.',
  }
}

export const usePortal = __PREVIEW__ ? usePreviewPortal : useServerPortal
