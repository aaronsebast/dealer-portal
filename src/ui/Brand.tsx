import { motion } from 'motion/react'
import { useState } from 'react'
import { t } from '../i18n.ts'
import { Icon } from './icons.tsx'
import { prepareLogo } from './logo.ts'

/** The portal's own mark, shown until a company logo is added. */
export function AppIcon({ size = 34 }: { size?: number }) {
  return (
    <svg viewBox="0 0 34 34" width={size} height={size} className="app-icon" aria-hidden="true">
      <rect x=".5" y=".5" width="33" height="33" rx="5" className="ai-box" />
      <path d="M9.5 24v-5M17 24V14M24.5 24V9" className="ai-bars" />
    </svg>
  )
}

/** The company logo on a plate of its own background colour, so no edge ever shows around it. */
export function LogoPlate({ src, name, height = 48 }: { src: string; name: string; height?: number }) {
  return (
    <span className="logo-plate">
      <img src={src} alt={name} style={{ height }} />
    </span>
  )
}

export function Wordmark({ name, sub, logo }: { name: string; sub?: string; logo?: string | null }) {
  if (logo)
    return (
      <span className="wordmark has-logo">
        <img src={logo} alt={name} />
        {sub && <small>{sub}</small>}
      </span>
    )
  return (
    <span className="wordmark">
      <AppIcon />
      <span>
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  )
}

/** Picks a logo file, tidies it and hands it over. */
export function LogoButton({ has, onPick, busy }: { has: boolean; onPick: (dataUrl: string) => void; busy?: boolean }) {
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <label className={`btn secondary${busy ? ' busy' : ''}`}>
        <Icon name="image" size={16} />
        <span>{has ? t('Replace logo') : t('Upload logo')}</span>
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

/** First screen. With a company logo it takes the logo's own background, and light passes over the logo once. */
export function Loading({ name, note, logo }: { name: string; note?: string; logo?: string | null }) {
  return (
    <div className={`loading${logo ? ' logo-mode' : ''}`} role="status" aria-live="polite">
      {logo ? (
        <motion.div className="loading-logo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.7 }}>
          <img src={logo} alt={name} />
          <motion.span className="loading-sheen" initial={{ x: '-120%' }} animate={{ x: '120%' }} transition={{ delay: 0.45, duration: 1.1, ease: 'easeInOut' }} aria-hidden="true" />
        </motion.div>
      ) : (
        <motion.div className="loading-mark" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
          <AppIcon size={44} />
          <b>{name}</b>
        </motion.div>
      )}
      <span className="loading-bar" aria-hidden="true">
        <i />
      </span>
      <p className="loading-note">{note ?? t('Getting your numbers ready')}</p>
    </div>
  )
}
