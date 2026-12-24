import { useEffect, useState } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'portal-theme'

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

/** "System" follows the device, or the host page's own theme when it sets one. */
function resolve(pref: ThemePref): 'light' | 'dark' {
  if (pref !== 'system') return pref
  const host = document.documentElement.dataset.theme
  if (host === 'dark' || host === 'light') return host
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(read)
  useEffect(() => {
    const apply = () => {
      const mode = resolve(pref)
      document.documentElement.dataset.mode = mode
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', mode === 'dark' ? '#08100d' : '#0f2a22')
    }
    apply()
    const media = matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', apply)
    const observer = new MutationObserver(apply)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      media.removeEventListener('change', apply)
      observer.disconnect()
    }
  }, [pref])
  const set = (p: ThemePref) => {
    setPref(p)
    try {
      localStorage.setItem(KEY, p)
    } catch {
      // Private browsing: the choice lasts for this visit only.
    }
  }
  return [pref, set] as const
}
