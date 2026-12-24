import { average, emptyResult, rankResults } from './metrics.ts'
import type { AccountInfo, Board, BoardRow, Data, LockedView, MonthKey, Person, Profile, StaffView, View } from './types.ts'

export const TOP = 10

export function monthsOf(data: Data): MonthKey[] {
  const set = new Set<MonthKey>()
  for (const list of Object.values(data.results)) for (const r of list) set.add(r.month)
  return [...set].sort().reverse()
}

const dealers = (data: Data) => data.people.filter((p) => p.role === 'dealer' && p.active)
const teamName = (data: Data, id: string | null) => data.teams.find((t) => t.id === id)?.name ?? null

export function profileOf(data: Data, person: Person): Profile {
  return {
    person,
    teamName: teamName(data, person.teamId),
    results: data.results[person.id] ?? [],
    evaluations: data.evaluations[person.id] ?? [],
    lucky: data.lucky.filter((e) => e.dealerId === person.id),
  }
}

/** Every active dealer ranked for one month. */
export function rankMonth(data: Data, month: MonthKey, months: MonthKey[]): BoardRow[] {
  const oldestFirst = [...months].reverse()
  return rankResults(
    dealers(data).map((p) => {
      const results = data.results[p.id] ?? []
      return {
        id: p.id,
        name: p.name,
        teamName: teamName(data, p.teamId),
        result: results.find((r) => r.month === month) ?? emptyResult(month),
        trend: oldestFirst.map((m) => results.find((r) => r.month === m)?.finalScore ?? null),
      }
    }),
  )
}

function boards(data: Data, months: MonthKey[], meId: string | null): Record<MonthKey, Board> {
  return Object.fromEntries(
    months.map((m) => {
      const all = rankMonth(data, m, months)
      const top = all.filter((r) => r.rank <= TOP)
      return [
        m,
        {
          rows: meId ? top : all,
          mine: meId ? (all.find((r) => r.id === meId) ?? null) : null,
          ranked: all.length,
          topAverage: average(top.map((r) => r.result)),
          companyAverage: average(all.map((r) => r.result)),
        } satisfies Board,
      ]
    }),
  )
}

function base(data: Data, me: Person, months: MonthKey[]) {
  const forMe = (audience: string) => audience === 'all' || me.role !== 'dealer' || audience === me.teamId
  return {
    me,
    teamName: teamName(data, me.teamId),
    mustChange: false,
    months,
    settings: data.settings,
    teams: data.teams,
    announcements: data.announcements.filter((a) => forMe(a.audience)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at),
    syncedAt: data.sync.lastAt,
    updatedAt: data.updatedAt,
    sample: data.sample,
  }
}

/**
 * The single place that decides what a person may see. Dealers get their own profile
 * and the top 10. Evaluations and lucky points of other dealers never reach them.
 */
export function viewFor(data: Data, personId: string, account: AccountInfo, accounts?: Record<string, AccountInfo>): View | LockedView | null {
  const me = data.people.find((p) => p.id === personId && p.active)
  if (!me) return null
  if (account.mustChange) return { role: me.role, me, mustChange: true }
  const months = monthsOf(data)
  if (me.role === 'dealer') {
    return {
      ...base(data, me, months),
      role: 'dealer',
      profile: profileOf(data, me),
      boards: boards(data, months, me.id),
      feed: data.feed.filter((e) => e.dealerId === me.id || e.dealerId === null).slice(0, 40),
    }
  }
  const view: StaffView = {
    ...base(data, me, months),
    role: me.role,
    profiles: data.people.filter((p) => p.role === 'dealer').map((p) => profileOf(data, p)),
    people: data.people,
    boards: boards(data, months, null),
    feed: data.feed.slice(0, 80),
  }
  if (me.role === 'om') {
    view.accounts = accounts
    view.audit = data.audit.slice(0, 300)
    view.sync = data.sync
  }
  return view
}
