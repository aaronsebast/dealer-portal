import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ROLE_NAMES } from '../shared/actions.ts'
import { monthName } from '../shared/metrics.ts'
import type { FeedEvent, LockedView, MonthKey, StaffView, View } from '../shared/types.ts'
import { rowFor } from './insights.ts'
import { Account, Activity, LuckyAdmin, NoticesPage, People, Rules, SyncPage } from './pages/Admin.tsx'
import { DealerBoard, Evaluations, LuckyPage, Performance } from './pages/Dealer.tsx'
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
  month?: boolean
  badge?: 'notices' | 'sync'
}

const NAV: Record<View['role'], { group: string; items: NavItem[] }[]> = {
  dealer: [
    {
      group: 'Me',
      items: [
        { route: 'home', label: 'Dashboard', icon: 'home', month: true },
        { route: 'performance', label: 'Performance', icon: 'list' },
        { route: 'evaluations', label: 'Evaluations', icon: 'clipboard' },
        { route: 'lucky', label: 'Lucky points', icon: 'clover', month: true },
      ],
    },
    {
      group: 'Studio',
      items: [
        { route: 'ranking', label: 'Ranking', icon: 'trophy', month: true },
        { route: 'notices', label: 'Notices', icon: 'megaphone', badge: 'notices' },
      ],
    },
  ],
  tm: [
    {
      group: 'Team',
      items: [
        { route: 'home', label: 'Team overview', icon: 'home', month: true },
        { route: 'dealers', label: 'Dealers', icon: 'users', month: true },
        { route: 'ranking', label: 'Ranking', icon: 'trophy', month: true },
      ],
    },
    { group: 'Studio', items: [{ route: 'notices', label: 'Notices', icon: 'megaphone', badge: 'notices' }] },
  ],
  om: [
    {
      group: 'Studio',
      items: [
        { route: 'home', label: 'Overview', icon: 'home', month: true },
        { route: 'dealers', label: 'Dealers', icon: 'users', month: true },
        { route: 'ranking', label: 'Ranking', icon: 'trophy', month: true },
      ],
    },
    {
      group: 'Manage',
      items: [
        { route: 'lucky', label: 'Lucky points', icon: 'clover', month: true },
        { route: 'people', label: 'People and teams', icon: 'key' },
        { route: 'rules', label: 'Rules and targets', icon: 'sliders' },
        { route: 'notices', label: 'Notices', icon: 'megaphone', badge: 'notices' },
      ],
    },
    {
      group: 'System',
      items: [
        { route: 'sync', label: 'Sheet sync', icon: 'sync', badge: 'sync' },
        { route: 'activity', label: 'Activity log', icon: 'history' },
      ],
    },
  ],
}

const ACCOUNT: NavItem = { route: 'account', label: 'Account', icon: 'user' }
const allItems = (role: View['role']) => [...NAV[role].flatMap((g) => g.items), ACCOUNT]
const routeFromHash = () => location.hash.slice(1) || 'home'

function useRoute() {
  const [route, setRoute] = useState(routeFromHash)
  useEffect(() => {
    const sync = () => {
      setRoute(routeFromHash())
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', sync)
    return () => removeEventListener('hashchange', sync)
  }, [])
  return route
}

const store = {
  get: (k: string) => {
    try {
      return Number(localStorage.getItem(k) ?? 0)
    } catch {
      return 0
    }
  },
  set: (k: string, v: number) => {
    try {
      localStorage.setItem(k, String(v))
    } catch {
      // Private browsing: unread counts reset on reload.
    }
  },
}

const relevant = (view: View): FeedEvent[] => (view.role === 'dealer' ? view.feed : view.feed.filter((e) => e.kind !== 'stat' || view.role === 'tm'))

/** Pops up changes that matter to this person as they arrive. */
function useLiveToasts(view: View) {
  const toast = useToast()
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(view.feed.map((e) => e.id))
      return
    }
    const fresh = view.feed.filter((e) => !seen.current!.has(e.id))
    fresh.forEach((e) => seen.current!.add(e.id))
    const mine = fresh.filter((e) => (view.role === 'dealer' ? true : e.kind === 'notice' || e.kind === 'rules'))
    const head = mine.find((e) => e.kind !== 'stat') ?? mine[0]
    if (!head) return
    toast({
      title: view.role === 'dealer' && head.kind === 'stat' ? 'Your stats were updated' : head.kind === 'notice' ? 'New notice' : head.kind === 'rules' ? 'Rules changed' : head.kind === 'lucky' ? 'Lucky points added' : 'Update',
      body: head.text + (mine.length > 1 ? `, and ${mine.length - 1} more` : ''),
      tone: head.tone,
    })
  }, [view, toast])
}

function Palette({ view, onClose }: { view: View; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  useEffect(() => ref.current?.showModal(), [])
  const items = useMemo(() => {
    const pages = allItems(view.role).map((n) => ({ key: n.route, label: n.label, hint: 'Page', icon: n.icon, href: `#${n.route}` }))
    const people =
      view.role === 'dealer'
        ? (view.boards[view.months[0] ?? '']?.rows ?? []).map((r) => ({ key: r.id, label: r.name, hint: `Rank ${r.rank}`, icon: 'trophy' as IconName, href: '#ranking' }))
        : (view as StaffView).profiles.filter((p) => p.person.active).map((p) => ({ key: p.person.id, label: p.person.name, hint: `${p.person.id}${p.teamName ? `, ${p.teamName}` : ''}`, icon: 'user' as IconName, href: `#dealer-${p.person.id}` }))
    const t = q.trim().toLowerCase()
    return [...pages, ...people].filter((x) => !t || `${x.label} ${x.hint}`.toLowerCase().includes(t)).slice(0, 9)
  }, [q, view])
  const go = (href: string) => {
    location.hash = href.slice(1)
    ref.current?.close()
  }
  return (
    <dialog ref={ref} className="palette" onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} aria-label="Search">
      <div className="palette-input">
        <Icon name="search" />
        <input
          autoFocus
          placeholder={view.role === 'dealer' ? 'Search pages and the top 10' : 'Search pages and dealers'}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setI(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setI((n) => Math.min(items.length - 1, n + 1)))
            if (e.key === 'ArrowUp') (e.preventDefault(), setI((n) => Math.max(0, n - 1)))
            if (e.key === 'Enter' && items[i]) go(items[i]!.href)
          }}
          aria-label="Search"
        />
        <kbd>Esc</kbd>
      </div>
      <ul>
        {items.map((x, k) => (
          <li key={x.key}>
            <a href={x.href} className={k === i ? 'on' : ''} onMouseEnter={() => setI(k)} onClick={() => ref.current?.close()}>
              <Icon name={x.icon} size={17} />
              <span>{x.label}</span>
              <small>{x.hint}</small>
            </a>
          </li>
        ))}
        {!items.length && <li className="palette-empty">Nothing matches “{q}”.</li>}
      </ul>
    </dialog>
  )
}

function Bell({ view, now }: { view: View; now: number }) {
  const key = `portal-seen-${view.me.id}`
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => store.get(key))
  const list = relevant(view).slice(0, 12)
  const unread = list.filter((e) => e.at > seen).length
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('mousedown', close)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('mousedown', close)
      removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <div className="bell" ref={box}>
      <button
        className="icon-btn"
        aria-label={unread ? `Updates, ${unread} new` : 'Updates'}
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => !o)
          store.set(key, now)
          setTimeout(() => setSeen(now), 1500)
        }}
      >
        <Icon name="bell" />
        {unread > 0 && <span className="dot-count">{unread > 9 ? '9+' : unread}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="pop" initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
            <header>
              <b>Updates</b>
              <small>Synced {ago(view.syncedAt, now)}</small>
            </header>
            {list.length ? (
              <ul>
                {list.map((e) => (
                  <li key={e.id} className={e.at > seen ? 'new' : ''}>
                    <i className={`dot ${e.tone}`} aria-hidden="true" />
                    <p>
                      {view.role !== 'dealer' && e.dealerId && <b>{e.name}: </b>}
                      {e.text}
                    </p>
                    <time>{ago(e.at, now)}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted pop-empty">Nothing new yet.</p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function NavGroup({ id, label, children }: { id: string; label: string | null; children: React.ReactNode }) {
  const key = `portal-nav-${id}`
  const [open, setOpen] = useState(() => store.get(key) !== 1)
  return (
    <div className="nav-group">
      {label && (
        <button
          className="nav-label"
          aria-expanded={open}
          onClick={() => {
            store.set(key, open ? 1 : 0)
            setOpen(!open)
          }}
        >
          <span>{label}</span>
          <Icon name="chevronDown" size={15} />
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="nav-items" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}>
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function Shell({ portal, view }: { portal: Portal; view: View }) {
  const route = useRoute()
  const now = useNow()
  const [theme, setTheme] = useTheme()
  const [menu, setMenu] = useState(false)
  const [palette, setPalette] = useState(false)
  const [month, setMonth] = useState<MonthKey>(view.months[0] ?? '')
  useEffect(() => {
    if (!view.months.includes(month) && view.months[0]) setMonth(view.months[0])
  }, [view.months, month])
  useEffect(() => setMenu(false), [route])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette(true)
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  useLiveToasts(view)

  const noticeKey = `portal-notices-${view.me.id}`
  const [noticesSeen, setNoticesSeen] = useState(() => store.get(noticeKey))
  useEffect(() => {
    if (route !== 'notices') return
    store.set(noticeKey, Date.now())
    setNoticesSeen(Date.now())
  }, [route, noticeKey, view.announcements])
  const staff = view.role !== 'dealer' ? (view as StaffView) : null
  const badges = {
    notices: view.announcements.filter((a) => a.at > noticesSeen && a.byId !== view.me.id).length,
    sync: staff?.sync ? Object.values(staff.sync.sheets).filter((s) => s.problems.length).length + staff.sync.problems.length : 0,
  }

  const items = allItems(view.role)
  const dealerId = route.startsWith('dealer-') ? route.slice(7) : null
  const profile = dealerId && staff ? staff.profiles.find((p) => p.person.id === dealerId) : null
  const item = items.find((n) => n.route === route) ?? (dealerId ? { route, label: 'Dealers', icon: 'users' as const, month: true } : items[0]!)
  const first = view.me.name.split(' ')[0]
  const board = view.boards[month]
  const stale = !view.syncedAt || now - view.syncedAt > 3 * 60_000
  const hour = new Date(now).getHours()

  // Page heading: who and what, with the actions people reach for most.
  let heading = item.label
  let sub: React.ReactNode = null
  let actions: { label: string; href: string; icon: IconName; primary?: boolean }[] = []
  if (profile) {
    heading = profile.person.name
    sub = `${profile.person.id}${profile.teamName ? `, ${profile.teamName}` : ''}. Full profile, including evaluations and lucky points.`
  } else if (route === 'home' && view.role === 'dealer') {
    const me = rowFor(board, view.me.id)
    heading = `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${first}`
    sub = (
      <>
        {view.me.id}
        {view.teamName ? `, ${view.teamName}` : ''}.{' '}
        {me ? (
          <>
            You are <b>rank {me.rank}</b> of {board!.ranked} for {monthName(month)}.
          </>
        ) : (
          'No final score yet for this month.'
        )}
      </>
    )
    actions = [
      { label: 'Compare with the top 10', href: '#ranking', icon: 'trophy', primary: true },
      { label: 'My evaluation', href: '#evaluations', icon: 'clipboard' },
    ]
  } else if (route === 'home' && view.role === 'tm') {
    heading = `Welcome, ${first}`
    sub = `${view.teamName ?? 'No team yet'}. Your team’s numbers for ${monthName(month)}, live from the sheets.`
    actions = [
      { label: 'Post to my team', href: '#notices', icon: 'megaphone', primary: true },
      { label: 'All dealers', href: '#dealers', icon: 'users' },
    ]
  } else if (route === 'home' && view.role === 'om') {
    heading = `Welcome, ${first}`
    sub = `The whole studio for ${monthName(month)}. ${staff!.profiles.filter((p) => p.person.active).length} dealers in ${view.teams.length} teams.`
    actions = [
      { label: 'Add lucky points', href: '#lucky', icon: 'clover', primary: true },
      { label: 'Add a person', href: '#people', icon: 'plus' },
    ]
  } else if (route === 'ranking') {
    sub = view.role === 'dealer' ? 'The top 10 for the month, and your own place. Choose a name to compare.' : 'Every ranked dealer, by final score from their sheet.'
  }

  let page: React.ReactNode
  if (dealerId) {
    page = profile ? <DealerBoard view={staff!} profile={profile} month={month} now={now} self={false} /> : <Empty icon="user" title="No dealer with that ID" />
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

  const navLink = (n: NavItem) => {
    const count = n.badge ? badges[n.badge] : 0
    const active = n.route === route || (n.route === 'dealers' && !!dealerId)
    return (
      <a key={n.route} href={`#${n.route}`} aria-current={active ? 'page' : undefined}>
        {active && <motion.span layoutId="nav-active" className="nav-active" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
        <Icon name={n.icon} size={19} />
        <span>{n.label}</span>
        {count > 0 && <em>{count}</em>}
      </a>
    )
  }

  return (
    <div className={`shell${menu ? ' menu-open' : ''}`}>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Main menu">
        <div className="side-top">
          <a href="#home" className="side-brand" aria-label={`${portal.config.brand.name}, home`}>
            <Wordmark name={portal.config.brand.name} logo={portal.config.brand.logo} sub={view.role === 'dealer' ? 'Dealer portal' : view.role === 'tm' ? 'Manager portal' : 'Admin portal'} />
          </a>
          <button className="icon-btn side-close" onClick={() => setMenu(false)} aria-label="Close menu">
            <Icon name="close" />
          </button>
        </div>
        <nav>
          {NAV[view.role].map((g, k) => (
            <NavGroup key={g.group} id={`${view.role}-${g.group}`} label={k > 0 ? g.group : null}>
              {g.items.map(navLink)}
            </NavGroup>
          ))}
        </nav>
        <div className="side-bottom">
          {navLink(ACCOUNT)}
          <button className="side-out" onClick={portal.signOut}>
            <Icon name="logout" size={18} />
            <span>{portal.config.demo ? 'Switch demo account' : 'Sign out'}</span>
          </button>
        </div>
      </aside>
      <button className="scrim" aria-label="Close menu" tabIndex={-1} onClick={() => setMenu(false)} />
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu}>
            <Icon name="menu" />
          </button>
          <p className="top-title">
            <b>{item.label}</b>
            <span className={`live ${portal.status === 'live' && !stale ? 'on' : 'off'}`} title={`Sheets synced ${ago(view.syncedAt, now)}`}>
              <i aria-hidden="true" />
              {portal.status !== 'live' ? 'Reconnecting' : stale ? 'Sync paused' : 'Live'}
            </span>
          </p>
          <button className="search-btn" onClick={() => setPalette(true)}>
            <Icon name="search" size={17} />
            <span>Search or jump to</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="top-tools">
            <button className="icon-btn search-icon" onClick={() => setPalette(true)} aria-label="Search">
              <Icon name="search" />
            </button>
            <Bell view={view} now={now} />
            <button className="icon-btn" onClick={() => setTheme(document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark')} aria-label="Switch between light and dark">
              <Icon name={document.documentElement.dataset.mode === 'dark' ? 'sun' : 'moon'} />
            </button>
            <a className="user-chip" href="#account" aria-label="Your account">
              <Avatar name={view.me.name} size={34} me />
              <span>
                <b>{view.me.name}</b>
                <small>{ROLE_NAMES[view.role]}</small>
              </span>
            </a>
          </div>
        </header>
        {view.sample && (
          <p className="sample">
            <Icon name="alert" size={15} />
            Demo with made-up people and numbers. It updates every few seconds; real sheets update every minute.
          </p>
        )}
        <main className="content" id="content" tabIndex={-1}>
          <div className="page-head">
            <div>
              {dealerId && (
                <a className="crumb" href="#dealers">
                  Dealers <Icon name="chevron" size={13} />
                </a>
              )}
              <h1>
                {heading}
                {view.role === 'dealer' && (
                  <span className="view-only" title="Your stats and evaluations come from the studio sheets. Only managers can change them.">
                    <Icon name="lock" size={13} />
                    View only
                  </span>
                )}
              </h1>
              {sub && <p>{sub}</p>}
            </div>
            <div className="head-actions">
              {item.month && view.months.length > 0 && (
                <label className="month">
                  <Icon name="calendar" size={16} />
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
              {actions.map((a) => (
                <a key={a.label} className={`btn ${a.primary ? 'primary' : 'secondary'}`} href={a.href}>
                  <Icon name={a.icon} size={16} />
                  <span>{a.label}</span>
                </a>
              ))}
            </div>
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={route + month} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              {page}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      {palette && <Palette view={view} onClose={() => setPalette(false)} />}
    </div>
  )
}

function Root() {
  const portal = usePortal()
  useTheme()
  const { view, status } = portal
  const [intro, setIntro] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setIntro(false), 1300)
    return () => clearTimeout(t)
  }, [])
  const locked = view && 'mustChange' in view && view.mustChange ? (view as LockedView) : null
  const ready = useMemo(() => (view && !locked ? (view as View) : null), [view, locked])
  useEffect(() => {
    document.title = ready ? portal.config.brand.name : `Sign in, ${portal.config.brand.name}`
  }, [ready, portal.config.brand.name])

  if (intro || status === 'loading') return <Loading name={portal.config.brand.name} logo={portal.config.brand.logo} />
  if (!view) return status === 'reconnecting' ? <Loading name={portal.config.brand.name} logo={portal.config.brand.logo} note="Reconnecting…" /> : <Login portal={portal} />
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
