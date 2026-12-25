import { animate, AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { initials } from '../../shared/metrics.ts'
import { t } from '../i18n.ts'
export { ago, dateText } from '../i18n.ts'
import { Icon, type IconName } from './icons.tsx'

export function Card({ title, action, children, className = '', id }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`card ${className}`} id={id} aria-label={typeof title === 'string' ? title : undefined}>
      {(title || action) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

export function Button({
  children,
  kind = 'primary',
  icon,
  busy,
  ...rest
}: { kind?: 'primary' | 'secondary' | 'ghost' | 'danger'; icon?: IconName; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={`btn ${kind}`} disabled={busy || rest.disabled} {...rest}>
      {icon && <Icon name={icon} size={17} />}
      <span>{children}</span>
    </button>
  )
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className={`field${error ? ' invalid' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && !error && <small>{hint}</small>}
      {error && <small className="error-text">{error}</small>}
    </div>
  )
}

export function Pill({ tone = 'neutral', children, icon }: { tone?: 'good' | 'bad' | 'warn' | 'neutral' | 'brass'; children: ReactNode; icon?: IconName }) {
  return (
    <span className={`pill ${tone}`}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </span>
  )
}

export function Avatar({ name, size = 36, me }: { name: string; size?: number; me?: boolean }) {
  return (
    <span className={`avatar${me ? ' me' : ''}`} style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {initials(name)}
    </span>
  )
}

export function Empty({ icon = 'grid', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={26} />
      <p className="empty-title">{title}</p>
      {children && <p>{children}</p>}
    </div>
  )
}

/** A number that rolls to its new value when it changes. */
export function Num({ value, format }: { value: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const last = useRef(value)
  const still = useReducedMotion()
  useEffect(() => {
    const show = (n: number) => {
      last.current = n
      if (ref.current) ref.current.textContent = format(n)
    }
    if (still || last.current === value) return show(value)
    const run = animate(last.current, value, { duration: 0.9, ease: [0.2, 0.7, 0.2, 1], onUpdate: show })
    return () => run.stop()
  }, [value, format, still])
  return <span ref={ref}>{format(last.current)}</span>
}

export function Delta({ value, digits = 2, suffix = '', better = 'higher' }: { value: number | null; digits?: number; suffix?: string; better?: 'higher' | 'lower' | 'none' }) {
  if (value === null || Math.abs(value) < 10 ** -digits / 2) return <span className="delta flat">{t('No change')}</span>
  const tone = better === 'none' ? 'even' : (better === 'higher') === value > 0 ? 'good' : 'bad'
  return (
    <span className={`delta ${tone}`}>
      <Icon name={value > 0 ? 'up' : 'down'} size={13} label={value > 0 ? t('Up') : t('Down')} />
      {Math.abs(value).toFixed(digits)}
      {suffix}
    </span>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size={16} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/** An on/off switch that saves as soon as it is pressed. */
export function Switch({ on, label, hint, onChange, disabled }: { on: boolean; label: string; hint?: string; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" disabled={disabled} onClick={() => onChange(!on)}>
      <span className="switch-text">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <span className="switch-track" aria-hidden="true">
        <motion.i layout transition={{ type: 'spring', stiffness: 600, damping: 36 }} />
      </span>
    </button>
  )
}

/** True for a moment after a value changes, so live updates catch the eye. */
export function useFlash(value: unknown): boolean {
  const last = useRef(value)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (Object.is(last.current, value)) return
    last.current = value
    setOn(true)
    const timer = setTimeout(() => setOn(false), 1600)
    return () => clearTimeout(timer)
  }, [value])
  return on
}

/** Modal dialog with focus trapping from the browser's own <dialog>. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog ref={ref} className={`modal${wide ? ' wide' : ''}`} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} aria-label={title}>
      <div className="modal-body">
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={() => ref.current?.close()} aria-label={t('Close')}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** Side panel. Slides in from the right, or up from the bottom on a phone. */
export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog ref={ref} className="drawer" onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()}>
      <div className="drawer-body">
        <header>
          <div className="drawer-title">{title}</div>
          <button className="icon-btn" onClick={() => ref.current?.close()} aria-label={t('Close')}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

interface Toast {
  id: string
  title: string
  body?: string
  tone: 'good' | 'bad' | 'neutral'
}
const ToastContext = createContext<(t: Omit<Toast, 'id'>) => void>(() => {})
export const useToast = () => useContext(ToastContext)

export function Toasts({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([])
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Math.random().toString(36).slice(2)
    setList((l) => [...l.slice(-2), { ...t, id }])
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 5200)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        <AnimatePresence>
          {list.map((t) => (
            <motion.div key={t.id} className={`toast ${t.tone}`} layout initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 24 }}>
              <i aria-hidden="true" />
              <div>
                <b>{t.title}</b>
                {t.body && <p>{t.body}</p>}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export function useNow(every = 1000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(t)
  }, [every])
  return now
}


export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard?.writeText(text).then(
    () => true,
    () => false,
  ) ?? Promise.resolve(false)
}

/** Sortable table header cell. */
export function SortHead<K extends string>({ k, label, sort, setSort, align = 'right', first }: { k: K; label: string; sort: { key: K; desc: boolean }; setSort: (s: { key: K; desc: boolean }) => void; align?: 'left' | 'right'; first?: boolean }) {
  const active = sort.key === k
  return (
    <th scope="col" aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined} className={`${align}${first ? ' name' : ''}`}>
      <button onClick={() => setSort({ key: k, desc: active ? !sort.desc : align === 'right' })}>
        {label}
        <span className="sort-mark" aria-hidden="true">{active ? (sort.desc ? '↓' : '↑') : ''}</span>
      </button>
    </th>
  )
}

/** Says plainly that something is built in but switched off. */
export function Locked({ text }: { text: string }) {
  return (
    <p className="locked">
      <Icon name="lock" size={16} />
      <span>{text}</span>
    </p>
  )
}
