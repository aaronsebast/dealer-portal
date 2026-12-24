/** A casino chip. Color belongs to the level, so a dealer's chip looks the same everywhere. */
const COLORS = ['#ffffff', '#ffffff', '#d6243b', '#14985f', '#15192a', '#7a3fc4']

export const chipColor = (level: number | null) => COLORS[Math.min(5, Math.max(1, level ?? 1))]!

export function Chip({ level, size = 44, label }: { level: number | null; size?: number; label?: string }) {
  const color = chipColor(level)
  const light = color === '#ffffff'
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className="chip" role="img" aria-label={label ?? `Level ${level ?? 'not set'}`}>
      <circle cx="24" cy="24" r="23" fill={color} stroke={light ? '#1b4fb8' : color} strokeWidth="1.5" />
      <circle cx="24" cy="24" r="20" fill="none" stroke={light ? '#1b4fb8' : '#ffffff'} strokeWidth="6" strokeDasharray="7.85 13.09" />
      <circle cx="24" cy="24" r="14.5" fill={color} stroke={light ? '#1b4fb8' : '#ffffff'} strokeWidth="1.5" />
      <text x="24" y="31" textAnchor="middle" fill={light ? '#123a8c' : '#ffffff'}>{level ?? '?'}</text>
    </svg>
  )
}
