import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DealerView, FeedEvent, LockedView, MonthKey, PageKey, ResultKey, StaffView, View } from '../shared/types.ts'
import { month as monthText, t, useLang } from './i18n.ts'
import { Account, Activity, LuckyAdmin, People, Rules } from './pages/Admin.tsx'
import { AgentsPage, NoticesPage, ReportsPage } from './pages/Control.tsx'
import { DealerControl } from './pages/DealerControl.tsx'
import { DealerHome, DealerProfile, Evaluations, LuckyPage, StatPage } from './pages/Dealer.tsx'
import { ChangePassword, Login } from './pages/Login.tsx'
import { Ranking } from './pages/Ranking.tsx'
import { SheetPage } from './pages/Sheet.tsx'
import { SheetsPage } from './pages/Sheets.tsx'
import { Directory, StudioOverview, TeamOverview } from './pages/Staff.tsx'
import { usePortal, type Portal } from './portal.ts'
import { useTheme } from './theme.ts'
import { feedText } from './ui/blocks.tsx'
import { Clock } from './ui/board.tsx'
import { Loading, Wordmark } from './ui/Brand.tsx'
import { Icon, type IconName } from './ui/icons.tsx'
import { LangSwitch } from './ui/LangSwitch.tsx'
import { ago, Avatar, Empty, Toasts, useNow, useToast } from './ui/kit.tsx'

interface NavItem {
  route: string
  label: () => string
  icon: IconName
  month?: boolean
  badge?: 'notices' | 'sync' | 'alerts' | 'urgent'
}

const STAT_ROUTES: { k: ResultKey; label: () => string; icon: IconName }[] = [
  { k: 'finalScore', label: () => t('Final score'), icon: 'score' },
  { k: 'bjPod', label: () => t('Blackjack POD'), icon: 'cards' },
  { k: 'baPod', label: () => t('Baccarat POD'), icon: 'cards' },
  { k: 'wheel', label: () => t('Wheel accuracy'), icon: 'wheel' },
  { k: 'mistakes', label: () => t('Mistakes'), icon: 'alert' },
]

const NAV: Record<View['role'], { group: (() => string) | null; id: string; items: NavItem[] }[]> = {
  dealer: [
    { group: null, id: 'top', items: [{ route: 'home', label: () => t('Home'), icon: 'home', month: true, badge: 'urgent' }] },
    {
      group: () => t('My stats'),
      id: 'stats',
      items: [
        ...STAT_ROUTES.map((s) => ({ route: `stat-${s.k}`, label: s.label, icon: s.icon, month: true })),
        { route: 'lucky', label: () => t('Lucky points'), icon: 'clover', month: true },
        { route: 'evaluations', label: () => t('Evaluations'), icon: 'clipboard' },
        { route: 'sheet', label: () => t('My sheet'), icon: 'table' },
      ],
    },
    {
      group: () => t('Studio'),
      id: 'studio',
      items: [
        { route: 'ranking', label: () => t('Ranking'), icon: 'trophy', month: true },
        { route: 'notices', label: () => t('Notices'), icon: 'megaphone', badge: 'notices' },
      ],
    },
  ],
  tm: [
    {
      group: null,
      id: 'team',
      items: [
        { route: 'home', label: () => t('Team overview'), icon: 'home', month: true },
        { route: 'dealers', label: () => t('Dealers'), icon: 'users', month: true },
        { route: 'ranking', label: () => t('Ranking'), icon: 'trophy', month: true },
        { route: 'notices', label: () => t('Notices'), icon: 'megaphone', badge: 'notices' },
      ],
    },
  ],
  om: [
    {
      group: null,
      id: 'studio',
      items: [
        { route: 'home', label: () => t('Overview'), icon: 'home', month: true },
        { route: 'dealers', label: () => t('Dealers'), icon: 'users', month: true },
        { route: 'ranking', label: () => t('Ranking'), icon: 'trophy', month: true },
        { route: 'reports', label: () => t('Reports'), icon: 'chart' },
      ],
    },
    {
      group: () => t('Manage'),
      id: 'manage',
      items: [
        { route: 'notices', label: () => t('Notices'), icon: 'megaphone', badge: 'notices' },
        { route: 'lucky', label: () => t('Lucky points'), icon: 'clover', month: true },
        { route: 'people', label: () => t('People and teams'), icon: 'key' },
        { route: 'rules', label: () => t('Rules'), icon: 'sliders' },
      ],
    },
    {
      group: () => t('System'),
      id: 'system',
      items: [
        { route: 'agents', label: () => t('Agents'), icon: 'agent', badge: 'alerts' },
        { route: 'sync', label: () => t('Google Sheets'), icon: 'sync', badge: 'sync' },
        { route: 'activity', label: () => t('Activity log'), icon: 'history' },
      ],
    },
  ],
}

/** The four pages each person opens most, in reach of the thumb on a phone. */
const TABS: Record<View['role'], string[]> = { dealer: ['home', 'evaluations', 'ranking', 'sheet'], tm: ['home', 'dealers', 'ranking', 'notices'], om: ['home', 'dealers', 'ranking', 'sync'] }
const ACCOUNT: NavItem = { route: 'account', label: () => t('Account'), icon: 'user' }
/** Pages an operations manager can switch off, by address. */
const NEEDS: Record<string, PageKey> = { ranking: 'ranking', evaluations: 'evaluations', lucky: 'lucky' }
const navFor = (view: View) =>
  NAV[view.role].map((g) => ({ ...g, items: g.items.filter((n) => view.role !== 'dealer' || !NEEDS[n.route] || !view.hidden.includes(NEEDS[n.route]!)) }))
const allItems = (view: View) => [...navFor(view).flatMap((g) => g.items), ACCOUNT]
const routeFromHash = () => decodeURIComponent(location.hash.slice(1)) || 'home'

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
      title: view.role === 'dealer' && head.kind === 'stat' ? t('Your stats were updated') : head.kind === 'notice' ? t('New notice') : head.kind === 'rules' ? t('Rules changed') : head.kind === 'lucky' ? t('Lucky points added') : t('Update'),
      body: feedText(head) + (mine.length > 1 ? ` ${t('and {n} more', { n: mine.length - 1 })}` : ''),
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
    const pages = allItems(view).map((n) => ({ key: n.route, label: n.label(), hint: t('Page'), icon: n.icon, href: `#${n.route}` }))
    const people =
      view.role === 'dealer'
        ? (view.boards[view.months[0] ?? '']?.rows ?? []).map((r) => ({ key: r.id, label: r.name, hint: t('Rank {n}', { n: r.rank }), icon: 'trophy' as IconName, href: '#ranking' }))
        : (view as StaffView).profiles.filter((p) => p.person.active).map((p) => ({ key: p.person.id, label: p.person.name, hint: `${p.person.id}${p.teamName ? `, ${p.teamName}` : ''}`, icon: 'user' as IconName, href: `#dealer-${p.person.id}` }))
    const s = q.trim().toLowerCase()
    return [...pages, ...people].filter((x) => !s || `${x.label} ${x.hint}`.toLowerCase().includes(s)).slice(0, 9)
  }, [q, view])
  const go = (href: string) => {
    location.hash = href.slice(1)
    ref.current?.close()
  }
  return (
    <dialog ref={ref} className="palette" onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} aria-label={t('Search')}>
      <div className="palette-input">
        <Icon name="search" />
        <input
          autoFocus
          placeholder={view.role === 'dealer' ? t('Search pages and the top 10') : t('Search pages and dealers')}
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
          aria-label={t('Search')}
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
        {!items.length && <li className="palette-empty">{t('Nothing matches “{q}”.', { q })}</li>}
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
        aria-label={unread ? t('Updates, {n} new', { n: unread }) : t('Updates')}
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
              <b>{t('Updates')}</b>
              <small>{t('Synced {ago}', { ago: ago(view.syncedAt, now) })}</small>
            </header>
            {list.length ? (
              <ul>
                {list.map((e) => (
                  <li key={e.id} className={e.at > seen ? 'new' : ''}>
                    <i className={`dot ${e.tone}`} aria-hidden="true" />
                    <p>
                      {view.role !== 'dealer' && e.dealerId && <b>{e.name}: </b>}
                      {feedText(e)}
                    </p>
                    <time>{ago(e.at, now)}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted pop-empty">{t('Nothing new yet.')}</p>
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

const ROLE_LABEL: Record<View['role'], () => string> = { dealer: () => t('Dealer'), tm: () => t('Team manager'), om: () => t('Operations manager') }

function Shell({ portal, view, onViewAs, onBack }: { portal: Portal; view: View; onViewAs?: (id: string) => void; onBack?: () => void }) {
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

  const staff = view.role !== 'dealer' ? (view as StaffView) : null
  const badges = {
    notices: view.role === 'dealer' ? view.announcements.filter((a) => !a.readBy[view.me.id]).length : 0,
    urgent: view.role === 'dealer' ? view.announcements.filter((a) => a.priority === 'urgent' && !a.readBy[view.me.id]).length : 0,
    sync: staff?.sync ? Object.values(staff.sync.sheets).filter((s) => s.problems.length).length + staff.sync.problems.length : 0,
    alerts: staff?.alerts ? staff.alerts.filter((a) => !a.resolved).length : 0,
  }

  const items = allItems(view)
  const sheetOf = staff && route.startsWith('sheet-') ? route.slice(6) : null
  const dealerId = route.startsWith('dealer-') ? route.slice(7) : sheetOf
  const profile = dealerId && staff ? staff.profiles.find((p) => p.person.id === dealerId) : null
  const item = items.find((n) => n.route === route) ?? (dealerId ? { route, label: () => t('Dealers'), icon: 'users' as const, month: !sheetOf } : items[0]!)
  const stale = !view.syncedAt || now - view.syncedAt > 3 * 60_000

  let heading = item.label()
  let sub: React.ReactNode = null
  let actions: { label: string; href: string; icon: IconName; primary?: boolean }[] = []
  if (profile && sheetOf) {
    heading = profile.person.name
    sub = `${profile.person.id}. ${t('The whole Google Sheet, as the portal last read it.')}`
  } else if (profile) {
    heading = profile.person.name
    sub = `${profile.person.id}${profile.teamName ? `, ${profile.teamName}` : ''}. ${t('Full profile, including evaluations and lucky points.')}`
  } else if (route === 'home' && view.role === 'dealer') {
    heading = view.me.name
    sub = `${view.me.id}${view.teamName ? `, ${view.teamName}` : ''}`
  } else if (route === 'home' && view.role === 'tm') {
    heading = view.teamName ?? t('No team yet')
    sub = t('Your team’s numbers for {month}, live from the sheets.', { month: monthText(month) })
    if (!view.readOnly) actions = [
      { label: t('Post to my team'), href: '#notices', icon: 'megaphone', primary: true },
      { label: t('All dealers'), href: '#dealers', icon: 'users' },
    ]
  } else if (route === 'home' && view.role === 'om') {
    heading = t('Studio overview')
    sub = t('{month}. {n} dealers in {teams} teams.', { month: monthText(month), n: staff!.profiles.filter((p) => p.person.active).length, teams: view.teams.length })
    actions = [
      ...(view.readOnly ? [] : [{ label: t('Send a notice'), href: '#notices', icon: 'megaphone' as const, primary: true }]),
      { label: t('Reports'), href: '#reports', icon: 'chart' },
    ]
  } else if (route === 'ranking') {
    sub = view.role === 'dealer' ? t('The top 10 for the month, and your own place. Choose a name to see their numbers.') : t('Every ranked dealer, by final score from their sheet.')
  }

  if (route === 'sheet' && view.role === 'dealer') sub = t('Your whole Google Sheet, as the portal last read it.')

  let page: React.ReactNode
  if (sheetOf) page = <SheetPage key={sheetOf} dealerId={sheetOf} view={view} portal={portal} now={now} />
  else if (dealerId) {
    page = profile ? (
      <DealerProfile view={staff!} profile={profile} month={month} now={now}>
        <DealerControl view={staff!} profile={profile} month={month} now={now} portal={portal} onViewAs={(id) => onViewAs?.(id)} />
      </DealerProfile>
    ) : <Empty icon="user" title={t('No dealer with that ID')} />
  } else if (route === 'ranking' && !view.hidden.includes('ranking')) page = <Ranking view={view} month={month} />
  else if (route === 'notices') page = <NoticesPage view={view} act={portal.act} now={now} />
  else if (route === 'account') page = <Account view={view} portal={portal} theme={theme} setTheme={setTheme} />
  else if (view.role === 'dealer') {
    const stat = route.startsWith('stat-') ? (route.slice(5) as ResultKey) : null
    if (stat && STAT_ROUTES.some((s) => s.k === stat)) page = <StatPage view={view} k={stat} month={month} />
    else if (route === 'evaluations' && !view.hidden.includes('evaluations')) page = <Evaluations profile={view.profile} initial={month} />
    else if (route === 'lucky' && !view.hidden.includes('lucky')) page = <LuckyPage view={view} month={month} />
    else if (route === 'sheet') page = <SheetPage dealerId={view.me.id} view={view} portal={portal} now={now} />
    else page = <DealerHome view={view} month={month} now={now} act={portal.act} />
  } else if (route === 'dealers') page = <Directory view={staff!} month={month} act={portal.act} />
  else if (view.role === 'om' && route === 'lucky') page = <LuckyAdmin view={staff!} act={portal.act} month={month} />
  else if (view.role === 'om' && route === 'people') page = <People view={staff!} act={portal.act} now={now} />
  else if (view.role === 'om' && route === 'rules') page = <Rules view={staff!} act={portal.act} />
  else if (view.role === 'om' && route === 'sync') page = <SheetsPage view={staff!} portal={portal} now={now} />
  else if (view.role === 'om' && route === 'activity') page = <Activity view={staff!} now={now} />
  else if (view.role === 'om' && route === 'agents') page = <AgentsPage view={staff!} act={portal.act} now={now} />
  else if (view.role === 'om' && route === 'reports') page = <ReportsPage view={staff!} month={month} />
  else page = view.role === 'tm' ? <TeamOverview view={staff!} month={month} now={now} /> : <StudioOverview view={staff!} month={month} now={now} />

  const navLink = (n: NavItem) => {
    const count = n.badge ? badges[n.badge] : 0
    const active = n.route === route || (n.route === 'dealers' && !!dealerId)
    return (
      <a key={n.route} href={`#${n.route}`} aria-current={active ? 'page' : undefined}>
        {active && <motion.span layoutId="nav-active" className="nav-active" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
        <Icon name={n.icon} size={19} />
        <span>{n.label()}</span>
        {count > 0 && <em className={n.badge === 'urgent' ? 'pulse' : ''}>{count}</em>}
      </a>
    )
  }

  return (
    <div className={`shell${menu ? ' menu-open' : ''}`}>
      <a className="skip" href="#content">
        {t('Skip to content')}
      </a>
      <aside className="sidebar" aria-label={t('Main menu')}>
        <div className={`side-top${view.brandLogo ? ' has-logo' : ''}`}>
          <a href="#home" className="side-brand" aria-label={`${portal.config.brand.name}, ${t('Home')}`}>
            <Wordmark name={portal.config.brand.name} logo={view.brandLogo} sub={view.role === 'dealer' ? (view.brandLogo ? t('Dealer portal') : t(portal.config.brand.tagline)) : view.role === 'tm' ? t('Manager portal') : t('Admin portal')} />
          </a>
          <button className="icon-btn side-close" onClick={() => setMenu(false)} aria-label={t('Close menu')}>
            <Icon name="close" />
          </button>
        </div>
        <nav>
          {navFor(view).map((g) => (
            <NavGroup key={g.id} id={`${view.role}-${g.id}`} label={g.group ? g.group() : null}>
              {g.items.map(navLink)}
            </NavGroup>
          ))}
        </nav>
        <div className="side-bottom">
          {!onBack && navLink(ACCOUNT)}
          <button className="side-out" onClick={onBack ?? portal.signOut}>
            <Icon name="logout" size={18} />
            <span>{onBack ? t('Back to managing') : portal.config.demo ? t('Switch demo account') : t('Sign out')}</span>
          </button>
        </div>
      </aside>
      <button className="scrim" aria-label={t('Close menu')} tabIndex={-1} onClick={() => setMenu(false)} />
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setMenu(true)} aria-label={t('Open menu')} aria-expanded={menu}>
            <Icon name="menu" />
          </button>
          <p className="top-title">
            <b>{item.label()}</b>
            <span className={`live ${portal.status === 'live' && !stale ? 'on' : 'off'}`} title={t('Sheets synced {ago}', { ago: ago(view.syncedAt, now) })}>
              <i aria-hidden="true" />
              <span className="live-text">{portal.status !== 'live' ? t('Reconnecting') : stale ? t('Sync paused') : t('Live')}</span>
            </span>
          </p>
          <button className="search-btn" onClick={() => setPalette(true)}>
            <Icon name="search" size={17} />
            <span>{t('Search or jump to')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="top-tools">
            {route !== 'home' && <Clock compact />}
            <LangSwitch compact />
            <button className="icon-btn search-icon" onClick={() => setPalette(true)} aria-label={t('Search')}>
              <Icon name="search" />
            </button>
            <Bell view={view} now={now} />
            <button className="icon-btn" onClick={() => setTheme(document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark')} aria-label={t('Switch between light and dark')}>
              <Icon name={document.documentElement.dataset.mode === 'dark' ? 'sun' : 'moon'} />
            </button>
            <a className="user-chip" href={onBack ? undefined : '#account'} aria-label={t('Your account')}>
              <Avatar name={view.me.name} size={34} me />
              <span>
                <b>{view.me.name}</b>
                <small>{ROLE_LABEL[view.role]()}</small>
              </span>
            </a>
          </div>
        </header>
        {onBack && (
          <div className="viewing" role="status">
            <Icon name="eye" size={17} />
            <p>
              <b>{t('You are looking at {name}’s portal.', { name: view.me.name })}</b> <span>{t('This is exactly what they see.')}</span>
            </p>
            <button className="btn secondary" onClick={onBack}>
              <span>{t('Back to managing')}</span>
            </button>
          </div>
        )}
        {view.sample && !onBack && (
          <p className="sample">
            <Icon name="alert" size={15} />
            {t('Demo with made-up people and numbers.')}
          </p>
        )}
        <main className="content" id="content" tabIndex={-1}>
          <div className="page-head">
            <div>
              {dealerId && (
                <a className="crumb" href={sheetOf ? `#dealer-${dealerId}` : '#dealers'}>
                  {sheetOf ? t('Back to the profile') : t('Dealers')} <Icon name="chevron" size={13} />
                </a>
              )}
              <h1>
                {heading}
                {view.role === 'dealer' && (
                  <span className="view-only" title={t('Your stats and evaluations come from the studio sheets. Only managers can change them.')}>
                    <Icon name="lock" size={13} />
                    {t('View only')}
                  </span>
                )}
              </h1>
              {sub && <p>{sub}</p>}
            </div>
            <div className="head-actions">
              {item.month && view.months.length > 0 && (
                <label className="month">
                  <Icon name="calendar" size={16} />
                  <span className="sr-only">{t('Month')}</span>
                  <select id="month" value={month} onChange={(e) => setMonth(e.target.value)}>
                    {view.months.map((m) => (
                      <option key={m} value={m}>
                        {monthText(m)}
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
            <motion.div key={item.month ? route + month : route} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              {page}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <nav className="tabbar" aria-label={t('Main pages')}>
        {TABS[view.role].flatMap((r) => items.filter((n) => n.route === r)).map((n) => {
          const count = n.badge ? badges[n.badge] : 0
          return (
            <a key={n.route} href={`#${n.route}`} aria-current={n.route === route || (n.route === 'dealers' && !!dealerId) ? 'page' : undefined}>
              <Icon name={n.icon} size={21} />
              <span>{n.route === 'home' ? t('Home') : n.label()}</span>
              {count > 0 && <em>{count}</em>}
            </a>
          )
        })}
        <button onClick={() => setMenu(true)} aria-expanded={menu}>
          <Icon name="menu" size={21} />
          <span>{t('More')}</span>
        </button>
      </nav>
      {palette && <Palette view={view} onClose={() => setPalette(false)} />}
    </div>
  )
}

function Root() {
  const portal = usePortal()
  const [lang] = useLang()
  useTheme()
  const { view, status } = portal
  const [intro, setIntro] = useState(true)
  const logo = (view && 'brandLogo' in view ? view.brandLogo : null) ?? portal.config.brand.logo ?? null
  useEffect(() => {
    const timer = setTimeout(() => setIntro(false), logo ? 1700 : 1300)
    return () => clearTimeout(timer)
  }, [logo])
  // A manager looking at a dealer's portal. It follows every live change, like the dealer's own page.
  const toast = useToast()
  const [as, setAs] = useState<string | null>(null)
  const [asView, setAsView] = useState<DealerView | null>(null)
  const stamp = view && 'updatedAt' in view ? view.updatedAt : 0
  const back = (id: string) => {
    setAs(null)
    setAsView(null)
    location.hash = `dealer-${id}`
  }
  useEffect(() => {
    if (!as || !stamp) return
    let gone = false
    void portal.viewAs(as).then((r) => {
      if (gone) return
      if (r.view) return setAsView(r.view)
      toast({ title: t(r.error ?? 'Not found'), tone: 'bad' })
      back(as)
    })
    return () => {
      gone = true
    }
  }, [as, stamp])

  const locked = view && 'mustChange' in view && view.mustChange ? (view as LockedView) : null
  const ready = useMemo(() => (view && !locked ? (view as View) : null), [view, locked])
  useEffect(() => {
    document.title = ready ? portal.config.brand.name : `${t('Sign in')}, ${portal.config.brand.name}`
  }, [ready, portal.config.brand.name, lang])

  if (intro || status === 'loading') return <Loading name={portal.config.brand.name} logo={logo} />
  if (!view) return status === 'reconnecting' ? <Loading name={portal.config.brand.name} logo={logo} note={t('Reconnecting…')} /> : <Login key={lang} portal={portal} />
  if (locked) return <ChangePassword key={lang} portal={portal} name={locked.me.name} forced />
  if (as && asView && ready!.role !== 'dealer') {
    const lookOnly: Portal = { ...portal, act: async () => (toast({ title: t('You are only looking. Go back to make changes.'), tone: 'neutral' }), {}) }
    return <Shell key={`as-${as}-${lang}`} portal={lookOnly} view={asView} onBack={() => back(as)} />
  }
  // Changing language redraws every screen in the new language.
  return <Shell key={`${ready!.me.id}-${lang}`} portal={portal} view={ready!}
      onViewAs={(id) => {
        location.hash = 'home'
        setAs(id)
      }}
    />
}

export function App() {
  return (
    <Toasts>
      <Root />
    </Toasts>
  )
}
