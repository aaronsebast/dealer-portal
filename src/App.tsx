import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ROLE_NAMES } from '../shared/actions.ts'
import { monthName } from '../shared/metrics.ts'
import type { LockedView, MonthKey, StaffView, View } from '../shared/types.ts'
import { DealerBoard, Evaluations, LuckyPage, Performance } from './pages/Dealer.tsx'
import { Account, Activity, LuckyAdmin, NoticesPage, People, Rules, SyncPage } from './pages/Admin.tsx'
import { ChangePassword, Login } from './pages/Login.tsx'
import { Ranking } from './pages/Ranking.tsx'
import { Directory, StudioOverview, TeamOverview } from './pages/Staff.tsx'
import { usePortal, type Portal } from './portal.ts'
import { useTheme } from './theme.ts'
import { Loading, Wordmark } from './ui/Brand.tsx'
import { Icon, type IconName } from './ui/icons.tsx'
import { ago, Avatar, Empty, Toasts, useNow, useToast } from './ui/kit.tsx'

interface NavItem {
  route: string
  label: string
  icon: IconName
  title?: string
  month?: boolean
}

const NAV: Record<View['role'], NavItem[]> = {
  dealer: [
    { route: 'home', label: 'Dashboard', icon: 'home', month: true },
    { route: 'ranking', label: 'Ranking', icon: 'trophy', month: true },
    { route: 'performance', label: 'Performance', icon: 'list', title: 'Your performance' },
    { route: 'evaluations', label: 'Evaluations', icon: 'clipboard', title: 'Your evaluations' },
    { route: 'lucky', label: 'Lucky points', icon: 'clover', month: true },
    { route: 'notices', label: 'Notices', icon: 'megaphone' },
    { route: 'account', label: 'Account', icon: 'user' },
  ],
  tm: [
    { route: 'home', label: 'Team overview', icon: 'home', month: true },
    { route: 'ranking', label: 'Ranking', icon: 'trophy', month: true },
    { route: 'dealers', label: 'Dealers', icon: 'users', month: true },
    { route: 'notices', label: 'Notices', icon: 'megaphone' },
    { route: 'account', label: 'Account', icon: 'user' },
  ],
  om: [
    { route: 'home', label: 'Overview', icon: 'home', title: 'Studio overview', month: true },
    { route: 'ranking', label: 'Ranking', icon: 'trophy', month: true },
    { route: 'dealers', label: 'Dealers', icon: 'users', month: true },
    { route: 'lucky', label: 'Lucky points', icon: 'clover', month: true },
    { route: 'people', label: 'People and teams', icon: 'key' },
    { route: 'notices', label: 'Notices', icon: 'megaphone' },
    { route: 'rules', label: 'Rules and targets', icon: 'sliders' },
    { route: 'sync', label: 'Sheet sync', icon: 'sync' },
    { route: 'activity', label: 'Activity log', icon: 'history' },
    { route: 'account', label: 'Account', icon: 'user' },
  ],
}

const routeFromHash = () => location.hash.slice(1) || 'home'

function useRoute() {
  const [route, setRoute] = useState(routeFromHash)
  useEffect(() => {
    const sync = () => {
      setRoute(routeFromHash())
      document.querySelector('main.content')?.scrollTo?.(0, 0)
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', sync)
    return () => removeEventListener('hashchange', sync)
  }, [])
  return route
}

const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

/** Pops up changes that matter to this person as they arrive. */
function useLiveToasts(view: View | null) {
  const toast = useToast()
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!view) return
    if (!seen.current) {
      seen.current = new Set(view.feed.map((e) => e.id))
      return
    }
    const fresh = view.feed.filter((e) => !seen.current!.has(e.id))
    fresh.forEach((e) => seen.current!.add(e.id))
    const mine = fresh.filter((e) => (view.role === 'dealer' ? true : e.kind === 'notice' || e.kind === 'rules'))
    const head = mine.find((e) => e.kind !== 'stat') ?? mine[0]
    if (head) {
      toast({
        title: view.role === 'dealer' && head.kind === 'stat' ? 'Your stats just updated' : head.kind === 'notice' ? 'New notice' : head.kind === 'rules' ? 'Rules updated' : head.kind === 'lucky' ? 'Lucky points added' : 'Update',
        body: head.text + (mine.length > 1 ? ` and ${mine.length - 1} more` : ''),
        tone: head.tone,
      })
    }
  }, [view, toast])
}

function Shell({ portal, view }: { portal: Portal; view: View }) {
  const route = useRoute()
  const now = useNow()
  const [theme, setTheme] = useTheme()
  const [menu, setMenu] = useState(false)
  const [month, setMonth] = useState<MonthKey>(view.months[0] ?? '')
  useEffect(() => {
    if (!view.months.includes(month) && view.months[0]) setMonth(view.months[0])
  }, [view.months, month])
  useEffect(() => setMenu(false), [route])
  useLiveToasts(view)

  const nav = NAV[view.role]
  const dealerId = route.startsWith('dealer-') ? route.slice(7) : null
  const staffProfile = dealerId && view.role !== 'dealer' ? (view as StaffView).profiles.find((p) => p.person.id === dealerId) : null
  const item = nav.find((n) => n.route === route) ?? (dealerId ? { route, label: 'Dealer', icon: 'user' as const, month: true } : nav[0]!)
  const first = view.me.name.split(' ')[0]
  const title = staffProfile ? staffProfile.person.name : route === 'home' && view.role === 'dealer' ? `${greeting()}, ${first}` : route === 'home' && view.role === 'tm' ? (view.teamName ?? 'Studio overview') : (item.title ?? item.label)
  const subtitle = staffProfile
    ? `${staffProfile.person.id}${staffProfile.teamName ? `, ${staffProfile.teamName}` : ''}`
    : route === 'home' && view.role === 'dealer'
      ? `${view.me.id}${view.teamName ? `, ${view.teamName}` : ''}`
      : route === 'home' && view.role === 'tm'
        ? 'Your team, live from the sheets'
        : null
  const stale = !view.syncedAt || now - view.syncedAt > 3 * 60_000
  const toggleTheme = () => setTheme(document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark')

  let page: React.ReactNode
  const staff = view.role !== 'dealer' ? (view as StaffView) : null
  if (dealerId) {
    page = staffProfile ? <DealerBoard view={staff!} profile={staffProfile} month={month} now={now} self={false} /> : <Empty icon="user" title="No dealer with that ID" />
  } else if (route === 'ranking') page = <Ranking view={view} month={month} />
  else if (route === 'notices') page = <NoticesPage view={view} act={portal.act} now={now} />
  else if (route === 'account') page = <Account view={view} portal={portal} theme={theme} setTheme={setTheme} />
  else if (view.role === 'dealer') {
    if (route === 'performance') page = <Performance view={view} />
    else if (route === 'evaluations') page = <Evaluations profile={view.profile} initial={month} />
    else if (route === 'lucky') page = <LuckyPage view={view} month={month} />
    else page = <DealerBoard view={view} profile={view.profile} month={month} now={now} self />
  } else if (route === 'dealers') page = <Directory view={staff!} month={month} />
  else if (view.role === 'om' && route === 'lucky') page = <LuckyAdmin view={staff!} act={portal.act} month={month} />
  else if (view.role === 'om' && route === 'people') page = <People view={staff!} act={portal.act} now={now} />
  else if (view.role === 'om' && route === 'rules') page = <Rules view={staff!} act={portal.act} />
  else if (view.role === 'om' && route === 'sync') page = <SyncPage view={staff!} now={now} />
  else if (view.role === 'om' && route === 'activity') page = <Activity view={staff!} now={now} />
  else page = view.role === 'tm' ? <TeamOverview view={staff!} month={month} now={now} /> : <StudioOverview view={staff!} month={month} now={now} />

  return (
    <div className={`shell${menu ? ' menu-open' : ''}`}>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Main menu">
        <div className="side-top">
          <a href="#home" className="side-brand" aria-label={`${portal.config.brand.name}, home`}>
            <Wordmark name={portal.config.brand.name} tagline={portal.config.brand.tagline} size={38} />
          </a>
          <button className="icon-btn side-close" onClick={() => setMenu(false)} aria-label="Close menu">
            <Icon name="close" />
          </button>
        </div>
        <nav>
          {nav.map((n) => (
            <a key={n.route} href={`#${n.route}`} aria-current={n.route === route || (n.route === 'dealers' && dealerId) ? 'page' : undefined}>
              <Icon name={n.icon} size={19} />
              <span>{n.label}</span>
            </a>
          ))}
        </nav>
        <div className="side-user">
          <Avatar name={view.me.name} size={38} me />
          <span>
            <b>{view.me.name}</b>
            <small>{ROLE_NAMES[view.role]}</small>
          </span>
          <button className="icon-btn" onClick={portal.signOut} aria-label={portal.config.demo ? 'Switch account' : 'Sign out'} title={portal.config.demo ? 'Switch account' : 'Sign out'}>
            <Icon name="logout" />
          </button>
        </div>
      </aside>
      <button className="scrim" aria-label="Close menu" tabIndex={-1} onClick={() => setMenu(false)} />
      <div className="main">
        {view.sample && <p className="sample">Demo with made-up people and numbers. Updates arrive every few seconds here; with real sheets they arrive every minute.</p>}
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu}>
            <Icon name="menu" />
          </button>
          <div className="titles">
            {dealerId && (
              <a className="back" href="#dealers">
                <Icon name="chevron" size={14} />
                All dealers
              </a>
            )}
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="top-tools">
            {item.month && view.months.length > 0 && (
              <label className="month">
                <span className="sr-only">Month</span>
                <select id="month" value={month} onChange={(e) => setMonth(e.target.value)}>
                  {view.months.map((m) => (
                    <option key={m} value={m}>
                      {monthName(m)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className={`live ${portal.status === 'live' && !stale ? 'on' : 'off'}`} role="status" title={`Sheets last synced ${ago(view.syncedAt, now)}`}>
              <i aria-hidden="true" />
              <span className="live-word">{portal.status !== 'live' ? 'Reconnecting' : stale ? 'Sync paused' : 'Live'}</span>
              <span className="live-when">synced {ago(view.syncedAt, now)}</span>
            </p>
            <button className="icon-btn" onClick={toggleTheme} aria-label="Switch light or dark mode" title="Light or dark">
              <Icon name="moon" />
            </button>
          </div>
        </header>
        <main className="content" id="content" tabIndex={-1}>
          <AnimatePresence mode="wait">
            <motion.div key={route + (route === 'home' ? '' : month)} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              {page}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}

function Root() {
  const portal = usePortal()
  useTheme()
  const { view, status } = portal
  // The intro plays once, for at least as long as the emblem takes to draw.
  const [intro, setIntro] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setIntro(false), 1700)
    return () => clearTimeout(t)
  }, [])
  const locked = view && 'mustChange' in view && view.mustChange ? (view as LockedView) : null
  const ready = useMemo(() => (view && !locked ? (view as View) : null), [view, locked])
  useEffect(() => {
    document.title = ready ? `${portal.config.brand.name}` : `Sign in, ${portal.config.brand.name}`
  }, [ready, portal.config.brand.name])

  if (intro || status === 'loading') return <Loading name={portal.config.brand.name} />
  if (!view) return status === 'reconnecting' ? <Loading name={portal.config.brand.name} note="Reconnecting to the portal…" /> : <Login portal={portal} />
  if (locked) return <ChangePassword portal={portal} name={locked.me.name} forced />
  return <Shell key={ready!.me.id} portal={portal} view={ready!} />
}

export function App() {
  return (
    <Toasts>
      <Root />
    </Toasts>
  )
}
