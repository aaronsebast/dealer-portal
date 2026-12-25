import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { Role } from '../../shared/types.ts'
import type { Portal } from '../portal.ts'
import { t } from '../i18n.ts'
import { AppIcon, LogoPlate } from '../ui/Brand.tsx'
import { LangSwitch } from '../ui/LangSwitch.tsx'
import { Icon } from '../ui/icons.tsx'
import { Button, Field } from '../ui/kit.tsx'

const ROLES: { role: Role; tab: () => string; title: () => string; text: () => string }[] = [
  { role: 'dealer', tab: () => t('Dealer'), title: () => t('Welcome back'), text: () => t('Your score, rank, POD, evaluations and lucky points for the month.') },
  { role: 'tm', tab: () => t('Team manager'), title: () => t('Team managers'), text: () => t('Your team at a glance, and every dealer’s full stats.') },
  { role: 'om', tab: () => t('Operations'), title: () => t('Operations managers'), text: () => t('People, rules, notices, agents and reports, all in one place.') },
]

function BrandMark({ portal, big }: { portal: Portal; big?: boolean }) {
  const logo = portal.config.brand.logo
  return logo ? <LogoPlate src={logo} name={portal.config.brand.name} height={big ? 84 : 58} /> : <AppIcon size={big ? 64 : 44} />
}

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
          <b>{t('Studio ranking')}</b>
          <small>{t('Updated from the sheets every minute')}</small>
        </div>
        <span className="preview-live">
          <i />
          {t('Live')}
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
        <BrandMark portal={portal} />
        {!portal.config.brand.logo && (
          <span>
            <b>{portal.config.brand.name}</b>
            <small>{t(portal.config.brand.tagline)}</small>
          </span>
        )}
      </div>
      <div className="auth-copy">
        <h1>{t('Your stats, rank and evaluations, always up to date.')}</h1>
        <p>{t('Sign in as a dealer, team manager or operations manager. Everyone sees only what belongs to them.')}</p>
      </div>
      <Preview />
      <p className="auth-foot">{t('Numbers come from the studio’s Google Sheets.')}</p>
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
        <div className="auth-lang">
          <LangSwitch />
        </div>
        <div className="auth-card">
          <div className="auth-icon">
            <BrandMark portal={portal} big />
          </div>
          <div className="role-tabs" role="tablist" aria-label={t('I am signing in as')}>
            {ROLES.map((r) => (
              <button key={r.role} role="tab" aria-selected={r.role === role} onClick={() => setRole(r.role)}>
                {r.role === role && <motion.span layoutId="role-pill" className="role-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                <span>{r.tab()}</span>
              </button>
            ))}
          </div>
          <h2>{info.title()}</h2>
          <p className="muted">{info.text()}</p>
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
            <Field label={role === 'dealer' ? t('Dealer ID') : t('Staff ID')} hint={role === 'dealer' ? t('As on your sheet, like GP-27') : undefined}>
              {(id) => <input ref={idRef} id={id} name="id" autoComplete="username" autoCapitalize="characters" spellCheck={false} required />}
            </Field>
            <Field label={t('Password')}>
              {(id) => (
                <div className="pw">
                  <input ref={pwRef} id={id} name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required />
                  <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? t('Hide password') : t('Show password')} aria-pressed={show}>
                    <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
                  </button>
                </div>
              )}
            </Field>
            {error && (
              <p className="form-error" role="alert">
                <Icon name="alert" size={16} />
                {t(error)}
              </p>
            )}
            <Button type="submit" busy={busy} className="btn primary wide">
              {busy ? t('Signing in…') : t('Sign in')}
            </Button>
          </motion.form>
          <p className="auth-help">{t('Forgot your password? An operations manager can reset it for you.')}</p>
          {demo && (
            <div className="demo-box">
              <div>
                <b>{t('Demo account')}</b>
                <p>
                  {t('ID')}{' '}<code>{demo.id}</code>{' '}{t('Password')}{' '}<code>{portal.config.demoPassword}</code>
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
                {t('Fill in')}
              </button>
            </div>
          )}
          {portal.config.demo && <p className="auth-note">{t('Everyone in the demo is made up. It resets every hour.')}</p>}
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
      <Field label={forced ? t('Temporary password') : t('Current password')}>{(id) => <input id={id} name="current" type="password" autoComplete="current-password" required />}</Field>
      <Field label={t('New password')} hint={t('At least 10 characters, with letters and at least one number or symbol.')}>
        {(id) => <input id={id} name="next" type="password" autoComplete="new-password" minLength={10} required />}
      </Field>
      <Field label={t('New password again')}>{(id) => <input id={id} name="again" type="password" autoComplete="new-password" minLength={10} required />}</Field>
      {error && (
        <p className="form-error" role="alert">
          <Icon name="alert" size={16} />
          {t(error)}
        </p>
      )}
      {done && !forced && <p className="form-ok" role="status">{t('Password changed. Your other devices are signed out.')}</p>}
      <Button type="submit" busy={busy}>
        {busy ? t('Saving…') : t('Save new password')}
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
            <BrandMark portal={portal} big />
          </div>
          <h2>{t('Choose your password')}</h2>
          <p className="muted">{t('Hi {name}. You signed in with a temporary password. Choose your own to continue.', { name: name.split(' ')[0] })}</p>
          {form}
          <button className="link" onClick={portal.signOut}>
            {t('Sign out')}
          </button>
        </div>
      </section>
    </main>
  )
}
