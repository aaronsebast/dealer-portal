import { luckyFor, METRICS, onTarget, TARGET_KEYS } from '../../shared/metrics.ts'
import type { DealerView, MonthKey } from '../../shared/types.ts'
import { sheetWord, STAT, t } from '../i18n.ts'
import { Icon } from './icons.tsx'

interface Line {
  tone: 'bad' | 'good' | 'plain'
  text: string
  href: string
}

/** What a good team manager would point at first: the gap to each missed target, a warning, the next mistake to clear. */
function linesFor(view: DealerView, month: MonthKey): Line[] {
  const r = view.profile.results.find((x) => x.month === month)
  if (!r) return []
  const out: Line[] = []
  const measured = TARGET_KEYS.filter((k) => onTarget(k, r[k], view.settings) !== null)
  for (const k of measured) {
    if (onTarget(k, r[k], view.settings)) continue
    const gap = Math.abs(r[k]! - view.settings.targets[k].value) * (k === 'wheel' ? 100 : 1)
    const n = `${Math.max(gap, k === 'wheel' ? 0.1 : 0.01).toFixed(k === 'wheel' ? 1 : 2)}${k === 'wheel' ? '%' : ''}`
    const vars = { stat: STAT[k]!(), n }
    out.push({ tone: 'bad', href: `#stat-${k}`, text: METRICS[k].better === 'lower' ? t('{stat}: bring it down by {n} to reach the target.', vars) : t('{stat}: bring it up by {n} to reach the target.', vars) })
  }
  if (measured.length && !out.length) out.push({ tone: 'good', href: '#stat-bjPod', text: t('Every POD and wheel target is met this month.') })
  if (!view.hidden.includes('evaluations')) {
    const flag = view.profile.evaluations.find((e) => e.month === month)?.sections.flatMap((s) => s.items.filter((i) => i.flag))[0]
    if (flag) out.push({ tone: 'bad', href: '#evaluations', text: t('Marked in your evaluation: {item}.', { item: sheetWord(flag.name) }) })
  }
  if (!view.hidden.includes('lucky') && (r.totalMistakes ?? 0) > 0) {
    const { toNext } = luckyFor(view.profile.lucky, month, view.settings.luckyPerMistake)
    out.push({ tone: 'plain', href: '#lucky', text: t('Lucky points still needed to clear one more mistake: {n}.', { n: toNext }) })
  }
  return out.slice(0, 3)
}

export function Focus({ view, month }: { view: DealerView; month: MonthKey }) {
  const lines = linesFor(view, month)
  if (!lines.length) return null
  return (
    <section className="focus span-all">
      <h2>{t('Focus this month')}</h2>
      <ul>
        {lines.map((l) => (
          <li key={l.text} className={l.tone}>
            <a href={l.href}>
              <span>{l.text}</span>
              <Icon name="chevron" size={15} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
