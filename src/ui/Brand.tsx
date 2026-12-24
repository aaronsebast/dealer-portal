/** App icon: a rounded tile with a betting chip, drawn in two flat colours. */
export function AppIcon({ size = 36 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className="app-icon" aria-hidden="true">
      <rect width="48" height="48" rx="12" className="ai-tile" />
      <circle cx="24" cy="24" r="13" className="ai-chip" />
      <circle cx="24" cy="24" r="13" className="ai-edge" strokeDasharray="5.1 5.1" />
      <circle cx="24" cy="24" r="7.5" className="ai-inner" />
      <path d="M21.5 20.5h3.2a2.3 2.3 0 0 1 0 4.6h-3.2v-4.6zm0 4.6v3.4" className="ai-mark" />
    </svg>
  )
}

export function Wordmark({ name, sub }: { name: string; sub?: string }) {
  return (
    <span className="wordmark">
      <AppIcon size={38} />
      <span>
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  )
}

export function Loading({ name, note }: { name: string; note?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div className="loading-icon">
        <AppIcon size={64} />
      </div>
      <p className="loading-name">{name}</p>
      <span className="loading-bar" aria-hidden="true">
        <i />
      </span>
      <p className="loading-note">{note ?? 'Loading your stats'}</p>
    </div>
  )
}
