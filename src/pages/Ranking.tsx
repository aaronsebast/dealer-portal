import { motion } from 'motion/react'
import { useState } from 'react'
import { METRICS, onTarget, show } from '../../shared/metrics.ts'
import type { BoardRow, MonthKey, ResultKey, View } from '../../shared/types.ts'
import { rowFor } from '../insights.ts'
import { CompareDrawer } from '../ui/blocks.tsx'
import { Icon } from '../ui/icons.tsx'
import { Avatar, Card, Empty, Num } from '../ui/kit.tsx'

const ORDER = [1, 0, 2]
const COLS: ResultKey[] = ['bjPod', 'baPod', 'wheel', 'evaluation', 'hours', 'mistakes']

function Podium({ rows, meId, onPick }: { rows: BoardRow[]; meId?: string; onPick: (r: BoardRow) => void }) {
  return (
    <ol className="podium" aria-label="Top three">
      {ORDER.map((i) => {
        const r = rows[i]
        if (!r) return <li key={i} className="podium-empty" />
        return (
          <motion.li key={r.id} className={`place p${i + 1}${r.id === meId ? ' me' : ''}`} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 * (2 - i), duration: 0.7, ease: [0.2, 0.7, 0.2, 1] }}>
            <button onClick={() => onPick(r)} aria-label={`${r.name}, rank ${r.rank}, final score ${show('finalScore', r.result.finalScore)}. Compare stats`}>
              <span className="place-n">{r.rank}</span>
              <Avatar name={r.name} size={i === 0 ? 64 : 52} me={r.id === meId} />
              <b>{r.name}</b>
              <small>{r.id === meId ? 'You' : (r.teamName ?? '')}</small>
              <span className="place-score">
                <Num value={r.result.finalScore!} format={(n) => n.toFixed(2)} />
              </span>
            </button>
            <motion.span className="plinth" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.3 + 0.15 * (2 - i), duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }} />
          </motion.li>
        )
      })}
    </ol>
  )
}

export function Ranking({ view, month }: { view: View; month: MonthKey }) {
  const [pick, setPick] = useState<BoardRow | null>(null)
  const [team, setTeam] = useState('all')
  const [query, setQuery] = useState('')
  const board = view.boards[month]
  const staff = view.role !== 'dealer'
  const meId = staff ? undefined : view.me.id
  const mine = staff ? null : rowFor(board, view.me.id)
  if (!board?.rows.length) return <Empty icon="trophy" title="No ranking for this month">The ranking appears once final scores come in from the sheets.</Empty>
  const rows = board.rows.filter((r) => (team === 'all' || r.teamName === view.teams.find((t) => t.id === team)?.name) && r.name.toLowerCase().includes(query.trim().toLowerCase()))
  const list = staff ? rows : board.rows
  const extra = mine && !board.rows.some((r) => r.id === mine.id) ? mine : null
  const line = (r: BoardRow) => (
    <motion.tr key={r.id} layout="position" className={r.id === meId ? 'me' : ''}>
      <td className="left rank-cell">
        <span className={`rank-n r${r.rank}`}>{r.rank}</span>
      </td>
      <th scope="row" className="left name">
        <button className="person" onClick={() => setPick(r)}>
          <Avatar name={r.name} size={32} me={r.id === meId} />
          <span>
            <b>{r.name}</b>
            <small>{r.id === meId ? 'You' : (r.teamName ?? '')}</small>
          </span>
        </button>
      </th>
      <td className="score-cell">
        <b>
          <Num value={r.result.finalScore!} format={(n) => n.toFixed(2)} />
        </b>
      </td>
      {COLS.map((k) => {
        const ok = onTarget(k, r.result[k], view.settings)
        return (
          <td key={k} className={ok === false ? 'off' : ok ? 'on' : ''}>
            {show(k, r.result[k])}
          </td>
        )
      })}
    </motion.tr>
  )
  return (
    <div className="ranking">
      <Podium rows={board.rows} meId={meId} onPick={setPick} />
      <Card
        title={staff ? `All ${board.ranked} ranked dealers` : 'Top 10'}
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
          ) : (
            <span className="muted small">Choose a name to compare their stats with yours</span>
          )
        }
      >
        <div className="scroll">
          <table className="data ranks">
            <thead>
              <tr>
                <th scope="col" className="left">Rank</th>
                <th scope="col" className="left name">Dealer</th>
                <th scope="col">Score</th>
                {COLS.map((k) => (
                  <th key={k} scope="col">
                    {METRICS[k].short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map(line)}
              {extra && (
                <>
                  <tr className="gap" aria-hidden="true">
                    <td colSpan={COLS.length + 3} />
                  </tr>
                  {line(extra)}
                </>
              )}
            </tbody>
          </table>
          {!list.length && <Empty icon="search" title="No dealer matches" />}
        </div>
        <p className="muted small table-note">
          Red marks a stat outside its target. {staff ? '' : 'Only the top 10 are listed. Your own place is always shown.'}
        </p>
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
