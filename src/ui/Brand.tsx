import { motion } from 'motion/react'

const TICKS = Array.from({ length: 24 }, (_, i) => i * 15)

/**
 * The portal's own mark: a bezel of 24 frets, like a wheel or a watch, around a four-point star.
 * A company that adopts the portal can swap in its official logo.
 */
export function Emblem({ size = 40, animate = false }: { size?: number; animate?: boolean }) {
  const draw = (delay: number) =>
    animate
      ? { initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 }, transition: { duration: 1.1, delay, ease: [0.65, 0, 0.35, 1] as const } }
      : {}
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className="emblem" aria-hidden="true">
      <motion.circle cx="32" cy="32" r="30" className="em-ring" {...draw(0)} />
      <motion.circle cx="32" cy="32" r="21.5" className="em-ring thin" {...draw(0.25)} />
      <g className="em-ticks">
        {TICKS.map((deg, i) => (
          <motion.line
            key={deg}
            x1="32"
            y1="4.5"
            x2="32"
            y2={i % 6 === 0 ? 10.5 : 8.5}
            transform={`rotate(${deg} 32 32)`}
            {...(animate ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { delay: 0.5 + i * 0.025 } } : {})}
          />
        ))}
      </g>
      <motion.path
        d="M32 17c1.1 9.4 5.6 13.9 15 15-9.4 1.1-13.9 5.6-15 15-1.1-9.4-5.6-13.9-15-15 9.4-1.1 13.9-5.6 15-15z"
        className="em-star"
        {...(animate
          ? { initial: { scale: 0, rotate: -90, opacity: 0 }, animate: { scale: 1, rotate: 0, opacity: 1 }, transition: { delay: 1.05, type: 'spring', stiffness: 160, damping: 14 } }
          : {})}
        style={{ transformOrigin: '32px 32px' }}
      />
    </svg>
  )
}

export function Wordmark({ name, tagline, size = 40 }: { name: string; tagline?: string; size?: number }) {
  return (
    <span className="wordmark">
      <Emblem size={size} />
      <span>
        <b>{name}</b>
        {tagline && <small>{tagline}</small>}
      </span>
    </span>
  )
}

export function Loading({ name, note }: { name: string; note?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <Emblem size={96} animate />
      <motion.p className="loading-name" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2, duration: 0.6 }}>
        {name}
      </motion.p>
      <motion.span className="loading-bar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4 }}>
        <i />
      </motion.span>
      <span className="sr-only">{note ?? 'Loading'}</span>
      {note && <p className="loading-note">{note}</p>}
    </div>
  )
}
