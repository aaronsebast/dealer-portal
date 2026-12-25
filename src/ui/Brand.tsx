import { motion } from 'motion/react'

/** The portal's own round mark: a betting chip on a white disc. */
export function AppIcon({ size = 36 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className="app-icon" aria-hidden="true">
      <circle cx="24" cy="24" r="24" className="ai-disc" />
      <circle cx="24" cy="24" r="14.5" className="ai-edge" strokeDasharray="5.7 5.7" />
      <circle cx="24" cy="24" r="9" className="ai-inner" />
      <path d="M21.3 19.6h3.6a2.6 2.6 0 0 1 0 5.2h-3.6v-5.2zm0 5.2v4" className="ai-mark" />
    </svg>
  )
}

/** The company's own logo when one is set on the server, otherwise the portal's mark. */
export function Logo({ src, name, size = 40 }: { src?: string | null; name: string; size?: number }) {
  return src ? <img className="brand-logo" src={src} alt={name} width={size} height={size} /> : <AppIcon size={size} />
}

export function Wordmark({ name, sub, logo }: { name: string; sub?: string; logo?: string | null }) {
  return (
    <span className="wordmark">
      <Logo src={logo} name={name} size={42} />
      <span>
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  )
}

export function Loading({ name, note, logo }: { name: string; note?: string; logo?: string | null }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <motion.div className="loading-icon" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}>
        <svg className="loading-ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" />
        </svg>
        <Logo src={logo} name={name} size={64} />
      </motion.div>
      <motion.p className="loading-name" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.5 }}>
        {name}
      </motion.p>
      <span className="loading-bar" aria-hidden="true">
        <i />
      </span>
      <p className="loading-note">{note ?? 'Getting your numbers ready'}</p>
    </div>
  )
}
