import { useEffect, useState } from 'react'
import { onTarget } from '../../shared/metrics.ts'
import type { Mirror, MirrorTab, ResultKey, Settings, View } from '../../shared/types.ts'
import { ago, t } from '../i18n.ts'
import type { Portal } from '../portal.ts'
import { Icon } from '../ui/icons.tsx'
import { Empty } from '../ui/kit.tsx'

const HEAD: Record<string, ResultKey> = { 'bj pod': 'bjPod', 'ba pod': 'baPod', 'wheel acc': 'wheel', 'wheel accuracy': 'wheel' }

/** Green or red for a cell of the Results tab, by the same targets as everywhere else. */
function toneOf(tab: MirrorTab, settings: Settings): (r: number, c: number) => string {
  if (!/^results$/i.test(tab.name)) return () => ''
  const head = tab.rows.findIndex((r) => r.some((c) => typeof c === 'string' && /^month:?$/i.test(c.trim())))
  if (head < 0) return () => ''
  const keys = tab.rows[head]!.map((c) => (typeof c === 'string' ? HEAD[c.toLowerCase().replace(/[^a-z ]/g, '').trim()] : undefined))
  return (r, c) => {
    const key = keys[c]
    const text = tab.rows[r]?.[c]
    if (r <= head || !key || typeof text !== 'string' || !text) return ''
    const n = Number(text.replace('%', '').replace(',', '.'))
    const ok = Number.isFinite(n) ? onTarget(key, key === 'wheel' && (text.includes('%') || n > 1.5) ? n / 100 : n, settings) : null
    return ok === null ? '' : ok ? 'good' : 'bad'
  }
}

function Grid({ tab, settings }: { tab: MirrorTab; settings: Settings }) {
  const covered = new Set<string>()
  const span = new Map<string, [number, number]>()
  for (const [r, c, h, w] of tab.merges) {
    span.set(`${r},${c}`, [h, w])
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (y !== r || x !== c) covered.add(`${y},${x}`)
  }
  const red = new Set(tab.red)
  const tone = toneOf(tab, settings)
  const results = /^results$/i.test(tab.name)
  return (
    <div className="gs-scroll" tabIndex={0} role="region" aria-label={tab.name}>
      <table className={`gs${results ? ' gs-results' : ''}`}>
        <thead>
          <tr>
            <th aria-hidden="true" />
            {tab.cols.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tab.rows.map((row, r) => {
            const heading = results ? row.some((x) => typeof x === 'string' && /^month:?$/i.test(x.trim())) : row.some((x) => typeof x === 'string' && /^\d+\s*%$/.test(x))
            return (
              <tr key={r} className={heading ? 'gs-head' : ''}>
                <th scope="row">{tab.nums[r]}</th>
                {row.map((v, c) => {
                  const k = `${r},${c}`
                  if (covered.has(k)) return null
                  const [h, w] = span.get(k) ?? [1, 1]
                  return (
                    <td key={c} rowSpan={h > 1 ? h : undefined} colSpan={w > 1 ? w : undefined} className={`${red.has(k) ? 'gs-red ' : ''}${tone(r, c)}${typeof v === 'string' && v.length > 60 ? ' gs-long' : ''}`}>
                      {typeof v === 'boolean' ? (
                        <span className={`tick${v ? ' on' : ''}`} role="img" aria-label={v ? t('Ticked') : t('Not ticked')}>
                          {v && <Icon name="check" size={13} />}
                        </span>
                      ) : (
                        v
                      )}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The dealer's own Google Sheet, every tab and column, as the portal last read it. It follows each change by itself. */
export function SheetPage({ dealerId, view, portal, now }: { dealerId: string; view: View; portal: Portal; now: number }) {
  const [data, setData] = useState<{ sheet?: Mirror; error?: string } | null>(null)
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    void portal.mirror(dealerId).then((r) => !gone && setData((old) => (r.error && old?.sheet ? old : r)))
    return () => {
      gone = true
    }
  }, [dealerId, view.updatedAt])
  const sheet = data?.sheet
  if (!data) return <p className="muted">{t('Opening the sheet…')}</p>
  if (!sheet?.tabs.length) return <Empty icon="table" title={t(data.error ?? 'Nothing to show yet')} />
  const tab = sheet.tabs.find((x) => x.name === name) ?? sheet.tabs[0]!
  return (
    <section className="sheet-page">
      <p className="sheet-note">
        <Icon name="lock" size={14} />
        {t('Read only.')} {t('Checked {ago}', { ago: ago(Math.max(sheet.at, view.syncedAt ?? 0), now) })}
      </p>
      <div className="sheet-frame">
        {tab.rows.length ? <Grid tab={tab} settings={view.settings} /> : <Empty icon="table" title={t('This tab is empty')} />}
        <div className="gs-tabs" role="tablist" aria-label={t('Tabs')}>
          {sheet.tabs.map((x) => (
            <button key={x.name} role="tab" aria-selected={x === tab} onClick={() => setName(x.name)}>
              {x.name}
              {x.hidden && <Icon name="eyeOff" size={13} label={t('Hidden in Google Sheets')} />}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
