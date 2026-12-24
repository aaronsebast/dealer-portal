import { motion } from 'motion/react'
import type { View } from '../../shared/types.ts'
import { Chip } from './Chip.tsx'

export function Levels({ view }: { view: View }) {
  const me = view.role === 'dealer' ? view.me : null
  const next = me ? view.levels.find((l) => l.level > (me.level ?? 0)) : undefined
  const count = (level: number) => view.board.filter((r) => r.level === level).length
  const gap = me && next ? Math.max(0, Math.round((next.minScore - me.score) * 10) / 10) : 0
  return (
    <main className="page levels">
      <header className="page-head">
        <h1>Levels and bonuses</h1>
        {me && (
          <p>
            {next
              ? gap
                ? `You are on level ${me.level ?? 'not set yet'}. You need ${gap} more points for level ${next.level}.`
                : `Your score is high enough for level ${next.level}. The pit boss confirms level changes.`
              : `You are on level ${me.level ?? 'not set yet'}, the highest there is.`}
          </p>
        )}
      </header>
      {view.levels.length ? (
        <ol className="ladder">
          {[...view.levels].reverse().map((l, i) => {
            const mine = me?.level === l.level
            const reached = me ? (me.level ?? 0) >= l.level : true
            return (
              <li key={l.level} className={`${mine ? 'mine' : ''}${reached ? '' : ' ahead'}`} style={{ '--step': view.levels.length - 1 - i } as React.CSSProperties}>
                <Chip level={l.level} size={56} />
                <div>
                  <h2>{l.bonus || 'Bonus not set'}</h2>
                  <p>{l.minScore ? `Final score of ${l.minScore} or more` : 'Starting level'}</p>
                </div>
                {mine
                  ? <motion.b layoutId="here" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 16, delay: 0.3 }}>You</motion.b>
                  : !me && <b className="count">{count(l.level)} dealers</b>}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="empty">Add a Levels tab to the sheet to show each level and its bonus.</p>
      )}
    </main>
  )
}
