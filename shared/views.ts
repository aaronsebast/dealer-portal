import { noticeFor } from './actions.ts'
import { average, PUBLIC_KEYS, rankBy, withLucky, withOverrides } from './metrics.ts'
import type { AccountInfo, Announcement, Board, BoardRow, Data, EvalEdit, Evaluation, LockedView, MonthKey, PageKey, Person, Profile, PublicStats, ResultKey, StaffView, View } from './types.ts'

export const TOP = 10
/** Dealers browse the current month and the two before it. */
export const DEALER_MONTHS = 3

export function monthsOf(data: Data): MonthKey[] {
  const set = new Set<MonthKey>()
  for (const list of Object.values(data.results)) for (const r of list) set.add(r.month)
  if (!data.readOnly) for (const rec of Object.values(data.overrides)) for (const m of Object.keys(rec)) set.add(m)
  return [...set].sort().reverse()
}

const teamName = (data: Data, id: string | null) => data.teams.find((t) => t.id === id)?.name ?? null

const editEvaluation = (e: Evaluation, edit: EvalEdit | undefined): Evaluation =>
  edit
    ? {
        ...e,
        score: edit.score !== undefined ? edit.score : e.score,
        comment: edit.comment ?? e.comment,
        sections: edit.items ? e.sections.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, ok: edit.items![`${s.name}|${i.name}`] ?? i.ok })) })) : e.sections,
        images: e.images.map((i) => (edit.hiddenPhotos?.includes(i.src) ? { ...i, hidden: true } : i)),
        edited: true,
        hidden: edit.hidden,
      }
    : e

/** Evaluations with an operations manager's changes laid over the sheet. */
export const evaluationsOf = (data: Data, id: string): Evaluation[] => (data.evaluations[id] ?? []).map((e) => editEvaluation(e, data.readOnly ? undefined : data.evalEdits[id]?.[e.month]))

/** The same list as the dealer sees it: nothing that was hidden. */
export const evaluationsForDealer = (data: Data, id: string): Evaluation[] =>
  hiddenFor(data, id).includes('evaluations')
    ? []
    : evaluationsOf(data, id)
        .filter((e) => !e.hidden)
        .map(({ edited: _edited, hidden: _hidden, ...e }) => ({ ...e, images: e.images.filter((i) => !i.hidden) }))

export const hiddenFor = (data: Data, id: string): PageKey[] => [...new Set([...data.access.all, ...(data.access.people[id] ?? [])])]

/** A dealer's numbers as everyone sees them: sheet values, then admin edits, then lucky points. */
export function profileOf(data: Data, person: Person, months?: MonthKey[]): Profile {
  // Read only means exactly what the sheet says, so anything typed into the portal earlier is left out.
  const edits = data.readOnly ? undefined : data.overrides[person.id]
  const lucky = data.lucky.filter((e) => e.dealerId === person.id && (!data.readOnly || e.source === 'sheet') && (!months || months.some((m) => e.date.startsWith(m))))
  let results = withLucky(withOverrides(data.results[person.id] ?? [], edits), lucky, data.settings.luckyPerMistake, edits)
  let evaluations = evaluationsOf(data, person.id)
  if (months) {
    results = results.filter((r) => months.includes(r.month))
    evaluations = evaluations.filter((e) => months.includes(e.month))
  }
  const edited: Profile['edited'] = {}
  for (const [m, values] of Object.entries(edits ?? {})) if (!months || months.includes(m)) edited[m] = Object.keys(values) as ResultKey[]
  return { person, teamName: teamName(data, person.teamId), results, evaluations, lucky, edited }
}

const publicStats = (r: Profile['results'][number] | undefined): PublicStats => ({
  finalScore: r?.finalScore ?? null,
  bjPod: r?.bjPod ?? null,
  baPod: r?.baPod ?? null,
  wheel: r?.wheel ?? null,
  mistakes: r?.mistakes ?? null,
  totalMistakes: r?.totalMistakes ?? null,
})

/** Every active dealer ranked for one month, by final score and nothing else. */
export function rankMonth(profiles: Profile[], month: MonthKey, months: MonthKey[]): BoardRow[] {
  const oldestFirst = [...months].reverse()
  return rankBy(
    profiles
      .filter((p) => p.person.active)
      .map((p) => ({
        id: p.person.id,
        name: p.person.name,
        teamName: p.teamName,
        stats: publicStats(p.results.find((r) => r.month === month)),
        trend: oldestFirst.map((m) => p.results.find((r) => r.month === m)?.finalScore ?? null),
      })),
    (r) => r.stats.finalScore,
  )
}

function boards(profiles: Profile[], months: MonthKey[], meId: string | null): Record<MonthKey, Board> {
  return Object.fromEntries(
    months.map((m) => {
      const all = rankMonth(profiles, m, months)
      const top = all.filter((r) => r.rank <= TOP)
      return [
        m,
        {
          rows: meId ? top : all,
          mine: meId ? (all.find((r) => r.id === meId) ?? null) : null,
          ranked: all.length,
          topAverage: average(top.map((r) => r.stats), PUBLIC_KEYS),
          companyAverage: average(all.map((r) => r.stats), PUBLIC_KEYS),
        } satisfies Board,
      ]
    }),
  )
}

const blank: PublicStats = { finalScore: null, bjPod: null, baPod: null, wheel: null, mistakes: null, totalMistakes: null }

/** Takes out what an operations manager switched off, before anything is sent. */
function limitBoards(all: Record<MonthKey, Board>, hidden: PageKey[], meId: string): Record<MonthKey, Board> {
  if (hidden.includes('ranking')) return Object.fromEntries(Object.keys(all).map((m) => [m, { rows: [], mine: null, ranked: 0, topAverage: {}, companyAverage: {} }]))
  if (!hidden.includes('topStats')) return all
  return Object.fromEntries(
    Object.entries(all).map(([m, b]) => [m, { ...b, rows: b.rows.map((r) => (r.id === meId ? r : { ...r, trend: [], stats: { ...blank, finalScore: r.stats.finalScore } })) }]),
  )
}

/** A dealer sees only whether they themselves read a notice, and never who else it went to. */
const forDealer = (n: Announcement, me: Person): Announcement => ({ ...n, people: [], readBy: n.readBy[me.id] ? { [me.id]: n.readBy[me.id]! } : {} })

function base(data: Data, me: Person, months: MonthKey[]) {
  const notices = data.announcements
    .filter((a) => noticeFor(a, me))
    .map((a) => (me.role === 'dealer' ? forDealer(a, me) : a))
    .sort((a, b) => Number(b.priority === 'urgent') - Number(a.priority === 'urgent') || Number(b.pinned) - Number(a.pinned) || b.at - a.at)
  return {
    me,
    teamName: teamName(data, me.teamId),
    mustChange: false,
    months,
    settings: data.settings,
    hidden: [] as PageKey[],
    teams: data.teams,
    announcements: notices,
    syncedAt: data.sync.lastAt,
    updatedAt: data.updatedAt,
    sample: data.sample,
    brandLogo: data.brand?.logo ?? null,
    readOnly: !!data.readOnly,
  }
}

/**
 * The single place that decides what a person may see. Dealers get their own last three months
 * and, for the top 10 only, final score, PODs, wheel accuracy and mistakes. Nothing else about
 * another dealer ever reaches them.
 */
export function viewFor(data: Data, personId: string, account: AccountInfo, accounts?: Record<string, AccountInfo>): View | LockedView | null {
  const me = data.people.find((p) => p.id === personId && p.active)
  if (!me) return null
  if (account.mustChange) return { role: me.role, me, mustChange: true }
  const all = monthsOf(data)
  const dealers = data.people.filter((p) => p.role === 'dealer')
  if (me.role === 'dealer') {
    const months = all.slice(0, DEALER_MONTHS)
    const profiles = dealers.map((p) => profileOf(data, p, months))
    const b = base(data, me, months)
    const visible = new Set(b.announcements.map((a) => a.id))
    const hidden = hiddenFor(data, me.id)
    const off = (k: PageKey) => hidden.includes(k)
    const mine = profiles.find((p) => p.person.id === me.id) ?? profileOf(data, me, months)
    const { luckySheetId: _private, ...settings } = b.settings
    return {
      ...b,
      settings,
      hidden,
      role: 'dealer',
      profile: {
        ...mine,
        evaluations: evaluationsForDealer(data, me.id).filter((e) => months.includes(e.month)),
        results: off('evaluations') ? mine.results.map((r) => ({ ...r, evaluation: null })) : mine.results,
        lucky: off('lucky') ? [] : mine.lucky,
      },
      boards: limitBoards(boards(profiles, months, me.id), hidden, me.id),
      feed: data.feed
        .filter((e) => (e.dealerId === me.id || e.dealerId === null) && (e.kind !== 'notice' || (e.noticeId && visible.has(e.noticeId))) && !(e.kind === 'lucky' && off('lucky')) && !(e.metric === 'evaluation' && off('evaluations')))
        .slice(0, 40),
    }
  }
  const profiles = dealers.map((p) => profileOf(data, p))
  const view: StaffView = {
    ...base(data, me, all),
    role: me.role,
    profiles,
    people: data.people,
    boards: boards(profiles, all, null),
    feed: data.feed.slice(0, 80),
  }
  if (me.role === 'om') {
    view.accounts = accounts
    view.audit = data.audit.slice(0, 300)
    view.sync = data.sync
    view.agents = data.agents
    view.alerts = data.alerts.slice(0, 100)
    view.history = data.history
    view.access = data.access
  }
  return view
}
