import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

export interface Series {
  name: string
  values: (number | null)[]
  tone: 'you' | 'top' | 'context'
}

const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

function niceRange(values: number[]): [number, number, number] {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = Math.max(hi - lo, 1)
  const step = [1, 2, 5, 10, 20, 25, 50].find((s) => span / s <= 4) ?? 100
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step, step]
}

/** Line chart with one y axis, a hover crosshair, a legend, and names at the line ends. */
export function LineChart({ labels, series, height = 240, format = (n: number) => n.toFixed(1), label }: { labels: string[]; series: Series[]; height?: number; format?: (n: number) => string; label: string }) {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  if (!all.length) return <p className="muted">No scores yet.</p>
  const [lo, hi, step] = niceRange(all)
  const pad = { l: 34, r: width < 480 ? 16 : 96, t: 14, b: 28 }
  const w = Math.max(10, width - pad.l - pad.r)
  const h = height - pad.t - pad.b
  const x = (i: number) => pad.l + (labels.length < 2 ? w / 2 : (i / (labels.length - 1)) * w)
  const y = (v: number) => pad.t + h - ((v - lo) / (hi - lo || 1)) * h
  const ticks: number[] = []
  for (let t = lo; t <= hi + 1e-9; t += step) ticks.push(t)
  const pathOf = (values: (number | null)[]) =>
    values.reduce((d, v, i) => (v === null ? d : `${d}${d && values[i - 1] !== null && values[i - 1] !== undefined ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`), '')
  const move = (e: React.PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - box.left) / box.width) * (labels.length - 1))
    setHover(Math.max(0, Math.min(labels.length - 1, i)))
  }
  const ends = series
    .map((s) => {
      const i = s.values.findLastIndex((v) => v !== null)
      return { s, i, v: s.values[i] ?? null }
    })
    .filter((e) => e.v !== null)
    .sort((a, b) => y(a.v!) - y(b.v!))
  // Keep end labels apart.
  const labelY: number[] = []
  ends.forEach((e, k) => labelY.push(Math.max(y(e.v!), k ? labelY[k - 1]! + 15 : -Infinity)))
  return (
    <figure className="chart" ref={ref} aria-label={label}>
      {series.length > 1 && (
        <figcaption className="legend">
          {series.map((s) => (
            <span key={s.name} className={`key ${s.tone}`}>
              <i />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
      <svg width={width} height={height} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t} className="grid">
            <line x1={pad.l} x2={pad.l + w} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {labels.map((l, i) => (
          <text key={l + i} className="axis" x={x(i)} y={height - 8} textAnchor="middle">
            {l}
          </text>
        ))}
        {series.map((s) => (
          <motion.path key={s.name} d={pathOf(s.values)} className={`line ${s.tone}`} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.4, 0, 0.2, 1] }} />
        ))}
        {series.map((s) =>
          s.values.map((v, i) => (v === null ? null : <circle key={`${s.name}${i}`} className={`dot ${s.tone}`} cx={x(i)} cy={y(v)} r={hover === i ? 5 : s.tone === 'you' ? 3.5 : 0} />)),
        )}
        {width >= 480 &&
          ends.map((e, k) => (
            <text key={e.s.name} className={`end ${e.s.tone}`} x={x(e.i) + 10} y={labelY[k]! + 4}>
              {e.s.name}
            </text>
          ))}
        {hover !== null && <line className="cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + h} />}
        <rect x={pad.l - 10} y={0} width={w + 20} height={height} fill="transparent" onPointerMove={move} onPointerLeave={() => setHover(null)} />
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: Math.min(Math.max(x(hover), 90), width - 90), top: 6 }}>
          <b>{labels[hover]}</b>
          {series.map((s) => (
            <span key={s.name} className={`key ${s.tone}`}>
              <i />
              {s.name}
              <em>{s.values[hover] === null || s.values[hover] === undefined ? '–' : format(s.values[hover]!)}</em>
            </span>
          ))}
        </div>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th>Month</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={l + i}>
              <th>{l}</th>
              {series.map((s) => (
                <td key={s.name}>{s.values[i] === null || s.values[i] === undefined ? '–' : format(s.values[i]!)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

/**
 * Where a value sits against its target. The shaded side is inside the target.
 */
export function Gauge({ value, target, better, min, max, label }: { value: number | null; target: number; better: 'lower' | 'higher'; min: number; max: number; label: string }) {
  const pos = (v: number) => `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`
  const t = pos(target)
  return (
    <div className="gauge" role="img" aria-label={label}>
      <span className="zone" style={better === 'lower' ? { left: 0, width: t } : { left: t, right: 0 }} />
      <span className="mark" style={{ left: t }} />
      {value !== null && <motion.span className="needle" initial={false} animate={{ left: pos(value) }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />}
    </div>
  )
}

/** Progress ring, used for lucky points. */
export function Ring({ value, max, size = 120, children }: { value: number; max: number; size?: number; children?: React.ReactNode }) {
  const r = 44
  const c = 2 * Math.PI * r
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} className="ring-track" />
        <motion.circle cx="50" cy="50" r={r} className="ring-fill" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - Math.min(1, value / max)) }} transition={{ duration: 1.2, ease: [0.3, 0, 0.1, 1] }} transform="rotate(-90 50 50)" />
      </svg>
      <div className="ring-text">{children}</div>
    </div>
  )
}

/** Horizontal bars, one series. Values are written at the end of each bar. */
export function Bars({ rows, format, max, label }: { rows: { label: string; value: number | null; note?: string; highlight?: boolean }[]; format: (n: number) => string; max?: number; label: string }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value ?? 0))
  return (
    <ul className="bars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.label} className={r.highlight ? 'highlight' : ''}>
          <span className="bar-label">
            {r.label}
            {r.note && <small>{r.note}</small>}
          </span>
          <span className="bar-track">
            <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: r.value === null ? 0 : Math.max(0.01, r.value / top) }} transition={{ duration: 0.9, ease: [0.2, 0.7, 0.2, 1] }} />
          </span>
          <b>{r.value === null ? '–' : format(r.value)}</b>
        </li>
      ))}
    </ul>
  )
}
