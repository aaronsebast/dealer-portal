import { animate, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

/** A number that rolls to its new value instead of jumping. */
export function Num({ value, digits = 1, from }: { value: number; digits?: number; from?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const last = useRef(from ?? value)
  const still = useReducedMotion()
  useEffect(() => {
    const show = (n: number) => {
      last.current = n
      if (ref.current) ref.current.textContent = n.toFixed(digits)
    }
    if (still || last.current === value) return show(value)
    const run = animate(last.current, value, { duration: from !== undefined && last.current === from ? 2.4 : 0.9, ease: [0.2, 0.7, 0.2, 1], onUpdate: show })
    return () => run.stop()
  }, [value, digits, still, from])
  return <span ref={ref}>{last.current.toFixed(digits)}</span>
}
