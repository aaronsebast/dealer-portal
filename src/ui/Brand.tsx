import { motion } from 'motion/react'
import { t } from '../i18n.ts'
import { Logo } from './Logo.tsx'

/** The logo with a small line under it saying which part of the portal this is. */
export function Wordmark({ sub, animate }: { sub?: string; animate?: 'intro' | 'idle' }) {
  return (
    <span className="wordmark">
      <Logo motion={animate} />
      {sub && <small>{sub}</small>}
    </span>
  )
}

/** First screen: the marquee switches on, then a gold line fills while the data arrives. */
export function Loading({ note }: { note?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <Logo motion="intro" className="loading-logo" />
      <motion.div className="loading-foot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.1, duration: 0.4 }}>
        <span className="loading-bar" aria-hidden="true">
          <i />
        </span>
        <p className="loading-note">{note ?? t('Preparing your dashboard')}</p>
      </motion.div>
    </div>
  )
}
