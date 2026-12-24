import { useMemo, useState } from 'react'
import { average, luckyFor, METRICS, monthName, onTarget, previousMonth, show, TARGET_KEYS, total } from '../../shared/metrics.ts'
import type { MonthKey, MonthResult, Profile, ResultKey, StaffView } from '../../shared/types.ts'
import { LineChart } from '../ui/charts.tsx'
import { Feed, TeamBars } from '../ui/blocks.tsx'
import { Icon } from '../ui/icons.tsx'
import { ago, Avatar, Card, Delta, Empty, Pill, SortHead } from '../ui/kit.tsx'

const resultOf = (p: Profile, m: MonthKey) => p.results.find((r) => r.month === m)
const offCount = (r: MonthResult | undefined, view: StaffView) => TARGET_KEYS.filter((k) => onTarget(k, r?.[k], view.settings) === false).length

function Summary({ view, profiles, month, compare }: { view: StaffView; profiles: Profile[]; month: MonthKey; compare?: Profile[] }) {
  const prevKey = previousMonth(view.months, month)
  const now = profiles.map((p) => resultOf(p, month)).filter((r): r is MonthResult => !!r)
  const before = prevKey ? profiles.map((p) => resultOf(p, prevKey)).filter((r): r is MonthResult => !!r) : []
  const avg = average(now)
  const prevAvg = average(before)
  const ctx = compare ? average(compare.map((p) => resultOf(p, month)).filter((r): r is MonthResult => !!r)) : null
  const onTargetShare = now.length ? now.filter((r) => offCount(r, view) === 0).length / now.length : 0
  const lucky = profiles.reduce((s, p) => s + luckyFor(p.lucky, month, view.settings.luckyPerMistake).points, 0)
  const tiles: { label: string; value: string; delta?: React.ReactNode; note?: string }[] = [
    { label: 'Average final score', value: show('finalScore', avg.finalScore ?? null), delta: <Delta value={avg.finalScore != null && prevAvg.finalScore != null ? avg.finalScore - prevAvg.finalScore : null} />, note: ctx ? `Studio ${show('finalScore', ctx.finalScore ?? null)}` : undefined },
    { label: 'Average BJ POD', value: show('bjPod', avg.bjPod ?? null), delta: <Delta value={avg.bjPod != null && prevAvg.bjPod != null ? avg.bjPod - prevAvg.bjPod : null} better="lower" />, note: `Target below ${show('bjPod', view.settings.targets.bjPod.value)}` },
    { label: 'Average BA POD', value: show('baPod', avg.baPod ?? null), delta: <Delta value={avg.baPod != null && prevAvg.baPod != null ? avg.baPod - prevAvg.baPod : null} better="lower" />, note: `Target below ${show('baPod', view.settings.targets.baPod.value)}` },
    { label: 'Average wheel accuracy', value: show('wheel', avg.wheel ?? null), delta: <Delta value={avg.wheel != null && prevAvg.wheel != null ? (avg.wheel - prevAvg.wheel) * 100 : null} digits={1} suffix=" pts" />, note: `Target above ${show('wheel', view.settings.targets.wheel.value)}` },
    { label: 'Dealers on every target', value: `${Math.round(onTargetShare * 100)}%`, note: `${now.filter((r) => offCount(r, view) === 0).length} of ${now.length}` },
    { label: 'Table hours', value: `${Math.round(total(now, 'hours')).toLocaleString('en-GB')} h`, note: `${total(now, 'mistakes')} mistakes counted, ${lucky} lucky points` },
  ]
  return (
    <div className="summary">
      {tiles.map((t) => (
        <article key={t.label} className="stat">
          <h3>{t.label}</h3>
          <p>{t.value}</p>
          <footer>
            {t.delta}
            {t.note && <span>{t.note}</span>}
          </footer>
        </article>
      ))}
    </div>
  )
}

type SortKey = ResultKey | 'name' | 'lucky' | 'rank'

function DealerTable({ view, profiles, month, showTeam }: { view: StaffView; profiles: Profile[]; month: MonthKey; showTeam?: boolean }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'finalScore', desc: true })
  const [query, setQuery] = useState('')
  const board = view.boards[month]
  const rows = profiles
    .filter((p) => p.person.active && p.person.name.toLowerCase().includes(query.trim().toLowerCase()))
    .map((p) => ({ p, r: resultOf(p, month), rank: board?.rows.find((x) => x.id === p.person.id)?.rank ?? null, lucky: luckyFor(p.lucky, month, view.settings.luckyPerMistake).points }))
    .sort((a, b) => {
      const get = (x: typeof a): number | string | null => (sort.key === 'name' ? x.p.person.name : sort.key === 'lucky' ? x.lucky : sort.key === 'rank' ? x.rank : (x.r?.[sort.key] ?? null))
      const va = get(a)
      const vb = get(b)
      if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1
      const o = typeof va === 'string' ? va.localeCompare(String(vb)) : va - Number(vb)
      return sort.desc ? -o : o
    })
  const cols: ResultKey[] = ['bjPod', 'baPod', 'wheel', 'evaluation', 'hours', 'mistakes']
  return (
    <>
      <div className="filters">
        <label className="search">
          <Icon name="search" size={16} />
          <span className="sr-only">Find a dealer</span>
          <input id="dealer-search" type="search" placeholder="Find a dealer" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <div className="scroll">
        <table className="data dealers">
          <thead>
            <tr>
              <SortHead k="name" label="Dealer" sort={sort} setSort={setSort} align="left" first />
              <SortHead k="rank" label="Rank" sort={sort} setSort={setSort} />
              <SortHead k="finalScore" label="Score" sort={sort} setSort={setSort} />
              {cols.map((k) => (
                <SortHead key={k} k={k} label={METRICS[k].short} sort={sort} setSort={setSort} />
              ))}
              <SortHead k="lucky" label="Lucky" sort={sort} setSort={setSort} />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, r, rank, lucky }) => (
              <tr key={p.person.id}>
                <th scope="row" className="left name">
                  <a className="person" href={`#dealer-${p.person.id}`}>
                    <Avatar name={p.person.name} size={32} />
                    <span>
                      <b>{p.person.name}</b>
                      <small>
                        {p.person.id}
                        {showTeam && p.teamName ? `, ${p.teamName}` : ''}
                      </small>
                    </span>
                  </a>
                </th>
                <td>{rank ?? '–'}</td>
                <td>
                  <b>{show('finalScore', r?.finalScore ?? null)}</b>
                </td>
                {cols.map((k) => {
                  const ok = onTarget(k, r?.[k], view.settings)
                  return (
                    <td key={k} className={ok === false ? 'off' : ok ? 'on' : ''}>
                      {show(k, r?.[k] ?? null)}
                    </td>
                  )
                })}
                <td>{lucky || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty icon="search" title="No dealer matches" />}
      </div>
    </>
  )
}

function Attention({ view, profiles, month }: { view: StaffView; profiles: Profile[]; month: MonthKey }) {
  const list = profiles
    .map((p) => ({ p, r: resultOf(p, month) }))
    .map(({ p, r }) => ({ p, r, off: TARGET_KEYS.filter((k) => onTarget(k, r?.[k], view.settings) === false) }))
    .filter((x) => x.off.length)
    .sort((a, b) => b.off.length - a.off.length || (a.r?.finalScore ?? 0) - (b.r?.finalScore ?? 0))
    .slice(0, 6)
  if (!list.length) return <Empty icon="check" title="Everyone is on target">No POD or wheel figures are outside their limits this month.</Empty>
  return (
    <ul className="attention">
      {list.map(({ p, r, off }) => (
        <li key={p.person.id}>
          <a href={`#dealer-${p.person.id}`}>
            <Avatar name={p.person.name} size={34} />
            <span>
              <b>{p.person.name}</b>
              <small>{off.map((k) => `${METRICS[k].short} ${show(k, r?.[k] ?? null)}`).join(', ')}</small>
            </span>
            <Pill tone="bad">
              {off.length} off target
            </Pill>
          </a>
        </li>
      ))}
    </ul>
  )
}

function avgTrend(profiles: Profile[], months: MonthKey[]) {
  return [...months].reverse().map((m) => average(profiles.map((p) => resultOf(p, m)).filter((r): r is MonthResult => !!r)).finalScore ?? null)
}

export function TeamOverview({ view, month, now }: { view: StaffView; month: MonthKey; now: number }) {
  const team = view.teams.find((t) => t.id === view.me.teamId)
  if (!team) return <StudioOverview view={view} month={month} now={now} />
  const members = view.profiles.filter((p) => p.person.teamId === team.id && p.person.active)
  const all = view.profiles.filter((p) => p.person.active)
  const ids = new Set(members.map((m) => m.person.id))
  const oldest = [...view.months].reverse()
  return (
    <div className="page-grid">
      <div className="span-all">
        <Summary view={view} profiles={members} month={month} compare={all} />
      </div>
      <Card title={`${team.name} against the studio`} className="wide">
        <LineChart
          labels={oldest.map((m) => monthName(m, true))}
          series={[
            { name: team.name, tone: 'you', values: avgTrend(members, view.months) },
            { name: 'Studio average', tone: 'context', values: avgTrend(all, view.months) },
          ]}
          format={(n) => n.toFixed(2)}
          label="Average final score by month"
        />
      </Card>
      <Card title="Needs attention" className="side">
        <Attention view={view} profiles={members} month={month} />
      </Card>
      <Card title={`${team.name} members`} className="span-all">
        <DealerTable view={view} profiles={members} month={month} />
      </Card>
      <Card title="Team updates" className="span-all">
        <Feed events={view.feed.filter((e) => e.dealerId === null || ids.has(e.dealerId)).slice(0, 10)} now={now} names />
      </Card>
    </div>
  )
}

export function StudioOverview({ view, month, now }: { view: StaffView; month: MonthKey; now: number }) {
  const all = view.profiles.filter((p) => p.person.active)
  const teams = view.teams.map((t) => {
    const members = all.filter((p) => p.person.teamId === t.id)
    const results = members.map((p) => resultOf(p, month)).filter((r): r is MonthResult => !!r)
    return { team: t, members, avg: average(results).finalScore ?? null }
  })
  const sync = view.sync
  const failing = sync ? Object.entries(sync.sheets).filter(([, s]) => s.problems.length).length + sync.problems.length : 0
  const stale = !view.syncedAt || now - view.syncedAt > 3 * 60_000
  const oldest = [...view.months].reverse()
  return (
    <div className="page-grid">
      <div className="span-all">
        <Summary view={view} profiles={all} month={month} />
      </div>
      <Card title="Average final score by team" className="wide">
        <TeamBars
          rows={teams.map((t) => ({ label: t.team.name, value: t.avg, note: `${t.members.length} dealers, ${view.people.find((p) => p.id === t.team.managerId)?.name ?? 'no manager'}` }))}
          format={(n) => n.toFixed(2)}
          label="Average final score by team"
        />
      </Card>
      {view.role === 'om' ? (
        <Card title="Sheet sync" className="side" action={<a className="link" href="#sync">Details</a>}>
          <div className={`sync-state ${stale ? 'bad' : 'good'}`}>
            <Icon name={stale ? 'alert' : 'sync'} size={22} />
            <div>
              <b>{stale ? 'Sync has paused' : 'Syncing every minute'}</b>
              <small>Last run {ago(view.syncedAt, now)}</small>
            </div>
          </div>
          <p className="muted small">{failing ? `${failing} ${failing === 1 ? 'sheet needs' : 'sheets need'} a fix. See the details.` : 'Every linked sheet was read without problems.'}</p>
        </Card>
      ) : (
        <Card title="Needs attention" className="side">
          <Attention view={view} profiles={all} month={month} />
        </Card>
      )}
      <Card title="Studio trend" className="wide">
        <LineChart labels={oldest.map((m) => monthName(m, true))} series={[{ name: 'Studio average', tone: 'top', values: avgTrend(all, view.months) }]} format={(n) => n.toFixed(2)} label="Studio average final score by month" />
      </Card>
      <Card title="Latest activity" className="side">
        <Feed events={view.feed.slice(0, 8)} now={now} names />
      </Card>
      {view.role === 'om' && (
        <Card title="Needs attention" className="span-all">
          <Attention view={view} profiles={all} month={month} />
        </Card>
      )}
    </div>
  )
}

export function Directory({ view, month }: { view: StaffView; month: MonthKey }) {
  const [team, setTeam] = useState('all')
  const profiles = useMemo(() => view.profiles.filter((p) => team === 'all' || p.person.teamId === team), [view.profiles, team])
  return (
    <Card
      title={`${profiles.filter((p) => p.person.active).length} dealers`}
      action={
        <select id="dir-team" aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="all">All teams</option>
          {view.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      }
    >
      <DealerTable view={view} profiles={profiles} month={month} showTeam />
    </Card>
  )
}
