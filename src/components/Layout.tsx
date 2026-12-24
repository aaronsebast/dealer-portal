import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { formatValue, METRICS } from '../../shared/score.ts'
import type { DealerDetail, MetricScore } from '../../shared/types.ts'
import { Num } from './Num.tsx'

/** One box of the printed layout: the value, its target, and the points it earned. */
function Box({ metric }: { metric: MetricScore }) {
  const { label, unit, digits } = METRICS[metric.key]
  const { value, points, max } = metric
  const last = useRef(value)
  const [change, setChange] = useState<{ id: number; text: string; good: boolean } | null>(null)

  useEffect(() => {
    const before = last.current
    last.current = value
    if (before === null || value === null || before === value) return
    const diff = value - before
    const good = diff > 0 === metric.full > metric.zero
    setChange({ id: Date.now(), good, text: `${diff > 0 ? '+' : '−'}${Number(Math.abs(diff).toFixed(digits))}` })
    const t = setTimeout(() => setChange(null), 2600)
    return () => clearTimeout(t)
  }, [value, digits, metric.full, metric.zero])

  return (
    <li className={`box box-${metric.key}${change ? (change.good ? ' up' : ' down') : ''}`}>
      <h3>{label}</h3>
      <p className="value">
        {value === null ? <em>No data</em> : <><Num value={value} digits={Number.isInteger(value) ? 0 : digits} />{unit && <small>{unit}</small>}</>}
        <AnimatePresence>
          {change && (
            <motion.b
              key={change.id}
              className={change.good ? 'good' : 'bad'}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
            >
              {change.text}
            </motion.b>
          )}
        </AnimatePresence>
      </p>
      {value === null ? (
        <p className="points">Not counted in your score</p>
      ) : (
        <>
          <div className="meter" aria-hidden="true">
            <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: max ? points / max : 0 }} transition={{ duration: 1, ease: [0.2, 0.7, 0.2, 1] }} />
          </div>
          <p className="points">
            <span>{points} of {max} points</span>
            <span>Target {formatValue(metric.key, metric.full)}</span>
          </p>
        </>
      )}
    </li>
  )
}

export function StatLayout({ dealer }: { dealer: DealerDetail }) {
  return <ul className="layout">{dealer.metrics.map((m) => <Box key={m.key} metric={m} />)}</ul>
}

export function MistakeLog({ dealer }: { dealer: DealerDetail }) {
  return dealer.mistakes.length ? (
    <ul className="log">
      {dealer.mistakes.map((m, i) => (
        <li key={dealer.mistakes.length - i}>
          <time>{m.date}</time>
          <div>
            <b>{m.type}</b>
            <span>{m.game}{m.comment && `. ${m.comment}`}</span>
          </div>
        </li>
      ))}
    </ul>
  ) : (
    <p className="empty">No mistakes logged this period.</p>
  )
}
