import { useEffect, useState } from 'react'
import { ago } from './components/Feed.tsx'
import { Floor } from './components/Floor.tsx'
import { Levels } from './components/Levels.tsx'
import { MyStats } from './components/MyStats.tsx'
import { Ranking } from './components/Ranking.tsx'
import { SignIn } from './components/SignIn.tsx'
import { usePortal } from './live.ts'

const TABS = ['stats', 'ranking', 'levels'] as const
type Tab = (typeof TABS)[number]
const fromHash = (): Tab => TABS.find((t) => t === location.hash.slice(1)) ?? 'stats'

function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function App() {
  const portal = usePortal()
  const { view, status } = portal
  const now = useNow()
  const [tab, setTab] = useState<Tab>(fromHash)
  useEffect(() => {
    const sync = () => {
      setTab(fromHash())
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', sync)
    return () => removeEventListener('hashchange', sync)
  }, [])

  if (!view) return status === 'signed-out' ? <SignIn portal={portal} /> : <p className="loading">{status === 'reconnecting' ? 'Connecting to the portal…' : 'Loading your stats…'}</p>

  const labels: Record<Tab, string> = { stats: view.role === 'dealer' ? 'My stats' : 'Floor', ranking: 'Ranking', levels: 'Levels' }
  return (
    <>
      <header className="top">
        <a href="#stats" className="brand">Dealer portal</a>
        <nav aria-label="Main">
          {TABS.map((t) => <a key={t} href={`#${t}`} aria-current={t === tab ? 'page' : undefined}>{labels[t]}</a>)}
        </nav>
        <p className={`live ${status}`} role="status">
          <i aria-hidden="true" />{status === 'live' ? 'Live' : 'Reconnecting'}<span>, updated {ago(Math.min(view.updatedAt, now), now)}</span>
        </p>
        <button className="plain" onClick={portal.signOut}>{portal.demo ? 'Switch view' : 'Sign out'}</button>
      </header>
      {view.sample && <p className="sample">Sample data. Everyone and everything here is made up.</p>}
      {tab === 'ranking' ? <Ranking view={view} />
        : tab === 'levels' ? <Levels view={view} />
        : view.role === 'dealer' ? <MyStats view={view} now={now} />
        : <Floor view={view} now={now} />}
    </>
  )
}
