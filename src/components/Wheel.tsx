import { animate, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { Num } from './Num.tsx'

const POCKETS = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
const STEP = 360 / POCKETS.length
const TRACK = 186
const LENGTH = 2 * Math.PI * TRACK

const at = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180
  return `${(200 + r * Math.cos(a)).toFixed(2)} ${(200 + r * Math.sin(a)).toFixed(2)}`
}
const pocket = (i: number) => {
  const a = (i - 0.5) * STEP
  const b = (i + 0.5) * STEP
  return `M${at(166, a)}A166 166 0 0 1 ${at(166, b)}L${at(112, b)}A112 112 0 0 0 ${at(112, a)}Z`
}

/**
 * The final score as a roulette wheel. The ball runs the rim and stops at the score:
 * the top is 0, a full lap is 100, and the lit part of the rim is what has been earned.
 */
export function Wheel({ score }: { score: number }) {
  const rotor = useRef<SVGSVGElement>(null)
  const ball = useRef<HTMLDivElement>(null)
  const arc = useRef<SVGCircleElement>(null)
  const shown = useRef({ ball: 0, spin: 520 })
  const still = useReducedMotion()

  // The rotor idles slowly and is given a push on load and whenever the score changes.
  useEffect(() => {
    if (still) return
    let angle = 0
    let last = performance.now()
    let frame = requestAnimationFrame(function turn(now) {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const s = shown.current
      s.spin += (5 - s.spin) * (1 - Math.exp(-dt * 1.1))
      angle = (angle - s.spin * dt) % 360
      if (rotor.current) rotor.current.style.transform = `rotate(${angle}deg)`
      frame = requestAnimationFrame(turn)
    })
    return () => cancelAnimationFrame(frame)
  }, [still])

  useEffect(() => {
    const target = score * 3.6
    const place = (deg: number) => {
      shown.current.ball = deg
      if (ball.current) ball.current.style.transform = `rotate(${deg}deg)`
    }
    const fill = (portion: number) => arc.current?.setAttribute('stroke-dasharray', `${portion * LENGTH} ${LENGTH}`)
    if (still) {
      place(target)
      return fill(score / 100)
    }
    const from = shown.current.ball % 360
    const first = shown.current.ball === 0
    const laps = first ? 3 : 1
    if (!first) shown.current.spin = 240
    const run = animate(from, target + laps * 360, {
      duration: first ? 3.4 : 2,
      ease: [0.12, 0.6, 0.15, 1],
      onUpdate: place,
      onComplete: () => place(target),
    })
    const grow = animate(first ? 0 : from / 360, score / 100, { duration: first ? 3.4 : 2, ease: [0.3, 0, 0.1, 1], onUpdate: fill })
    return () => {
      run.stop()
      grow.stop()
    }
  }, [score, still])

  return (
    <div className="wheel" role="img" aria-label={`Final score ${score} out of 100`}>
      <svg viewBox="0 0 400 400" className="wheel-rim">
        <circle cx="200" cy="200" r="199" className="rim" />
        <circle cx="200" cy="200" r={TRACK} className="track" />
        <circle ref={arc} cx="200" cy="200" r={TRACK} className="earned" transform="rotate(-90 200 200)" strokeDasharray={`0 ${LENGTH}`} />
      </svg>
      <svg viewBox="0 0 400 400" className="wheel-rotor" ref={rotor}>
        {POCKETS.map((n, i) => (
          <g key={n}>
            <path d={pocket(i)} className={i === 0 ? 'zero' : i % 2 ? 'red' : 'black'} />
            <text x="200" y="52" transform={`rotate(${i * STEP} 200 200)`}>{n}</text>
          </g>
        ))}
        <circle cx="200" cy="200" r="112" className="cone" />
        {[0, 90, 180, 270].map((d) => <path key={d} d="M196 96h8l-2 22h-4Z" className="fret" transform={`rotate(${d} 200 200)`} />)}
      </svg>
      <div className="wheel-ball" ref={ball}><i /></div>
      <div className="wheel-hub">
        <strong><Num value={score} from={0} /></strong>
        <span>final score</span>
      </div>
    </div>
  )
}
