import { motion } from 'motion/react'
import { useState } from 'react'
import type { Role } from '../../shared/types.ts'
import type { Portal } from '../portal.ts'
import { Emblem } from '../ui/Brand.tsx'
import { Icon, type IconName } from '../ui/icons.tsx'
import { Button, Field } from '../ui/kit.tsx'

const ROLE_INFO: Record<Role, { icon: IconName; text: string }> = {
  dealer: { icon: 'user', text: 'Own dashboard, evaluations, lucky points and the top 10' },
  tm: { icon: 'users', text: 'Team overview and every dealer’s full stats' },
  om: { icon: 'sliders', text: 'Everything, plus people, rules, lucky points and sync' },
}

function BrandPanel({ portal }: { portal: Portal }) {
  return (
    <aside className="auth-brand">
      <div className="auth-brand-inner">
        <Emblem size={84} animate />
        <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9, duration: 0.7 }}>
          {portal.config.brand.name}
        </motion.h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2, duration: 0.7 }}>
          Your score, rank and evaluations, brought in from the studio sheets every minute.
        </motion.p>
      </div>
      <ul className="auth-points">
        <li>
          <Icon name="bolt" size={16} />
          Live from Google Sheets
        </li>
        <li>
          <Icon name="key" size={16} />
          Personal sign-in for every dealer
        </li>
        <li>
          <Icon name="trophy" size={16} />
          Top 10 ranking you can learn from
        </li>
      </ul>
    </aside>
  )
}

export function Login({ portal }: { portal: Portal }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, go: () => Promise<string | null>) => {
    setBusy(key)
    setError(await go())
    setBusy(null)
  }
  return (
    <main className="auth">
      <BrandPanel portal={portal} />
      <section className="auth-panel">
        <motion.div className="auth-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}>
          <h2>Sign in</h2>
          <p className="muted">Use the ID on your sheet, like GP-27, and your own password.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void run('form', () => portal.signIn(String(f.get('id')), String(f.get('password'))))
            }}
          >
            <Field label="ID">{(id) => <input id={id} name="id" autoComplete="username" autoCapitalize="characters" spellCheck={false} required />}</Field>
            <Field label="Password">{(id) => <input id={id} name="password" type="password" autoComplete="current-password" required />}</Field>
            {error && (
              <p className="form-error" role="alert">
                <Icon name="alert" size={16} />
                {error}
              </p>
            )}
            <Button type="submit" busy={busy === 'form'}>
              {busy === 'form' ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
          <p className="muted small">Forgot your password? An operations manager can give you a new one.</p>
          {portal.config.demo && (
            <div className="demo-box">
              <h3>Demo accounts</h3>
              <p className="muted small">
                Everyone in the demo is made up. Password for each: <code>{portal.config.demoPassword}</code>
              </p>
              <ul>
                {portal.config.logins.map((l) => (
                  <li key={l.role}>
                    <button onClick={() => run(l.role, () => portal.signInDemo(l.role))} disabled={busy !== null}>
                      <Icon name={ROLE_INFO[l.role].icon} size={20} />
                      <span>
                        <b>
                          {l.label} <code>{l.id}</code>
                        </b>
                        <small>{ROLE_INFO[l.role].text}</small>
                      </span>
                      <Icon name="chevron" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </motion.div>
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
      <Field label="New password" hint="At least 10 characters, mixing letters with numbers or symbols.">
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
      <BrandPanel portal={portal} />
      <section className="auth-panel">
        <div className="auth-card">
          <h2>Choose your password</h2>
          <p className="muted">Welcome, {name}. You signed in with a temporary password. Choose your own before you continue.</p>
          {form}
          <button className="link" onClick={portal.signOut}>
            Sign out
          </button>
        </div>
      </section>
    </main>
  )
}
