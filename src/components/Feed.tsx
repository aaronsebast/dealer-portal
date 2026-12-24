import { AnimatePresence, motion } from 'motion/react'
import type { LiveEvent } from '../../shared/types.ts'

export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 5) return 'just now'
  if (s < 60) return `${s} s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

const MARK = { good: ['▲', 'Better'], bad: ['▼', 'Worse'], neutral: ['●', 'Changed'] } as const

export function Feed({ events, now, names }: { events: Omit<LiveEvent, 'dealerId'>[]; now: number; names?: boolean }) {
  if (!events.length) return <p className="empty">Changes made by the pit boss will show up here.</p>
  return (
    <ul className="feed">
      <AnimatePresence initial={false}>
        {events.map((e) => (
          <motion.li key={e.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            <div>
              <i className={e.tone} role="img" aria-label={MARK[e.tone][1]}>{MARK[e.tone][0]}</i>
              <p>{names && <b>{e.name} </b>}{e.text}</p>
              <time>{ago(e.at, now)}</time>
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  )
}
