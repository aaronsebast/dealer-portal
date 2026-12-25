import { motion } from 'motion/react'
import { useState } from 'react'
import { t } from '../i18n.ts'
import { Icon } from './icons.tsx'
import { prepareLogo, useLogo } from './logo.ts'

/** The portal's own mark: a D for dealer, with a card cut out of it. `draw` deals the card in. */
export function PortalMark({ width = 38, draw }: { width?: number; draw?: boolean }) {
  return (
    <svg viewBox="0 0 51 48" width={width} height={(width * 48) / 51} className="portal-mark" aria-hidden="true">
      <motion.path d="M4 3h19c14.5 0 24 8.3 24 21s-9.5 21-24 21H4Z" initial={draw ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} />
      <motion.g initial={draw ? { opacity: 0, x: 26, y: -14, rotate: 38 } : false} animate={{ opacity: 1, x: 0, y: 0, rotate: 12 }} transition={{ delay: 0.25, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}>
        <rect x="15.5" y="12.5" width="16" height="23" rx="2.2" />
      </motion.g>
    </svg>
  )
}

export function Wordmark({ name, sub, logo }: { name: string; sub?: string; logo?: string | null }) {
  const pic = useLogo(logo)
  if (logo)
    return (
      <span className="wordmark has-logo">
        {pic ? <img src={pic.src} alt={name} className={pic.plate ? 'on-plate' : ''} /> : <span className="logo-space" />}
        {sub && <small>{sub}</small>}
      </span>
    )
  return (
    <span className="wordmark">
      <PortalMark />
      <span>
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  )
}

/** Picks a logo file, tidies it and hands it over. Shown only until there is a logo. */
export function LogoButton({ onPick, busy }: { onPick: (dataUrl: string) => void; busy?: boolean }) {
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <label className={`btn secondary${busy ? ' busy' : ''}`}>
        <Icon name="image" size={16} />
        <span>{t('Upload logo')}</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            setError(null)
            if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError(t('Use a PNG, JPG or WebP picture.'))
            if (file.size > 10_000_000) return setError(t('That picture is over 10 MB.'))
            try {
              onPick(await prepareLogo(file))
            } catch {
              setError(t('Use a PNG, JPG or WebP picture.'))
            }
          }}
        />
      </label>
      {error && (
        <p className="form-error" role="alert">
          <Icon name="alert" size={16} />
          {error}
        </p>
      )}
    </>
  )
}

/** First screen: the logo on black, and light passes over it once. */
export function Loading({ name, note, logo }: { name: string; note?: string; logo?: string | null }) {
  const pic = useLogo(logo)
  return (
    <div className={`loading${logo ? ' logo-mode' : ''}`} role="status" aria-live="polite">
      {logo ? (
        <motion.div className="loading-logo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.7 }}>
          {pic && <motion.img src={pic.src} alt={name} className={pic.plate ? 'on-plate' : ''} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.45 }} />}
          <motion.span className="loading-sheen" initial={{ x: '-120%' }} animate={{ x: '120%' }} transition={{ delay: 0.45, duration: 1.1, ease: 'easeInOut' }} aria-hidden="true" />
        </motion.div>
      ) : (
        <motion.div className="loading-mark" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
          <PortalMark width={92} draw />
          <b>{name}</b>
        </motion.div>
      )}
      <span className="loading-bar" aria-hidden="true">
        <i />
      </span>
      <p className="loading-note">{note ?? t('Loading performance data')}</p>
    </div>
  )
}
