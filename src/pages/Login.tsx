import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { Role } from '../../shared/types.ts'
import type { Portal } from '../portal.ts'
import { Logo } from '../ui/Brand.tsx'
import { Icon } from '../ui/icons.tsx'
import { Button, Field } from '../ui/kit.tsx'

const ROLES: { role: Role; tab: string; title: string; text: string }[] = [
  { role: 'dealer', tab: 'Dealer', title: 'Welcome back', text: 'Your score, rank, POD, evaluations and lucky points for the month.' },
  { role: 'tm', tab: 'Team manager', title: 'Team managers', text: 'Your team at a glance, and every dealer’s full stats.' },
  { role: 'om', tab: 'Operations', title: 'Operations managers', text: 'People, rules, lucky points and the sheet sync, all in one place.' },
]

/** A sketch of the ranking behind the headline. Bars instead of names, so it never shows anyone’s data. */
function Preview() {
  const [order, setOrder] = useState([0, 1, 2, 3, 4])
  const scores = [78.4, 76.9, 75.2, 73.8, 71.5]
  useEffect(() => {
    const t = setInterval(() => {
      setOrder((o) => {
        const i = 1 + Math.floor(Math.random() * 3)
        const n = [...o]
        ;[n[i], n[i + 1]] = [n[i + 1]!, n[i]!]
        return n
      })
    }, 2600)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="preview" aria-hidden="true">
      <div className="preview-head">
        <div>
          <b>Studio ranking</b>
          <small>Updated from the sheets every minute</small>
        </div>
        <span className="preview-live">
          <i />
          Live
        </span>
      </div>
      <ol>
        {order.map((row, place) => (
          <motion.li key={row} layout transition={{ type: 'spring', stiffness: 300, damping: 30 }}>
            <span className={`preview-rank m${place + 1}`}>{place + 1}</span>
            <span className="preview-avatar" />
            <span className="preview-name" style={{ width: `${46 + ((row * 17) % 30)}%` }} />
            <b>{scores[place]!.toFixed(2)}</b>
          </motion.li>
        ))}
      </ol>
    </div>
  )
}

function Side({ portal }: { portal: Portal }) {
  return (
    <aside className="auth-side">
      <div className="auth-logo">
        <Logo src={portal.config.brand.logo} name={portal.config.brand.name} size={44} />
        <span>
          <b>{portal.config.brand.name}</b>
          <small>{portal.config.brand.tagline}</small>
        </span>
      </div>
      <div className="auth-copy">
        <h1>Your stats, rank and evaluations, always up to date.</h1>
        <p>Sign in as a dealer, team manager or operations manager. Everyone sees only what belongs to them.</p>
      </div>
      <Preview />
      <p className="auth-foot">Numbers come from the studio’s Google Sheets.</p>
    </aside>
  )
}

export function Login({ portal }: { portal: Portal }) {
  const [role, setRole] = useState<Role>('dealer')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const [shake, setShake] = useState(0)
  const idRef = useRef<HTMLInputElement>(null)
  const pwRef = useRef<HTMLInputElement>(null)
  const info = ROLES.find((r) => r.role === role)!
  const demo = portal.config.demo ? portal.config.logins.find((l) => l.role === role) : undefined
  return (
    <main className="auth">
      <Side portal={portal} />
      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-icon">
            <Logo src={portal.config.brand.logo} name={portal.config.brand.name} size={64} />
          </div>
          <div className="role-tabs" role="tablist" aria-label="I am signing in as">
            {ROLES.map((r) => (
              <button key={r.role} role="tab" aria-selected={r.role === role} onClick={() => setRole(r.role)}>
                {r.role === role && <motion.span layoutId="role-pill" className="role-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                <span>{r.tab}</span>
              </button>
            ))}
          </div>
          <h2>{info.title}</h2>
          <p className="muted">{info.text}</p>
          <motion.form
            key={shake}
            animate={shake ? { x: [0, -9, 9, -7, 7, 0] } : {}}
            transition={{ duration: 0.4 }}
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              const err = await portal.signIn(idRef.current!.value, pwRef.current!.value)
              setBusy(false)
              setError(err)
              if (err) setShake((n) => n + 1)
            }}
          >
            <Field label={role === 'dealer' ? 'Dealer ID' : 'Staff ID'} hint={role === 'dealer' ? 'As on your sheet, like GP-27' : undefined}>
              {(id) => <input ref={idRef} id={id} name="id" autoComplete="username" autoCapitalize="characters" spellCheck={false} required />}
            </Field>
            <Field label="Password">
              {(id) => (
                <div className="pw">
                  <input ref={pwRef} id={id} name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required />
                  <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                    <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
                  </button>
                </div>
              )}
            </Field>
            {error && (
              <p className="form-error" role="alert">
                <Icon name="alert" size={16} />
                {error}
              </p>
            )}
            <Button type="submit" busy={busy} className="btn primary wide">
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </motion.form>
          <p className="auth-help">Forgot your password? An operations manager can reset it for you.</p>
          {demo && (
            <div className="demo-box">
              <div>
                <b>Demo account</b>
                <p>
                  ID <code>{demo.id}</code> Password <code>{portal.config.demoPassword}</code>
                </p>
              </div>
              <button
                className="btn secondary"
                onClick={() => {
                  idRef.current!.value = demo.id
                  pwRef.current!.value = portal.config.demoPassword ?? ''
                  pwRef.current!.focus()
                }}
              >
                Fill in
              </button>
            </div>
          )}
          {portal.config.demo && <p className="auth-note">Everyone in the demo is made up. It resets every hour.</p>}
        </div>
      </section>
    </main>
  )
}

export function ChangePassword({ portal, name, forced, onDone }: { portal: Portal; name: string; forced?: boolean; onDone?: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const form = (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const el = e.currentTarget
        const f = new FormData(el)
        if (f.get('next') !== f.get('again')) return setError('The two new passwords are not the same.')
        setBusy(true)
        const err = await portal.changePassword(String(f.get('current')), String(f.get('next')))
        setBusy(false)
        setError(err)
        if (!err) {
          el.reset()
          setDone(true)
          onDone?.()
        }
      }}
    >
      <Field label={forced ? 'Temporary password' : 'Current password'}>{(id) => <input id={id} name="current" type="password" autoComplete="current-password" required />}</Field>
      <Field label="New password" hint="At least 10 characters, with letters and at least one number or symbol.">
        {(id) => <input id={id} name="next" type="password" autoComplete="new-password" minLength={10} required />}
      </Field>
      <Field label="New password again">{(id) => <input id={id} name="again" type="password" autoComplete="new-password" minLength={10} required />}</Field>
      {error && (
        <p className="form-error" role="alert">
          <Icon name="alert" size={16} />
          {error}
        </p>
      )}
      {done && !forced && <p className="form-ok" role="status">Password changed. Your other devices are signed out.</p>}
      <Button type="submit" busy={busy}>
        {busy ? 'Saving…' : 'Save new password'}
      </Button>
    </form>
  )
  if (!forced) return form
  return (
    <main className="auth">
      <Side portal={portal} />
      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-icon">
            <Logo src={portal.config.brand.logo} name={portal.config.brand.name} size={64} />
          </div>
          <h2>Choose your password</h2>
          <p className="muted">Hi {name.split(' ')[0]}. You signed in with a temporary password. Choose your own to continue.</p>
          {form}
          <button className="link" onClick={portal.signOut}>
            Sign out
          </button>
        </div>
      </section>
    </main>
  )
}
