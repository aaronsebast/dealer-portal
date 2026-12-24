import { useCallback, useEffect, useState } from 'react'
import { DEMO_ME, demoState, demoTick } from '../shared/demo.ts'
import type { Role, View } from '../shared/types.ts'
import { dealerView, pitView } from '../shared/views.ts'

export type Status = 'loading' | 'signed-out' | 'live' | 'reconnecting'

export interface Portal {
  status: Status
  view: View | null
  demo: boolean
  signIn: (id: string, code: string) => Promise<string | null>
  signInDemo: (role: Role) => Promise<string | null>
  signOut: () => void
}

const OFFLINE = 'The portal could not be reached. Check your connection and try again.'

async function post(path: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.ok) return null
    const data = (await res.json().catch(() => ({}))) as { error?: string }
    return data.error ?? OFFLINE
  } catch {
    return OFFLINE
  }
}

function useServerPortal(): Portal {
  const [status, setStatus] = useState<Status>('loading')
  const [view, setView] = useState<View | null>(null)
  const [demo, setDemo] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((c: { demo: boolean }) => setDemo(c.demo)).catch(() => {})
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
      // A dropped connection retries by itself. A refused one closes: ask why before giving up.
      if (stream.readyState !== EventSource.CLOSED) return setStatus((s) => (s === 'live' ? 'reconnecting' : s))
      const check = new AbortController()
      fetch('/api/stream', { signal: check.signal })
        .then((r) => {
          if (r.status === 401) return signedOut()
          setStatus('reconnecting')
          retry = setTimeout(() => setAttempt((n) => n + 1), 3000)
        })
        .catch(() => {
          setStatus('reconnecting')
          retry = setTimeout(() => setAttempt((n) => n + 1), 5000)
        })
        .finally(() => check.abort())
    }
    return () => {
      stream.close()
      clearTimeout(retry)
    }
  }, [attempt])

  const after = (error: string | null) => {
    if (!error) setAttempt((n) => n + 1)
    return error
  }
  return {
    status,
    view,
    demo,
    signIn: async (id, code) => after(await post('/api/login', { id, code })),
    signInDemo: async (role) => after(await post('/api/login', { demo: role })),
    signOut: () => void post('/api/logout', {}).then(() => setAttempt((n) => n + 1)),
  }
}

/** Same screens, same scoring code, but the data lives in this page. */
function usePreviewPortal(): Portal {
  const [state, setState] = useState(() => demoState(Date.now()))
  const [role, setRole] = useState<Role | null>('dealer')
  useEffect(() => {
    let n = 0
    const timer = setInterval(() => {
      if (!document.hidden) setState((s) => demoTick(s, Date.now(), n++))
    }, 4500)
    return () => clearInterval(timer)
  }, [])
  const key = useCallback((id: string) => id, [])
  return {
    status: role ? 'live' : 'signed-out',
    view: role === 'pitboss' ? pitView(state, 'Demo pit boss', key) : role ? dealerView(state, DEMO_ME, key) : null,
    demo: true,
    signIn: async () => null,
    signInDemo: async (r) => {
      setRole(r)
      return null
    },
    signOut: () => setRole(null),
  }
}

export const usePortal = __PREVIEW__ ? usePreviewPortal : useServerPortal
