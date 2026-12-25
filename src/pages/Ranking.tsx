import { motion } from 'motion/react'
import { useState } from 'react'
import { previousMonth } from '../../shared/metrics.ts'
import type { BoardRow, MonthKey, View } from '../../shared/types.ts'
import { month as monthText, t } from '../i18n.ts'
import { rowFor } from '../insights.ts'
import { CompareDrawer, Medal, RankMark } from '../ui/blocks.tsx'
import { Icon } from '../ui/icons.tsx'
import { Avatar, Card, Empty, Num } from '../ui/kit.tsx'

const ORDER = [1, 0, 2]
const fmt2 = (n: number) => n.toFixed(2)

function Podium({ rows, meId, onPick }: { rows: BoardRow[]; meId?: string; onPick: (r: BoardRow) => void }) {
  return (
    <ol className="podium" aria-label={t('Top three')}>
      {ORDER.map((i) => {
        const r = rows[i]
        if (!r) return <li key={i} className="podium-empty" />
        const delay = 0.15 * (2 - i)
        return (
          <motion.li key={r.id} className={`place p${r.rank}${r.id === meId ? ' me' : ''}`} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
            <button onClick={() => onPick(r)} aria-label={t('{name}, rank {rank}. See their stats', { name: r.name, rank: r.rank })}>
              <Medal rank={r.rank} size={i === 0 ? 50 : 40} delay={delay + 0.35} />
              <Avatar name={r.name} size={i === 0 ? 58 : 48} me={r.id === meId} />
              <b>{r.name}</b>
              <small>{r.id === meId ? t('You') : (r.teamName ?? '')}</small>
              <span className="place-score">
                <Num value={r.stats.finalScore!} format={fmt2} />
              </span>
            </button>
            <motion.span className="plinth" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: delay + 0.15, duration: 0.8, ease: [0.16, 1, 0.3, 1] }} />
          </motion.li>
        )
      })}
    </ol>
  )
}

function Move({ before, now, staff }: { before: number | undefined; now: number; staff: boolean }) {
  if (before === undefined) return <span className="move new">{staff ? t('New') : t('New in top 10')}</span>
  const d = before - now
  if (!d) return <span className="move flat" aria-label={t('Same place as last month')}>–</span>
  return (
    <span className={`move ${d > 0 ? 'up' : 'down'}`} aria-label={d > 0 ? t('Up {n} since last month', { n: Math.abs(d) }) : t('Down {n} since last month', { n: Math.abs(d) })}>
      <Icon name={d > 0 ? 'up' : 'down'} size={13} />
      {Math.abs(d)}
    </span>
  )
}

/** Ranked by final score from each dealer's sheet and nothing else. */
export function Ranking({ view, month }: { view: View; month: MonthKey }) {
  const [pick, setPick] = useState<BoardRow | null>(null)
  const [team, setTeam] = useState('all')
  const [query, setQuery] = useState('')
  const board = view.boards[month]
  const staff = view.role !== 'dealer'
  const meId = staff ? undefined : view.me.id
  const mine = staff ? null : rowFor(board, view.me.id)
  const prevKey = previousMonth(view.months, month)
  const before = new Map((prevKey ? (view.boards[prevKey]?.rows ?? []) : []).map((r) => [r.id, r.rank]))
  if (prevKey && view.boards[prevKey]?.mine) before.set(view.boards[prevKey]!.mine!.id, view.boards[prevKey]!.mine!.rank)
  if (!board?.rows.length) return <Empty icon="trophy" title={t('No ranking for this month')}>{t('The ranking appears once final scores come in from the sheets.')}</Empty>
  const top = board.rows[0]?.stats.finalScore ?? 1
  const teamName = view.teams.find((x) => x.id === team)?.name
  const rows = staff ? board.rows.filter((r) => (team === 'all' || r.teamName === teamName) && r.name.toLowerCase().includes(query.trim().toLowerCase())) : board.rows.filter((r) => r.rank <= 10)
  const extra = mine && !rows.some((r) => r.id === mine.id) ? mine : null
  // A dealer can open anyone in the top 10, but not other places outside it.
  const canOpen = (r: BoardRow) => staff || r.id === meId || (r.rank <= 10 && !view.hidden.includes('topStats'))
  const line = (r: BoardRow, k: number) => (
    <motion.li key={r.id} layout="position" className={`${r.id === meId ? 'me' : ''} r${r.rank}`} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(k, 12) * 0.035, duration: 0.4 }}>
      <button onClick={() => canOpen(r) && setPick(r)} aria-label={t('{name}, rank {rank}. See their stats', { name: r.name, rank: r.rank })}>
        <span className="rank-cell">
          <RankMark rank={r.rank} size={28} delay={0.2 + k * 0.05} />
        </span>
        <span className="who">
          <Avatar name={r.name} size={36} me={r.id === meId} />
          <span>
            <b>{r.name}</b>
            <small>{r.id === meId ? t('You') : (r.teamName ?? '')}</small>
          </span>
        </span>
        <span className="score-bar" aria-hidden="true">
          <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: r.stats.finalScore! / top }} transition={{ duration: 0.8, delay: Math.min(k, 12) * 0.035, ease: [0.16, 1, 0.3, 1] }} />
        </span>
        <span className="score">
          <Num value={r.stats.finalScore!} format={fmt2} />
        </span>
        {prevKey ? <Move before={before.get(r.id)} now={r.rank} staff={staff} /> : <span />}
        <Icon name="chevron" size={16} />
      </button>
    </motion.li>
  )
  return (
    <div className="ranking">
      <Podium rows={board.rows} meId={meId} onPick={(r) => canOpen(r) && setPick(r)} />
      <Card
        title={staff ? t('All {n} ranked dealers', { n: board.ranked }) : t('Top 10 for {month}', { month: monthText(month) })}
        action={
          staff ? (
            <div className="filters">
              <label className="search">
                <Icon name="search" size={16} />
                <span className="sr-only">{t('Find a dealer')}</span>
                <input id="rank-search" type="search" placeholder={t('Find a dealer')} value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <select id="rank-team" aria-label={t('Team')} value={team} onChange={(e) => setTeam(e.target.value)}>
                <option value="all">{t('All teams')}</option>
                {view.teams.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </div>
          ) : undefined
        }
      >
        <p className="rank-rule">
          <Icon name="trophy" size={15} />
          {t('Ranked by final score only. Equal scores share a place. Updates live as the sheets change.')}
        </p>
        <div className="rank-head" aria-hidden="true">
          <span>{t('Rank')}</span>
          <span>{t('Dealer')}</span>
          <span />
          <span>{t('Final score')}</span>
          <span>{prevKey ? t('vs {month}', { month: monthText(prevKey, true) }) : ''}</span>
          <span />
        </div>
        <ol className="rank-list">
          {rows.map(line)}
          {extra && (
            <>
              <li className="gap" aria-hidden="true">
                <span />
              </li>
              {line(extra, rows.length)}
            </>
          )}
        </ol>
        {!rows.length && <Empty icon="search" title={t('No dealer matches')} />}
        <p className="muted small table-note">{staff ? t('Choose a dealer to see their stats, or open their full profile.') : t('Choose a name to see their final score, PODs, wheel accuracy and mistakes.')}</p>
      </Card>
      {pick && (
        <CompareDrawer row={pick} months={view.months} settings={view.settings} onClose={() => setPick(null)}>
          {staff ? (
            <a className="btn primary block" href={`#dealer-${pick.id}`} onClick={() => setPick(null)}>
              <span>{t('Open full profile')}</span>
            </a>
          ) : undefined}
        </CompareDrawer>
      )}
    </div>
  )
}
