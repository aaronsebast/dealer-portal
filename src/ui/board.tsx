import { useEffect, useRef, type ReactNode } from 'react'
import { luckyFor, METRICS, onTarget, previousMonth, show } from '../../shared/metrics.ts'
import type { Board, DealerView, MonthKey, PageKey, Profile, PublicStats, ResultKey, Settings, StaffView } from '../../shared/types.ts'
import { clockParts, monthLeft, studioCity, studioNow, studioZone } from '../clock.ts'
import { locale, month as monthText, STAT, STAT_SHORT, t } from '../i18n.ts'
import { rowFor } from '../insights.ts'
import { isTarget, Medal, targetLabel } from './blocks.tsx'
import { Delta, Num, useFlash } from './kit.tsx'

/* ── Clock ──────────────────────────────────────────────── */

/** Hours, minutes, seconds and milliseconds, drawn on every frame without redrawing the page around it. */
export function Clock({ compact }: { compact?: boolean }) {
  const time = useRef<HTMLSpanElement>(null)
  const ms = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let frame = 0
    let shown = ''
    const draw = () => {
      const p = clockParts(studioNow())
      if (p.time !== shown && time.current) time.current.textContent = shown = p.time
      if (ms.current) ms.current.textContent = `.${p.ms}`
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [])
  const p = clockParts(studioNow())
  return (
    <span className={`clock${compact ? ' compact' : ''}`} role="timer" aria-label={t('Studio time')}>
      <span ref={time}>{p.time}</span>
      <span ref={ms} className="clock-ms">
        .{p.ms}
      </span>
    </span>
  )
}

/* ── Status strip ───────────────────────────────────────── */

export function Cell({ label, children, foot, className = '' }: { label: ReactNode; children: ReactNode; foot?: ReactNode; className?: string }) {
  return (
    <div className={`cell ${className}`}>
      <p className="cell-label">{label}</p>
      <div className="cell-main">{children}</div>
      <p className="cell-foot">{foot}</p>
    </div>
  )
}

export function ClockCell({ now }: { now: number }) {
  const at = studioNow() || now
  return (
    <Cell className="cell-clock" label={t('Studio time, {city}', { city: t(studioCity()) })} foot={new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: studioZone() }).format(at)}>
      <Clock />
    </Cell>
  )
}

export function MonthCell({ month }: { month: MonthKey }) {
  const m = monthLeft(studioNow())
  const open = m.key === month
  return (
    <Cell className="cell-month" label={open ? t('Time left in {month}', { month: monthText(month) }) : monthText(month)} foot={open ? t('New month starts on the 1st') : t('Closed month')}>
      <span className="cell-big">{open ? t('{d} d {h} h {m} min', { d: m.days, h: m.hours, m: m.minutes }) : t('Final')}</span>
      <span className="cell-progress" aria-hidden="true">
        <i style={{ transform: `scaleX(${open ? m.share : 1})` }} />
      </span>
    </Cell>
  )
}

export const Strip = ({ children }: { children: ReactNode }) => <section className="strip span-all">{children}</section>

const fmt2 = (n: number) => n.toFixed(2)

export function ScoreCells({ profile, month, months, boards, ranked = true }: { profile: Profile; month: MonthKey; months: MonthKey[]; boards: Record<MonthKey, Board>; ranked?: boolean }) {
  const score = (m: MonthKey | null | undefined) => profile.results.find((x) => x.month === m)?.finalScore ?? null
  const v = score(month)
  const prevKey = previousMonth(months, month)
  const prev = score(prevKey)
  const board = boards[month]
  const me = rowFor(board, profile.person.id)
  const ahead = me ? [...(board?.rows ?? [])].reverse().find((x) => x.rank < me.rank) : null
  const flash = useFlash(v)
  return (
    <>
      <Cell className={`cell-score${flash ? ' flash' : ''}`} label={t('Final score')} foot={prevKey ? <><Delta value={v !== null && prev !== null ? v - prev : null} /> {t('since {month}', { month: monthText(prevKey, true) })}</> : null}>
        <span className="cell-huge">{v === null ? '–' : <Num value={v} format={fmt2} />}</span>
      </Cell>
      {ranked && (
        <Cell
          className="cell-rank"
          label={t('Rank')}
          foot={me?.rank === 1 ? t('First in the studio') : ahead && me ? t('{gap} points to rank {rank}', { gap: fmt2(ahead.stats.finalScore! - me.stats.finalScore!), rank: ahead.rank }) : null}
        >
          {me && me.rank <= 3 && <Medal rank={me.rank} size={34} />}
          <span className="cell-huge">{me ? me.rank : '–'}</span>
          <span className="cell-of">{t('of {n}', { n: board?.ranked ?? 0 })}</span>
        </Cell>
      )}
    </>
  )
}

/* ── The board: every stat in its own column ────────────── */

type Col = ResultKey | 'lucky'
const COLS: Col[] = ['bjPod', 'baPod', 'wheel', 'mistakes', 'lucky', 'totalMistakes', 'evaluation', 'hours']
const PAGE: Partial<Record<Col, string>> = { bjPod: 'stat-bjPod', baPod: 'stat-baPod', wheel: 'stat-wheel', mistakes: 'stat-mistakes', totalMistakes: 'stat-mistakes', lucky: 'lucky', evaluation: 'evaluations' }

function Live({ value, format }: { value: number | null; format: (n: number) => string }) {
  const flash = useFlash(value)
  return <span className={`live-value${flash ? ' flash' : ''}`}>{value === null ? '–' : <Num value={value} format={format} />}</span>
}

/**
 * Everything about the month in one look. On a wide screen each stat is a column and each
 * month a row; on a phone it turns on its side so nothing has to be scrolled sideways.
 */
export function StatBoard({ profile, month, months, boards, settings, hidden = [], links = true }: { profile: Profile; month: MonthKey; months: MonthKey[]; boards: Record<MonthKey, Board>; settings: Settings; hidden?: PageKey[]; links?: boolean }) {
  const off = (k: PageKey) => hidden.includes(k)
  const cols = COLS.filter((c) => !(c === 'lucky' && off('lucky')) && !(c === 'evaluation' && off('evaluations')))
  const at = months.indexOf(month)
  const earlier = months.slice(at + 1, at + 3)
  const lucky = (m: MonthKey) => luckyFor(profile.lucky, m, settings.luckyPerMistake)
  const value = (c: Col, m: MonthKey): number | null => (c === 'lucky' ? lucky(m).points : (profile.results.find((r) => r.month === m)?.[c] ?? null))
  const format = (c: Col) => (n: number) => (c === 'lucky' ? String(Math.round(n)) : c === 'evaluation' ? `${show(c, n)}%` : show(c, n))
  const text = (c: Col, v: number | null) => (v === null ? '–' : format(c)(v))
  const name = (c: Col) => (c === 'lucky' ? t('Lucky points') : STAT[c]!())
  const top = (c: Col) => (off('ranking') || c === 'lucky' || c === 'evaluation' || c === 'hours' ? null : (boards[month]?.topAverage[c as keyof PublicStats] ?? null))
  const l = lucky(month)
  const status = (c: Col): { tone: string; text: string } | null => {
    const v = value(c, month)
    if (c !== 'lucky' && isTarget(c)) {
      const ok = onTarget(c, v, settings)
      return ok === null ? null : ok ? { tone: 'good', text: t('On target') } : { tone: 'bad', text: t('Off target') }
    }
    if (c === 'totalMistakes' && !off('lucky') && l.cleared) return { tone: '', text: `${value('mistakes', month) ?? '–'} − ${l.cleared} ${t('cleared')}` }
    if (c === 'lucky') return { tone: '', text: t('{n} to the next', { n: l.toNext }) }
    return null
  }
  const target = (c: Col) => (c !== 'lucky' && isTarget(c) ? targetLabel(c, settings) : '–')
  const head = (c: Col) => (links && PAGE[c] ? <a href={`#${PAGE[c]}`}>{name(c)}</a> : name(c))
  const tone = (c: Col, m: MonthKey) => {
    const ok = c === 'lucky' ? null : onTarget(c, value(c, m), settings)
    return ok === null ? '' : ok ? 'good' : 'bad'
  }
  const change = (c: Col) => {
    const a = value(c, month)
    const b = earlier[0] ? value(c, earlier[0]) : null
    const whole = c === 'mistakes' || c === 'totalMistakes' || c === 'lucky'
    return <Delta value={a !== null && b !== null ? (a - b) * (c === 'wheel' ? 100 : 1) : null} digits={whole ? 0 : c === 'wheel' || c === 'hours' || c === 'evaluation' ? 1 : 2} better={c === 'hours' ? 'none' : c === 'lucky' ? 'higher' : (METRICS[c].better ?? 'higher')} suffix={c === 'wheel' ? '%' : ''} />
  }
  return (
    <section className="board span-all" aria-label={t('All stats for {month}', { month: monthText(month) })}>
      <table className="board-wide">
        <thead>
          <tr>
            <th scope="col">{t('Stat')}</th>
            {cols.map((c) => (
              <th key={c} scope="col" className={tone(c, month)}>
                {head(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="board-now">
            <th scope="row">{monthText(month)}</th>
            {cols.map((c) => (
              <td key={c} className={tone(c, month)}>
                <Live value={value(c, month)} format={format(c)} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">{t('Status')}</th>
            {cols.map((c) => {
              const s = status(c)
              return (
                <td key={c}>
                  {s ? <span className={`state ${s.tone}`}>{s.text}</span> : '–'}
                </td>
              )
            })}
          </tr>
          <tr>
            <th scope="row">{t('Target')}</th>
            {cols.map((c) => (
              <td key={c}>{target(c)}</td>
            ))}
          </tr>
          {earlier[0] && (
            <tr>
              <th scope="row">{t('Change')}</th>
              {cols.map((c) => (
                <td key={c}>{change(c)}</td>
              ))}
            </tr>
          )}
          {earlier.map((m) => (
            <tr key={m} className="board-old">
              <th scope="row">{monthText(m)}</th>
              {cols.map((c) => (
                <td key={c} className={tone(c, m) === 'bad' ? 'bad' : ''}>
                  {text(c, value(c, m))}
                </td>
              ))}
            </tr>
          ))}
          {!off('ranking') && (
            <tr className="board-old">
              <th scope="row">{t('Top 10 average')}</th>
              {cols.map((c) => (
                <td key={c}>{text(c, top(c) === null ? null : c === 'mistakes' || c === 'totalMistakes' ? Math.round(top(c)! * 10) / 10 : top(c))}</td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      <table className="board-tall">
        <thead>
          <tr>
            <th scope="col">{t('Stat')}</th>
            <th scope="col">{t('Now')}</th>
            <th scope="col">{t('Target')}</th>
            <th scope="col">{earlier[0] ? monthText(earlier[0], true) : ''}</th>
          </tr>
        </thead>
        <tbody>
          {cols.map((c) => {
            const s = status(c)
            return (
              <tr key={c} className={tone(c, month)}>
                <th scope="row">
                  {head(c)}
                  {s && <small className={`state ${s.tone}`}>{s.text}</small>}
                </th>
                <td className={`now ${tone(c, month)}`}>
                  <Live value={value(c, month)} format={format(c)} />
                </td>
                <td>{target(c)}</td>
                <td>{earlier[0] ? text(c, value(c, earlier[0])) : '–'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

/* ── Teams in rows, stats in columns: for managers ──────── */

export interface TeamRow {
  id: string
  name: string
  note: string
  dealers: number
  avg: Partial<Record<ResultKey, number>>
  before: Partial<Record<ResultKey, number>>
  onTarget: number
  mistakes: number
  hours: number
  strong?: boolean
}

export function TeamBoard({ rows, view }: { rows: TeamRow[]; view: StaffView | DealerView }) {
  const cell = (r: TeamRow, k: ResultKey) => {
    const v = r.avg[k] ?? null
    const ok = onTarget(k, v, view.settings)
    return <td className={ok === false ? 'bad' : ok ? 'good' : ''}>{k === 'evaluation' && v !== null ? `${v.toFixed(1)}%` : show(k, v)}</td>
  }
  return (
    <section className="board teams span-all" aria-label={t('Teams side by side')}>
      <div className="scroll">
        <table className="board-wide always">
          <thead>
            <tr>
              <th scope="col">{t('Team')}</th>
              <th scope="col">{t('Final score')}</th>
              <th scope="col">{t('Change')}</th>
              {(['bjPod', 'baPod', 'wheel', 'evaluation'] as const).map((k) => (
                <th key={k} scope="col">
                  {STAT_SHORT[k]!()}
                  {isTarget(k) && <small>{targetLabel(k, view.settings)}</small>}
                </th>
              ))}
              <th scope="col">{t('On every target')}</th>
              <th scope="col">{t('Mistakes')}</th>
              <th scope="col">{t('Hours')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.strong ? 'strong' : ''}>
                <th scope="row">
                  {r.name}
                  <small>{r.note}</small>
                </th>
                <td className="lead">
                  <Live value={r.avg.finalScore ?? null} format={fmt2} />
                </td>
                <td>
                  <Delta value={r.avg.finalScore != null && r.before.finalScore != null ? r.avg.finalScore - r.before.finalScore : null} />
                </td>
                {cell(r, 'bjPod')}
                {cell(r, 'baPod')}
                {cell(r, 'wheel')}
                {cell(r, 'evaluation')}
                <td>{t('{a} of {b}', { a: r.onTarget, b: r.dealers })}</td>
                <td>{r.mistakes}</td>
                <td>{Math.round(r.hours).toLocaleString('en-GB')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
