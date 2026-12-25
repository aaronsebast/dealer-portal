import { useSyncExternalStore } from 'react'
import { monthName } from '../shared/metrics.ts'
import type { MonthKey } from '../shared/types.ts'
import { LV, RU } from './i18n-words.ts'

export type Lang = 'en' | 'lv' | 'ru'
export const LANGS: { id: Lang; short: string; name: string }[] = [
  { id: 'en', short: 'EN', name: 'English' },
  { id: 'lv', short: 'LV', name: 'Latviešu' },
  { id: 'ru', short: 'RU', name: 'Русский' },
]

const KEY = 'portal-lang'
const DICT: Record<Lang, Record<string, string>> = { en: {}, lv: LV, ru: RU }

function first(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'lv' || saved === 'ru') return saved
  } catch {
    // No storage: fall through to the browser language.
  }
  const nav = (navigator.language || 'en').slice(0, 2)
  return nav === 'lv' || nav === 'ru' ? nav : 'en'
}

let current: Lang = typeof window === 'undefined' ? 'en' : first()
const listeners = new Set<() => void>()
if (typeof document !== 'undefined') document.documentElement.lang = current

export function setLang(lang: Lang) {
  if (lang === current) return
  current = lang
  document.documentElement.lang = lang
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    // The choice lasts until the page reloads.
  }
  listeners.forEach((l) => l())
}

export const getLang = () => current

export function useLang(): [Lang, (l: Lang) => void] {
  const lang = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
    () => 'en' as Lang,
  )
  return [lang, setLang]
}

/**
 * Text in the reader's language. The English text is the key, so anything
 * not yet translated still reads well. {name} placeholders are filled from vars.
 */
export function t(text: string, vars?: Record<string, string | number | null | undefined>): string {
  const out = DICT[current][text] ?? text
  // Latvian and Russian write months in lower case inside a sentence.
  if (vars?.month && current !== 'en') vars = { ...vars, month: String(vars.month).replace(/^\p{L}/u, (c) => (out.startsWith('{month}') ? c : c.toLowerCase())) }
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k]))) : out
}

/** Picks the right plural form. Russian needs three, Latvian two (with 1, 21, 31… singular). */
export function plural(n: number, forms: { en: [string, string]; lv: [string, string]; ru: [string, string, string] }): string {
  const a = Math.abs(n)
  let word: string
  if (current === 'ru') {
    const [one, few, many] = forms.ru
    word = a % 10 === 1 && a % 100 !== 11 ? one : a % 10 >= 2 && a % 10 <= 4 && (a % 100 < 12 || a % 100 > 14) ? few : many
  } else if (current === 'lv') word = a % 10 === 1 && a % 100 !== 11 ? forms.lv[0] : forms.lv[1]
  else word = a === 1 ? forms.en[0] : forms.en[1]
  return word.replace('{n}', String(n))
}

export const month = (key: MonthKey, short = false) => monthName(key, short, current)

const LOCALE: Record<Lang, string> = { en: 'en-GB', lv: 'lv-LV', ru: 'ru-RU' }
export const locale = () => LOCALE[current]

export function dateText(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE[current], { day: 'numeric', month: 'short', year: 'numeric' })
}

export function timeText(at: number): string {
  return new Date(at).toLocaleString(LOCALE[current], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** "2 min ago" in the reader's language. */
export function ago(at: number | null, now: number): string {
  if (!at) return t('never')
  const s = Math.max(0, Math.round((now - at) / 1000))
  const rtf = new Intl.RelativeTimeFormat(LOCALE[current], { numeric: 'auto', style: 'short' })
  if (s < 10) return t('just now')
  if (s < 60) return rtf.format(-s, 'second')
  if (s < 3600) return rtf.format(-Math.floor(s / 60), 'minute')
  if (s < 86400) return rtf.format(-Math.floor(s / 3600), 'hour')
  return rtf.format(-Math.floor(s / 86400), 'day')
}

/** Headings of the evaluation form, which are always English in the sheet. Unknown ones stay as written. */
export function sheetWord(text: string): string {
  if (current === 'en') return text
  const key = text.trim().toLowerCase()
  return (forms[current] ??= new Map(Object.entries(DICT[current]).map(([k, v]) => [k.toLowerCase(), v]))).get(key) ?? text
}
const forms: Partial<Record<Lang, Map<string, string>>> = {}

/** Stat names, short and long, in the reader's language. */
export const STAT: Record<string, () => string> = {
  finalScore: () => t('Final score'),
  bjPod: () => t('Blackjack POD'),
  baPod: () => t('Baccarat POD'),
  wheel: () => t('Wheel accuracy'),
  mistakes: () => t('Mistakes'),
  totalMistakes: () => t('Total mistakes'),
  evaluation: () => t('Evaluation'),
  hours: () => t('Table hours'),
}
export const STAT_SHORT: Record<string, () => string> = {
  finalScore: () => t('Final score'),
  bjPod: () => t('BJ POD'),
  baPod: () => t('BA POD'),
  wheel: () => t('Wheel'),
  mistakes: () => t('Mistakes'),
  totalMistakes: () => t('Total mistakes'),
  evaluation: () => t('Evaluation'),
  hours: () => t('Hours'),
}
