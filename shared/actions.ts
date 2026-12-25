import { addFeed, luckyEvent, watch } from './agents.ts'
import { METRICS, RESULT_KEYS, TARGET_KEYS } from './metrics.ts'
import type { Announcement, Data, EvalEdit, FeedEvent, PageKey, Person, ResultKey, Role, Settings, Team } from './types.ts'

export type Action =
  | { type: 'lucky.add'; dealerId: string; points: number; reason?: string; date: string }
  | { type: 'lucky.remove'; id: string }
  | { type: 'settings.update'; settings: Settings }
  | { type: 'notice.create'; title: string; body: string; audience: string; people?: string[]; priority: 'urgent' | 'normal'; pinned: boolean }
  | { type: 'notice.delete'; id: string }
  | { type: 'notice.read'; id: string }
  | { type: 'stats.edit'; dealerId: string; month: string; values: Partial<Record<ResultKey, number | null>> }
  | { type: 'stats.clear'; dealerId: string; month: string }
  | { type: 'evaluation.edit'; dealerId: string; month: string; edit: EvalEdit }
  | { type: 'evaluation.clear'; dealerId: string; month: string }
  | { type: 'access.set'; dealerId: string | null; hidden: PageKey[] }
  | { type: 'person.create'; person: Omit<Person, 'active'> }
  | { type: 'person.update'; person: Person }
  | { type: 'person.reset'; id: string }
  | { type: 'person.delete'; id: string }
  | { type: 'team.save'; team: Team }
  | { type: 'team.delete'; id: string }
  | { type: 'alert.resolve'; id: string | 'all' }
  | { type: 'lsk.run' }
  | { type: 'brand.logo'; logo: string | null }

export class ActionError extends Error {}

export interface Context {
  now: number
  id: () => string
  /** Today in the studio's time zone, YYYY-MM-DD. */
  today: string
}

export interface Outcome {
  data: Data
  /** Empty means nothing worth logging, such as marking a notice as read. */
  audit: string
  /** Account work the server must do after the data change. */
  account?: { create?: string; reset?: string; signOut?: string; remove?: string }
}

const fail = (message: string): never => {
  throw new ActionError(message)
}

const text = (value: unknown, label: string, min: number, max: number) => {
  const t = typeof value === 'string' ? value.trim().replace(/[ \t]+/g, ' ') : ''
  if (t.length < min) fail(min > 1 ? `${label} must be at least ${min} characters.` : `${label} is required.`)
  if (t.length > max) fail(`${label} must be ${max} characters or fewer.`)
  return t
}

export const PAGE_NAMES: Record<PageKey, string> = { ranking: 'Ranking', topStats: 'Top 10 numbers', evaluations: 'Evaluations', lucky: 'Lucky points' }

export const ROLE_NAMES: Record<Role, string> = { dealer: 'Dealer', tm: 'Team manager', om: 'Operations manager' }

/** Who a notice is for. Managers see every notice. */
export function noticeFor(n: Announcement, p: Person): boolean {
  if (p.role !== 'dealer' || n.byId === p.id || n.audience === 'all') return true
  if (n.audience === 'people') return n.people.includes(p.id)
  return n.audience === p.teamId
}

/** Accepts a whole Google Sheets link or just the ID. */
export function sheetIdFrom(input: string | null | undefined): string | null {
  const t = (input ?? '').trim()
  if (!t) return null
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(t) ?? /^([a-zA-Z0-9_-]{20,})$/.exec(t)
  return m ? m[1]! : fail('That does not look like a Google Sheets link.')
}

const ID = /^[A-Z]{1,4}-?\d{1,5}$/
const LIMITS: Partial<Record<ResultKey, [number, number]>> = { bjPod: [0, 20], baPod: [0, 120], wheel: [0, 1], finalScore: [0, 150], mistakes: [0, 500], totalMistakes: [0, 500], evaluation: [0, 100], hours: [0, 744] }

function checkPerson(data: Data, p: Omit<Person, 'active'>, isNew: boolean) {
  const id = text(p.id, 'ID', 2, 12).toUpperCase()
  if (!ID.test(id)) fail('IDs look like GP-27 or TM-02: letters, an optional dash, then numbers.')
  if (isNew && data.people.some((x) => x.id === id)) fail(`${id} already exists.`)
  if (!['dealer', 'tm', 'om'].includes(p.role)) fail('Choose a role.')
  if (p.teamId && !data.teams.some((t) => t.id === p.teamId)) fail('That team no longer exists.')
  const sheetId = sheetIdFrom(p.sheetId)
  const clash = sheetId && data.people.find((x) => x.sheetId === sheetId && x.id !== id)
  if (clash) fail(`That sheet is already linked to ${clash.name} (${clash.id}).`)
  return { id, name: text(p.name, 'Name', 2, 60), role: p.role, teamId: p.teamId || null, sheetId }
}

const activeManagers = (people: Person[]) => people.filter((p) => p.role === 'om' && p.active)
const LOGO_DATA = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export const READ_ONLY = 'The portal is read only. Change it in the Google Sheet and it shows here by itself.'
/** Anything that adds or changes numbers, evaluations, lucky points or notices. Switched off while the portal is read only. */
const LOCKED = new Set<Action['type']>(['lucky.add', 'lucky.remove', 'stats.edit', 'stats.clear', 'evaluation.edit', 'evaluation.clear', 'notice.create', 'notice.delete'])

/** Every change made in the portal goes through here, for the server and the demo alike. */
export function applyAction(data: Data, actor: Person, action: Action, ctx: Context): Outcome {
  const om = actor.role === 'om'
  const tm = actor.role === 'tm'
  const anyone = action.type === 'notice.read'
  const managers = action.type === 'notice.create' || action.type === 'notice.delete'
  if (!om && !anyone && !(tm && managers)) fail('Only operations managers can do that.')
  const nameOf = (id: string) => data.people.find((p) => p.id === id)?.name ?? id
  const feed = (e: Omit<FeedEvent, 'id' | 'at'>) => ({ ...e, id: ctx.id(), at: ctx.now })
  const done = (next: Data, audit: string, events: FeedEvent[] = [], account?: Outcome['account']): Outcome => ({
    data: addFeed({ ...next, updatedAt: ctx.now }, events),
    audit,
    account,
  })

  if (data.readOnly && LOCKED.has(action.type)) fail(READ_ONLY)

  switch (action.type) {
    case 'lucky.add': {
      const dealer = data.people.find((p) => p.id === action.dealerId && p.role === 'dealer')
      if (!dealer) fail('Choose a dealer.')
      const points = Number(action.points)
      if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 240) fail('Points must be a whole number from -240 to 240, and not 0.')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(action.date) || action.date > ctx.today) fail('Choose a date that is not in the future.')
      const entry = { id: ctx.id(), dealerId: dealer!.id, date: action.date, points, reason: action.reason ? text(action.reason, 'Reason', 2, 80) : 'Lucky points', by: actor.name, source: 'portal' as const }
      return done({ ...data, lucky: [...data.lucky, entry] }, `Gave ${points} lucky points to ${dealer!.name}`, [luckyEvent(entry, dealer!.name, ctx.now, ctx.id())])
    }
    case 'lucky.remove': {
      const entry = data.lucky.find((e) => e.id === action.id)
      if (!entry) fail('That entry is already gone.')
      if (entry!.source === 'sheet') fail('This entry comes from the Google Sheet. Remove it there.')
      return done({ ...data, lucky: data.lucky.filter((e) => e.id !== action.id) }, `Removed ${entry!.points} lucky points from ${nameOf(entry!.dealerId)}`)
    }
    case 'settings.update': {
      const s = action.settings
      const targets = { ...data.settings.targets }
      const changes: string[] = []
      for (const key of TARGET_KEYS) {
        const value = Number(s.targets?.[key]?.value)
        if (!Number.isFinite(value) || value <= 0 || (key === 'wheel' && value >= 1)) fail(`${METRICS[key].label} target must be a positive number${key === 'wheel' ? ' below 100%' : ''}.`)
        if (value !== targets[key].value) changes.push(`${METRICS[key].label} target ${METRICS[key].format(targets[key].value)} to ${METRICS[key].format(value)}`)
        targets[key] = { ...targets[key], value }
      }
      const per = Number(s.luckyPerMistake)
      if (!Number.isInteger(per) || per < 1 || per > 1000) fail('Lucky points per mistake must be a whole number from 1 to 1000.')
      if (per !== data.settings.luckyPerMistake) changes.push(`lucky points per mistake ${data.settings.luckyPerMistake} to ${per}`)
      // The rules come from the sheets while the portal is read only. Where to read stays adjustable.
      if (data.readOnly && changes.length) fail(READ_ONLY)
      const forDealers = changes.length > 0
      const column = s.mistakesColumn === 'totalMistakes' ? 'totalMistakes' : 'mistakes'
      const newColumn = column !== (data.settings.mistakesColumn ?? 'mistakes')
      if (newColumn) changes.push(`mistakes are now read from the "${column === 'mistakes' ? 'Mistakes' : 'Total Mistakes'}" column`)
      const luckySheetId = sheetIdFrom(s.luckySheetId)
      const newLucky = luckySheetId !== (data.settings.luckySheetId ?? null)
      if (newLucky) changes.push(luckySheetId ? 'the lucky points sheet' : 'lucky points sheet removed')
      if (!changes.length) fail('Nothing changed.')
      const summary = changes.join(', ')
      let sync = data.sync
      // A new column means every sheet has to be read again.
      if (newColumn) sync = { ...sync, sheets: Object.fromEntries(Object.entries(sync.sheets).map(([k, v]) => [k, { ...v, modified: null }])) }
      if (newLucky) sync = { ...sync, luckyModified: null }
      return done(
        { ...data, sync, settings: { targets, luckyPerMistake: per, mistakesColumn: column, luckySheetId } },
        `Changed ${summary}`,
        forDealers ? [feed({ dealerId: null, name: actor.name, kind: 'rules', tone: 'neutral', text: 'The rules or targets were updated' })] : [],
      )
    }
    case 'notice.create': {
      const audience = action.audience === 'all' || action.audience === 'people' ? action.audience : action.audience
      const people = audience === 'people' ? [...new Set((action.people ?? []).filter((id) => data.people.some((p) => p.id === id && p.active)))] : []
      if (audience === 'people' && !people.length) fail('Choose at least one person.')
      if (audience !== 'all' && audience !== 'people' && !data.teams.some((t) => t.id === audience)) fail('Choose who should see this notice.')
      if (tm) {
        const mine = new Set(data.people.filter((p) => p.teamId === actor.teamId).map((p) => p.id))
        if (audience === 'all' || (audience !== 'people' && audience !== actor.teamId) || people.some((id) => !mine.has(id))) fail('Team managers can send notices to their own team only.')
      }
      const notice: Announcement = {
        id: ctx.id(),
        title: text(action.title, 'Title', 3, 90),
        body: text(action.body, 'Message', 3, 1200),
        at: ctx.now,
        by: actor.name,
        byId: actor.id,
        audience,
        people,
        priority: action.priority === 'urgent' ? 'urgent' : 'normal',
        pinned: om && Boolean(action.pinned),
        readBy: {},
      }
      const target = audience === 'all' ? 'everyone' : audience === 'people' ? `${people.length} selected people` : data.teams.find((t) => t.id === audience)!.name
      return done({ ...data, announcements: [notice, ...data.announcements].slice(0, 300) }, `Sent ${notice.priority === 'urgent' ? 'an urgent' : 'a'} notice "${notice.title}" to ${target}`, [
        feed({ dealerId: null, name: actor.name, kind: 'notice', tone: notice.priority === 'urgent' ? 'bad' : 'neutral', title: notice.title, noticeId: notice.id, text: `New notice: ${notice.title}` }),
      ])
    }
    case 'notice.delete': {
      const notice = data.announcements.find((n) => n.id === action.id)
      if (!notice) fail('That notice is already gone.')
      if (tm && notice!.byId !== actor.id) fail('You can remove only your own notices.')
      return done({ ...data, announcements: data.announcements.filter((n) => n.id !== action.id) }, `Removed the notice "${notice!.title}"`)
    }
    case 'notice.read': {
      const notice = data.announcements.find((n) => n.id === action.id)
      if (!notice || !noticeFor(notice, actor)) fail('That notice is no longer there.')
      if (notice!.readBy[actor.id]) return { data, audit: '' }
      return { data: { ...data, announcements: data.announcements.map((n) => (n.id === notice!.id ? { ...n, readBy: { ...n.readBy, [actor.id]: ctx.now } } : n)), updatedAt: ctx.now }, audit: '' }
    }
    case 'stats.edit': {
      const dealer = data.people.find((p) => p.id === action.dealerId && p.role === 'dealer')
      if (!dealer) fail('Choose a dealer.')
      if (!MONTH.test(action.month)) fail('Choose a month.')
      const values: Partial<Record<ResultKey, number | null>> = {}
      for (const [key, raw] of Object.entries(action.values ?? {}) as [ResultKey, unknown][]) {
        if (!RESULT_KEYS.includes(key)) continue
        if (raw === null || raw === '') {
          values[key] = null
          continue
        }
        const v = Number(raw)
        const lim = LIMITS[key]!
        if (!Number.isFinite(v) || v < lim[0] || v > lim[1]) fail(`${METRICS[key].label} must be between ${lim[0]} and ${lim[1]}.`)
        if ((key === 'mistakes' || key === 'totalMistakes') && !Number.isInteger(v)) fail(`${METRICS[key].label} must be a whole number.`)
        values[key] = v
      }
      if (!Object.keys(values).length) fail('Nothing changed.')
      const mine = { ...(data.overrides[dealer!.id] ?? {}) }
      mine[action.month] = { ...(mine[action.month] ?? {}), ...values }
      const list = Object.keys(values).map((k) => METRICS[k as ResultKey].label.toLowerCase()).join(', ')
      return done({ ...data, overrides: { ...data.overrides, [dealer!.id]: mine } }, `Edited ${list} for ${dealer!.name} (${dealer!.id}), ${action.month}`, [
        feed({ dealerId: dealer!.id, name: dealer!.name, kind: 'stat', tone: 'neutral', text: 'Numbers updated by a manager' }),
      ])
    }
    case 'stats.clear': {
      const dealer = data.people.find((p) => p.id === action.dealerId)
      if (!dealer || !data.overrides[dealer.id]?.[action.month]) fail('There are no manual edits for that month.')
      const mine = { ...data.overrides[dealer!.id] }
      delete mine[action.month]
      return done({ ...data, overrides: { ...data.overrides, [dealer!.id]: mine } }, `Removed manual edits for ${dealer!.name} (${dealer!.id}), ${action.month}. The sheet's numbers show again.`)
    }
    case 'evaluation.edit': {
      const dealer = data.people.find((p) => p.id === action.dealerId && p.role === 'dealer')
      if (!dealer) fail('Choose a dealer.')
      if (!MONTH.test(action.month)) fail('Choose a month.')
      const e = action.edit ?? {}
      const edit: EvalEdit = {}
      if (e.score !== undefined) {
        if (e.score !== null && !(Number.isFinite(Number(e.score)) && Number(e.score) >= 0 && Number(e.score) <= 100)) fail('Evaluation must be between 0 and 100.')
        edit.score = e.score === null ? null : Number(e.score)
      }
      if (e.comment !== undefined) {
        if (typeof e.comment !== 'string' || e.comment.length > 6000) fail('The comment must be 6000 characters or fewer.')
        edit.comment = e.comment.trim()
      }
      if (e.items && typeof e.items === 'object') {
        const items = Object.entries(e.items).filter(([k, v]) => k.length <= 300 && typeof v === 'boolean').slice(0, 200)
        if (items.length) edit.items = Object.fromEntries(items)
      }
      if (Array.isArray(e.hiddenPhotos)) {
        const photos = e.hiddenPhotos.filter((x) => typeof x === 'string' && x.length < 20_000).slice(0, 24)
        if (photos.length) edit.hiddenPhotos = photos
      }
      if (e.hidden) edit.hidden = true
      if (!Object.keys(edit).length) fail('Nothing changed.')
      const mine = { ...(data.evalEdits[dealer!.id] ?? {}), [action.month]: edit }
      return done({ ...data, evalEdits: { ...data.evalEdits, [dealer!.id]: mine } }, `Edited the evaluation of ${dealer!.name} (${dealer!.id}), ${action.month}${edit.hidden ? ', and hid it from the dealer' : ''}`, edit.hidden ? [] : [
        feed({ dealerId: dealer!.id, name: dealer!.name, kind: 'stat', metric: undefined, tone: 'neutral', text: 'Evaluation updated by a manager' }),
      ])
    }
    case 'evaluation.clear': {
      const dealer = data.people.find((p) => p.id === action.dealerId)
      if (!dealer || !data.evalEdits[dealer.id]?.[action.month]) fail('There are no manual edits for that month.')
      const mine = { ...data.evalEdits[dealer!.id] }
      delete mine[action.month]
      return done({ ...data, evalEdits: { ...data.evalEdits, [dealer!.id]: mine } }, `Removed manual edits to the evaluation of ${dealer!.name} (${dealer!.id}), ${action.month}`)
    }
    case 'access.set': {
      const keys = Object.keys(PAGE_NAMES) as PageKey[]
      const hidden = keys.filter((k) => Array.isArray(action.hidden) && action.hidden.includes(k))
      const list = hidden.length ? hidden.map((k) => PAGE_NAMES[k].toLowerCase()).join(', ') : 'nothing'
      if (action.dealerId === null) return done({ ...data, access: { ...data.access, all: hidden } }, `Set what dealers cannot see: ${list}`)
      const dealer = data.people.find((p) => p.id === action.dealerId && p.role === 'dealer')
      if (!dealer) fail('Choose a dealer.')
      const people = { ...data.access.people }
      if (hidden.length) people[dealer!.id] = hidden
      else delete people[dealer!.id]
      return done({ ...data, access: { ...data.access, people } }, `Set what ${dealer!.name} (${dealer!.id}) cannot see: ${list}`)
    }
    case 'person.create': {
      const p = { ...checkPerson(data, action.person, true), active: true }
      return done({ ...data, people: [...data.people, p] }, `Added ${p.name} (${p.id}) as ${ROLE_NAMES[p.role].toLowerCase()}`, [], { create: p.id })
    }
    case 'person.update': {
      const old = data.people.find((p) => p.id === action.person.id)
      if (!old) fail('That person no longer exists.')
      const p = { ...checkPerson(data, action.person, false), active: Boolean(action.person.active) }
      const others = activeManagers(data.people.filter((x) => x.id !== p.id))
      if ((!p.active || p.role !== 'om') && old!.role === 'om' && !others.length) fail('Keep at least one active operations manager.')
      if (p.id === actor.id && (!p.active || p.role !== 'om')) fail('You cannot remove your own admin access.')
      const signOut = !p.active || p.role !== old!.role ? p.id : undefined
      const changed = [
        p.name !== old!.name && 'name',
        p.role !== old!.role && `role to ${ROLE_NAMES[p.role].toLowerCase()}`,
        p.teamId !== old!.teamId && `team to ${data.teams.find((t) => t.id === p.teamId)?.name ?? 'none'}`,
        p.sheetId !== old!.sheetId && 'sheet link',
        p.active !== old!.active && (p.active ? 'reactivated' : 'deactivated'),
      ].filter(Boolean)
      if (!changed.length) fail('Nothing changed.')
      let next = { ...data, people: data.people.map((x) => (x.id === p.id ? p : x)) }
      if (p.sheetId !== old!.sheetId) next = { ...next, sync: { ...next.sync, sheets: { ...next.sync.sheets, [p.id]: { at: null, modified: null, problems: [] } } } }
      return done(next, `Updated ${p.name} (${p.id}): ${changed.join(', ')}`, [], { signOut })
    }
    case 'person.reset': {
      const p = data.people.find((x) => x.id === action.id)
      if (!p) fail('That person no longer exists.')
      return done(data, `Reset the password for ${p!.name} (${p!.id})`, [], { reset: p!.id })
    }
    case 'person.delete': {
      const p = data.people.find((x) => x.id === action.id)
      if (!p) fail('That person is already gone.')
      if (p!.id === actor.id) fail('You cannot delete your own account.')
      if (p!.role === 'om' && activeManagers(data.people.filter((x) => x.id !== p!.id)).length === 0) fail('Keep at least one active operations manager.')
      const strip = <T,>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([k]) => k !== p!.id))
      return done(
        {
          ...data,
          people: data.people.filter((x) => x.id !== p!.id),
          teams: data.teams.map((t) => (t.managerId === p!.id ? { ...t, managerId: null } : t)),
          results: strip(data.results),
          evaluations: strip(data.evaluations),
          overrides: strip(data.overrides),
          evalEdits: strip(data.evalEdits),
          access: { ...data.access, people: strip(data.access.people) },
          lucky: data.lucky.filter((e) => e.dealerId !== p!.id),
          sync: { ...data.sync, sheets: strip(data.sync.sheets) },
        },
        `Deleted ${p!.name} (${p!.id}) and their data`,
        [],
        { remove: p!.id },
      )
    }
    case 'team.save': {
      const name = text(action.team.name, 'Team name', 2, 40)
      const manager = action.team.managerId ? data.people.find((p) => p.id === action.team.managerId && p.role === 'tm') : null
      if (action.team.managerId && !manager) fail('The manager must be a team manager.')
      const exists = data.teams.some((t) => t.id === action.team.id)
      if (data.teams.some((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== action.team.id)) fail(`There is already a team called ${name}.`)
      const team = { id: exists ? action.team.id : ctx.id(), name, managerId: manager?.id ?? null }
      let people = data.people
      if (manager) people = people.map((p) => (p.id === manager.id ? { ...p, teamId: team.id } : p))
      return done({ ...data, people, teams: exists ? data.teams.map((t) => (t.id === team.id ? team : t)) : [...data.teams, team] }, `${exists ? 'Updated' : 'Created'} the team ${name}`)
    }
    case 'team.delete': {
      const team = data.teams.find((t) => t.id === action.id)
      if (!team) fail('That team is already gone.')
      const members = data.people.filter((p) => p.teamId === action.id && p.role === 'dealer').length
      if (members) fail(`Move the ${members} dealers in ${team!.name} to another team first.`)
      return done(
        { ...data, teams: data.teams.filter((t) => t.id !== action.id), people: data.people.map((p) => (p.teamId === action.id ? { ...p, teamId: null } : p)) },
        `Deleted the team ${team!.name}`,
      )
    }
    case 'alert.resolve': {
      const open = data.alerts.filter((a) => !a.resolved && (action.id === 'all' || a.id === action.id))
      if (!open.length) fail('That message is already closed.')
      const ids = new Set(open.map((a) => a.id))
      return done({ ...data, alerts: data.alerts.map((a) => (ids.has(a.id) ? { ...a, resolved: true } : a)) }, `Closed ${open.length} message(s) from the LSK supervisor`)
    }
    case 'brand.logo': {
      const logo = action.logo
      // The first logo is the final one: nobody can swap it or take it down from inside the portal.
      if (data.brand.logo || logo === null) fail('The company logo is set and locked.')
      if ( !(typeof logo === 'string' && (LOGO_DATA.test(logo) ? logo.length <= 2_000_000 : /^\/brand-logo\?v=[a-f0-9]{8,64}$/.test(logo)))) fail('Use a PNG, JPG or WebP picture under 1.5 MB.')
      return done({ ...data, brand: { logo } }, 'Added the company logo, which is now locked')
    }
    case 'lsk.run': {
      const next = watch(data, ctx.now, ctx.id)
      const open = next.alerts.filter((a) => !a.resolved).length
      return done(
        { ...next, agents: { ...next.agents, lsk: { ...next.agents.lsk, lastRun: ctx.now, state: open ? next.agents.lsk.state : 'ok', note: open ? `${open} open message(s)` : 'Checked on request, nothing wrong' } } },
        'Asked the LSK supervisor to check everything now',
      )
    }
    default:
      return fail('The portal does not know that action.')
  }
}
