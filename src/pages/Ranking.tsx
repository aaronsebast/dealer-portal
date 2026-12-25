import { motion } from 'motion/react'
import { useState } from 'react'
import { monthName, previousMonth } from '../../shared/metrics.ts'
import type { BoardRow, MonthKey, View } from '../../shared/types.ts'
import { rowFor } from '../insights.ts'
import { CompareDrawer } from '../ui/blocks.tsx'
import { Icon } from '../ui/icons.tsx'
import { Avatar, Card, Empty, Num } from '../ui/kit.tsx'

const ORDER = [1, 0, 2]
const fmt2 = (n: number) => n.toFixed(2)

function Podium({ rows, meId, onPick }: { rows: BoardRow[]; meId?: string; onPick: (r: BoardRow) => void }) {
  return (
    <ol className="podium" aria-label="Top three">
      {ORDER.map((i) => {
        const r = rows[i]
        if (!r) return <li key={i} className="podium-empty" />
        return (
          <motion.li key={r.id} className={`place p${i + 1}${r.id === meId ? ' me' : ''}`} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 * (2 - i), duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
            <button onClick={() => onPick(r)} aria-label={`${r.name}, rank ${r.rank}, final score ${fmt2(r.result.finalScore!)}. See their stats`}>
              <span className="place-n">{r.rank}</span>
              <Avatar name={r.name} size={i === 0 ? 60 : 50} me={r.id === meId} />
              <b>{r.name}</b>
              <small>{r.id === meId ? 'You' : (r.teamName ?? '')}</small>
              <span className="place-score">
                <Num value={r.result.finalScore!} format={fmt2} />
              </span>
            </button>
            <motion.span className="plinth" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.25 + 0.12 * (2 - i), duration: 0.8, ease: [0.16, 1, 0.3, 1] }} />
          </motion.li>
        )
      })}
    </ol>
  )
}

function Move({ before, now }: { before: number | undefined; now: number }) {
  if (before === undefined) return <span className="move new">New</span>
  const d = before - now
  if (!d) return <span className="move flat" aria-label="Same place as last month">–</span>
  return (
    <span className={`move ${d > 0 ? 'up' : 'down'}`} aria-label={`${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} since last month`}>
      <Icon name={d > 0 ? 'up' : 'down'} size={13} />
      {Math.abs(d)}
    </span>
  )
}

/** The ranking is the final score from each dealer's sheet and nothing else. */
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
  if (!board?.rows.length) return <Empty icon="trophy" title="No ranking for this month">The ranking appears once final scores come in from the sheets.</Empty>
  const top = board.rows[0]?.result.finalScore ?? 1
  const teamName = view.teams.find((t) => t.id === team)?.name
  const rows = staff ? board.rows.filter((r) => (team === 'all' || r.teamName === teamName) && r.name.toLowerCase().includes(query.trim().toLowerCase())) : board.rows.filter((r) => r.rank <= 10)
  const extra = mine && !rows.some((r) => r.id === mine.id) ? mine : null
  const line = (r: BoardRow, k: number) => (
    <motion.li key={r.id} layout="position" className={r.id === meId ? 'me' : ''} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(k, 12) * 0.03, duration: 0.4 }}>
      <button onClick={() => setPick(r)} aria-label={`${r.name}, rank ${r.rank}, final score ${fmt2(r.result.finalScore!)}. See their stats`}>
        <span className={`rank-n r${r.rank}`}>{r.rank}</span>
        <span className="who">
          <Avatar name={r.name} size={36} me={r.id === meId} />
          <span>
            <b>{r.name}</b>
            <small>{r.id === meId ? 'You' : (r.teamName ?? '')}</small>
          </span>
        </span>
        <span className="score-bar" aria-hidden="true">
          <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: r.result.finalScore! / top }} transition={{ duration: 0.8, delay: Math.min(k, 12) * 0.03, ease: [0.16, 1, 0.3, 1] }} />
        </span>
        <span className="score">
          <Num value={r.result.finalScore!} format={fmt2} />
        </span>
        {prevKey ? <Move before={before.get(r.id)} now={r.rank} /> : <span />}
        <Icon name="chevron" size={16} />
      </button>
    </motion.li>
  )
  return (
    <div className="ranking">
      <Podium rows={board.rows} meId={meId} onPick={setPick} />
      <Card
        title={staff ? `All ${board.ranked} ranked dealers` : `Top 10 for ${monthName(month)}`}
        action={
          staff ? (
            <div className="filters">
              <label className="search">
                <Icon name="search" size={16} />
                <span className="sr-only">Find a dealer</span>
                <input id="rank-search" type="search" placeholder="Find a dealer" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <select id="rank-team" aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)}>
                <option value="all">All teams</option>
                {view.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          ) : undefined
        }
      >
        <p className="rank-rule">
          <Icon name="trophy" size={15} />
          Ranked by final score only, as worked out in each dealer’s sheet. Equal scores share a place.
        </p>
        <div className="rank-head" aria-hidden="true">
          <span>Rank</span>
          <span>Dealer</span>
          <span />
          <span>Final score</span>
          <span>{prevKey ? `vs ${monthName(prevKey, true)}` : ''}</span>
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
        {!rows.length && <Empty icon="search" title="No dealer matches" />}
        <p className="muted small table-note">{staff ? 'Choose a dealer to see their stats, or open their full profile.' : 'Choose a name to see their POD, wheel accuracy, mistakes and final score next to yours.'}</p>
      </Card>
      {pick && (
        <CompareDrawer row={pick} mine={mine} months={view.months} settings={view.settings} onClose={() => setPick(null)}>
          {staff ? (
            <a className="btn primary block" href={`#dealer-${pick.id}`} onClick={() => setPick(null)}>
              <span>Open full profile</span>
            </a>
          ) : undefined}
        </CompareDrawer>
      )}
    </div>
  )
}

