import { motion } from 'motion/react'
import { useRef } from 'react'
import type { BoardRow, View } from '../../shared/types.ts'
import { Chip, chipColor } from './Chip.tsx'
import { Num } from './Num.tsx'
import { Rules } from './Rules.tsx'

const HEIGHTS = [9, 6, 4]
const ORDINAL = ['1st', '2nd', '3rd']

function Podium({ rows }: { rows: BoardRow[] }) {
  return (
    <ol className="podium">
      {rows.map((row, place) => (
        <motion.li key={row.key} layout transition={{ type: 'spring', stiffness: 220, damping: 26 }} className={`place-${place}${row.isMe ? ' me' : ''}`}>
          <p className="who"><b>{row.name}</b><span><Num value={row.score} /></span></p>
          <div className="stack" aria-hidden="true">
            {Array.from({ length: HEIGHTS[place]! }, (_, i) => (
              <motion.i
                key={i}
                style={{ '--chip': chipColor(row.level) } as React.CSSProperties}
                className={chipColor(row.level) === '#ffffff' ? 'light' : ''}
                initial={{ y: -260, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.12 * (2 - place) + i * 0.06, type: 'spring', stiffness: 420, damping: 24 }}
              />
            ))}
          </div>
          <p className="ordinal">{ORDINAL[row.rank - 1] ?? `${row.rank}th`}</p>
        </motion.li>
      ))}
    </ol>
  )
}

function Move({ move }: { move: number }) {
  if (!move) return <span className="move" aria-label="No change today">–</span>
  return (
    <span className={`move ${move > 0 ? 'good' : 'bad'}`} aria-label={`${move > 0 ? 'Up' : 'Down'} ${Math.abs(move)} today`}>
      {move > 0 ? '▲' : '▼'} {Math.abs(move)}
    </span>
  )
}

export function Ranking({ view }: { view: View }) {
  const mine = useRef<HTMLLIElement>(null)
  const me = view.board.find((r) => r.isMe)
  const top = view.board[0]?.score ?? 0
  return (
    <main className="page ranking">
      <header className="page-head">
        <h1>Ranking</h1>
        <p>{view.period}. {view.board.length} dealers, sorted by final score.</p>
        {me && me.rank > 3 && (
          <button className="plain" onClick={() => mine.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>Find me</button>
        )}
      </header>
      <Podium rows={view.board.slice(0, 3)} />
      <div className="paper">
        <div className="rank-head" aria-hidden="true"><span>Rank</span><span>Dealer</span><span>Today</span><span>Score</span></div>
        <ol className="ranks">
          {view.board.map((row) => (
            <motion.li key={row.key} layout="position" ref={row.isMe ? mine : undefined} className={row.isMe ? 'me' : ''} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
              <span className="n">{row.rank}</span>
              <Chip level={row.level} size={34} />
              <span className="name">{row.name}{row.isMe && <em>You</em>}</span>
              <Move move={row.move} />
              <span className="score"><Num value={row.score} /></span>
              <motion.i className="bar" aria-hidden="true" initial={false} animate={{ scaleX: top ? row.score / 100 : 0 }} />
            </motion.li>
          ))}
        </ol>
      </div>
      <Rules rules={view.rules} />
    </main>
  )
}
