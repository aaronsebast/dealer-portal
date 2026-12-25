import { motion } from 'motion/react'
import { useId } from 'react'
import { LANGS, t, useLang } from '../i18n.ts'
import { Icon } from './icons.tsx'

/** EN, LV, RU. Changes every word on the page at once and is remembered on this device. */
export function LangSwitch({ compact }: { compact?: boolean }) {
  const [lang, setLang] = useLang()
  const id = useId()
  return (
    <div className={`lang${compact ? ' compact' : ''}`} role="radiogroup" aria-label={t('Language')}>
      <Icon name="globe" size={16} />
      {LANGS.map((l) => (
        <button key={l.id} role="radio" aria-checked={l.id === lang} title={l.name} lang={l.id} onClick={() => setLang(l.id)}>
          {l.id === lang && <motion.span layoutId={`lang-${id}`} className="lang-pill" transition={{ type: 'spring', stiffness: 480, damping: 36 }} />}
          <span>{l.short}</span>
        </button>
      ))}
    </div>
  )
}
