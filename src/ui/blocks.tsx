import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { afterLucky, improvement, luckyFor, METRICS, monthName, onTarget, previousMonth, show, TARGET_KEYS, targetText } from '../../shared/metrics.ts'
import type { Announcement, Board, BoardRow, Evaluation, FeedEvent, MonthKey, MonthResult, Profile, ResultKey, Settings, TargetKey } from '../../shared/types.ts'
import { insightsFor, rowFor } from '../insights.ts'
import { Bars, Gauge, LineChart, Ring, type Series } from './charts.tsx'
import { Icon } from './icons.tsx'
import { ago, Avatar, Card, dateText, Delta, Drawer, Empty, Num, Pill, Segmented } from './kit.tsx'

const RANGE: Record<TargetKey, (t: number) => [number, number]> = {
  bjPod: (t) => [t * 0.84, t * 1.2],
  baPod: (t) => [t * 0.86, t * 1.14],
  wheel: () => [0, 1],
}

const fmt2 = (n: number) => n.toFixed(2)

export function ScoreHero({ profile, month, months, boards, label }: { profile: Profile; month: MonthKey; months: MonthKey[]; boards: Record<MonthKey, Board>; label?: string }) {
  const r = profile.results.find((x) => x.month === month)
  const prevKey = previousMonth(months, month)
  const prev = prevKey ? profile.results.find((x) => x.month === prevKey) : undefined
  const board = boards[month]
  const me = rowFor(board, profile.person.id)
  const before = prevKey ? rowFor(boards[prevKey], profile.person.id) : null
  const ranked = board?.ranked ?? 0
  const moved = me && before ? before.rank - me.rank : null
  const cut = board?.rows.find((x) => x.rank <= 10 && board.rows.filter((y) => y.rank <= 10).at(-1)?.id === x.id)?.result.finalScore ?? null
  const ahead = me ? [...(board?.rows ?? [])].reverse().find((x) => x.rank < me.rank) ?? null : null
  const recent = [...months].sort().filter((m) => m <= month).slice(-6)
  const values = recent.map((m) => profile.results.find((x) => x.month === m)?.finalScore ?? null)
  const top = Math.max(1, ...values.map((v) => v ?? 0))
  return (
    <section className="hero" aria-label="Final score and rank">
      <svg className="hero-art" viewBox="0 0 200 200" aria-hidden="true">
        {[96, 78, 60, 34].map((r) => (
          <circle key={r} cx="100" cy="100" r={r} />
        ))}
        {Array.from({ length: 37 }, (_, i) => (
          <line key={i} x1="100" y1="22" x2="100" y2="40" transform={`rotate(${(i * 360) / 37} 100 100)`} />
        ))}
      </svg>
      <div className="hero-block">
        <p className="hero-label">{label ?? 'Final score'}, {monthName(month)}</p>
        <p className="hero-score">{r?.finalScore != null ? <Num value={r.finalScore} format={fmt2} /> : <span className="hero-none">Not scored yet</span>}</p>
        <dl className="hero-compare">
          <div>
            <dt>Top 10 average</dt>
            <dd>{board?.topAverage.finalScore != null ? fmt2(board.topAverage.finalScore) : '–'}</dd>
          </div>
          <div>
            <dt>Studio average</dt>
            <dd>{board?.companyAverage.finalScore != null ? fmt2(board.companyAverage.finalScore) : '–'}</dd>
          </div>
        </dl>
        {prevKey && (
          <p className="hero-foot">
            <Delta value={r?.finalScore != null && prev?.finalScore != null ? r.finalScore - prev.finalScore : null} /> since {monthName(prevKey, true)}
          </p>
        )}
      </div>
      <div className="hero-block">
        <p className="hero-label">Rank in the studio</p>
        <p className="hero-rank">
          <b>{me ? me.rank : '–'}</b>
          <span>of {ranked}</span>
        </p>
        {me && ranked > 1 && (
          <div className="rank-track" role="img" aria-label={`Rank ${me.rank} of ${ranked}. The top 10 are shaded.`}>
            <span className="rank-top" style={{ width: `${(Math.min(10, ranked) / ranked) * 100}%` }} />
            <motion.span className="rank-me" initial={false} animate={{ left: `${((me.rank - 1) / (ranked - 1)) * 100}%` }} transition={{ type: 'spring', stiffness: 140, damping: 20 }} />
          </div>
        )}
        {ahead && me && (
          <p className="hero-next">
            Next up: <b>{ahead.name}</b>, rank {ahead.rank}, {fmt2(ahead.result.finalScore!)}
          </p>
        )}
        <p className="hero-foot">
          {moved ? (
            <span className={moved > 0 ? 'up' : 'down'}>
              <Icon name={moved > 0 ? 'up' : 'down'} size={13} />
              {Math.abs(moved)} {Math.abs(moved) === 1 ? 'place' : 'places'} since {monthName(prevKey!, true)}
            </span>
          ) : me && me.rank <= 10 ? (
            'Inside the top 10'
          ) : cut !== null && r?.finalScore != null ? (
            `Top 10 starts at ${fmt2(cut)}`
          ) : null}
        </p>
      </div>
      <div className="hero-block hero-months" aria-label="Final score, last months">
        <p className="hero-label">Last {recent.length} months</p>
        <ol>
          {recent.map((m, i) => (
            <li key={m} className={m === month ? 'now' : ''}>
              <span className="col">
                <motion.i initial={{ scaleY: 0 }} animate={{ scaleY: values[i] ? values[i]! / top : 0 }} transition={{ duration: 0.7, delay: i * 0.05 }} />
              </span>
              <small>{monthName(m, true)}</small>
              <span className="sr-only">{values[i] === null ? 'no score' : fmt2(values[i]!)}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export function Kpis({ result, prev, settings, cleared }: { result: MonthResult | undefined; prev: MonthResult | undefined; settings: Settings; cleared: number }) {
  const r = result
  const delta = (key: ResultKey, digits = 2, scale = 1) => {
    const d = r?.[key] != null && prev?.[key] != null ? (r[key]! - prev[key]!) * scale : null
    return <Delta value={d} digits={digits} better={METRICS[key].better ?? 'higher'} suffix={key === 'wheel' ? ' pts' : ''} />
  }
  return (
    <div className="kpis">
      {TARGET_KEYS.map((key) => {
        const v = r?.[key] ?? null
        const ok = onTarget(key, v, settings)
        const t = settings.targets[key]
        const [min, max] = RANGE[key](t.value)
        return (
          <article key={key} className="kpi">
            <header>
              <h3>{METRICS[key].label}</h3>
              {ok === null ? <Pill>No data</Pill> : ok ? <Pill tone="good" icon="check">On target</Pill> : <Pill tone="bad" icon="alert">Off target</Pill>}
            </header>
            <p className="kpi-value">{v === null ? '–' : <Num value={v} format={(n) => show(key, n)} />}</p>
            <Gauge value={v} target={t.value} better={t.better} min={min} max={max} label={`${METRICS[key].label} ${show(key, v)}, target ${targetText(key, settings).toLowerCase()}`} />
            <footer>
              <span>Target {targetText(key, settings).toLowerCase()}</span>
              {delta(key, key === 'wheel' ? 1 : 2, key === 'wheel' ? 100 : 1)}
            </footer>
          </article>
        )
      })}
      <article className="kpi">
        <header>
          <h3>Evaluation</h3>
        </header>
        <p className="kpi-value">{r?.evaluation == null ? '–' : <Num value={r.evaluation} format={(n) => show('evaluation', n)} />}</p>
        <div className="kpi-bar" aria-hidden="true">
          <motion.i initial={false} animate={{ scaleX: (r?.evaluation ?? 0) / 100 }} />
        </div>
        <footer>
          <span>Out of 100</span>
          {delta('evaluation', 1)}
        </footer>
      </article>
      <article className="kpi">
        <header>
          <h3>Table hours</h3>
        </header>
        <p className="kpi-value">{r?.hours == null ? '–' : <Num value={r.hours} format={(n) => n.toFixed(1)} />}<small> h</small></p>
        <footer>
          <span>This month so far</span>
          {delta('hours', 1)}
        </footer>
      </article>
      <article className="kpi">
        <header>
          <h3>Mistakes</h3>
          {cleared > 0 && <Pill tone="brass" icon="clover">{cleared} cleared</Pill>}
        </header>
        <p className="kpi-value">{r?.mistakes ?? '–'}</p>
        <footer className="stacked">
          <span>Total recorded: {r?.totalMistakes ?? '–'}</span>
          <span>After lucky points: {afterLucky(r?.mistakes ?? null, cleared) ?? '–'}</span>
        </footer>
      </article>
    </div>
  )
}

const TREND_KEYS: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'evaluation']

export function Trend({ profile, months, boards, title = 'Trend', selfLabel = 'You' }: { profile: Profile; months: MonthKey[]; boards: Record<MonthKey, Board>; title?: string; selfLabel?: string }) {
  const [key, setKey] = useState<ResultKey>('finalScore')
  const oldest = [...months].reverse()
  const scale = key === 'wheel' ? 100 : 1
  const pick = (v: number | null | undefined) => (v === null || v === undefined ? null : v * scale)
  const series: Series[] = [
    { name: selfLabel, tone: 'you', values: oldest.map((m) => pick(profile.results.find((r) => r.month === m)?.[key])) },
    { name: 'Top 10 average', tone: 'top', values: oldest.map((m) => pick(boards[m]?.topAverage[key])) },
    { name: 'Studio average', tone: 'context', values: oldest.map((m) => pick(boards[m]?.companyAverage[key])) },
  ]
  return (
    <Card
      title={title}
      className="trend"
      action={<Segmented label="Stat to show" value={key} onChange={setKey} options={TREND_KEYS.map((k) => ({ value: k, label: METRICS[k].short }))} />}
    >
      <LineChart labels={oldest.map((m) => monthName(m, true))} series={series} format={(n) => (key === 'wheel' ? `${n.toFixed(1)}%` : n.toFixed(2))} label={`${METRICS[key].label} by month`} />
      {METRICS[key].better === 'lower' && <p className="chart-note">Lower is better for {METRICS[key].label}.</p>}
    </Card>
  )
}

export function Insights({ profile, month, board, settings, title = 'Where your points are' }: { profile: Profile; month: MonthKey; board: Board | undefined; settings: Settings; title?: string }) {
  const list = insightsFor(profile, month, board, settings)
  return (
    <Card title={title} className="insights">
      <ul>
        {list.map((i) => (
          <li key={i.title} className={i.tone}>
            <Icon name={i.tone === 'good' ? 'check' : i.tone === 'bad' ? 'alert' : 'target'} size={18} />
            <div>
              <b>{i.title}</b>
              <p>{i.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function EvaluationView({ evaluation, compact }: { evaluation: Evaluation | undefined; compact?: boolean }) {
  if (!evaluation) return <Empty icon="clipboard" title="No evaluation for this month yet">It appears here as soon as your team manager fills in the monthly tab.</Empty>
  return (
    <div className={`evaluation${compact ? ' compact' : ''}`}>
      <div className="eval-top">
        <Ring value={evaluation.score ?? 0} max={100} size={compact ? 96 : 120}>
          <b>{evaluation.score ?? '–'}</b>
          <small>%</small>
        </Ring>
        <div>
          <p className="eval-title">Evaluation per shift</p>
          {evaluation.details.length > 0 && (
            <dl>
              {evaluation.details.map((d) => (
                <div key={d.label}>
                  <dt>{d.label}</dt>
                  <dd>{d.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
      <ul className="eval-sections">
        {evaluation.sections.map((s) => {
          const met = s.items.filter((i) => i.ok).length
          return (
            <li key={s.name}>
              <div className="eval-row">
                <span>{s.name}</span>
                <span className="eval-weight">{s.weight != null ? `${s.weight}%` : ''}</span>
                <b>
                  {met} of {s.items.length}
                </b>
              </div>
              <div className="eval-track" aria-hidden="true">
                <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: s.items.length ? met / s.items.length : 0 }} transition={{ duration: 0.8 }} />
              </div>
              {!compact && (
                <ul className="eval-items">
                  {s.items.map((i) => (
                    <li key={i.name} className={i.ok ? 'ok' : i.ok === false ? 'no' : ''}>
                      <Icon name={i.ok ? 'check' : 'cross'} size={15} label={i.ok ? 'Met' : 'Not met'} />
                      <span>{i.name}</span>
                      {i.note && <em>{i.note}</em>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {evaluation.comment && (
        <blockquote className="eval-comment">
          <p className="quote-label">From your team manager</p>
          {(compact ? evaluation.comment.split('\n\n').slice(0, 2) : evaluation.comment.split('\n\n')).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </blockquote>
      )}
    </div>
  )
}

export function LuckyCard({ profile, month, settings, full }: { profile: Profile; month: MonthKey; settings: Settings; full?: boolean }) {
  const per = settings.luckyPerMistake
  const s = luckyFor(profile.lucky, month, per)
  const progress = s.points % per
  return (
    <Card title="Lucky points" className="lucky">
      <div className="lucky-top">
        <Ring value={progress} max={per} size={full ? 150 : 124}>
          <b>{progress}</b>
          <small>of {per}</small>
        </Ring>
        <div>
          <p className="lucky-total">
            <b>{s.points}</b> points in {monthName(month)}
          </p>
          <p>
            {s.cleared ? `${s.cleared} ${s.cleared === 1 ? 'mistake' : 'mistakes'} cleared. ` : ''}
            {s.toNext} more to clear {s.cleared ? 'another' : 'one'} mistake.
          </p>
          <p className="muted small">Every {per} lucky points clear one mistake. Extra shifts and covering tables at short notice earn them.</p>
        </div>
      </div>
      {s.entries.length ? (
        <ul className="ledger">
          {(full ? s.entries : s.entries.slice(0, 4)).map((e) => (
            <li key={e.id}>
              <span className={`ledger-pts ${e.points < 0 ? 'bad' : ''}`}>
                {e.points > 0 ? '+' : ''}
                {e.points}
              </span>
              <div>
                <b>{e.reason}</b>
                <small>
                  {dateText(e.date)}, added by {e.by}
                </small>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No lucky points in this month yet.</p>
      )}
    </Card>
  )
}

export function HistoryTable({ results, settings }: { results: MonthResult[]; settings: Settings }) {
  const cols: ResultKey[] = ['mistakes', 'totalMistakes', 'hours', 'evaluation', 'bjPod', 'wheel', 'baPod', 'finalScore']
  if (!results.length) return <Empty icon="list" title="No months yet">Your Results tab has no month rows yet.</Empty>
  return (
    <div className="scroll">
      <table className="data history">
        <thead>
          <tr>
            <th scope="col" className="left name">Month</th>
            {cols.map((k) => (
              <th key={k} scope="col">
                {METRICS[k].short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {results.map((r) => (
            <tr key={r.month}>
              <th scope="row" className="left name">{monthName(r.month)}</th>
              {cols.map((k) => {
                const ok = onTarget(k, r[k], settings)
                return (
                  <td key={k} className={ok === false ? 'off' : ok ? 'on' : ''}>
                    {k === 'finalScore' ? <b>{show(k, r[k])}</b> : show(k, r[k])}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Feed({ events, now, names, empty = 'Changes appear here the moment the sheet updates.' }: { events: FeedEvent[]; now: number; names?: boolean; empty?: string }) {
  if (!events.length) return <p className="muted">{empty}</p>
  return (
    <ul className="feed">
      {events.map((e) => (
        <motion.li key={e.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
          <i className={`dot ${e.tone}`} aria-hidden="true" />
          <p>
            {names && e.dealerId && <b>{e.name}: </b>}
            {e.text}
          </p>
          <time>{ago(e.at, now)}</time>
        </motion.li>
      ))}
    </ul>
  )
}

export function Notices({ notices, now, teams, onDelete, canDelete }: { notices: Announcement[]; now: number; teams: { id: string; name: string }[]; onDelete?: (id: string) => void; canDelete?: (n: Announcement) => boolean }) {
  if (!notices.length) return <Empty icon="megaphone" title="No notices">Notices from managers will show here.</Empty>
  return (
    <ul className="notices">
      {notices.map((n) => (
        <li key={n.id} className={n.pinned ? 'pinned' : ''}>
          <header>
            <h3>{n.title}</h3>
            {n.pinned && <Pill tone="brass" icon="pin">Pinned</Pill>}
          </header>
          <p>{n.body}</p>
          <footer>
            <span>
              {n.by}, {ago(n.at, now)}
            </span>
            <span>{n.audience === 'all' ? 'Everyone' : (teams.find((t) => t.id === n.audience)?.name ?? 'Team')}</span>
            {onDelete && canDelete?.(n) && (
              <button className="link danger" onClick={() => onDelete(n.id)}>
                Remove
              </button>
            )}
          </footer>
        </li>
      ))}
    </ul>
  )
}

export function TopTen({ board, meId, onPick, limit = 10 }: { board: Board | undefined; meId?: string; onPick: (row: BoardRow) => void; limit?: number }) {
  if (!board?.rows.length) return <Empty icon="trophy" title="No ranking yet">The ranking starts when final scores arrive from the sheets.</Empty>
  const rows = board.rows.slice(0, limit)
  const mine = board.mine && !rows.some((r) => r.id === board.mine!.id) ? board.mine : null
  const line = (r: BoardRow) => (
    <motion.li key={r.id} layout transition={{ type: 'spring', stiffness: 260, damping: 30 }} className={r.id === meId ? 'me' : ''}>
      <button onClick={() => onPick(r)} aria-label={`${r.name}, rank ${r.rank}. Compare stats`}>
        <span className={`rank-n r${r.rank}`}>{r.rank}</span>
        <Avatar name={r.name} size={34} me={r.id === meId} />
        <span className="who">
          <b>{r.name}</b>
          <small>{r.id === meId ? 'You' : (r.teamName ?? '')}</small>
        </span>
        <span className="score">
          <Num value={r.result.finalScore!} format={fmt2} />
        </span>
        <Icon name="chevron" size={16} />
      </button>
    </motion.li>
  )
  return (
    <ol className="topten">
      {rows.map(line)}
      {mine && (
        <>
          <li className="gap" aria-hidden="true">
            <span />
          </li>
          {line(mine)}
        </>
      )}
    </ol>
  )
}

const COMPARE: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'evaluation', 'hours', 'mistakes', 'totalMistakes']

/** Side by side with a top 10 dealer, and what it would take to get there. */
export function CompareDrawer({ row, mine, months, settings, onClose, meLabel = 'You', children }: { row: BoardRow; mine: BoardRow | null; months: MonthKey[]; settings: Settings; onClose: () => void; meLabel?: string; children?: React.ReactNode }) {
  const self = mine?.id === row.id
  const oldest = [...months].reverse()
  const series: Series[] = useMemo(
    () => [
      ...(mine && !self ? [{ name: meLabel, tone: 'you' as const, values: mine.trend }] : []),
      { name: row.name.split(' ')[0]!, tone: 'top' as const, values: row.trend },
    ],
    [mine, row, self, meLabel],
  )
  return (
    <Drawer
      onClose={onClose}
      title={
        <div className="compare-head">
          <Avatar name={row.name} size={48} />
          <div>
            <h2>{row.name}</h2>
            <p>
              Rank {row.rank}
              {row.teamName ? `, ${row.teamName}` : ''}
            </p>
          </div>
        </div>
      }
    >
      <div className="compare-score">
        <span>Final score</span>
        <b>{show('finalScore', row.result.finalScore)}</b>
      </div>
      <table className="data compare">
        <thead>
          <tr>
            <th scope="col" className="left">Stat</th>
            <th scope="col">{row.name.split(' ')[0]}</th>
            {mine && !self && <th scope="col">{meLabel}</th>}
            {mine && !self && <th scope="col">To match</th>}
          </tr>
        </thead>
        <tbody>
          {COMPARE.map((k) => {
            const theirs = row.result[k]
            const yours = mine?.result[k] ?? null
            const gain = improvement(k, yours, theirs)
            const ok = onTarget(k, theirs, settings)
            return (
              <tr key={k}>
                <th scope="row" className="left">
                  {METRICS[k].label}
                </th>
                <td className={ok === false ? 'off' : ok ? 'on' : ''}>{show(k, theirs)}</td>
                {mine && !self && <td>{show(k, yours)}</td>}
                {mine && !self && (
                  <td className="match">
                    {gain === null || METRICS[k].better === null ? '–' : gain <= 0 ? <span className="good-text">Ahead</span> : <span>{needText(k, gain)}</span>}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      <h3 className="drawer-sub">Final score by month</h3>
      <LineChart labels={oldest.map((m) => monthName(m, true))} series={series} height={200} format={fmt2} label={`Final score by month for ${row.name}`} />
      {children ?? <p className="muted small">Evaluation comments and lucky points stay private to each dealer and their managers.</p>}
    </Drawer>
  )
}

function needText(key: ResultKey, gain: number): string {
  const better = METRICS[key].better
  if (key === 'wheel') return `${(gain * 100).toFixed(1)} pts higher`
  if (key === 'hours') return `${gain.toFixed(1)} h more`
  if (key === 'mistakes' || key === 'totalMistakes') return `${gain} fewer`
  return `${gain.toFixed(2)} ${better === 'lower' ? 'faster' : 'higher'}`
}

export function TeamBars({ rows, format, label }: { rows: { label: string; value: number | null; note?: string; highlight?: boolean }[]; format: (n: number) => string; label: string }) {
  return <Bars rows={rows} format={format} label={label} />
}
