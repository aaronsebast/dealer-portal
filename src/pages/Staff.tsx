import { month as monthText, STAT_SHORT, t } from '../i18n.ts'
import { useMemo, useState } from 'react'
import { noticeFor } from '../../shared/actions.ts'
import { average, RESULT_KEYS, luckyFor, onTarget, previousMonth, show, TARGET_KEYS, total } from '../../shared/metrics.ts'
import type { MonthKey, MonthResult, Profile, ResultKey, StaffView } from '../../shared/types.ts'
import { LineChart } from '../ui/charts.tsx'
import type { Portal } from '../portal.ts'
import { Feed, TeamBars } from '../ui/blocks.tsx'
import { EditStatsModal } from './Control.tsx'
import { ReaderStrip } from './Sheets.tsx'
import { Icon } from '../ui/icons.tsx'
import { ago, Avatar, Card, Delta, Empty, Pill, SortHead } from '../ui/kit.tsx'

const resultOf = (p: Profile, m: MonthKey) => p.results.find((r) => r.month === m)
const offCount = (r: MonthResult | undefined, view: StaffView) => TARGET_KEYS.filter((k) => onTarget(k, r?.[k], view.settings) === false).length

function Summary({ view, profiles, month, compare }: { view: StaffView; profiles: Profile[]; month: MonthKey; compare?: Profile[] }) {
  const prevKey = previousMonth(view.months, month)
  const now = profiles.map((p) => resultOf(p, month)).filter((r): r is MonthResult => !!r)
  const before = prevKey ? profiles.map((p) => resultOf(p, prevKey)).filter((r): r is MonthResult => !!r) : []
  const avg = average(now, RESULT_KEYS)
  const prevAvg = average(before, RESULT_KEYS)
  const ctx = compare ? average(compare.map((p) => resultOf(p, month)).filter((r): r is MonthResult => !!r), RESULT_KEYS) : null
  const onTargetShare = now.length ? now.filter((r) => offCount(r, view) === 0).length / now.length : 0
  const lucky = profiles.reduce((s, p) => s + luckyFor(p.lucky, month, view.settings.luckyPerMistake).points, 0)
  const tiles: { label: string; value: string; delta?: React.ReactNode; note?: string }[] = [
    { label: t('Average final score'), value: show('finalScore', avg.finalScore ?? null), delta: <Delta value={avg.finalScore != null && prevAvg.finalScore != null ? avg.finalScore - prevAvg.finalScore : null} />, note: ctx ? `${t('Studio')} ${show('finalScore', ctx.finalScore ?? null)}` : undefined },
    { label: t('Average BJ POD'), value: show('bjPod', avg.bjPod ?? null), delta: <Delta value={avg.bjPod != null && prevAvg.bjPod != null ? avg.bjPod - prevAvg.bjPod : null} better="lower" />, note: t('Target {target}', { target: `< ${show('bjPod', view.settings.targets.bjPod.value)}` }) },
    { label: t('Average BA POD'), value: show('baPod', avg.baPod ?? null), delta: <Delta value={avg.baPod != null && prevAvg.baPod != null ? avg.baPod - prevAvg.baPod : null} better="lower" />, note: t('Target {target}', { target: `< ${show('baPod', view.settings.targets.baPod.value)}` }) },
    { label: t('Average wheel accuracy'), value: show('wheel', avg.wheel ?? null), delta: <Delta value={avg.wheel != null && prevAvg.wheel != null ? (avg.wheel - prevAvg.wheel) * 100 : null} digits={1} suffix="%" />, note: t('Target {target}', { target: `> ${show('wheel', view.settings.targets.wheel.value)}` }) },
    { label: t('Dealers on every target'), value: `${Math.round(onTargetShare * 100)}%`, note: t('{a} of {b}', { a: now.filter((r) => offCount(r, view) === 0).length, b: now.length }) },
    { label: t('Table hours'), value: `${Math.round(total(now, 'hours')).toLocaleString('en-GB')} h`, note: t('{m} mistakes counted, {l} lucky points', { m: total(now, 'mistakes'), l: lucky }) },
  ]
  return (
    <div className="summary">
      {tiles.map((tile) => (
        <article key={tile.label} className="stat">
          <h3>{tile.label}</h3>
          <p>{tile.value}</p>
          <footer>
            {tile.delta}
            {tile.note && <span>{tile.note}</span>}
          </footer>
        </article>
      ))}
    </div>
  )
}

type SortKey = ResultKey | 'name' | 'lucky' | 'rank'

function DealerTable({ view, profiles, month, showTeam, act }: { view: StaffView; profiles: Profile[]; month: MonthKey; showTeam?: boolean; act?: Portal['act'] }) {
  const [edit, setEdit] = useState<string | null>(null)
  const editing = edit ? view.profiles.find((p) => p.person.id === edit) : null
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
          <span className="sr-only">{t('Find a dealer')}</span>
          <input id="dealer-search" type="search" placeholder={t('Find a dealer')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <div className="scroll">
        <table className="data dealers">
          <thead>
            <tr>
              <SortHead k="name" label={t('Dealer')} sort={sort} setSort={setSort} align="left" first />
              <SortHead k="rank" label={t('Rank')} sort={sort} setSort={setSort} />
              <SortHead k="finalScore" label={t('Score')} sort={sort} setSort={setSort} />
              {cols.map((k) => (
                <SortHead key={k} k={k} label={STAT_SHORT[k]!()} sort={sort} setSort={setSort} />
              ))}
              <SortHead k="lucky" label={t('Lucky')} sort={sort} setSort={setSort} />
              {act && (
                <th>
                  <span className="sr-only">{t('Edit')}</span>
                </th>
              )}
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
                {act && (
                  <td>
                    <button className="icon-btn" onClick={() => setEdit(p.person.id)} aria-label={`${t('Edit stats')}: ${p.person.name}`}>
                      <Icon name="edit" size={16} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty icon="search" title={t('No dealer matches')} />}
      </div>
      {act && editing && <EditStatsModal view={view} profile={editing} month={month} act={act} onClose={() => setEdit(null)} />}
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
  if (!list.length) return <Empty icon="check" title={t('Everyone is on target')}>{t('No POD or wheel figures are outside their limits this month.')}</Empty>
  return (
    <ul className="attention">
      {list.map(({ p, r, off }) => (
        <li key={p.person.id}>
          <a href={`#dealer-${p.person.id}`}>
            <Avatar name={p.person.name} size={34} />
            <span>
              <b>{p.person.name}</b>
              <small>{off.map((k) => `${STAT_SHORT[k]!()} ${show(k, r?.[k] ?? null)}`).join(', ')}</small>
            </span>
            <Pill tone="bad">
              {off.length}{' '}{t('off target')}
            </Pill>
          </a>
        </li>
      ))}
    </ul>
  )
}

function avgTrend(profiles: Profile[], months: MonthKey[]) {
  return [...months].reverse().map((m) => average(profiles.map((p) => resultOf(p, m)).filter((r): r is MonthResult => !!r), RESULT_KEYS).finalScore ?? null)
}

export function TeamOverview({ view, month, now }: { view: StaffView; month: MonthKey; now: number }) {
  const team = view.teams.find((x) => x.id === view.me.teamId)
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
      <Card title={t('{team} against the studio', { team: team.name })} className="wide">
        <LineChart
          labels={oldest.map((m) => monthText(m, true))}
          series={[
            { name: team.name, tone: 'you', values: avgTrend(members, view.months) },
            { name: t('Studio average'), tone: 'context', values: avgTrend(all, view.months) },
          ]}
          format={(n) => n.toFixed(2)}
          label={t('Average final score by month')}
        />
      </Card>
      <Card title={t('Needs attention')} className="side">
        <Attention view={view} profiles={members} month={month} />
      </Card>
      <Card title={t('{team} members', { team: team.name })} className="span-all">
        <DealerTable view={view} profiles={members} month={month} />
      </Card>
      <Card title={t('Team updates')} className="span-all">
        <Feed events={view.feed.filter((e) => e.dealerId === null || ids.has(e.dealerId)).slice(0, 10)} now={now} names />
      </Card>
    </div>
  )
}

export function StudioOverview({ view, month, now }: { view: StaffView; month: MonthKey; now: number }) {
  const all = view.profiles.filter((p) => p.person.active)
  const teams = view.teams.map((tm) => {
    const members = all.filter((p) => p.person.teamId === tm.id)
    const results = members.map((p) => resultOf(p, month)).filter((r): r is MonthResult => !!r)
    return { team: tm, members, avg: average(results, RESULT_KEYS).finalScore ?? null }
  })
  const sync = view.sync
  const failing = sync ? Object.values(sync.sheets).filter((x) => x.problems.length).length + sync.problems.length : 0
  const alerts = (view.alerts ?? []).filter((a) => !a.resolved).length
  const unlinked = all.filter((p) => !p.person.sheetId).length
  const urgent = view.announcements.filter((n) => n.priority === 'urgent')
  const unread = urgent.length ? view.people.filter((p) => p.active && p.role === 'dealer' && noticeFor(urgent[0]!, p) && !urgent[0]!.readBy[p.id]).length : 0
  const todo = [
    alerts > 0 && { href: '#agents', icon: 'agent' as const, text: t('Messages from LSK'), n: alerts, tone: 'bad' },
    failing > 0 && { href: '#sync', icon: 'sync' as const, text: t('Sheets that need a fix'), n: failing, tone: 'bad' },
    unlinked > 0 && { href: '#sync', icon: 'plus' as const, text: t('Dealers with no sheet linked'), n: unlinked, tone: 'warn' },
    unread > 0 && { href: '#notices', icon: 'megaphone' as const, text: t('Have not read the urgent notice'), n: unread, tone: 'warn' },
  ].filter((x) => !!x)
  const oldest = [...view.months].reverse()
  return (
    <div className="page-grid">
      <div className="span-all">
        <Summary view={view} profiles={all} month={month} />
      </div>
      <div className="col-main">
        <Card title={t('Average final score by team')}>
          <TeamBars
            rows={teams.map((row) => ({ label: row.team.name, value: row.avg, note: `${t('{n} dealers', { n: row.members.length })}, ${view.people.find((p) => p.id === row.team.managerId)?.name ?? t('no manager')}` }))}
            format={(n) => n.toFixed(2)}
            label={t('Average final score by team')}
          />
        </Card>
        <Card title={t('Studio trend')}>
          <LineChart labels={oldest.map((m) => monthText(m, true))} series={[{ name: t('Studio average'), tone: 'top', values: avgTrend(all, view.months) }]} format={(n) => n.toFixed(2)} label={t('Studio average final score by month')} />
        </Card>
        <Card title={t('Dealers off target')} action={<a className="link" href="#dealers">{t('All dealers')}</a>}>
          <Attention view={view} profiles={all} month={month} />
        </Card>
      </div>
      <div className="col-side">
        <Card title={t('Google Sheets')} action={<a className="link" href="#sync">{t('Details')}</a>}>
          <ReaderStrip view={view} now={now} />
        </Card>
        <Card title={t('To do')}>
          {todo.length ? (
            <ul className="todo">
              {todo.map((x) => (
                <li key={x.text}>
                  <a href={x.href} className={x.tone}>
                    <Icon name={x.icon} size={17} />
                    <span>{x.text}</span>
                    <b>{x.n}</b>
                    <Icon name="chevron" size={15} />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon="check" title={t('Nothing is waiting for you')} />
          )}
        </Card>
        <Card title={t('Latest changes')}>
          <Feed events={view.feed.slice(0, 8)} now={now} names />
        </Card>
      </div>
    </div>
  )
}

export function Directory({ view, month, act }: { view: StaffView; month: MonthKey; act: Portal['act'] }) {
  const [team, setTeam] = useState('all')
  const profiles = useMemo(() => view.profiles.filter((p) => team === 'all' || p.person.teamId === team), [view.profiles, team])
  return (
    <Card
      title={t('{n} dealers', { n: profiles.filter((p) => p.person.active).length })}
      action={
        <select id="dir-team" aria-label={t('Team')} value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="all">{t('All teams')}</option>
          {view.teams.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      }
    >
      <DealerTable view={view} profiles={profiles} month={month} showTeam act={view.role === 'om' ? act : undefined} />
    </Card>
  )
}
