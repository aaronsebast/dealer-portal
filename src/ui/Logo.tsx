import luckyUrl from '../assets/logo-lucky.png'
import streakUrl from '../assets/logo-streak.png'
import taglineUrl from '../assets/logo-tagline.png'

/** Centres of the 56 bulbs in LUCKY, measured from the logo, left to right. */
const BULBS: [number, number][] = [
  [120.2, 27.4],
  [120.2, 46.5],
  [120.2, 65.7],
  [120.2, 84.8],
  [120.3, 103.8],
  [120.3, 123.0],
  [139.3, 123.1],
  [158.4, 123.1],
  [198.9, 26.8],
  [199.0, 45.9],
  [199.0, 65.0],
  [199.0, 84.1],
  [203.6, 102.8],
  [215.4, 118.5],
  [234.4, 122.9],
  [253.1, 118.2],
  [264.9, 102.4],
  [269.7, 83.9],
  [269.8, 45.6],
  [269.8, 64.8],
  [269.8, 26.5],
  [324.4, 73.6],
  [327.7, 92.2],
  [327.8, 55.4],
  [337.3, 40.4],
  [337.4, 107.2],
  [352.4, 118.3],
  [352.5, 29.2],
  [371.1, 24.9],
  [371.1, 122.9],
  [389.7, 28.1],
  [389.7, 119.8],
  [405.1, 108.9],
  [405.3, 39.0],
  [459.9, 103.8],
  [459.9, 123.1],
  [460.0, 27.4],
  [460.0, 46.5],
  [460.0, 65.6],
  [460.0, 84.7],
  [478.8, 74.7],
  [488.7, 58.2],
  [488.9, 90.9],
  [498.5, 42.0],
  [498.9, 107.2],
  [508.4, 25.7],
  [509.0, 123.5],
  [575.6, 26.2],
  [585.8, 45.2],
  [595.3, 63.9],
  [606.5, 123.1],
  [606.5, 101.8],
  [606.6, 81.3],
  [617.9, 63.9],
  [627.9, 44.9],
  [637.8, 26.2],
]

/**
 * The Lucky Streak logo, built into the portal. It cannot be uploaded, swapped or removed.
 * `intro`: the lines come in one by one and the bulbs light up in a sweep, like a marquee being switched on.
 * `idle`: a light runs across the bulbs now and then.
 */
export function Logo({ compact, motion, className = '' }: { compact?: boolean; motion?: 'intro' | 'idle'; className?: string }) {
  return (
    <span className={`ls-logo${compact ? ' compact' : ''}${motion ? ` ${motion}` : ''} ${className}`} role="img" aria-label={compact ? 'Lucky Streak' : 'Lucky Streak. Live to play live'}>
      <span className="ls-line ls-lucky">
        <img src={luckyUrl} alt="" draggable={false} />
        <svg viewBox="0 0 767 147" aria-hidden="true">
          {BULBS.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="7.2" style={{ animationDelay: `${(x / 767) * 0.9}s` }} />
          ))}
        </svg>
      </span>
      <img className="ls-line ls-streak" src={streakUrl} alt="" draggable={false} />
      {!compact && <img className="ls-line ls-tagline" src={taglineUrl} alt="" draggable={false} />}
    </span>
  )
}
