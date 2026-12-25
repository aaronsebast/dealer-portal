import { motion } from 'motion/react'
import { t } from '../i18n.ts'

/** The portal's own round mark: a betting chip on a white disc. Shown until a company logo is uploaded. */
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

/**
 * The company logo sits on a plate of its own background colour, so a logo
 * drawn on black never shows a hard edge against the purple sidebar.
 */
export function LogoPlate({ src, name, height = 48 }: { src: string; name: string; height?: number }) {
  return (
    <span className="logo-plate" style={{ height }}>
      <img src={src} alt={name} />
    </span>
  )
}

export function Wordmark({ name, sub, logo }: { name: string; sub?: string; logo?: string | null }) {
  if (logo)
    return (
      <span className="wordmark has-logo">
        <LogoPlate src={logo} name={name} height={78} />
        {sub && <small>{sub}</small>}
      </span>
    )
  return (
    <span className="wordmark">
      <AppIcon size={42} />
      <span>
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  )
}

/** First screen. With a company logo it is black like the logo, and the logo lights up. */
export function Loading({ name, note, logo }: { name: string; note?: string; logo?: string | null }) {
  if (logo)
    return (
      <div className="loading logo-mode" role="status" aria-live="polite">
        <motion.div className="loading-logo" initial={{ opacity: 0, scale: 0.94, filter: 'brightness(0.4)' }} animate={{ opacity: 1, scale: 1, filter: 'brightness(1)' }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}>
          <img src={logo} alt={name} />
          <motion.span className="loading-sheen" initial={{ x: '-120%' }} animate={{ x: '120%' }} transition={{ delay: 0.5, duration: 1.1, ease: 'easeInOut' }} aria-hidden="true" />
        </motion.div>
        <span className="loading-bar" aria-hidden="true">
          <i />
        </span>
        <p className="loading-note">{note ?? t('Getting your numbers ready')}</p>
      </div>
    )
  return (
    <div className="loading" role="status" aria-live="polite">
      <motion.div className="loading-icon" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}>
        <svg className="loading-ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" />
        </svg>
        <AppIcon size={64} />
      </motion.div>
      <motion.p className="loading-name" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.5 }}>
        {name}
      </motion.p>
      <span className="loading-bar" aria-hidden="true">
        <i />
      </span>
      <p className="loading-note">{note ?? t('Getting your numbers ready')}</p>
    </div>
  )
}
