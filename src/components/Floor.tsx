import { useEffect, useRef, useState } from 'react'
import { formatValue, METRICS, METRIC_KEYS } from '../../shared/score.ts'
import type { DealerDetail, MetricKey, PitView } from '../../shared/types.ts'
import { Chip } from './Chip.tsx'
import { Feed } from './Feed.tsx'
import { MistakeLog, StatLayout } from './Layout.tsx'

type SortKey = MetricKey | 'rank' | 'name' | 'level' | 'score'
const SHORT: Record<MetricKey, string> = { hours: 'Hours', bjPod: 'BJ POD', bacPod: 'Bac POD', wheel: 'Wheel', evaluation: 'Eval.', mistakes: 'Mistakes' }

const read = (d: DealerDetail, key: SortKey): string | number | null =>
  key === 'rank' || key === 'name' || key === 'level' || key === 'score' ? d[key] : (d.metrics.find((m) => m.key === key)?.value ?? null)

function Detail({ dealer, onClose }: { dealer: DealerDetail; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} aria-label={dealer.name}>
      <div className="sheet">
        <header>
          <Chip level={dealer.level} size={52} />
          <div><h2>{dealer.name}</h2><p>Rank {dealer.rank}, final score {dealer.score}</p></div>
          <button onClick={() => ref.current?.close()}>Close</button>
        </header>
        <StatLayout dealer={dealer} />
        <section className="paper"><h2>Mistakes</h2><MistakeLog dealer={dealer} /></section>
      </div>
    </dialog>
  )
}

export function Floor({ view, now }: { view: PitView; now: number }) {
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'rank', down: false })
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const keys = METRIC_KEYS.filter((k) => view.rules.some((r) => r.key === k))
  const rows = view.dealers
    .filter((d) => d.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      const x = read(a, sort.key)
      const y = read(b, sort.key)
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
      const order = typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y)
      return sort.down ? -order : order
    })
  const current = view.dealers.find((d) => d.key === open)
  const head = (key: SortKey, label: string) => (
    <th key={key} aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : undefined} className={key === 'name' ? 'name' : ''}>
      <button onClick={() => setSort((s) => ({ key, down: s.key === key ? !s.down : !['rank', 'name', 'mistakes'].includes(key) }))}>
        {label}{sort.key === key && (sort.down ? ' ▼' : ' ▲')}
      </button>
    </th>
  )
  return (
    <main className="page floor">
      <header className="page-head">
        <h1>Dealer floor</h1>
        <p>{view.period}. Edit the Google Sheet and this page follows. Pick a dealer to see the details.</p>
      </header>
      {view.problems.length > 0 && (
        <section className="paper problems">
          <h2>{view.problems.length} {view.problems.length === 1 ? 'thing' : 'things'} to fix in the sheet</h2>
          <ul>{view.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      )}
      <section className="paper table-paper">
        <label>Find a dealer <input id="find" type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <div className="scroll">
          <table>
            <thead><tr>{head('name', 'Dealer')}{head('rank', 'Rank')}{head('score', 'Score')}{head('level', 'Level')}{keys.map((k) => head(k, SHORT[k]))}</tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.key}>
                  <th scope="row" className="name"><button onClick={() => setOpen(d.key)}>{d.name}</button></th>
                  <td>{d.rank}</td>
                  <td><b>{d.score.toFixed(1)}</b></td>
                  <td>{d.level ?? '–'}</td>
                  {keys.map((k) => {
                    const value = d.metrics.find((m) => m.key === k)?.value ?? null
                    return <td key={k} title={METRICS[k].label}>{value === null ? '–' : formatValue(k, value)}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="empty">No dealer matches “{query}”.</p>}
        </div>
      </section>
      <section className="paper"><h2>Latest updates</h2><Feed events={view.events.slice(0, 12)} now={now} names /></section>
      {current && <Detail dealer={current} onClose={() => setOpen(null)} />}
    </main>
  )
}
